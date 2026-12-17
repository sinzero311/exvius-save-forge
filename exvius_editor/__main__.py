"""Start the editor: a local server plus an app window (Edge/Chrome app mode, or the default browser)."""
from __future__ import annotations

import argparse
import os
import shutil
import subprocess
import sys
import threading
import time
import webbrowser
from pathlib import Path

from . import __version__
from .save_io import app_home
from .server import serve


def find_browser():
    if sys.platform == "win32":
        roots = [os.environ.get("PROGRAMFILES(X86)", r"C:\Program Files (x86)"), os.environ.get("PROGRAMFILES", r"C:\Program Files"),
                 os.environ.get("LOCALAPPDATA", "")]
        for r in roots:
            for rel in (r"Microsoft\Edge\Application\msedge.exe", r"Google\Chrome\Application\chrome.exe"):
                p = os.path.join(r, rel)
                if r and os.path.isfile(p):
                    return p
        return None
    for n in ("microsoft-edge", "google-chrome", "chromium", "chromium-browser"):
        p = shutil.which(n)
        if p:
            return p
    return None


def main(argv=None):
    ap = argparse.ArgumentParser(prog="ExviusSaveForge", description="Exvius Offline visual save editor (unofficial)")
    ap.add_argument("--port", type=int, default=0)
    ap.add_argument("--no-window", action="store_true", help="only run the server (print the URL)")
    ap.add_argument("--browser", action="store_true", help="open in the normal default browser instead of an app window")
    ap.add_argument("--token", default=None)
    a = ap.parse_args(argv)
    httpd, sess, token = serve(a.port, a.token)
    url = f"http://127.0.0.1:{httpd.server_address[1]}/"
    print(f"Exvius Save Forge {__version__} running at {url}", flush=True)
    t = threading.Thread(target=httpd.serve_forever, daemon=True)
    t.start()
    if a.no_window:
        try:
            while True:
                time.sleep(3600)
        except KeyboardInterrupt:
            return 0
    exe = None if a.browser else find_browser()
    if exe:
        prof = app_home() / "window-profile"
        args = [exe, f"--app={url}", f"--user-data-dir={prof}", "--window-size=1500,930", "--no-first-run",
                "--no-default-browser-check", "--disable-features=Translate"]
        kw = {"creationflags": 0x08000000} if sys.platform == "win32" else {}
        proc = subprocess.Popen(args, **kw)
        proc.wait()
        # Edge can hand the window to an already-running instance; then keep serving while the UI pings
        if time.time() - sess.last_ping < 30:
            _wait_for_ui(sess)
    else:
        webbrowser.open(url)
        _wait_for_ui(sess, first_wait=120)
    httpd.shutdown()
    return 0


def _wait_for_ui(sess, first_wait=60):
    start = time.time()
    while True:
        time.sleep(5)
        idle = time.time() - sess.last_ping
        if getattr(sess, "busy", 0) > 0:
            continue   # a request is still being handled (for example a file dialog is open)
        if sess.last_ping < start and time.time() - start < first_wait:
            continue
        if idle > 45:
            return


if __name__ == "__main__":
    sys.exit(main())
