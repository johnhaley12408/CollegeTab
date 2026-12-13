import argparse
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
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
            browser = getattr(p, engine).launch()
            version = browser.version
            origin = f"http://127.0.0.1:{server.server_port}"
            context = browser.new_context(viewport={"width": 1280, "height": 1000}, service_workers="block")
            unexpected, school_lookups = isolate_and_check_requests(context, origin)
            page = context.new_page()
            errors = []
            page.on("pageerror", lambda error: errors.append(str(error)))
            page.goto(origin + "/tests/browser-smoke.html")
            try:
                page.locator("#test-result[data-test]").wait_for(timeout=25000)
            except Exception:
                print("Browser errors:", errors)
                print("Fixture status:", page.locator("#test-result").text_content(timeout=1000))
                raise
            result = page.locator("#test-result")
            print(f"{name} {version}: {result.inner_text()}")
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
            context.close()
            check_keyboard(browser, origin)
            browser.close()
    finally:
        server.shutdown()
        thread.join()
