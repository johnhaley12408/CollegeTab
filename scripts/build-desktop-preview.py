"""Package a committed CollegeTab revision for local desktop testing only."""

import argparse
from hashlib import sha256
from io import BytesIO
from pathlib import Path, PurePosixPath
import stat
import subprocess
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo

ROOT = Path(__file__).resolve().parents[1]
PREFIX = 'CollegeTab/'
LAUNCHER = """from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import argparse

parser = argparse.ArgumentParser(description='Start CollegeTab on this computer only.')
parser.add_argument('--port', type=int, default=8765)
args = parser.parse_args()
if not 0 <= args.port <= 65535:
    parser.error('--port must be between 0 and 65535')
root = Path(__file__).resolve().parent
if not (root / 'app.html').is_file():
    parser.exit(1, 'Extract the full ZIP before starting CollegeTab.\\n')
handler = partial(SimpleHTTPRequestHandler, directory=str(root))
try:
    server = ThreadingHTTPServer(('127.0.0.1', args.port), handler)
except OSError:
    parser.exit(1, 'Could not start CollegeTab. Close an older preview or choose another local port.\\n')
with server:
    print(f'Open http://127.0.0.1:{server.server_port}/ in this browser.', flush=True)
    print('Use fictional figures. Press Ctrl+C to stop.', flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
"""


def git(*args):
    return subprocess.check_output(['git', '-C', str(ROOT), *args])


def files_for_commit(sha):
    archive = git('archive', '--format=zip', sha, '--', '.', ':(exclude).github')
    files = {}
    with ZipFile(BytesIO(archive)) as source:
        for entry in source.infolist():
            if entry.is_dir():
                continue
            rel = PurePosixPath(entry.filename)
            if (rel.is_absolute() or '..' in rel.parts or '\\' in entry.filename
                    or entry.filename in files or stat.S_ISLNK(entry.external_attr >> 16)):
                raise ValueError('The preview contains a duplicate, unsafe or non-regular file.')
            files[entry.filename] = source.read(entry)
    return files


def write_preview(sha, output):
    files = files_for_commit(sha)
    required = {'app.html', 'index.html', 'QA_BETA.md', 'data/ipeds-2025-identity.json'}
    extras = {'preview.py', 'START-HERE.txt', 'BUILD-INFO.txt', 'SHA256SUMS.txt'}
    if not required <= files.keys() or extras & files.keys():
        raise ValueError('Expected app assets are missing or generated file names collide.')
    files['preview.py'] = LAUNCHER.encode('utf-8')
    files['START-HERE.txt'] = f"""CollegeTab desktop preview | Draft {sha[:7]}

Use fictional numbers only. This does not update or publish the live site.

1. Extract the ZIP and open a terminal in the extracted CollegeTab folder.
2. With Python 3 installed, run: py preview.py (Windows) or python3 preview.py (Mac/Linux).
3. Open http://127.0.0.1:8765/ on this computer and choose Build your plan.
   Keep the terminal open. Press Ctrl+C when finished.

See QA_BETA.md for two fictional offers and their expected totals.
To reopen your local plans, use the same browser profile and address.
If the browser cannot read your plans, note any unsaved edits before reopening.
Do not clear site data to recover a plan. This ZIP is not an iPhone link.
""".encode('utf-8')
    files['BUILD-INFO.txt'] = f'Source revision: {sha}\nLocal desktop preview; no deployment.\n'.encode('utf-8')
    files['SHA256SUMS.txt'] = ''.join(
        f'{sha256(data).hexdigest()}  {name}\n' for name, data in sorted(files.items())
    ).encode('utf-8')
    # Fixed entry order and metadata give byte-identical output for the same
    # revision and compressor. Use exclusive creation to preserve other files.
    with ZipFile(output, 'x', compression=ZIP_DEFLATED) as package:
        for name, data in sorted(files.items()):
            entry = ZipInfo(PREFIX + name, (1980, 1, 1, 0, 0, 0))
            entry.create_system = 3
            entry.external_attr = 0o100644 << 16
            package.writestr(entry, data, compress_type=ZIP_DEFLATED)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('revision', help='locally available reviewed commit or ref')
    parser.add_argument('output', type=Path, help='path for a new .zip file')
    args = parser.parse_args()
    if args.output.suffix.lower() != '.zip':
        parser.error('The output must be a new .zip file.')
    try:
        sha = git('rev-parse', '--verify', '--end-of-options', args.revision + '^{commit}').decode().strip()
        write_preview(sha, args.output)
    except (OSError, subprocess.CalledProcessError, ValueError) as error:
        parser.exit(1, f'Could not build the preview: {error}\n')
    print(f'{args.output} ({sha})')


if __name__ == '__main__':
    main()
