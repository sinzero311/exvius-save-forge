#!/usr/bin/env python3
"""Build the unified real FFBE database index (exvius_editor/data/ffbe_forge_index.json)
from Save Forge's catalog.json + unit_details.json + decoded FFBE master tables."""
import json
import re
from collections import Counter
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / "exvius_editor" / "data"
OUT = DATA / "ffbe_forge_index.json"

MST_EQUIP = Path("/workspace/ffbe-equip/research/data/mst_decoded")
MST_VF = Path("/workspace/vision-forge/data-cache/tables/static/mst_decoded")

ELEM_NAMES = ["fire", "ice", "lightning", "water", "wind", "earth", "light", "dark"]

CHAIN_CODE_MAP = {
    "1": ("DR", "Divine Ruination"),
    "2": ("AMoE", "Absolute Mirror of Equity"),
    "3": ("PD", "Piledriver"),
    "4": ("QH", "Quick Hit"),
    "5": ("OS", "Onion Slice"),
    "6": ("OSL", "Octaslash"),
    "7": ("CS", "Chainsaw"),
    "8": ("KG", "Kingsglaive"),
    "9": ("AR", "Aureole Ray"),
    "10": ("TOR", "Tornado"),
    "11": ("FLD", "Flood"),
    "12": ("FRZ", "Freeze"),
    "13": ("CW", "Chaos Wave"),
    "14": ("CWA", "Chaos Wave Awakened"),
    "15": ("FB", "Fatal Barrage"),
    "16": ("SoK", "Sword of Kings"),
    "17": ("DIS", "Disorder"),
    "18": ("FP", "Firm Punch"),
    "19": ("FE", "Free Energy"),
    "20": ("GC", "Graviton Cannon"),
    "21": ("MR", "Meteor Rain"),
    "22": ("BS", "Bolting Strike"),
    "23": ("AZ", "Absolute Zero"),
    "24": ("RYU", "Ryujin"),
    "25": ("SR", "Stardust Ray"),
    "26": ("AK", "Avalanche Kick"),
    "27": ("TAG", "Tag Attack"),
    "28": ("EN", "Extreme Nova"),
    "29": ("MB", "Mystic Breath"),
    "30": ("QK", "Quake"),
}

def load_ndjson(path: Path):
    rows = []
    if not path.exists():
        return rows
    with open(path, "r", encoding="utf-8") as f:
        for line in f:
            line = line.strip()
            if line:
                rows.append(json.loads(line))
    return rows

def parse_reward_id(val: str) -> str:
    if not val:
        return ""
    s = str(val)
    if ":" in s:
        parts = s.split(":")
        return parts[1] if len(parts) > 1 else ""
    return s

def parse_elem_vec(vec: str):
    if not vec:
        return []
    out = []
    for i, p in enumerate(vec.split(",")[:8]):
        if p.strip() not in ("", "0"):
            out.append(ELEM_NAMES[i])
    return out

def count_frames(frame_str: str):
    if not frame_str or frame_str == "0":
        return 0
    return len([seg for seg in frame_str.split("-") if seg.strip()])

def era_bucket(rarity: str, has_od: bool, has_ls: bool):
    if rarity in ("1*", "2*", "3*", "4*"):
        return "classic"
    if rarity in ("5*", "6*", "7*"):
        return "golden"
    if rarity == "NV+" or has_od:
        return "current_nvp"
    if rarity == "NVA":
        return "modern_nva"
    return "modern_nva" if has_ls else "early_nv"

def infer_roles(abil_descs: list[str], lb_desc: str, stats: list[int], has_chains: bool):
    text = (" ".join(abil_descs) + " " + lb_desc).lower()
    scores = {
        "phys_atk": 0,
        "mag_atk": 0,
        "tank": 0,
        "healer": 0,
        "support": 0,
        "finisher": 0,
    }
    if any(k in text for k in ("cover", "provoke", "chance of taking", "protect all allies", "mitigate")):
        scores["tank"] += 4
    if any(k in text for k in ("restore hp", "revive", "cure all status", "reraise", "curaja", "full-life")):
        scores["healer"] += 4
    if any(k in text for k in ("reduce atk", "reduce def", "reduce mag", "reduce spr", "imperil", "increase atk", "all allies", "fill lb")):
        scores["support"] += 3
    if any(k in text for k in ("magic damage", "evoke damage", "spr as mag")):
        scores["mag_atk"] += 3
    if any(k in text for k in ("physical damage", "damage to one enemy", "damage to all enemies")):
        scores["phys_atk"] += 2
    if has_chains:
        if len(stats) >= 6 and stats[4] > stats[2] * 1.15:
            scores["mag_atk"] += 3
        else:
            scores["phys_atk"] += 3
    else:
        if len(stats) >= 6 and stats[2] >= stats[4] and scores["phys_atk"] > 0:
            scores["finisher"] += 2
    if len(stats) >= 6:
        if stats[2] >= max(stats[3], stats[4], stats[5]):
            scores["phys_atk"] += 2
        elif stats[4] >= max(stats[2], stats[3], stats[5]):
            scores["mag_atk"] += 2
        elif stats[3] >= max(stats[2], stats[4]):
            scores["tank"] += 2
        elif stats[5] >= max(stats[2], stats[4]):
            scores["healer"] += 1
            scores["support"] += 1
    ranked = [k for k, v in sorted(scores.items(), key=lambda kv: -kv[1]) if v > 0]
    return (ranked or ["phys_atk"])[:3]

def infer_tags(name: str, desc: str, chain_code: str):
    t = (name + " " + desc).lower()
    tags = []
    if chain_code:
        tags.append(chain_code)
    if "imperil" in t or ("reduce" in t and "resistance" in t):
        tags.append("Imperil")
    if any(k in t for k in ("reduce atk", "reduce def", "reduce mag", "reduce spr", "break")):
        tags.append("Break")
    if any(k in t for k in ("cover", "provoke", "protect")):
        tags.append("Tank")
    if any(k in t for k in ("restore hp", "revive", "reraise", "cure")):
        tags.append("Heal")
    if any(k in t for k in ("increase atk", "increase mag", "all allies", "mitigate", "imbue")):
        tags.append("Buff")
    if any(k in t for k in ("killer", "damage against")):
        tags.append("Killer")
    if any(k in t for k in ("dual", "two-handed", "equipment atk", "equipment mag")):
        tags.append("TDH/TDW")
    if "lb damage" in t or "limit burst" in t:
        tags.append("LB+")
    return tags[:4]

catalog = json.load(open(DATA / "catalog.json", "r", encoding="utf-8"))
ud = json.load(open(DATA / "unit_details.json", "r", encoding="utf-8"))

ud_units = ud["units"]
ud_learn = ud["learn"]
ud_abil = ud["abil"]
ud_magic = ud["magic"]
ud_lbs = ud["lbs"]

# 1. Chain families & ability->chain mapping
chain_families = []
for r in load_ndjson(MST_EQUIP / "F_CHAIN_FAMILY_MST.ndjson"):
    fid = str(r.get("wNqUFdyn", ""))
    code, fallback_name = CHAIN_CODE_MAP.get(fid, (f"CF{fid}", r.get("G4L0YIB2", f"Family {fid}")))
    chain_families.append({
        "id": fid,
        "code": code,
        "name": r.get("G4L0YIB2") or fallback_name,
        "hits": int(r.get("2X8ncFu1") or 0),
    })

abil_chain = {}
for r in load_ndjson(MST_EQUIP / "F_CHAIN_FAMILY_DETAIL_MST.ndjson"):
    fid = str(r.get("wNqUFdyn", ""))
    aid = str(r.get("ULAYukCb", ""))
    if aid and fid in CHAIN_CODE_MAP:
        abil_chain[aid] = CHAIN_CODE_MAP[fid][0]

# 2. Ability metadata (hits, element) from F_ABILITY_MST
abil_meta = {}
for r in load_ndjson(MST_VF / "F_ABILITY_MST.ndjson"):
    aid = str(r.get("Ga5V42LZ", ""))
    if aid in ud_abil:
        elems = parse_elem_vec(r.get("Jn6BbR2P", ""))
        hits = count_frames(r.get("a9DvZ70c", ""))
        abil_meta[aid] = {"el": elems[0] if elems else "", "hits": hits}

# 3. LB metadata from F_LIMITBURST_MST
lb_meta = {}
for r in load_ndjson(MST_VF / "F_LIMITBURST_MST.ndjson"):
    lid = str(r.get("PR2HIc71", ""))
    if lid in ud_lbs:
        elems = parse_elem_vec(r.get("Jn6BbR2P", ""))
        hits = count_frames(r.get("a9DvZ70c", ""))
        lb_meta[lid] = {"el": elems[0] if elems else "", "hits": hits}

# 4. Unit -> Leader Skill ID from F_UNIT_MST
unit_ls_map = {}
for r in load_ndjson(MST_VF / "F_UNIT_MST.ndjson"):
    uid = str(r.get("3HriTp6B", ""))
    ls_id = str(r.get("Uv6Rj1b0", "") or "")
    if uid and ls_id and ls_id != "0":
        unit_ls_map[uid] = ls_id

# 5. Leader Skills from F_LEADER_SKILL_MST
leader_skills = []
ls_by_id = {}
for r in load_ndjson(MST_VF / "F_LEADER_SKILL_MST.ndjson"):
    ls_id = str(r.get("Uv6Rj1b0", ""))
    aid = str(r.get("Ga5V42LZ", ""))
    cat_id = str(r.get("SVT5aU9n", ""))
    ab = ud_abil.get(aid)
    name = ab[0] if ab else f"Leader Skill {ls_id}"
    desc = ab[1] if ab else "Boosts party ATK/DEF/MAG/SPR"
    pct_match = re.findall(r"(\d{3,4})%", desc)
    boost_pct = max([int(p) for p in pct_match], default=500)
    rec = {
        "id": ls_id,
        "abilityId": aid,
        "categoryId": cat_id,
        "name": name,
        "desc": desc[:200],
        "boostPct": boost_pct,
    }
    leader_skills.append(rec)
    ls_by_id[ls_id] = rec

# 6. Overdrives from F_OVER_DRIVE_MST
unit_name_by_series = {}
for u in catalog["units"]:
    s = ud_units.get(str(u["id"]), {}).get("s") or str(u.get("ser") or u.get("line") or "")
    if s and u.get("n"):
        unit_name_by_series[str(s)] = u["n"]

overdrives = []
od_by_series = {}
seen_od_aid = set()
for r in load_ndjson(MST_EQUIP / "F_OVER_DRIVE_MST.ndjson"):
    series = str(r.get("woghJa61", ""))
    aid = str(r.get("Ga5V42LZ", ""))
    cat_id = str(r.get("SVT5aU9n", ""))
    ab = ud_abil.get(aid)
    name = ab[0] if ab else f"Overdrive {aid}"
    desc = ab[1] if ab else "Boosts party stats and damage in battle"
    rec = {
        "id": aid,
        "seriesId": series,
        "categoryId": cat_id,
        "name": name,
        "desc": desc[:200],
        "unitName": unit_name_by_series.get(series, ""),
    }
    if series not in od_by_series:
        od_by_series[series] = aid
    if aid not in seen_od_aid:
        seen_od_aid.add(aid)
        overdrives.append(rec)

# 7. Equipment & Materia (TMR & STMR lookup + catalog)
tmr_ids = set()
stmr_ids = set()
for u in catalog["units"]:
    tid = parse_reward_id(u.get("tmr", ""))
    sid = parse_reward_id(u.get("stmr", ""))
    if tid:
        tmr_ids.add(tid)
    if sid:
        stmr_ids.add(sid)

equipment = []
for eq in catalog["equipment"]:
    eid = str(eq["id"])
    rtype = "stmr" if eid in stmr_ids else ("tmr" if eid in tmr_ids else "gear")
    if rtype in ("tmr", "stmr") or int(eq.get("r", 1)) >= 8:
        equipment.append({
            "id": eid,
            "name": eq["n"],
            "rarity": int(eq.get("r", 5)),
            "slot": eq.get("t", "weapon"),
            "rewardType": rtype,
            "stats": eq.get("st", [0, 0, 0, 0, 0, 0]),
            "desc": "",
        })

for mat in catalog["materia"]:
    mid = str(mat["id"])
    rtype = "stmr" if mid in stmr_ids else ("tmr" if mid in tmr_ids else "gear")
    if rtype in ("tmr", "stmr") or int(mat.get("r", 1)) >= 8:
        ab = ud_abil.get(mid)
        equipment.append({
            "id": mid,
            "name": mat["n"],
            "rarity": int(mat.get("r", 5)),
            "slot": "materia",
            "rewardType": rtype,
            "stats": [0, 0, 0, 0, 0, 0],
            "desc": (ab[1] if ab else "")[:160],
        })

# 8. Vision Cards
vision_cards = [
    {"id": str(vc["id"]), "name": vc["n"], "rarity": int(vc.get("r", 1)), "maxLv": int(vc.get("ml", 10))}
    for vc in catalog["vision_cards"]
]

# 9. Classify units accurately across 1*-7*, NV, NVA, NV+!
line_forms = {}
for u in catalog["units"]:
    line = str(u.get("line") or u["id"])
    line_forms.setdefault(line, []).append(u)

best_by_line = {}
bs_lines = set()
line_has_lower = set()
for line, forms in line_forms.items():
    for u in forms:
        if u.get("f") == "nva":
            bs_lines.add(line)
        if u.get("f") in ("base", "7") and int(u.get("nvx", 0)) == 0:
            line_has_lower.add(line)
    # Pick highest non-BS playable form (f != 'nva', unless only 'nva' exists)
    candidates = [u for u in forms if u.get("f") != "nva"] or forms
    best = max(candidates, key=lambda x: (int(x.get("p", 0)), int(x.get("ml", 0)), int(x.get("nvx", 0)), int(x.get("r", 1))))
    best_by_line[line] = best

referenced_abil_ids = set()
referenced_magic_ids = set()
referenced_lb_ids = set()

units_out = []
for line, u in best_by_line.items():
    uid = str(u["id"])
    du = ud_units.get(uid, {})
    series = str(du.get("s") or u.get("ser") or line)
    r_num = int(u.get("r", 1))
    nvx = int(u.get("nvx", 0))
    is_nvp = bool(u.get("p")) or int(u.get("ml", 0)) >= 130
    is_nv = u.get("f") == "nv" or nvx >= 3

    if is_nvp:
        r_lbl = "NV+"
    elif is_nv:
        r_lbl = "NVA" if line in line_has_lower else "NV"
    else:
        r_lbl = f"{max(1, min(7, r_num))}*"

    learn_rows = ud_learn.get(series, [])
    active_ids, passive_ids, magic_ids = [], [], []
    seen_a, seen_m = set(), set()
    unit_chains, unit_elems, abil_descs = [], [], []

    for row in learn_rows:
        kind, sid = row[0], str(row[1])
        if kind == "a":
            if sid in seen_a or sid not in ud_abil:
                continue
            seen_a.add(sid)
            ab = ud_abil[sid]
            is_passive = bool(ab[3]) if len(ab) > 3 else (int(ab[2]) == 0)
            (passive_ids if is_passive else active_ids).append(sid)
            abil_descs.append(ab[1] or "")
            cf = abil_chain.get(sid)
            if cf and cf not in unit_chains:
                unit_chains.append(cf)
            el = abil_meta.get(sid, {}).get("el")
            if el and el not in unit_elems:
                unit_elems.append(el)
        elif kind == "m":
            if sid in seen_m or sid not in ud_magic:
                continue
            seen_m.add(sid)
            magic_ids.append(sid)

    active_ids = active_ids[-14:]
    passive_ids = passive_ids[-10:]
    magic_ids = magic_ids[-8:]
    referenced_abil_ids.update(active_ids)
    referenced_abil_ids.update(passive_ids)
    referenced_magic_ids.update(magic_ids)

    lb_id = str(du.get("lb") or uid)
    if lb_id not in ud_lbs:
        lb_id = ""
    else:
        referenced_lb_ids.add(lb_id)
        lb_el = lb_meta.get(lb_id, {}).get("el")
        if lb_el and lb_el not in unit_elems:
            unit_elems.append(lb_el)

    stats = du.get("m") or du.get("b") or [12000, 500, 400, 300, 400, 300]
    lb_desc = ud_lbs[lb_id][1] if lb_id else ""
    roles = infer_roles(abil_descs, lb_desc, stats, bool(unit_chains))
    ls_id = unit_ls_map.get(uid, "")
    od_id = od_by_series.get(series, "")
    era = era_bucket(r_lbl, bool(od_id), bool(ls_id))

    units_out.append({
        "id": uid,
        "name": u["n"],
        "rarity": r_lbl,
        "era": era,
        "roles": roles,
        "elements": unit_elems[:4],
        "chains": unit_chains[:4],
        "hasBs": line in bs_lines,
        "stats": stats,
        "lbId": lb_id,
        "tmrId": parse_reward_id(u.get("tmr", "")),
        "stmrId": parse_reward_id(u.get("stmr", "")),
        "lsId": ls_id,
        "odId": od_id,
        "actives": active_ids,
        "passives": passive_ids,
        "magic": magic_ids,
    })

RARITY_ORDER = {"NV+": 0, "NV": 1, "NVA": 2, "7*": 3, "6*": 4, "5*": 5, "4*": 6, "3*": 7, "2*": 8, "1*": 9}
units_out.sort(key=lambda x: (RARITY_ORDER.get(x["rarity"], 99), x["name"]))

skills_out = []
for sid in sorted(referenced_abil_ids):
    ab = ud_abil[sid]
    is_passive = bool(ab[3]) if len(ab) > 3 else (int(ab[2]) == 0)
    cf = abil_chain.get(sid, "")
    meta = abil_meta.get(sid, {})
    skills_out.append({
        "id": sid,
        "kind": "passive" if is_passive else "active",
        "name": ab[0],
        "desc": (ab[1] or "")[:180],
        "mp": int(ab[2]) if len(ab) > 2 else 0,
        "chain": cf,
        "hits": meta.get("hits", 0),
        "el": meta.get("el", ""),
        "tags": infer_tags(ab[0], ab[1] or "", cf),
    })

magic_out = []
for mid, m in sorted(ud_magic.items()):
    desc = m[1] or ""
    dl = desc.lower()
    el = next((e for e in ELEM_NAMES if e in dl), "")
    school = "White" if any(k in dl for k in ("restore", "revive", "cure", "protect", "shell", "reraise")) else ("Green" if any(k in dl for k in ("resistance", "bar")) else "Black")
    magic_out.append({"id": mid, "name": m[0], "desc": desc[:180], "mp": int(m[2]) if len(m) > 2 else 0, "school": school, "el": el})

lbs_out = []
for lid in sorted(referenced_lb_ids):
    lb = ud_lbs[lid]
    meta = lb_meta.get(lid, {})
    lbs_out.append({"id": lid, "name": lb[0], "desc": (lb[1] or "")[:180], "hits": meta.get("hits", 1), "el": meta.get("el", ""), "chain": abil_chain.get(lid, "")})

bundle = {
    "manifest": {
        "dbVersion": "3.0.0",
        "gameData": "FFBE Global r54",
        "unitCount": len(units_out),
        "skillCount": len(skills_out),
        "magicCount": len(magic_out),
        "lbCount": len(lbs_out),
        "equipCount": len(equipment),
        "leaderSkillCount": len(leader_skills),
        "overdriveCount": len(overdrives),
        "visionCardCount": len(vision_cards),
    },
    "chainFamilies": chain_families,
    "units": units_out,
    "skills": skills_out,
    "magic": magic_out,
    "lbs": lbs_out,
    "equipment": equipment,
    "leaderSkills": leader_skills,
    "overdrives": overdrives,
    "visionCards": vision_cards,
}

OUT.write_text(json.dumps(bundle, separators=(",", ":")), encoding="utf-8")
print("Built ffbe_forge_index.json:", f"{OUT.stat().st_size/1e6:.2f} MB")
print("Manifest:", json.dumps(bundle["manifest"], indent=2))
print("Rarity breakdown:", dict(Counter(u["rarity"] for u in units_out)))
print("Units with TMR:", sum(1 for u in units_out if u["tmrId"]), "STMR:", sum(1 for u in units_out if u["stmrId"]), "LS:", sum(1 for u in units_out if u["lsId"]), "OD:", sum(1 for u in units_out if u["odId"]), "BS:", sum(1 for u in units_out if u["hasBs"]))
