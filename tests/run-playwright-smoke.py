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
            url = f"http://127.0.0.1:{server.server_port}/tests/browser-smoke.html"
            page.goto(url)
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
            browser.close()
    finally:
        server.shutdown()
        thread.join()
