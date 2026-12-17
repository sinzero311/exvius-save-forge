#!/usr/bin/env python3
"""Unit details (stats, learned abilities/spells, LB) and equipment stats for the editor, from the decoded game tables.

    python tools/build_details.py --data <decoded data dir> [--equip <ffbeEquip checkout>]

Writes exvius_editor/data/unit_details.json and adds "st" (HP/MP/ATK/DEF/MAG/SPR) and "pct" (% bonuses, from the
public ffbeEquip Global database where it has them) to equipment rows in catalog.json. Reference data only.
"""
import argparse, json, re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / "exvius_editor" / "data"
USTAT = ("em5hx4FX", "L0MX7edB", "o7Ynu1XP", "6tyb58Kc", "Y9H6TWnv", "sa8Ewx3H")
ESTAT = ("fh31sk7B", "PC97pWQj", "9NBV1XCS", "Pn5w9dfh", "84FJM3PD", "T8xMDAZ4")
PCT = ("hp%", "mp%", "atk%", "def%", "mag%", "spr%")


def nd(p):
    with open(p, encoding="utf-8") as fh:
        for line in fh:
            line = line.strip()
            if line:
                yield json.loads(line)


def texts(data, fname):
    out = {}
    p = Path(data) / "text_decoded" / fname
    if p.exists():
        for d in nd(p):
            v = d.get("v") or [""]
            out[d["key"].rsplit("_", 1)[-1]] = (v[0] or "").replace("<br>", " ").strip()
    return out


def i(v):
    try:
        return int(str(v).split(".")[0])
    except (TypeError, ValueError):
        return 0


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--data", required=True)
    ap.add_argument("--equip", default="")
    a = ap.parse_args()
    mst = Path(a.data) / "mst_decoded"
    cat = json.load(open(DATA / "catalog.json", encoding="utf-8"))
    uids = {u["id"] for u in cat["units"]}

    units, series_of = {}, {}
    for r in nd(mst / "F_UNIT_MST.ndjson"):
        uid = str(r["3HriTp6B"])
        if uid not in uids:
            continue
        b, m = [], []
        for t in USTAT:
            parts = (str(r.get(t) or "0,0,0,0").split(",") + ["0"] * 4)[:4]
            b.append(i(parts[0]))
            m.append(i(parts[1]))
        units[uid] = {"b": b, "m": m, "lb": str(r.get("PR2HIc71") or ""), "s": str(r.get("woghJa61") or uid)}

    an, ad = texts(a.data, "F_TEXT_ABILITY_NAME.ndjson"), texts(a.data, "F_TEXT_ABILITY_EXPLAIN_SHORT.ndjson")
    mn, md = texts(a.data, "F_TEXT_MAGIC_NAME.ndjson"), texts(a.data, "F_TEXT_MAGIC_EXPLAIN_SHORT.ndjson")
    ln, ldsc = texts(a.data, "F_TEXT_LIMIT_BURST_NAME.ndjson"), texts(a.data, "F_TEXT_LIMIT_BURST_DES.ndjson")
    abil_rows = {str(r["Ga5V42LZ"]): r for r in nd(mst / "F_ABILITY_MST.ndjson")}
    magic_rows = {str(r["QV1HE7Wq"]): r for r in nd(mst / "F_MAGIC_MST.ndjson")}

    learn, need_a, need_m = {}, set(), set()
    for r in nd(mst / "F_UNIT_SERIES_LV_ACQUIRE_MST.ndjson"):
        s = str(r.get("woghJa61"))
        aid, mid = str(r.get("1Zsh27mS") or ""), str(r.get("i6kc1jN0") or "")
        lv, rar, ex = i(r.get("7wV3QZ80")), i(r.get("2EusAP6T")), i(r.get("f8vk4JrD"))
        for x in filter(None, aid.split(",")):
            learn.setdefault(s, []).append(["a", x, lv, rar, ex])
            need_a.add(x)
        for x in filter(None, mid.split(",")):
            learn.setdefault(s, []).append(["m", x, lv, rar, ex])
            need_m.add(x)
    abil = {}
    for aid in need_a:
        r = abil_rows.get(aid) or {}
        abil[aid] = [an.get(aid) or "", ad.get(aid) or "", i(r.get("8cY9hejo")), 1 if str(r.get("KosY4a18")) == "1" else 0]
    magic = {}
    for mid in need_m:
        r = magic_rows.get(mid) or {}
        magic[mid] = [mn.get(mid) or "", md.get(mid) or "", i(r.get("8cY9hejo"))]
    lbs = {}
    for u in units.values():
        if u["lb"] and u["lb"] != "0":
            lbs[u["lb"]] = [ln.get(u["lb"]) or "", ldsc.get(u["lb"]) or ""]

    # equipment stats (+ % bonuses from ffbeEquip GL where it lists them)
    est = {str(r["J1YX9kmM"]): [i(r.get(t)) for t in ESTAT] for r in nd(mst / "F_EQUIP_ITEM_MST.ndjson")}
    pct = {}
    if a.equip:
        p = Path(a.equip) / "static" / "GL" / "data.json"
        if p.exists():
            for e in json.load(open(p, encoding="utf-8")):
                if any(k in e for k in PCT) and e.get("type") != "materia":
                    vals = [i(e.get(k, 0)) for k in PCT]
                    if any(vals):
                        pct[str(e["id"])] = vals
    # equipment passives / actives / requirements / upgrade stage (+N), and Global access info from ffbeEquip
    erow = {str(r["J1YX9kmM"]): r for r in nd(mst / "F_EQUIP_ITEM_MST.ndjson")}
    all_abil_rows = abil_rows
    equip = {}
    glinfo = {}
    if a.equip:
        p = Path(a.equip) / "static" / "GL" / "data.json"
        if p.exists():
            for e in json.load(open(p, encoding="utf-8")):
                glinfo[str(e["id"])] = e
    for iid, r in erow.items():
        pa = [x for x in str(r.get("t42Xb3jV") or "").split(",") if x]
        aa = [x for x in str(r.get("GiBvPK84") or "").split(",") if x]
        mg = [x for x in str(r.get("5Sx0haBw") or "").split(",") if x]
        req = str(r.get("t5Q4wZ7v") or "")
        up = i(r.get("uj0xM8dH"))
        g = glinfo.get(iid) or {}
        d = {}
        if pa: d["pa"] = pa
        if aa: d["aa"] = aa
        if mg: d["mg"] = mg
        if req: d["req"] = req
        if up: d["up"] = up
        if g.get("access"): d["acc"] = g["access"]
        if g.get("eventNames"): d["ev"] = g["eventNames"]
        if g.get("tmrUnit"): d["tmr"] = str(g["tmrUnit"])
        if g.get("stmrUnit"): d["stmr"] = str(g["stmrUnit"])
        if d:
            equip[iid] = d
        for x in pa + aa:
            if x not in abil:
                rr = all_abil_rows.get(x) or {}
                abil[x] = [an.get(x) or "", ad.get(x) or "", i(rr.get("8cY9hejo")), 1 if str(rr.get("KosY4a18")) == "1" else 0]
        for x in mg:
            if x not in magic:
                rr = magic_rows.get(x) or {}
                magic[x] = [mn.get(x) or "", md.get(x) or "", i(rr.get("8cY9hejo"))]
    for x in cat["equipment"]:
        x["st"] = est.get(x["id"], [0] * 6)
        x.pop("up", None)
        x.pop("dup", None)
        if (equip.get(x["id"]) or {}).get("up"):
            x["up"] = equip[x["id"]]["up"]
        x.pop("pct", None)
        if x["id"] in pct:
            x["pct"] = pct[x["id"]]
    # truly identical entries (same name, stats, bonuses, abilities, requirements) -> later ones point at the first
    seen = {}
    merged = 0
    for x in cat["equipment"]:
        if not x["n"]:
            continue
        e = equip.get(x["id"]) or {}
        sig = json.dumps([x["n"], x.get("t"), x.get("s"), x.get("r"), x["st"], x.get("pct"), e.get("pa"), e.get("aa"), e.get("mg"), e.get("req"), e.get("up")])
        if sig in seen:
            x["dup"] = seen[sig]
            merged += 1
        else:
            seen[sig] = x["id"]
    json.dump(cat, open(DATA / "catalog.json", "w", encoding="utf-8"), ensure_ascii=False, separators=(",", ":"))
    out = {"units": units, "learn": learn, "abil": abil, "magic": magic, "lbs": lbs, "equip": equip}
    json.dump(out, open(DATA / "unit_details.json", "w", encoding="utf-8"), ensure_ascii=False, separators=(",", ":"))
    no_learn = sum(1 for u in units.values() if u["s"] not in learn)
    print(json.dumps({"units": len(units), "series_with_learnsets": len(learn), "units_without_learnset": no_learn,
                      "abilities": len(abil), "abilities_without_name": sum(1 for v in abil.values() if not v[0]),
                      "abilities_without_desc": sum(1 for v in abil.values() if not v[1]),
                      "spells": len(magic), "lbs": len(lbs), "lbs_without_name": sum(1 for v in lbs.values() if not v[0]),
                      "equipment_with_stats": sum(1 for x in cat["equipment"] if any(x["st"])),
                      "equipment_with_pct": sum(1 for x in cat["equipment"] if x.get("pct")),
                      "equipment_identical_merged": merged, "equipment_plus_versions": sum(1 for x in cat["equipment"] if x.get("up"))}))


if __name__ == "__main__":
    main()
