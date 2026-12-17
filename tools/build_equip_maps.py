#!/usr/bin/env python3
"""Developer tool: build the GENERIC FFBE Equip -> Exvius Offline mapping tables shipped with the editor
(every Global unit in ffbeEquip's units.json; no player's data involved)."""
import json, sys
from pathlib import Path
ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from exvius_editor import equip_convert as ec
data = sys.argv[1] if len(sys.argv) > 1 else "research/data"
db = sys.argv[2] if len(sys.argv) > 2 else "ffbeEquip/static/GL/units.json"
m = ec.build_maps(data, db, ())
m["source"] = {"data_revision": 54, "equip_units_db": "ffbeEquip static/GL/units.json"}
out = ROOT / "exvius_editor" / "data" / "equip_maps_GL_r54.json"
json.dump(m, open(out, "w", encoding="utf-8"), ensure_ascii=False, separators=(",", ":"))
print("unit_forms", len(m["unit_forms"]), "items", len(m["item_categories"]), "espers", len(m["espers"]), out.stat().st_size)
