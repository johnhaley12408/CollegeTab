"""Build the current commit twice, then serve the unpacked archive locally."""

from hashlib import sha256
from html.parser import HTMLParser
from pathlib import Path
from queue import Queue
from tempfile import TemporaryDirectory
from threading import Thread
from urllib.parse import urlsplit
from urllib.request import ProxyHandler, build_opener
from zipfile import ZipFile
import json
import re
import subprocess
import sys


ROOT = Path(__file__).resolve().parents[1]
BUILDER = ROOT / "scripts/build-desktop-preview.py"
PREFIX = "CollegeTab/"
EXTRAS = {"START-HERE.txt", "BUILD-INFO.txt", "SHA256SUMS.txt", "preview.py"}
ENTRY_PAGES = ("index.html", "app.html", "auth.html", "design-system.html")


class LocalLinks(HTMLParser):
    def __init__(self):
        super().__init__()
        self.paths = set()

    def handle_starttag(self, tag, attrs):
        for key, value in attrs:
            if key in {"href", "src"} and value:
                url = urlsplit(value)
                if not url.scheme and not url.netloc and url.path:
                    self.paths.add(url.path)


def verify_launcher(root):
    opener = build_opener(ProxyHandler({}))
    with subprocess.Popen(
        [sys.executable, str(root / "preview.py"), "--port", "0"],
        cwd=root.parent, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, text=True,
    ) as server:
        ready = Queue()
        output = Thread(target=lambda: ready.put(server.stdout.readline()), daemon=True)
        output.start()
        try:
            line = ready.get(timeout=8)
            match = re.search(r"http://127\.0\.0\.1:[1-9][0-9]*/", line)
            assert match, f"Preview didn't announce a loopback address: {line!r}"
            base = match[0]

            def get(path):
                with opener.open(base + path, timeout=3) as response:
                    assert response.status == 200 and response.geturl() == base + path
                    assert response.read() == (root / (path or "index.html")).read_bytes()

            get("")
            links = LocalLinks()
            for entry in ENTRY_PAGES:
                get(entry)
                links.feed((root / entry).read_text(encoding="utf-8"))
            for path in sorted(links.paths | {"data/ipeds-2025-identity.json"}):
                get(path)
            directory = json.loads((root / "data/ipeds-2025-identity.json").read_bytes())
            assert directory["format"] == "ipeds-identity-v1" and directory["rows"]
        finally:
            server.terminate()
            try:
                server.wait(timeout=5)
            except subprocess.TimeoutExpired:
                server.kill()
                server.wait(timeout=5)
            output.join(timeout=1)


def main():
    def git(*args):
        return subprocess.check_output(["git", "-C", str(ROOT), *args])

    sha = git("rev-parse", "HEAD").decode().strip()
    with TemporaryDirectory(prefix="collegetab-preview-test-") as tmp:
        folder = Path(tmp)
        build = [sys.executable, str(BUILDER), sha]
        first, second = folder / "first.zip", folder / "second.zip"
        for destination in (first, second):
            subprocess.run([*build, str(destination)], check=True, timeout=20)
        original = first.read_bytes()
        assert original == second.read_bytes(), "Repeated builds differed"
        repeat = subprocess.run([*build, str(first)], capture_output=True, timeout=20)
        assert repeat.returncode != 0 and first.read_bytes() == original, "Existing package got overwritten"
        source_paths = {
            path for path in git("ls-tree", "-r", "--name-only", sha).decode().splitlines()
            if not path.startswith(".github/")
        }
        with ZipFile(first) as bundle:
            assert bundle.testzip() is None
            names = bundle.namelist()
            assert len(names) == len(set(names))
            assert set(names) == {PREFIX + name for name in source_paths | EXTRAS}
            assert sha in bundle.read(PREFIX + "BUILD-INFO.txt").decode()
            for name in source_paths:
                assert bundle.read(PREFIX + name) == git("show", f"{sha}:{name}"), name
            manifest = dict(line.split("  ", 1)[::-1] for line in
                            bundle.read(PREFIX + "SHA256SUMS.txt").decode().splitlines())
            assert set(manifest) == (source_paths | EXTRAS) - {"SHA256SUMS.txt"}
            for name, digest in manifest.items():
                assert sha256(bundle.read(PREFIX + name)).hexdigest() == digest, name
            bundle.extractall(folder)
        verify_launcher(folder / "CollegeTab")
    print("PASS: identical desktop ZIPs, exact tracked files, verified checksums, and a working loopback launcher")


if __name__ == "__main__":
    main()
