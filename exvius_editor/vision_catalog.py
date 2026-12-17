"""Optional extra unit packs for Exvius Save Forge.

Copy each pack's saveforge/ folder to exvius_editor/data/vision/<any name>/ (it holds vision_catalog.json and icons/).
A bare vision_catalog.json dropped as data/vision/<name>.json also works (no icons then).
Catalog() and the /api/catalog + /api/details responses then include those units and their awakening items, and /art/
serves their icons, so saves holding those extra units pass validate.py instead of failing with "unknown unit id".

Rules: units and items only in their own reserved ID ranges (see below); never replaces
a game unit or item; never touches save data."""
from __future__ import annotations
import json
import os
import sys
from pathlib import Path

# reserved ranges: 9-digit IDs starting 777 (units) and 776 (items, materia, Vision Cards)
UNIT_MIN, UNIT_MAX = int("777" + "0" * 6), int("777" + "9" * 6)
ITEM_MIN, ITEM_MAX = int("776" + "0" * 6), int("776" + "9" * 6)

def _in(x, lo, hi) -> bool:
    return str(x).isdigit() and lo <= int(x) <= hi

def _ok_id(x) -> bool:
    return _in(x, UNIT_MIN, UNIT_MAX)

def _log(msg: str):
    try:
        print("[vision packs] " + msg, file=sys.stderr)
    except Exception:
        pass


def _valid_pack(j) -> str:
    """Returns "" when the pack looks usable, otherwise a short reason."""
    if not isinstance(j, dict):
        return "the file is not a JSON object"
    if not str(j.get("schema", "")).startswith("saveforge-vision-catalog/"):
        return "not a Vision pack file"
    for key in ("units", "items", "materia", "vision_cards"):
        if key in j and not isinstance(j[key], list):
            return '"%s" is not a list' % key
    return ""


def load(data_dir: Path) -> list[dict]:
    # Packs are never bundled. They are read from a folder the user supplies:
    #   - the folder named by the environment variable EXVIUS_VISION_DIR, or
    #   - the "vision" folder inside the editor's own settings folder (Windows: %LOCALAPPDATA%\ExviusSaveForge\vision).
    # The web and Android editions have no such folder, so they never show Vision content.
    # A pack with the wrong shape is skipped with a log line; it never stops the editor from starting.
    dirs = [Path(data_dir) / "vision"]
    env = os.environ.get("EXVIUS_VISION_DIR", "").strip().strip('"')
    if env:
        dirs.append(Path(env))
    try:
        from .save_io import app_home
        dirs.append(app_home() / "vision")
    except Exception:
        pass
    out = []
    seen = set()
    for d in dirs:
      if d.is_dir():
        for f in sorted(list(d.glob("*.json")) + list(d.glob("*/vision_catalog.json")) + list(d.glob("*/*/vision_catalog.json"))):
            if str(f.resolve()) in seen:
                continue
            seen.add(str(f.resolve()))
            try:
                j = json.load(open(f, encoding="utf-8"))
            except (OSError, ValueError):
                _log("skipped " + f.name + ": the file could not be read as JSON")
                continue
            why = _valid_pack(j)
            if why == "not a Vision pack file":
                continue
            if why:
                _log("skipped " + f.name + ": " + why)
                continue
            j["_base"] = str(f.parent)
            out.append(j)
    return out


def merge_catalog(raw: dict, packs: list[dict]) -> dict:
    """Returns raw with Vision units and awakening items appended (raw itself is not modified)."""
    if not packs:
        return raw
    have = {u["id"] for u in raw["units"]}
    units = list(raw["units"])
    have_i = {x["id"] for x in raw.get("items", [])}
    items = list(raw.get("items", []))
    extra = {k: list(raw.get(k, [])) for k in ("materia", "vision_cards")}
    have_x = {k: {x["id"] for x in v} for k, v in extra.items()}
    def _entries(p, key):
        v = p.get(key, []) if isinstance(p, dict) else []
        return v if isinstance(v, list) else []

    def _entry_ok(e, kind):
        if not isinstance(e, dict) or not isinstance(e.get("id"), str):
            return False
        if kind == "units":
            # fields the editor reads for every unit
            return _ok_id(e["id"]) and isinstance(e.get("n"), str) and isinstance(e.get("r"), int) and isinstance(e.get("f", "base"), str)
        return _in(e["id"], ITEM_MIN, ITEM_MAX) and isinstance(e.get("n"), str)

    for p in packs:
        if not isinstance(p, dict):
            _log("skipped a pack: it is not an object")
            continue
        for u in _entries(p, "units"):
            if not _entry_ok(u, "units"):
                _log("skipped a unit entry: it is not an object with an id, a name and a rarity")
                continue
            if u["id"] not in have:
                units.append(u); have.add(u["id"])
        for it in _entries(p, "items"):
            if not _entry_ok(it, "items"):
                _log("skipped an item entry: it is not an object with an id and a name")
                continue
            if it["id"] not in have_i:
                items.append(it); have_i.add(it["id"])
        for k in extra:   # own materia (EX+3 reward) and own Vision Cards, same reserved item range rule
            for it in _entries(p, k):
                if not _entry_ok(it, k):
                    _log("skipped a " + k + " entry: it is not an object with an id and a name")
                    continue
                if it["id"] not in have_x[k]:
                    extra[k].append(it); have_x[k].add(it["id"])
    return {**raw, "units": units, "items": items, **{k: v for k, v in extra.items() if k in raw or v}}

def merge_details(raw: dict, packs: list[dict]) -> dict:
    if not packs:
        return raw
    out = {k: (dict(v) if isinstance(v, dict) else v) for k, v in raw.items()}
    for p in packs:
        if not isinstance(p, dict):
            continue
        ud = p.get("unit_details") or {"units": p.get("details", {})}
        if not isinstance(ud, dict):
            continue
        for uid, v in (ud.get("units") or {}).items():
            if _ok_id(uid) and uid not in out["units"]:
                out["units"][uid] = v
        for key in ("learn", "lbs"):
            for k, v in (ud.get(key) or {}).items():
                if _ok_id(k) and k not in out[key]:
                    out[key][k] = v
        for key in ("abil", "magic"):   # renamed copies use 771/772 ids; real skills already exist and are not replaced
            for k, v in (ud.get(key) or {}).items():
                if k not in out[key]:
                    out[key][k] = v
    return out

def icons(packs: list[dict]) -> tuple[dict, dict]:
    """-> ({(kind, id): Path}, {item id: real item id whose icon it shares}).
    Unit icons are the pack's own unit_icon files; a Vision prism shares the icon of the real prism it copies
    (every real prism uses the same icon id, F_ITEM_MST 0HUPxDf1 = 600000090); own materia and Vision Cards share the icon of the real one they copy."""
    files, standins = {}, {}
    for p in packs:
        if not isinstance(p, dict):
            continue
        base = Path(p.get("_base", "."))
        ic = p.get("icons") or {}
        for kind, m in (ic.items() if isinstance(ic, dict) else []):
            if not isinstance(m, dict):
                continue
            for iid, rel in m.items():
                if not isinstance(rel, str):
                    continue
                f = (base / rel).resolve()
                if _ok_id(iid) and f.is_file() and base.resolve() in f.parents:
                    files[(kind, iid)] = f
        st = p.get("item_standins") or {}
        for iid, real in (st.items() if isinstance(st, dict) else []):
            if _in(iid, ITEM_MIN, ITEM_MAX) and str(real).isdigit():
                standins[iid] = str(real)
    return files, standins
