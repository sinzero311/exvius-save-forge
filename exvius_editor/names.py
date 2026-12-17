"""Name list from the game's own tables.

Exvius Offline keeps every item, unit and card name in text tables (the *_NAME.ndjson files in its text_decoded folder).
The editor already ships the names for the game data it was built against; this lets you refresh them from YOUR copy of
the game (over USB from a debuggable build, or from a data folder on this PC), so newer things show their real names.
The result is cached next to the editor's settings and applied every time the editor starts.
"""
from __future__ import annotations

import json
from pathlib import Path

from . import save_io

# kind -> (table file, key prefix)
TABLES = {
    "units": ("F_TEXT_UNITS_NAME.ndjson", "MST_UNIT_NAME_"),
    "equipment": ("F_TEXT_ITEM_EQUIP_NAME.ndjson", "MST_EQUIP_ITEM_NAME_"),
    "materia": ("F_TEXT_MATERIA_NAME.ndjson", "MST_MATERIA_NAME_"),
    "items": ("F_TEXT_ITEM_NAME.ndjson", "MST_ITEM_NAME_"),
    "important": ("F_TEXT_IMPORTANT_ITEM_NAME.ndjson", "MST_IMPORTANT_ITEM_NAME_"),
    "vision_cards": ("F_TEXT_VISION_CARD_NAME.ndjson", "MST_VISION_CARD_NAME_"),
    "espers": ("F_TEXT_BEAST_NAME.ndjson", "MST_BEAST_NAME_"),
}
KIND_LABEL = {"units": "units", "equipment": "equipment", "materia": "materia", "items": "items", "important": "tickets and key items",
              "vision_cards": "vision cards", "espers": "espers"}


def parse_table(text: str, prefix: str) -> dict:
    out = {}
    for line in text.splitlines():
        line = line.strip()
        if not line:
            continue
        try:
            r = json.loads(line)
        except ValueError:
            continue
        k = str(r.get("key", ""))
        if k.startswith(prefix):
            v = r.get("v") or [""]
            name = (v[0] if isinstance(v, list) else str(v)).strip()
            if name:
                out[k[len(prefix):]] = name
    return out


def collect(read) -> dict:
    """read(file_name) -> text or None. Returns {kind: {id: name}}; raises if nothing at all was readable."""
    out, got = {}, 0
    for kind, (fname, prefix) in TABLES.items():
        txt = read(fname)
        out[kind] = parse_table(txt, prefix) if txt else {}
        got += len(out[kind])
    if not got:
        raise RuntimeError("No name tables were found there. Look for a folder that holds F_TEXT_UNITS_NAME.ndjson and its neighbours.")
    return out


def from_folder(folder: str) -> dict:
    base = Path(folder)
    for cand in (base, base / "text_decoded", base / "data" / "text_decoded", base / "data" / "static" / "text_decoded"):
        if (cand / TABLES["units"][0]).is_file():
            return collect(lambda f: (cand / f).read_text(encoding="utf-8", errors="replace") if (cand / f).is_file() else None)
    raise RuntimeError("That folder doesn't hold the game's name tables (F_TEXT_UNITS_NAME.ndjson). Pick the folder that contains text_decoded.")


def from_phone(serial: str, pkg: str) -> dict:
    from . import adb

    def read(f):
        try:
            return adb.read_game_file(serial, pkg, adb.TEXT_DIR + "/" + f).decode("utf-8", "replace")
        except RuntimeError:
            return None
    return collect(read)


def cache_path() -> Path:
    return save_io.app_home() / "names.json"


def load_cache():
    try:
        d = json.load(open(cache_path(), encoding="utf-8"))
        return d if isinstance(d, dict) and isinstance(d.get("names"), dict) else None
    except (OSError, ValueError):
        return None


def save_cache(names: dict, source: str):
    d = {"saved": __import__("time").strftime("%Y-%m-%d %H:%M:%S"), "source": source, "names": names}
    save_io.write_atomic(str(cache_path()), json.dumps(d, ensure_ascii=False).encode("utf-8"))
    return d


def apply(cat, names: dict) -> dict:
    """Put the game's names into the catalog. Returns counts: renamed / filled in (were blank) / unknown to this editor."""
    rep = {"renamed": 0, "filled": 0, "unknown": 0, "total": 0, "examples": [], "by_kind": {}}
    for kind, tab in names.items():
        bag = getattr(cat, kind, None)
        if bag is None:
            continue
        k = {"renamed": 0, "filled": 0, "unknown": 0, "total": len(tab)}
        for iid, name in tab.items():
            x = bag.get(iid)
            if x is None:
                k["unknown"] += 1
            elif not x.get("n"):
                x["n"] = name; k["filled"] += 1
                if len(rep["examples"]) < 6:
                    rep["examples"].append(f"{iid}: {name}")
            elif x["n"] != name:
                if len(rep["examples"]) < 6:
                    rep["examples"].append(f"{x['n']} → {name}")
                x["n"] = name; k["renamed"] += 1
        rep["by_kind"][kind] = k
        for f in ("renamed", "filled", "unknown", "total"):
            rep[f] += k[f]
    return rep
