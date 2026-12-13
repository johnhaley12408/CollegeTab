import argparse
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread
import re
from playwright.sync_api import expect, sync_playwright

class Handler(SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header("Content-Security-Policy", "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data:")
        super().end_headers()

    def log_message(self, *_args):
        pass

def check_keyboard(browser, origin):
    # Use browser-generated keypresses, not dispatchEvent or element.click().
    # The new context has no saved financial data or browser history.
    context = browser.new_context(viewport={"width": 390, "height": 844})
    try:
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
            page = browser.new_page(viewport={"width": 1280, "height": 1000})
            errors = []
            page.on("pageerror", lambda error: errors.append(str(error)))
            origin = f"http://127.0.0.1:{server.server_port}"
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
            check_keyboard(browser, origin)
            browser.close()
    finally:
        server.shutdown()
        thread.join()
