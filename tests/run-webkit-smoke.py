from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread
from playwright.sync_api import sync_playwright

class Handler(SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header("Content-Security-Policy", "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data:")
        super().end_headers()

    def log_message(self, *_args):
        pass

root = Path(__file__).resolve().parents[1]
with ThreadingHTTPServer(("127.0.0.1", 0), partial(Handler, directory=str(root))) as server:
    thread = Thread(target=server.serve_forever, daemon=True)
    thread.start()
    try:
        with sync_playwright() as p:
            browser = p.webkit.launch()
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
            print(f"WebKit {version}: {result.inner_text()}")
            assert result.get_attribute("data-test") == "passed", errors
            browser.close()
    finally:
        server.shutdown()
        thread.join()
