"""Run the project's HTML smoke fixture in a fresh local Chromium profile."""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from shutil import which
from subprocess import run
from tempfile import TemporaryDirectory
from threading import Thread
import os
import re

ROOT = Path(__file__).resolve().parents[1]
CHROME = os.environ.get("COLLEGETAB_CHROME") or next(
    (name for name in ("google-chrome", "chromium", "chromium-browser") if which(name)), None
)


class QuietHandler(SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header(
            "Content-Security-Policy",
            "default-src 'self'; script-src 'self' 'unsafe-inline'; "
            "style-src 'self' 'unsafe-inline'; img-src 'self' data:"
        )
        super().end_headers()

    def log_message(self, *_args):
        pass


if not CHROME:
    raise SystemExit("Set COLLEGETAB_CHROME to a Chrome or Chromium executable.")

with ThreadingHTTPServer(("127.0.0.1", 0), partial(QuietHandler, directory=str(ROOT))) as server:
    thread = Thread(target=server.serve_forever, daemon=True)
    thread.start()
    try:
        with TemporaryDirectory(prefix="collegetab-chrome-") as profile:
            command = [
                CHROME, "--headless", "--disable-dev-shm-usage", "--no-first-run",
                "--disable-background-networking", "--no-proxy-server",
                f"--user-data-dir={profile}", "--window-size=1280,1000",
                "--virtual-time-budget=15000", "--dump-dom",
                f"http://127.0.0.1:{server.server_port}/tests/browser-smoke.html"
            ]
            if os.environ.get("COLLEGETAB_CHROME_NO_SANDBOX") == "1":
                command.insert(1, "--no-sandbox")
            completed = run(command, capture_output=True, text=True, timeout=60)
    finally:
        server.shutdown()
        thread.join()

result = re.search(r'<pre id="test-result"[^>]*>(.*?)</pre>', completed.stdout, re.S)
if completed.returncode or not result or 'data-test="passed"' not in result.group(0):
    raise SystemExit(result.group(1) if result else completed.stderr[-4000:] or "No browser test result")
print(result.group(1))
