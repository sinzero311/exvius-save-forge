#!/usr/bin/env python3
"""FFBE Equip -> Exvius Offline conversion (pure functions), vendored from convert_equip_to_campaign.py.

This is the same tested mapping logic; the save editor calls plan_units/plan_items/plan_espers and
apply_plan on the open save. Engine-specific steps (fresh save, validation) live elsewhere.

Exvius Offline = Elvlin's fan offline build (github.com/Elvlin/exvius-offline, v0.2.11 / data r54).
FFBE Equip     = github.com/lyrgard/ffbeEquip (units_GL.json, itemInventory_GL.json, espers_GL.json).

Layout (kept modular so the mapping can be ported into a save editor):
  1. build_maps(...)      MST + Equip metadata -> plain-JSON mapping tables (output/mapping/*.json).
                          This is the only step that needs the decoded game tables.
  2. plan_units / plan_items / plan_espers
                          PURE functions: Equip JSON + mapping tables -> a conversion plan.
  3. apply_plan(state, plan, maps)
                          PURE dict edits on a campaign dict (fresh or an existing save).
  4. validate(...)        Loads the result with Elvlin's own player_state.py (PlayerState.load +
                          state_coherence_issues + the reply projection) when the source is available.

Equip field meanings (verified in ffbeEquip static/units.js, treatImportFile/addToOwnedUnits/awaken):
  key           base unit id (min-rarity form id; for NV-only units the NV id ending 07)
  number        copies that are NOT 7* and NOT NV (any rarity below 7, Equip cannot tell 5* from 6*)
  sevenStar     7* copies;  nv  NV copies (for 5*->NV units = the NV form; NV-A ids ...17 are folded in)
  farmable      copies whose TMR trust is NOT finished yet (owned TMRs are in itemInventory instead)
  farmableStmr  7*/NV copies whose STMR trust is NOT finished yet
  tmrMoogles    TMR Moogles (unit 904000103) held for this unit's TMR, values are trust %
  exRank        EX awakening rank (0-3); in Exvius Offline that is nv_ex_level on an NV unit
"""
from __future__ import annotations

import argparse
import copy
import hashlib
import json
import os
import sys
import time
import zipfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
DEFAULTS = {}

STAT_TOKENS = ("em5hx4FX", "L0MX7edB", "o7Ynu1XP", "6tyb58Kc", "Y9H6TWnv", "sa8Ewx3H")  # hp mp atk def mag spr
STARTER_ROSTER = ("100000102", "100000202")
TMR_MOOGLE_UNIT = "904000103"


# ------------------------------------------------------------------------------------------------
# 1. mapping tables (needs the decoded master tables)
# ------------------------------------------------------------------------------------------------
def _rows(path):
    with open(path, encoding="utf-8") as fh:
        return [json.loads(line) for line in fh if line.strip()]


def _names(data_dir, fname, prefix):
    p = Path(data_dir) / "text_decoded" / fname
    out = {}
    if p.exists():
        for r in _rows(p):
            k = str(r.get("key", ""))
            if k.startswith(prefix):
                v = r.get("v") or [""]
                out[k[len(prefix):]] = v[0] if isinstance(v, list) else str(v)
    return out


def build_maps(data_dir, equip_units_db=None, equip_unit_keys=()):
    mst = Path(data_dir) / "mst_decoded"
    U = {r["3HriTp6B"]: r for r in _rows(mst / "F_UNIT_MST.ndjson")}
    pattern = {}
    for r in _rows(mst / "F_UNIT_EXP_PATTERN_MST.ndjson"):
        pattern.setdefault(r["0W7g6YXS"], {})[int(r["7wV3QZ80"])] = int(r["93fnYUJG"])
    lb_rows = {r["PR2HIc71"]: r for r in _rows(mst / "F_LIMITBURST_MST.ndjson")}
    lb_lv = {}
    for r in _rows(mst / "F_LIMITBURST_LV_MST.ndjson"):
        lb_lv[r["PR2HIc71"]] = max(lb_lv.get(r["PR2HIc71"], 0), int(r["7wV3QZ80"]))
    nvx = {}
    for r in _rows(mst / "F_NV_EX_CLASS_UP_MST.ndjson"):
        nvx[r["JPW8Vs40"]] = max(nvx.get(r["JPW8Vs40"], 0), int(r["f8vk4JrD"]))
    unit_names = _names(data_dir, "F_TEXT_UNITS_NAME.ndjson", "MST_UNIT_NAME_")
    edb = {}
    if equip_units_db and Path(equip_units_db).exists():
        edb = json.load(open(equip_units_db, encoding="utf-8"))

    def series(uid):
        return str((U.get(uid) or {}).get("JPW8Vs40") or "0")

    def form_info(uid):
        r = U[uid]
        mx = int(r.get("aU3o2D4t") or 0)
        pat = pattern.get(r.get("0W7g6YXS"), {})
        total = sum(v for lv, v in pat.items() if 1 < lv <= mx) if mx > 1 and mx in pat else (0 if mx == 1 else None)
        lb = lb_rows.get(str(r.get("PR2HIc71") or ""))
        lb_max = 0
        if lb is not None:
            lb_max = max(1, min(lb_lv.get(lb["PR2HIc71"], 1), int(r.get("ENwn42DV") or 1)))
        pots = []
        for tok in STAT_TOKENS:
            parts = (str(r.get(tok) or "0,0,0,0").split(",") + ["0"] * 4)[:4]
            pots.append(int(parts[2] or 0))
        return {"id": uid, "name": unit_names.get(uid, ""), "rarity": int(r.get("9fW0TePj") or 0),
                "max_level": mx, "total_exp_at_max": total, "has_lb": lb is not None, "lb_max": lb_max,
                "materia_slots": int(r.get("19ykfMgL") or 0), "pot_caps": pots,
                "tmr": str(r.get("9mu4boy7") or ""), "stmr": str(r.get("C74EmZ1I") or ""),
                "nv_series": series(uid), "nv_ex_max": nvx.get(series(uid), 0) if series(uid) != "0" else 0}

    unit_forms = {}
    for key in sorted(set(equip_unit_keys) | set(edb)):
        entry = {"key": key, "equip_name": (edb.get(key) or {}).get("name", ""), "non7": None, "seven": None,
                 "nv": None, "nv_source": None, "notes": []}
        if key not in U:
            entry["notes"].append("key not in F_UNIT_MST")
            unit_forms[key] = entry
            continue
        P = key[:-1]
        if series(key) != "0":                       # an NV-only unit (Equip min_rarity NV)
            entry["nv"] = series(key) if series(key) in U else key
            entry["nv_source"] = "key is an NV series"
        else:
            forms = {r: P + str(r) for r in range(1, 8) if P + str(r) in U and series(P + str(r)) == "0"}
            if 7 in forms:
                entry["seven"] = forms[7]
            lower = [r for r in forms if r < 7]
            if lower:
                entry["non7"] = forms[max(lower)]
            elif 7 in forms:
                entry["non7"] = forms[7]
            bs = str((edb.get(key) or {}).get("braveShift") or "")
            if bs and series(bs) != "0" and series(bs) in U:
                entry["nv"], entry["nv_source"] = series(bs), "Equip braveShift -> F_UNIT_MST NV series"
            else:
                guess = P[:-1] + str(int(P[-1]) + 1) + "7" if P[-1].isdigit() and P[-1] != "9" else ""
                if guess in U and series(guess) == guess:
                    same = unit_names.get(guess) and unit_names.get(guess) == unit_names.get(key)
                    entry["nv"] = guess
                    entry["nv_source"] = ("id pattern, F_UNIT_MST name matches" if same
                                          else "GUESSED from id pattern (name differs, unverified)")
        for slot in ("non7", "seven", "nv"):
            if entry[slot]:
                entry[slot + "_info"] = form_info(entry[slot])
        unit_forms[key] = entry
    moogle = form_info(TMR_MOOGLE_UNIT) if TMR_MOOGLE_UNIT in U else None

    # items
    cats = {}
    for fname, tok, cat in (("F_EQUIP_ITEM_MST.ndjson", "J1YX9kmM", "equipment"),
                            ("F_MATERIA_MST.ndjson", "H5jBL0Vf", "materia"),
                            ("F_ITEM_MST.ndjson", "tL6G9egd", "item"),
                            ("F_VISION_CARD_MST.ndjson", "5giCMUd2", "vision_card")):
        for r in _rows(mst / fname):
            cats.setdefault(r[tok], {"category": cat, "stack_max": int(r.get("9J6uRe8f") or 999) if cat != "vision_card" else None,
                                     "max_level": int(r.get("aU3o2D4t") or 1) if cat == "vision_card" else None})
    names = {}
    for f, p in (("F_TEXT_ITEM_EQUIP_NAME.ndjson", "MST_EQUIP_ITEM_NAME_"), ("F_TEXT_MATERIA_NAME.ndjson", "MST_MATERIA_NAME_"),
                 ("F_TEXT_ITEM_NAME.ndjson", "MST_ITEM_NAME_"), ("F_TEXT_VISION_CARD_NAME.ndjson", "MST_VISION_CARD_NAME_")):
        names.update(_names(data_dir, f, p))

    # espers
    beast_names = _names(data_dir, "F_TEXT_BEAST_NAME.ndjson", "MST_BEAST_NAME_")
    status = {}
    for r in _rows(mst / "F_BEAST_STATUS_MST.ndjson"):
        status[(r["Iwfx42Wo"], r["9fW0TePj"])] = r
    cp_rows = {r["5hqFc4ey"]: [int(x) if x.strip().lstrip("-").isdigit() else 0 for x in str(r["hbm8t3uK"]).split(",")]
               for r in _rows(mst / "F_BEAST_CP_MST.ndjson")}
    espers = {}
    for eid, name in beast_names.items():
        rar = {}
        for (sid, srar), r in status.items():
            if sid == eid:
                rar[srar] = {"max_level": int(r["aU3o2D4t"]), "cp_add": cp_rows.get(r["5hqFc4ey"], [])}
        if rar:
            espers[name.lower()] = {"esper_id": eid, "name": name, "rarities": rar, "pieces": {}}
    by_id = {v["esper_id"]: v for v in espers.values()}
    for r in _rows(mst / "F_BEAST_BOARD_PIECE_MST.ndjson"):
        e = by_id.get(r["Iwfx42Wo"])
        if e is not None:
            e["pieces"][r["1XRtI2d9"]] = {"bit": int(r["xFsTMd83"]), "rarity": int(r["9fW0TePj"]),
                                          "cp": int(r.get("0A1BkNWb") or 0)}
    return {"unit_forms": unit_forms, "tmr_moogle": moogle, "item_categories": cats, "item_names": names,
            "espers": espers, "source": {"data_dir": str(data_dir), "built_utc": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())}}


# ------------------------------------------------------------------------------------------------
# 2. planning (pure)
# ------------------------------------------------------------------------------------------------
def _i(v):
    try:
        return max(0, int(v or 0))
    except (TypeError, ValueError):
        return 0


def _trust_target(desc):
    """'kind:id:count:max:...' -> (kind, id, count, max) or None (Elvlin's _unit_trust_info layout)."""
    f = str(desc or "").split(":")
    if len(f) < 4 or not all(x.isdigit() for x in f):
        return None
    k, i, c, m = (int(x) for x in f[:4])
    if k in (70, 71) or m <= 0 or not (k > 0 and i > 0 and c > 0):
        return None
    return k, i, c, m


def plan_units(equip_units, maps, opts):
    forms = maps["unit_forms"]
    plan, report = [], {"unmapped": [], "skipped_no_copies": 0, "nv_guessed": [], "moogles": 0,
                        "exrank_dropped": [], "copies_by_kind": {"nv": 0, "seven": 0, "number": 0}}
    for key, e in equip_units.items():
        f = forms.get(key)
        n_num, n7, nnv = _i(e.get("number")), _i(e.get("sevenStar")), _i(e.get("nv"))
        moogles = list(e.get("tmrMoogles") or []) if opts.get("tmr_moogles", True) else []
        if not (n_num or n7 or nnv or moogles):
            report["skipped_no_copies"] += 1
            continue
        want = (("nv", nnv), ("seven", n7), ("number", n_num))
        instances = []
        for kind, n in want:
            slot = {"nv": "nv", "seven": "seven", "number": "non7"}[kind]
            info = (f or {}).get(slot + "_info")
            if n and info is None:
                # fall back: 7* copies of a unit with no 7* form are kept at the top non-7 form
                alt = (f or {}).get("non7_info") if kind == "seven" else None
                if alt is None:
                    report["unmapped"].append({"key": key, "kind": kind, "copies": n,
                                               "name": (f or {}).get("equip_name", ""), "why": (f or {}).get("notes") or "no form"})
                    continue
                info = alt
            if kind == "nv" and n and (f or {}).get("nv_source", "").startswith("GUESSED"):
                report["nv_guessed"].append(key)
            cap = opts.get("max_copies_per_form")
            n_use = min(n, cap) if cap else n
            for _ in range(n_use):
                instances.append({"equip_key": key, "kind": kind, "form": info})
            report["copies_by_kind"][kind] += n_use
        total = len(instances)
        tmr_done = min(total, max(0, total - _i(e.get("farmable"))))
        r7 = [x for x in instances if x["form"]["rarity"] >= 7 and x["kind"] in ("nv", "seven")]
        stmr_done = min(len(r7), max(0, len(r7) - _i(e.get("farmableStmr"))))
        for idx, inst in enumerate(instances):
            inst["tmr_done"] = idx < tmr_done
        for idx, inst in enumerate(r7):
            inst["stmr_done"] = idx < stmr_done
        ex = _i(e.get("exRank"))
        if ex:
            nvs = [x for x in instances if x["kind"] == "nv" and x["form"]["nv_series"] != "0"]
            if nvs:
                nvs[0]["nv_ex_level"] = min(ex, nvs[0]["form"]["nv_ex_max"] or 0)
                if nvs[0]["nv_ex_level"] != ex:
                    report["exrank_dropped"].append({"key": key, "exRank": ex, "kept": nvs[0]["nv_ex_level"]})
            else:
                report["exrank_dropped"].append({"key": key, "exRank": ex, "kept": 0, "why": "no NV copy"})
        # TMR moogles for this unit's TMR
        tmr_desc = next((x["form"]["tmr"] for x in instances if x["form"]["tmr"]), "") or \
                   next((((f or {}).get(s + "_info", {}) or {}).get("tmr", "") for s in ("seven", "non7", "nv") if (f or {}).get(s + "_info")), "")
        for pct in moogles:
            if maps.get("tmr_moogle") and _trust_target(tmr_desc):
                instances.append({"equip_key": key, "kind": "tmr_moogle", "form": maps["tmr_moogle"],
                                  "moogle_target": tmr_desc, "moogle_points": int(round(float(pct) * 10))})
                report["moogles"] += 1
        plan.extend(instances)
    return plan, report


def plan_items(inventory, maps):
    cats = maps["item_categories"]
    out = {"equipment": {}, "materia": {}, "item": {}, "vision_cards": [], "unmapped": [], "clamped": [],
           "enchantments_not_converted": len(inventory.get("enchantments") or {})}
    levels = inventory.get("visionCardsLevels") or {}
    for iid, qty in inventory.items():
        if not str(iid).isdigit() or not isinstance(qty, int):
            continue
        if qty <= 0:
            continue
        c = cats.get(str(iid))
        if c is None:
            out["unmapped"].append({"id": iid, "count": qty})
            continue
        if c["category"] == "vision_card":
            lv = list(levels.get(str(iid)) or [])
            for n in range(qty):
                want = _i(lv[n]) if n < len(lv) else 1
                out["vision_cards"].append({"vc_id": str(iid), "level": max(1, min(want or 1, c["max_level"] or 1))})
            continue
        cap = c["stack_max"] or 999
        if qty > cap:
            out["clamped"].append({"id": iid, "count": qty, "cap": cap})
        out[c["category"]][str(iid)] = min(qty, cap)
    return out


def _board_set_bit(mask, bit):
    """Elvlin's player_state.board_set_bit: nibble string, char bit>>2 from the LEFT, MSB = bit 0."""
    idx = bit >> 2
    chars = list(str(mask or ""))
    if idx >= len(chars):
        chars.extend("0" * (idx + 1 - len(chars)))
    val = int(chars[idx], 16) if chars[idx] in "0123456789abcdefABCDEF" else 0
    chars[idx] = "0123456789abcdef"[val | (1 << (3 - (bit & 3)))]
    return "".join(chars)


def plan_espers(espers_equip, maps):
    out, report = [], {"unmapped": [], "missing_nodes": {}, "cp_note": {}}
    for name, e in espers_equip.items():
        m = maps["espers"].get(str(e.get("name") or name).lower()) or maps["espers"].get(str(name).lower())
        if m is None:
            report["unmapped"].append(name)
            continue
        rar = str(_i(e.get("rarity")) or 1)
        if rar not in m["rarities"]:
            rar = max(m["rarities"], key=int)
        r = m["rarities"][rar]
        level = max(1, min(_i(e.get("level")) or 1, r["max_level"]))
        board, spent, missing = "0", 0, []
        for node in e.get("selectedSkills") or []:
            pos = ":".join(p.replace("m", "-") for p in str(node).split("_"))
            piece = m["pieces"].get(pos)
            if piece is None or piece["rarity"] > int(rar):
                missing.append(node)
                continue
            board = _board_set_bit(board, piece["bit"])
            spent += piece["cp"]
        earned = sum(r["cp_add"][lv - 1] for lv in range(2, level + 1) if lv - 1 < len(r["cp_add"]))
        if missing:
            report["missing_nodes"][name] = missing
        if spent > earned:
            # Board SP also came from magicite, which Equip does not record, so the learned nodes usually
            # cost more than the level alone earns. Available CP is then 0 (nothing left to spend).
            report["cp_note"][name] = {"level_cp": earned, "board_cp_spent": spent, "available_cp_set": 0}
        out.append({"esper_id": m["esper_id"], "name": m["name"], "rarity": int(rar), "level": level,
                    "board": board, "cp": max(0, earned - spent), "nodes": len(e.get("selectedSkills") or []) - len(missing)})
    return out, report


# ------------------------------------------------------------------------------------------------
# 3. applying the plan to a campaign dict (pure dict edits)
# ------------------------------------------------------------------------------------------------
def make_unit_row(inst, instance_id, opts):
    """A roster row with exactly the fields of Elvlin's player_state._unit(), then raised to the plan."""
    f = inst["form"]
    row = {"instance_id": str(instance_id), "master_id": f["id"], "level": 1, "exp": 0,
           "total_exp": 0, "lb_exp": 0, "nv_ex_level": 0, "guest": 0,
           "storage_state": 0, "favourite": 0, "granted_rarity": None, "first_get_unit_id": None,
           "lb_level": 1 if f["has_lb"] else 0,
           "equipment": {}, "materia": ["0"] * f["materia_slots"], "vision_card": "",
           "affinity_points": ["", ""], "affinity_info": ["", ""]}
    if inst["kind"] == "tmr_moogle":
        row["affinity_info"] = [inst["moogle_target"], ""]
        row["affinity_points"] = [str(max(0, min(inst["moogle_points"], _trust_target(inst["moogle_target"])[3]))), ""]
        return row
    if opts.get("max_level", True) and f["max_level"] > 0 and f["total_exp_at_max"] is not None:
        row["level"], row["exp"], row["total_exp"] = f["max_level"], 0, int(f["total_exp_at_max"])
    if opts.get("max_lb", True) and f["has_lb"]:
        row["lb_level"] = f["lb_max"]
    if opts.get("max_pots", True):
        row["stat_pots"], row["stat_doors"] = list(f["pot_caps"]), [0] * 6
    row["nv_ex_level"] = int(inst.get("nv_ex_level") or 0)
    claimed = []
    for ch, done_key, desc in ((0, "tmr_done", f["tmr"]), (1, "stmr_done", f["stmr"])):
        t = _trust_target(desc)
        if t and inst.get(done_key):
            row["affinity_points"][ch] = str(t[3])
            claimed.append(f"{ch}:{t[0]}:{t[1]}:{t[2]}")
    if claimed:
        row["affinity_reward_claimed"] = claimed
    return row


def apply_plan(state, unit_plan, item_plan, esper_plan, opts, now_ms=None):
    st = copy.deepcopy(state)
    roster = st.setdefault("roster", [])
    now_ms = int(time.time() * 1000) if now_ms is None else now_ms
    used = {int(u["instance_id"]) for u in roster if str(u.get("instance_id", "")).isdigit()}
    next_id = max([now_ms] + [i + 1 for i in used])
    reuse = opts.get("reuse_existing", "starters")
    by_master = {}
    for u in roster:
        if reuse == "all" or (reuse == "starters" and str(u.get("master_id")) in STARTER_ROSTER):
            by_master.setdefault(str(u.get("master_id")), []).append(u)
    reused = 0
    for inst in unit_plan:
        target = None
        key = inst["equip_key"]
        if inst["kind"] != "tmr_moogle":
            # an existing row of the same unit line (same id prefix) is upgraded in place, keeping its party slots
            for mid, rows in by_master.items():
                if rows and mid[:-1] == key[:-1]:
                    target = rows.pop(0)
                    break
        if target is not None:
            new = make_unit_row(inst, target["instance_id"], opts)
            keep_equip = target.get("equipment") if str(new["master_id"]) in STARTER_ROSTER else {}
            target.clear(); target.update(new); target["equipment"] = keep_equip or {}
            reused += 1
            continue
        roster.append(make_unit_row(inst, next_id, opts))
        next_id += 1
    counts = st.setdefault("counts", {})
    counts["unit"] = len(roster)
    counts["storage"] = sum(1 for u in roster if int(u.get("storage_state") or 0) != 0)

    inv = st.setdefault("inventory", {})
    items = inv.setdefault("items", [])
    equipment = inv.setdefault("equipment", [])
    cats = opts["_maps"]["item_categories"]

    def add_bag(item_type, iid, n):
        cap = cats.get(str(iid), {}).get("stack_max") or 999
        for it in items:
            if str(it.get("item_type")) == str(item_type) and str(it.get("item_id")) == str(iid):
                it["count"] = min(cap, int(it.get("count", 0)) + n)
                return
        items.append({"item_type": int(item_type), "item_id": int(iid), "count": min(cap, n)})

    for iid, n in item_plan["materia"].items():
        add_bag(22, iid, n)
    for iid, n in item_plan["item"].items():
        add_bag(20, iid, n)
    for iid, n in item_plan["equipment"].items():
        cap = cats.get(str(iid), {}).get("stack_max") or 999
        row = next((r for r in equipment if str(r.get("item_id")) == str(iid)), None)
        if row is None:
            equipment.append({"item_id": int(iid), "count": min(cap, n)})
        else:
            row["count"] = min(cap, int(row.get("count", 0)) + n)
    cards = st.setdefault("vision_cards", [])
    occupied = {str(c.get("user_vc_id")) for c in cards}
    vc_next = next_id
    for vc in item_plan["vision_cards"]:
        while str(vc_next) in occupied:
            vc_next += 1
        cards.append({"user_vc_id": str(vc_next), "vc_id": vc["vc_id"], "level": vc["level"]})
        occupied.add(str(vc_next))
        vc_next += 1

    beasts = st.setdefault("beasts", [])
    for e in esper_plan:
        row = next((b for b in beasts if str(b.get("esper_id")) == e["esper_id"]), None)
        if row is None:
            beasts.append({"esper_id": e["esper_id"], "rarity": e["rarity"], "level": e["level"], "exp": 0,
                           "reset_count": 0, "board": e["board"], "cp": e["cp"]})
        else:   # merge: keep whichever is further along, union the boards
            board = str(row.get("board") or "0")
            for pos, ch in enumerate(e["board"]):
                v = int(ch, 16)
                for b in range(4):
                    if v & (1 << (3 - b)):
                        board = _board_set_bit(board, pos * 4 + b)
            if (e["rarity"], e["level"]) > (int(row.get("rarity", 1)), int(row.get("level", 1))):
                row.update(rarity=e["rarity"], level=e["level"], cp=e["cp"])
            row["board"] = board
    meta = st.setdefault("meta", {})
    meta["note"] = (meta.get("note") or "") + (" " if meta.get("note") else "") + \
        f"FFBE Equip import {time.strftime('%Y-%m-%d', time.gmtime())}"
    return st, {"reused_existing_rows": reused}


def write_import_zip(campaign_bytes, zip_path, profile_name):
    """A 'Manage saves -> Import save' archive (format exvius-save-1, SaveTransferActivity.readNamedArchive).
    Only campaign.json is included; the four client stores are optional (null) in that format."""
    manifest = {"game": "exvius.offline", "format": "exvius-save-1", "source_slot": profile_name,
                "profile_name": profile_name[:14], "exported_at": time.strftime("%Y-%m-%dT%H:%M:%S+0000", time.gmtime()),
                "entries": {"campaign.json": {"length": len(campaign_bytes),
                                              "sha256": hashlib.sha256(campaign_bytes).hexdigest()}}}
    with zipfile.ZipFile(zip_path, "w", zipfile.ZIP_DEFLATED) as z:
        z.writestr("manifest.json", json.dumps(manifest))
        z.writestr("campaign.json", campaign_bytes)


def swap_into_export(export_zip, campaign_bytes, out_zip):
    """Replace campaign.json inside a real export from the phone, keeping its client stores, fixing the manifest."""
    with zipfile.ZipFile(export_zip) as src:
        manifest = json.loads(src.read("manifest.json"))
        entries = {n: src.read(n) for n in src.namelist() if n != "manifest.json"}
    entries["campaign.json"] = campaign_bytes
    manifest.setdefault("entries", {})["campaign.json"] = {"length": len(campaign_bytes),
                                                          "sha256": hashlib.sha256(campaign_bytes).hexdigest()}
    with zipfile.ZipFile(out_zip, "w", zipfile.ZIP_DEFLATED) as z:
        z.writestr("manifest.json", json.dumps(manifest))
        for n, b in entries.items():
            z.writestr(n, b)
