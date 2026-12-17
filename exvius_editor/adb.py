"""Optional phone helper: copy Manage-saves zips between the PC and the phone's Download folder with adb.

Only the public Download/Exvius Saves folder is touched (the game's own Export/Import screens use it);
the app's private files are never written (that is impossible on release builds without root anyway).
"""
from __future__ import annotations

import os
import shutil
import subprocess
import sys
import time
from pathlib import Path

REMOTE_DIR = "/sdcard/Download/Exvius Saves"


def find_adb():
    exe = "adb.exe" if sys.platform == "win32" else "adb"
    cands = [shutil.which("adb")]
    here = Path(sys.executable).resolve().parent
    cands += [str(here / exe), str(here / "platform-tools" / exe)]
    if sys.platform == "win32":
        la = os.environ.get("LOCALAPPDATA", "")
        up = os.environ.get("USERPROFILE", "")
        cands += [os.path.join(la, "Android", "Sdk", "platform-tools", exe), r"C:\platform-tools\adb.exe",
                  r"C:\Android\platform-tools\adb.exe", os.path.join(up, "platform-tools", exe),
                  os.path.join(up, "Downloads", "platform-tools", exe), os.path.join(up, "Desktop", "platform-tools", exe)]
    for c in cands:
        if c and os.path.isfile(c):
            return c
    return None


def _run(args, timeout=60):
    adb = find_adb()
    if not adb:
        raise RuntimeError("adb wasn't found. Install Android platform-tools (or put adb.exe next to this program).")
    kw = {}
    if sys.platform == "win32":
        kw["creationflags"] = 0x08000000   # CREATE_NO_WINDOW
    r = subprocess.run([adb] + args, capture_output=True, text=True, timeout=timeout, **kw)
    if r.returncode != 0:
        raise RuntimeError((r.stderr or r.stdout or "adb failed").strip()[:400])
    return r.stdout


def devices():
    out = _run(["devices", "-l"], 20)
    devs = []
    for line in out.splitlines()[1:]:
        parts = line.split()
        if len(parts) >= 2:
            model = next((p.split(":", 1)[1] for p in parts if p.startswith("model:")), "")
            devs.append({"serial": parts[0], "state": parts[1], "model": model.replace("_", " ")})
    return devs


def list_saves(serial):
    out = _run(["-s", serial, "shell", f"ls -l '{REMOTE_DIR}/' 2>/dev/null"], 30)
    files = []
    for line in out.splitlines():
        if line.rstrip().lower().endswith(".zip"):
            parts = line.split(None, 7)
            name = parts[-1] if len(parts) >= 8 else line.split()[-1]
            files.append({"name": name, "size": int(parts[4]) if len(parts) > 4 and parts[4].isdigit() else 0,
                          "date": " ".join(parts[5:7]) if len(parts) > 6 else ""})
    return sorted(files, key=lambda f: f["date"], reverse=True)


def pull(serial, name, local_dir):
    Path(local_dir).mkdir(parents=True, exist_ok=True)
    dst = str(Path(local_dir) / name)
    _run(["-s", serial, "pull", f"{REMOTE_DIR}/{name}", dst], 300)
    return dst


def push(serial, local_path):
    _run(["-s", serial, "shell", f"mkdir -p '{REMOTE_DIR}'"], 30)
    _run(["-s", serial, "push", local_path, f"{REMOTE_DIR}/{Path(local_path).name}"], 300)
    return f"{REMOTE_DIR}/{Path(local_path).name}"


# ------------------------------------------------------------------------------------------ direct phone access (run-as)
# Works only when the game on the phone is a "debuggable" build: Android then lets adb read and write the game's own
# files without root. Release builds refuse (run-as says "not debuggable"), and the editor explains that in plain words.
import hashlib
import re

SAVE_PATH = "files/exvius/state/campaign.json"
TEXT_DIR = "files/exvius/data/static/text_decoded"
GAME_PACKAGE = "com.exvius.offline.test"
_PKG_RE = re.compile(r"^[A-Za-z][A-Za-z0-9_]*(\.[A-Za-z][A-Za-z0-9_]*)+$")


def valid_package(name):
    return bool(name) and len(name) < 200 and bool(_PKG_RE.match(name))


def _run_bytes(args, timeout=120):
    adb = find_adb()
    if not adb:
        raise RuntimeError("adb wasn't found. Install Android platform-tools (or put adb.exe next to this program).")
    kw = {}
    if sys.platform == "win32":
        kw["creationflags"] = 0x08000000
    r = subprocess.run([adb] + args, capture_output=True, timeout=timeout, **kw)
    if r.returncode != 0:
        raise RuntimeError((r.stderr or r.stdout or b"adb failed").decode("utf-8", "replace").strip()[:400])
    return r.stdout


def find_game_packages(serial):
    """Packages on the phone that look like Exvius Offline (name contains 'exvius')."""
    out = _run(["-s", serial, "shell", "pm list packages"], 30)
    pk = sorted({l.split(":", 1)[1].strip() for l in out.splitlines() if l.startswith("package:")})
    return [p for p in pk if "exvius" in p.lower() and "exviussaveforge" not in p.lower()]


def runas_status(serial, pkg):
    """-> {'ok': bool, 'installed': bool, 'message': plain-English reason}"""
    if not valid_package(pkg):
        return {"ok": False, "installed": False, "message": "That doesn't look like an app name (it should look like com.something.game)."}
    try:
        out = _run(["-s", serial, "shell", "pm path " + pkg], 30).strip()
    except RuntimeError as exc:
        return {"ok": False, "installed": False, "message": str(exc)}
    if not out:
        return {"ok": False, "installed": False, "message": f"{pkg} isn't installed on this phone."}
    try:
        _run(["-s", serial, "shell", "run-as " + pkg + " id"], 30)
    except RuntimeError as exc:
        msg = str(exc)
        if "not debuggable" in msg.lower() or "unknown package" in msg.lower() or "is not an application" in msg.lower():
            return {"ok": False, "installed": True,
                    "message": "This copy of the game is a normal (release) build, and Android blocks direct file access on those. Use Export/Import in the game instead, or install a debuggable build."}
        return {"ok": False, "installed": True, "message": msg}
    return {"ok": True, "installed": True, "message": "Direct access works."}


def pull_save(serial, pkg, local_dir, name="Save pulled from phone.json"):
    if not valid_package(pkg):
        raise RuntimeError("That app name isn't valid.")
    data = _run_bytes(["-s", serial, "exec-out", "run-as", pkg, "cat", SAVE_PATH], 600)
    if not data.strip().startswith(b"{"):
        raise RuntimeError("The phone returned something that isn't a save file (" + data[:80].decode("utf-8", "replace") + ").")
    Path(local_dir).mkdir(parents=True, exist_ok=True)
    dst = Path(local_dir) / name
    dst.write_bytes(data)
    return str(dst)


class PushRefused(RuntimeError):
    """The push was stopped on purpose, before anything on the phone was touched."""


def push_save(serial, pkg, local_path, backup_dir=None):
    """Replace the game's save with local_path. The phone's current save is copied to backup_dir first, the game is stopped,
    the new file is copied in next to the old one, swapped in, then read back and compared with a checksum."""
    if not valid_package(pkg):
        raise RuntimeError("That app name isn't valid.")
    data = Path(local_path).read_bytes()
    if not data.strip().startswith(b"{"):
        raise RuntimeError("Only a plain campaign.json can be sent this way (not a .zip).")
    # Safety rule: never replace the phone's save unless its current save has been copied to this PC first.
    if not backup_dir:
        raise PushRefused("Nothing was sent. There is no folder to keep a backup of the phone's current save in.")
    try:
        old = _run_bytes(["-s", serial, "exec-out", "run-as", pkg, "cat", SAVE_PATH], 600)
    except RuntimeError as exc:
        raise PushRefused("Nothing was sent. The save that is on the phone right now couldn't be read, so it couldn't be backed up first, "
                          "and the editor won't replace a save it can't back up. What to do: open the game once on the phone so it makes its save, "
                          "check the phone is unlocked and still allows USB debugging, then try again. (Details: " + str(exc).strip()[:200] + ")")
    if not old.strip().startswith(b"{"):
        raise PushRefused("Nothing was sent. The save on the phone right now looks empty or damaged, so it can't be backed up as a good copy, "
                          "and the editor won't replace it. What to do: open the game once so it rewrites its save, or copy the file off the phone yourself "
                          "(Manage saves > Export in the game), then try again.")
    Path(backup_dir).mkdir(parents=True, exist_ok=True)
    backup = str(Path(backup_dir) / ("Phone save before sending (" + time.strftime("%b %d %Y, %I.%M %p").replace(" 0", " ") + ").json"))
    n = 2
    while Path(backup).exists():
        backup = str(Path(backup_dir) / ("Phone save before sending (" + time.strftime("%b %d %Y, %I.%M %p").replace(" 0", " ") + ", " + str(n) + ").json"))
        n += 1
    try:
        Path(backup).write_bytes(old)
        ok = Path(backup).read_bytes() == old
    except OSError:
        ok = False
    if not ok:
        raise PushRefused("Nothing was sent. The backup of the phone's current save couldn't be written on this PC (is the disk full or the folder locked?). "
                          "What to do: free up some space, then try again.")
    tmp = "/data/local/tmp/forge_campaign_push.json"
    _run(["-s", serial, "shell", "am force-stop " + pkg], 30)
    _run(["-s", serial, "push", str(local_path), tmp], 600)
    try:
        _run(["-s", serial, "shell", "chmod 644 " + tmp], 30)
        _run(["-s", serial, "shell", f"run-as {pkg} cp {tmp} {SAVE_PATH}.forge-new && run-as {pkg} mv {SAVE_PATH}.forge-new {SAVE_PATH}"], 120)
        back = _run_bytes(["-s", serial, "exec-out", "run-as", pkg, "cat", SAVE_PATH], 600)
    finally:
        try:
            _run(["-s", serial, "shell", "rm -f " + tmp], 30)
        except RuntimeError:
            pass
    if hashlib.sha256(back).digest() != hashlib.sha256(data).digest():
        raise RuntimeError("The file on the phone doesn't match what was sent. Your old save is in: " + backup)
    return {"bytes": len(data), "backup": backup, "verified": True}


def read_game_file(serial, pkg, rel):
    return _run_bytes(["-s", serial, "exec-out", "run-as", pkg, "cat", rel], 120)


def installed_apk(serial, pkg):
    """Inspect the game build installed on the phone (version, signer) by copying its APK to a temp file."""
    from . import apkcheck
    import tempfile
    out = _run(["-s", serial, "shell", "pm path " + pkg], 30)
    paths = [l.split(":", 1)[1].strip() for l in out.splitlines() if l.startswith("package:")]
    if not paths:
        return {"error": f"{pkg} isn't installed on this phone.", "package": "", "signers": []}
    base = next((p for p in paths if p.endswith("base.apk")), paths[0])
    fd, tmp = tempfile.mkstemp(suffix=".apk")
    os.close(fd)
    try:
        _run(["-s", serial, "pull", base, tmp], 600)
        info = apkcheck.inspect(tmp)
        info["name"] = "Installed on the phone"
    finally:
        try:
            os.remove(tmp)
        except OSError:
            pass
    if not info.get("versionCode"):
        try:
            d = _run(["-s", serial, "shell", "dumpsys package " + pkg], 60)
            m = re.search(r"versionCode=(\d+)", d)
            info["versionCode"] = int(m.group(1)) if m else 0
        except RuntimeError:
            pass
    return info
