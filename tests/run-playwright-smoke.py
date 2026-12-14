import argparse
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from tempfile import TemporaryDirectory
from threading import Thread
from urllib.parse import parse_qs, urlsplit
import re
from playwright.sync_api import expect, sync_playwright

class Handler(SimpleHTTPRequestHandler):
    def log_message(self, *_args):
        pass

def isolate_and_check_requests(context, origin):
    """Catch attempted plan uploads, while allowing only local fixture traffic."""
    unexpected = []
    school_lookups = []
    local_origin = urlsplit(origin).netloc

    def network(route):
        request = route.request
        url = urlsplit(request.url)
        query = parse_qs(url.query, keep_blank_values=True)
        read_only = request.method == "GET" and request.post_data is None
        referer = urlsplit(request.headers.get("referer", ""))
        is_local = url.scheme == "http" and url.netloc == local_origin
        if is_local and read_only and set(query) <= {"v", "smoke", "mode"}:
            route.continue_()
            return
        # Allow-list the public UConn lookup used by the test. Match parameter names
        # and the fixture's public query, not anything from the saved plan.
        if (read_only and url.scheme == "https" and url.netloc == "api.data.gov"
                and url.path == "/ed/collegescorecard/v1/schools"
                and set(query) == {"api_key", "school.name", "fields", "per_page", "page"}
                and query["api_key"] == ["DEMO_KEY"]
                and query["school.name"] == ["University of Connecticut"]
                and query["per_page"] == ["10"] and query["page"] == ["0"]
                and re.fullmatch(r"[a-z0-9_.,]+", query["fields"][0])
                and not referer.query):
            school_lookups.append(query["school.name"][0])
        elif not (read_only and url.scheme == "https" and url.netloc == "fonts.googleapis.com"
                  and url.path == "/css2" and not referer.query
                  and set(query) == {"family", "display"}
                  and query["display"] == ["swap"]
                  and [item.split(":")[0] for item in query["family"]] == ["Archivo Black", "DM Mono", "Manrope"]):
            # Never echo the query, headers, or request body to test logs.
            unexpected.append((request.method, request.resource_type, "local" if is_local else "external"))
        # Public endpoints are intercepted, not contacted, even on a failed test.
        route.abort("failed")

    context.route("**/*", network)
    return unexpected, school_lookups


def check_keyboard(browser, origin):
    # Use browser-generated keypresses, not dispatchEvent or element.click().
    # The new context has no saved financial data or browser history.
    context = browser.new_context(viewport={"width": 390, "height": 844}, service_workers="block")
    try:
        unexpected, school_lookups = isolate_and_check_requests(context, origin)
        page = context.new_page()
        errors = []
        page.on("pageerror", lambda error: errors.append(str(error)))
        backup = "**/data/ipeds-2025-identity.json"

        def fail_backup(route):
            route.abort("internetdisconnected")

        page.route(backup, fail_backup)
        page.goto(origin + "/app.html#colleges")
        menu = page.get_by_role("button", name=re.compile(r"^menu$", re.IGNORECASE))
        rail = page.locator("#appRail")
        college_link = rail.locator('a[data-route="colleges"]')
        expect(rail).to_have_js_property("inert", True)
        menu.press("Enter")
        expect(menu).to_have_attribute("aria-expanded", "true")
        expect(college_link).to_be_focused()
        page.keyboard.press("Escape")
        expect(menu).to_be_focused()
        expect(rail).to_have_js_property("inert", True)
        page.keyboard.press("Enter")
        expect(college_link).to_be_focused()
        # Place focus in the rail and use Enter for native link activation.
        rail.locator('a[data-route="compare"]').press("Enter")
        expect(page.locator("#compareHeading")).to_be_focused()
        expect(rail).to_have_js_property("inert", True)
        page.go_back()
        expect(page.locator("#collegesHeading")).to_be_focused()

        search = page.locator("#collegeSearchInput")
        query = "University of Connecticut"
        search.fill(query)
        retry = page.get_by_role("button", name=re.compile(r"^retry search$", re.IGNORECASE))
        expect(retry).to_be_visible()
        search.press("ArrowDown")
        expect(retry).to_be_focused()
        page.keyboard.press("Escape")
        expect(search).to_be_focused()
        page.keyboard.press("ArrowDown")
        expect(retry).to_be_focused()
        page.unroute(backup, fail_backup)
        page.keyboard.press("Enter")
        expect(search).to_be_focused()
        expect(search).to_have_value(query)
        storrs = page.locator("[data-search-result]").filter(has_text="UNITID 129020")
        expect(storrs).to_contain_text("tuition + fees unavailable")
        page.keyboard.press("ArrowDown")
        expect(page.locator("[data-search-result]:focus")).to_have_count(1)
        page.keyboard.press("Escape")
        expect(search).to_be_focused()
        assert not errors, errors
        assert not unexpected, unexpected
        assert school_lookups and set(school_lookups) == {query}, school_lookups
        print("PASS: school lookup uses only the public fixture query; no external calls sent")
        print("PASS: native keyboard opens and dismisses the phone menu, navigates back, and retries school search")
    finally:
        context.close()


def check_storage_read_failure(browser, origin):
    context = browser.new_context(viewport={"width": 390, "height": 844}, service_workers="block")
    try:
        unexpected, _ = isolate_and_check_requests(context, origin)
        page = context.new_page()
        page.goto(origin + "/app.html#saved")
        page.evaluate("""() => {
            localStorage.setItem('collegetab.currentPlan.v1', JSON.stringify({
                id: 'fixture-current', name: 'Before storage failure'
            }));
            localStorage.setItem('collegetab.savedPlans.v1', JSON.stringify([{
                id: 'fixture-archive', name: 'Existing fictional archive',
                profile: { role: 'student' }
            }]));
        }""")
        snapshot = """() => ['currentPlan', 'savedPlans'].map(
            key => localStorage.getItem('collegetab.' + key + '.v1'))"""
        before = page.evaluate(snapshot)
        page.add_init_script("""(() => {
            if (!location.search.includes('smoke=blocked-store')) return;
            const get = Storage.prototype.getItem;
            Storage.prototype.getItem = function(key) {
                if (key === 'collegetab.savedPlans.v1') throw new DOMException('Blocked for fixture', 'SecurityError');
                return get.call(this, key);
            };
            window.restoreStorageForFixture = () => { Storage.prototype.getItem = get; };
        })();""")
        page.goto(origin + "/app.html?smoke=blocked-store#saved")
        notice = page.locator("#planStorageNotice")
        saved_list = page.locator("#savedList")
        expect(notice).to_be_visible()
        expect(notice).to_contain_text("Saving is paused")
        expect(saved_list).to_contain_text("does not mean they were deleted")
        expect(saved_list.locator(".saved-item")).to_have_count(0)

        # A transient recovery must not let the stale in-memory archive overwrite
        # the on-disk plan. Restore access, try a write, then reopen normally.
        page.evaluate("window.restoreStorageForFixture()")
        page.locator('.saved-toolbar [data-new-plan]').click()
        page.locator("#newPlanNameInput").fill("Must not replace the archive")
        page.locator("#newPlanForm").evaluate("(form) => form.requestSubmit()")
        dialog = page.get_by_role("dialog", name=re.compile(r"^start clean", re.IGNORECASE))
        expect(dialog).to_be_visible()
        expect(dialog.get_by_role("alert")).to_contain_text("Saving is paused")
        expect(dialog.locator("#newPlanNameInput")).to_have_value("Must not replace the archive")
        assert page.evaluate(snapshot) == before
        page.goto(origin + "/app.html?smoke=recovered-store#saved")
        expect(notice).to_be_hidden()
        expect(saved_list).to_contain_text("Existing fictional archive")
        assert page.evaluate(snapshot) == before, "reopening must not rewrite browser storage"

        page.evaluate("localStorage.setItem('collegetab.savedPlans.v1', 'invalid-json-fixture')")
        page.reload()
        expect(notice).to_be_visible()
        expect(saved_list).to_contain_text("does not mean they were deleted")
        assert page.evaluate(snapshot)[1] == "invalid-json-fixture"
        assert not unexpected, unexpected
        print("PASS: blocked and unreadable storage show a warning without overwriting the current plan or archive")
    finally:
        context.close()


def check_compare_rotation(page, snapshot):
    # Resizing a viewport is not a physical-phone test. It catches totals
    # moving out of the viewport or being covered by sticky bars on rotation.
    before = page.evaluate(snapshot)
    for width, height in ((390, 844), (667, 375), (390, 844)):
        page.set_viewport_size({"width": width, "height": height})
        for a, b, values in (
            ("#compareAfterGrantsA", "#compareAfterGrantsB", ("$13,000", "$19,000")),
            ("#compareFundingGapA", "#compareFundingGapB", ("$0", "$6,000")),
        ):
            expect(page.locator(a)).to_have_text(values[0])
            expect(page.locator(b)).to_have_text(values[1])
            layout = page.evaluate("""([a, b]) => {
                const cells = [document.querySelector(a), document.querySelector(b)];
                cells[0].parentElement.scrollIntoView({block: 'center', behavior: 'instant'});
                const bounds = cells.map(cell => cell.getBoundingClientRect());
                const visible = bounds.map((r, i) => {
                    const x = (r.left + r.right) / 2;
                    const y = (r.top + r.bottom) / 2;
                    return r.left >= -1 && r.right <= innerWidth + 1 &&
                        r.top >= 0 && r.bottom <= innerHeight &&
                        cells[i].contains(document.elementFromPoint(x, y));
                });
                return {
                    sameRow: Math.abs(bounds[0].top - bounds[1].top) <= 1,
                    sideBySide: bounds[0].right <= bounds[1].left + 1,
                    visible,
                    pageFits: document.documentElement.scrollWidth <= innerWidth + 1
                };
            }""", [a, b])
            assert layout == {"sameRow": True, "sideBySide": True, "visible": [True, True],
                              "pageFits": True}, (width, height, a, layout)
        assert page.evaluate(snapshot) == before, "rotation rewrote the saved plan"
    print("PASS: portrait to landscape and back preserves both visible totals and saved data")


def check_family_contribution_edit(page):
    nav = page.locator(".mobile-bottom-nav")
    field = page.locator("#costFamily")
    gap_a = page.locator("#compareFundingGapA")
    gap_b = page.locator("#compareFundingGapB")

    def edit_contribution(before, after):
        nav.locator('[data-route="colleges"]').click()
        page.locator('[data-select-school="school-b"]').click()
        expect(field).to_have_value(before)
        field.fill(after)
        field.press("Tab")  # Commit the number field the same way a browser user does.
        nav.locator('[data-route="compare"]').click()
        expect(gap_a).to_have_text("$0")
        expect(page.locator("#compareAfterGrantsB")).to_have_text("$19,000")

    edit_contribution("13000", "")
    expect(gap_b).to_have_text("—")
    page.reload()
    expect(gap_b).to_have_text("—")
    edit_contribution("", "0")
    expect(gap_b).to_have_text("$19,000")
    edit_contribution("0", "13000")
    expect(gap_b).to_have_text("$6,000")
    page.reload()
    expect(gap_b).to_have_text("$6,000")
    print("PASS: clearing family support kept the gap unknown after reload; entering zero and restoring support recalculated it")


def check_navigation_with_pending_cost(page):
    page.locator('.mobile-bottom-nav [data-route="colleges"]').click()
    page.locator('[data-select-school="school-b"]').click()
    field = page.locator("#costFamily")
    expect(field).to_have_value("13000")
    field.evaluate("""field => {
        const currentKey = 'collegetab.currentPlan.v1';
        const previous = localStorage.getItem(currentKey);
        const timer = window.setTimeout;
        // Hold only the normal save timer; navigation must do the saving.
        window.setTimeout = (f, ms, ...args) => timer(f, ms === 450 ? 60000 : ms, ...args);
        const observe = event => {
            if (event.isTrusted) sessionStorage.setItem('fixture-exit-event', event.type);
        };
        window.addEventListener('pagehide', observe, {once: true});
        document.addEventListener('visibilitychange', event => {
            if (document.visibilityState === 'hidden') observe(event);
        });
        field.focus();
        field.value = '17000';
        field.dispatchEvent(new Event('input', {bubbles: true}));
        if (localStorage.getItem(currentKey) !== previous) throw Error('Cost was already saved');
    }""")
    # A different query loads a new document, not just an app route.
    page.goto(urlsplit(page.url)._replace(query="smoke=after-native-exit", fragment="compare").geturl())
    assert page.evaluate("sessionStorage.getItem('fixture-exit-event')") in ("pagehide", "visibilitychange")
    expect(page.locator("#compareFundingGapA")).to_have_text("$0")
    expect(page.locator("#compareFundingGapB")).to_have_text("$2,000")
    assert page.evaluate("""() => {
        const current = JSON.parse(localStorage.getItem('collegetab.currentPlan.v1'));
        const archive = JSON.parse(localStorage.getItem('collegetab.savedPlans.v1')).find(p => p.id === current.id);
        return [current, archive].every(p => p.schools.find(s => s.id === 'school-b')
            .cost.overrides.familyContribution === 17000);
    }""")
    print("PASS: native document navigation saved the focused cost edit to both local copies")


def check_mobile_cost_save_failure(page):
    page.locator('.mobile-bottom-nav [data-route="colleges"]').click()
    page.locator('[data-select-school="school-b"]').click()
    field = page.locator("#costFamily")
    expect(field).to_have_value("17000")
    key = "collegetab.currentPlan.v1"
    current = page.evaluate("key => localStorage.getItem(key)", key)
    page.evaluate("""key => {
        const original = Storage.prototype.setItem;
        Storage.prototype.setItem = function(k, value) {
            if (k === key) throw new DOMException('Fixture quota failure', 'QuotaExceededError');
            return original.call(this, k, value);
        };
        window.restoreFixtureWrites = () => { Storage.prototype.setItem = original; };
    }""", key)
    field.fill("18000")
    notice = page.locator("#planStorageNotice")
    expect(page.locator("#saveStatus")).to_be_hidden()
    expect(notice).to_be_visible()
    expect(notice).to_have_attribute("role", "alert")
    expect(notice).to_contain_text("Your latest change may not be saved")
    expect(field).to_have_value("18000")
    assert page.evaluate("key => localStorage.getItem(key)", key) == current
    page.evaluate("window.restoreFixtureWrites()")
    field.fill("18001")
    expect(notice).to_be_hidden()
    page.reload()
    page.locator('[data-select-school="school-b"]').click()
    expect(field).to_have_value("18001")
    print("PASS: a narrow-screen autosave failure stayed visible until a successful retry")


def check_fixture_and_restart(browser_type, origin, label, *, touch=False):
    # A disposable disk-backed profile models closing the browser, not simply
    # reloading the app or restoring cookies into a new in-memory context.
    options = {"viewport": {"width": 1280, "height": 1000}, "service_workers": "block"}
    snapshot = """() => ['currentPlan', 'savedPlans'].map(
        key => localStorage.getItem('collegetab.' + key + '.v1'))"""
    with TemporaryDirectory(prefix="collegetab-persistent-") as profile:
        first = browser_type.launch_persistent_context(profile, **options)
        try:
            unexpected, school_lookups = isolate_and_check_requests(first, origin)
            page = first.pages[0] if first.pages else first.new_page()
            errors = []
            page.on("pageerror", lambda error: errors.append(str(error)))
            page.goto(origin + "/tests/browser-smoke.html")
            result = page.locator("#test-result")
            try:
                page.locator("#test-result[data-test]").wait_for(timeout=25000)
            except Exception:
                print("Browser errors:", errors)
                print("Fixture status:", result.text_content(timeout=1000))
                raise
            print(f"{label}: {result.inner_text()}")
            assert result.get_attribute("data-test") == "passed", errors
            workspace = page.frame_locator('iframe[title="CollegeTab test viewport"]')
            workspace.locator('.mobile-bottom-nav a[data-route="compare"]').click()
            comparison = workspace.get_by_role("table", name="School comparison")
            expect(comparison.get_by_role("columnheader", name=re.compile(r"^School A"))).to_have_count(1)
            expect(comparison.get_by_role("columnheader", name=re.compile(r"^School B"))).to_have_count(1)
            attendance = comparison.get_by_role("row").filter(has_text="Planned attendance")
            expect(attendance.get_by_role("rowheader", name="Planned attendance")).to_have_count(1)
            expect(attendance.get_by_role("cell")).to_have_text(["—", "—"])
            print("PASS: comparison table exposes school column headers, metric row headers, and cells")
            assert not unexpected and not school_lookups, (unexpected, school_lookups)
            print("PASS: no plan uploads during the synthetic create, edit, compare, and reopen walkthrough")
            before = page.evaluate(snapshot)
        finally:
            first.close()

        reopen_options = dict(options)
        if touch:
            reopen_options.update(viewport={"width": 390, "height": 844},
                                  is_mobile=True, has_touch=True, device_scale_factor=3)
        reopened = browser_type.launch_persistent_context(profile, **reopen_options)
        try:
            unexpected, school_lookups = isolate_and_check_requests(reopened, origin)
            page = reopened.pages[0] if reopened.pages else reopened.new_page()
            if touch:
                page.add_init_script("""(() => {
                    addEventListener('touchend', event => {
                        if (event.isTrusted) document.documentElement.dataset.trustedTap = 'yes';
                    }, {passive: true});
                })();""")
            page.goto(origin + "/app.html#saved")
            saved = page.locator("#savedList")
            expect(saved.locator(".saved-item")).to_have_count(22)
            expect(saved).to_contain_text("After full archive")
            expect(saved).to_contain_text("Newer saved plan")
            assert page.evaluate(snapshot) == before, "restarting browser or opening Saved plans rewrote the plan"
            load_plan = saved.locator('[data-load-plan="archived-fixture-19"]')
            compare = page.locator('#appRail [data-route="compare"]')
            if touch:
                load_plan.tap()
                expect(page.locator("html")).to_have_attribute("data-trusted-tap", "yes")
                menu = page.locator("#mobileMenuButton")
                menu.tap()
                expect(menu).to_have_attribute("aria-expanded", "true")
                compare.tap()
                expect(menu).to_have_attribute("aria-expanded", "false")
                print("PASS: mobile WebKit touch taps opened an archived plan and reached Compare")
            else:
                load_plan.click()
                compare.click()
            expect(page.locator("#railPlanName")).to_have_text("Archived practice plan 19")
            expect(page.locator("#compareAfterGrantsA")).to_have_text("$13,000")
            expect(page.locator("#compareFundingGapB")).to_have_text("$6,000")
            check_compare_rotation(page, snapshot)
            check_family_contribution_edit(page)
            check_navigation_with_pending_cost(page)
            check_mobile_cost_save_failure(page)
            assert not unexpected and not school_lookups, (unexpected, school_lookups)
            print("PASS: current plan and all 21 archives survived a full browser restart; an archived comparison reopened unchanged")
        finally:
            reopened.close()


parser = argparse.ArgumentParser(description="Run the same isolated CollegeTab fixture in WebKit or Firefox.")
parser.add_argument("engine", choices=("webkit", "firefox"), nargs="?", default="webkit")
engine = parser.parse_args().engine
name = {"webkit": "WebKit", "firefox": "Firefox"}[engine]
root = Path(__file__).resolve().parents[1]
with ThreadingHTTPServer(("127.0.0.1", 0), partial(Handler, directory=str(root))) as server:
    thread = Thread(target=server.serve_forever, daemon=True)
    thread.start()
    try:
        with sync_playwright() as p:
            browser_type = getattr(p, engine)
            browser = browser_type.launch()
            origin = f"http://127.0.0.1:{server.server_port}"
            label = f"{name} {browser.version}"
            check_keyboard(browser, origin)
            check_storage_read_failure(browser, origin)
            browser.close()
            check_fixture_and_restart(browser_type, origin, label, touch=engine == "webkit")
    finally:
        server.shutdown()
        thread.join()
