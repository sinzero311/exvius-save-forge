"""Game art: fetched on demand from public fan art repositories and cached on this computer.

Nothing is bundled. The manifest (data/art_manifest.json) lists, per unit/item, which public repository
has its icon; the first time an icon is shown it is downloaded and kept in the cache folder.
"""
from __future__ import annotations

import json
import threading
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from .save_io import app_home
from . import vision_catalog

DATA = Path(__file__).resolve().parent / "data"
KINDS = ("units", "equipment", "materia", "items", "important", "vision_cards", "espers")


class Art:
    def __init__(self):
        self.m = json.load(open(DATA / "art_manifest.json", encoding="utf-8"))
        self.sources = self.m["sources"]
        self.cache = app_home() / "art-cache"
        self.failed: set = set()
        self.sem = threading.Semaphore(8)
        self.job = {"running": False, "done": 0, "total": 0, "failed": 0}
        self.offline = False
        # Optional extra unit packs: unit icons shipped in data/vision/<pack>/icons, prisms share the real prism's icon
        self.vision_files, self.vision_standins = vision_catalog.icons(vision_catalog.load(DATA))

    def has(self, kind, iid):
        if (kind, str(iid)) in self.vision_files or (kind in ("items", "materia", "vision_cards") and str(iid) in self.vision_standins):
            return True
        return kind in KINDS and (str(iid) in self.m.get(kind, {}) or (kind == "units" and str(iid) in self.standins))

    @property
    def standins(self):
        return self.m.get("unit_standins") or {}

    def path_for(self, kind, iid):
        cands = self.m.get(kind, {}).get(str(iid)) or []
        ext = next((Path(c).suffix for c in cands if c), ".png") or ".png"
        return self.cache / kind / f"{iid}{ext}"

    def get(self, kind, iid):
        """-> (bytes, mime) or None."""
        if kind not in KINDS:
            return None
        iid = str(iid)
        vf = self.vision_files.get((kind, iid))
        if vf is not None and vf.is_file():
            return vf.read_bytes(), _mime(vf.suffix)
        if kind in ("items", "materia", "vision_cards") and iid in self.vision_standins:
            return self.get(kind, self.vision_standins[iid])
        cands = self.m.get(kind, {}).get(iid)
        if not cands:
            alt = self.standins.get(iid) if kind == "units" else None
            return self.get("units", alt) if alt and alt != iid else None
        p = self.path_for(kind, iid)
        if p.is_file() and p.stat().st_size > 0:
            return p.read_bytes(), _mime(p.suffix)
        if (kind, iid) in self.failed:
            return None
        with self.sem:
            for src, rel in zip(self.sources, cands):
                if not rel:
                    continue
                url = src["base"] + "/".join(urllib.request.quote(x) for x in rel.split("/"))
                try:
                    req = urllib.request.Request(url, headers={"User-Agent": "ExviusSaveForge/1.0"})
                    with urllib.request.urlopen(req, timeout=15) as r:
                        data = r.read()
                    if len(data) < 32:
                        continue
                    p.parent.mkdir(parents=True, exist_ok=True)
                    tmp = p.with_suffix(p.suffix + ".part")
                    tmp.write_bytes(data)
                    tmp.replace(p)
                    return data, _mime(p.suffix)
                except Exception:  # noqa: BLE001 - try the next source
                    continue
        self.failed.add((kind, iid))
        return None

    def cached_count(self):
        n = 0
        for k in KINDS:
            d = self.cache / k
            if d.is_dir():
                n += sum(1 for _ in d.iterdir())
        return n

    def coverage(self):
        return {k: len(self.m.get(k, {})) for k in KINDS}

    def prefetch(self, wanted):
        """Download every icon in 'wanted' [(kind, id)] in the background (for offline use)."""
        if self.job["running"]:
            return self.job
        todo = [(k, i) for k, i in wanted if self.has(k, i) and not self.path_for(k, i).is_file()]
        self.job = {"running": True, "done": 0, "total": len(todo), "failed": 0}

        def one(ki):
            ok = self.get(*ki) is not None
            self.job["done"] += 1
            if not ok:
                self.job["failed"] += 1

        def run():
            with ThreadPoolExecutor(8) as ex:
                list(ex.map(one, todo))
            self.job["running"] = False

        threading.Thread(target=run, daemon=True).start()
        return self.job


def _mime(ext):
    return {".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".gif": "image/gif"}.get(ext.lower(), "application/octet-stream")
