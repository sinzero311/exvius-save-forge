"""Opening and writing saves: campaign.json files and the in-app Manage saves export/import zips."""
from __future__ import annotations

import hashlib
import io
import json
import os
import shutil
import sys
import time
import zipfile
from pathlib import Path


class SaveFileError(Exception):
    pass


def app_home() -> Path:
    if os.environ.get("EXVIUS_EDITOR_HOME"):
        p = Path(os.environ["EXVIUS_EDITOR_HOME"])
    elif sys.platform == "win32":
        p = Path(os.environ.get("LOCALAPPDATA") or Path.home()) / "ExviusSaveForge"
    else:
        p = Path.home() / ".local" / "share" / "exvius-save-forge"
    p.mkdir(parents=True, exist_ok=True)
    return p


def backups_dir() -> Path:
    p = app_home() / "backups"
    p.mkdir(parents=True, exist_ok=True)
    return p


def _parse_state(raw: bytes, label: str) -> dict:
    try:
        st = json.loads(raw.decode("utf-8-sig"))
    except (UnicodeDecodeError, json.JSONDecodeError) as exc:
        raise SaveFileError(f"{label} is not valid JSON ({exc}).")
    if not isinstance(st, dict) or not isinstance(st.get("roster"), list):
        raise SaveFileError(f"{label} doesn't look like an Exvius Offline campaign.json (no unit roster).")
    return st


def load_bytes(name: str, data: bytes, path: str | None = None):
    """-> (state, container). container keeps everything needed to write the same kind of file back."""
    low = name.lower()
    if data[:2] == b"PK" or low.endswith(".zip"):
        try:
            z = zipfile.ZipFile(io.BytesIO(data))
        except zipfile.BadZipFile:
            raise SaveFileError(f"{name} is not a readable zip file.")
        names = z.namelist()
        if any(n.endswith("units_GL.json") or n.endswith("itemInventory_GL.json") for n in names) and "campaign.json" not in names:
            raise SaveFileError("That's an FFBE Equip backup, not a game save. Open your game save first, "
                                "then use Import from FFBE Equip.")
        camp = next((n for n in names if n == "campaign.json"), None) or next((n for n in names if n.endswith("/campaign.json")), None)
        if camp is None:
            raise SaveFileError(f"{name} has no campaign.json inside. Use a zip from the game's Manage saves > Export save.")
        manifest = None
        if "manifest.json" in names:
            try:
                manifest = json.loads(z.read("manifest.json"))
            except (ValueError, KeyError):
                manifest = None
        entries = {n: z.read(n) for n in names if n not in (camp, "manifest.json") and not n.endswith("/")}
        state = _parse_state(z.read(camp), f"campaign.json in {name}")
        return state, {"kind": "zip", "path": path, "name": name, "entries": entries, "manifest": manifest, "camp_name": camp}
    state = _parse_state(data, name)
    return state, {"kind": "json", "path": path, "name": name}


def load_path(path: str):
    p = Path(path)
    if not p.is_file():
        raise SaveFileError(f"File not found: {path}")
    return load_bytes(p.name, p.read_bytes(), str(p))


def serialise(state: dict) -> bytes:
    # the same layout the game's own save writer uses (indent 1, ASCII-escaped)
    return json.dumps(state, indent=1).encode("utf-8")


def build_zip(state: dict, container: dict | None, profile_name: str) -> bytes:
    camp = serialise(state)
    container = container or {}
    manifest = dict(container.get("manifest") or {})
    if not manifest:
        manifest = {"game": "exvius.offline", "format": "exvius-save-1", "source_slot": profile_name,
                    "profile_name": profile_name[:14],
                    "exported_at": time.strftime("%Y-%m-%dT%H:%M:%S+0000", time.gmtime())}
    entries = dict(container.get("entries") or {}) if container.get("kind") == "zip" else {}
    camp_name = container.get("camp_name") or "campaign.json"
    ent = dict(manifest.get("entries") or {})
    ent[camp_name] = {"length": len(camp), "sha256": hashlib.sha256(camp).hexdigest()}
    for n, b in entries.items():
        if n in ent:
            ent[n] = {"length": len(b), "sha256": hashlib.sha256(b).hexdigest()}
    manifest["entries"] = ent
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as z:
        z.writestr("manifest.json", json.dumps(manifest))
        z.writestr(camp_name, camp)
        for n, b in entries.items():
            z.writestr(n, b)
    return buf.getvalue()


def backup_file(path: str, tag: str = "before-save") -> str | None:
    p = Path(path)
    if not p.is_file():
        return None
    # plain-English name, e.g. "Rain - backup Dec 15 2026, 5.11 PM (before saving).zip"
    when = time.strftime("%b %d %Y, %I.%M %p").replace(" 0", " ")
    why = BACKUP_WHY.get(tag, tag.replace("-", " "))
    dst = backups_dir() / f"{p.stem} - backup {when} ({why}){p.suffix}"
    n = 2
    while dst.exists():
        dst = backups_dir() / f"{p.stem} - backup {when} ({why}, {n}){p.suffix}"
        n += 1
    shutil.copy2(p, dst)
    os.utime(dst, None)          # the backup's own time is 'now', not the original file's time, so newest-first and pruning are right
    prune_backups()
    return str(dst)


KEEP_BACKUPS = 12


def prune_backups(keep: int = KEEP_BACKUPS):
    """Keep only the newest 'keep' editor backups (files named '... - backup ...'). The copies of a phone's save that
    the Direct push makes are never deleted here."""
    mine = [f for f in backups_dir().iterdir() if f.is_file() and " - backup " in f.name and f.suffix.lower() in (".zip", ".json")]
    import re as _re

    def _n(f):                      # '..., 3).json' is the 3rd backup made in the same minute
        m = _re.search(r", (\d+)\)", f.name)
        return int(m.group(1)) if m else 1
    mine.sort(key=lambda f: (f.stat().st_mtime_ns // 20_000_000, _n(f), f.name), reverse=True)
    for old in mine[keep:]:
        try:
            old.unlink()
        except OSError:
            pass


BACKUP_WHY = {"before-save": "before saving", "as-opened": "as it was when opened"}


def list_backups(limit=200):
    out = []
    for f in backups_dir().iterdir():
        if f.is_file() and f.suffix.lower() in (".zip", ".json"):
            st = f.stat()
            out.append({"name": f.name, "path": str(f), "bytes": st.st_size, "mtime": st.st_mtime,
                        "when": time.strftime("%b %d %Y, %I:%M %p", time.localtime(st.st_mtime)).replace(" 0", " ")})
    out.sort(key=lambda r: -r["mtime"])
    return out[:limit]


def write_atomic(path: str, data: bytes):
    p = Path(path)
    p.parent.mkdir(parents=True, exist_ok=True)
    tmp = p.with_name(p.name + ".writing")
    with open(tmp, "wb") as fh:
        fh.write(data)
        fh.flush()
        os.fsync(fh.fileno())
    os.replace(tmp, p)
