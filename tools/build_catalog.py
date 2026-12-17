#!/usr/bin/env python3
"""Developer tool: build the editor's game catalog + art manifest from Exvius Offline's decoded tables.

Input : a data folder with mst_decoded/ and text_decoded/ (Exvius Offline data r54, the tables Elvlin's
        release packs ship), the ffbeEquip GL data.json/units.json (ISC licence, for equipment types/rarity
        cross-checks), and plain file listings of the public art repos (one path per line).
Output: exvius_editor/data/catalog.json  (names, rarities, caps, exp tables, esper boards; no art)
        exvius_editor/data/art_manifest.json  (per entity: icon file name + which public sources have it)

Nothing from any player's save goes in here. Run:  python tools/build_catalog.py --data DIR --equip DIR --trees DIR
"""
import argparse, collections, json, os
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]

def rows(p):
    with open(p, encoding="utf-8") as fh:
        return [json.loads(l) for l in fh if l.strip()]

def names(data, fname, prefix):
    out = {}
    p = Path(data) / "text_decoded" / fname
    if p.exists():
        for r in rows(p):
            k = str(r.get("key", ""))
            if k.startswith(prefix):
                v = r.get("v") or [""]
                out[k[len(prefix):]] = (v[0] if isinstance(v, list) else str(v)).strip()
    return out

def i(v, d=0):
    try:
        return int(str(v).strip() or d)
    except ValueError:
        return d

# Art sources, in order of preference. Each is a raw.githubusercontent base + the folders we look in.
SOURCES = [
    {"id": "equip", "label": "ffbeEquip (lyrgard, ISC)", "base": "https://raw.githubusercontent.com/lyrgard/ffbeEquip/master/static/img/"},
    {"id": "dump", "label": "ffbe_asset_dump (DaddyRaegen)", "base": "https://raw.githubusercontent.com/DaddyRaegen/ffbe_asset_dump/main/"},
    {"id": "sprites", "label": "ffbe-sprites (arandooku)", "base": "https://raw.githubusercontent.com/arandooku/ffbe-sprites/main/"},
]

def load_trees(trees):
    t = {}
    t["equip"] = {p[len("static/img/"):] for p in open(Path(trees) / "ffbeEquip.tree.txt").read().split("\n") if p.startswith("static/img/")}
    t["dump"] = set(open(Path(trees) / "ffbe_asset_dump.tree.txt").read().split("\n"))
    t["sprites"] = set(open(Path(trees) / "ffbe-sprites.tree.txt").read().split("\n"))
    return t

def art_for(trees, fname, folders):
    """-> [path, ...] one candidate path per source (index-aligned with SOURCES; '' = not there)."""
    out = []
    for s in SOURCES:
        hit = ""
        for f in folders.get(s["id"], []):
            if f + fname in trees[s["id"]]:
                hit = f + fname
                break
        out.append(hit)
    return out if any(out) else None

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--data", default="research/data")
    ap.add_argument("--equip", default="ffbeEquip/static/GL")
    ap.add_argument("--trees", default=str(ROOT / "research"))
    ap.add_argument("--out", default=str(ROOT / "exvius_editor" / "data"))
    a = ap.parse_args()
    data, mst = Path(a.data), Path(a.data) / "mst_decoded"
    trees = load_trees(a.trees)
    icons = {r["0HUPxDf1"]: r["qtkvrS60"].rsplit("/", 1)[-1] for r in rows(mst / "F_ICON_MST.ndjson")}
    art = {"sources": SOURCES, "units": {}, "equipment": {}, "materia": {}, "items": {}, "important": {},
           "vision_cards": {}, "espers": {}}
    item_folders = {"equip": ["items/"], "dump": ["items/", "equip/", "global_items/", "global_equipment/", "materia/", "abilities/", "global_abilities/", "global_materia/"]}

    # ---------------- units
    U = {r["3HriTp6B"]: r for r in rows(mst / "F_UNIT_MST.ndjson")}
    un = names(data, "F_TEXT_UNITS_NAME.ndjson", "MST_UNIT_NAME_")
    pattern = collections.defaultdict(dict)
    for r in rows(mst / "F_UNIT_EXP_PATTERN_MST.ndjson"):
        pattern[r["0W7g6YXS"]][i(r["7wV3QZ80"])] = i(r["93fnYUJG"])
    lb_rows = {r["PR2HIc71"]: r for r in rows(mst / "F_LIMITBURST_MST.ndjson")}
    lb_lv = collections.Counter()
    for r in rows(mst / "F_LIMITBURST_LV_MST.ndjson"):
        lb_lv[r["PR2HIc71"]] = max(lb_lv[r["PR2HIc71"]], i(r["7wV3QZ80"]))
    nvx = collections.Counter()
    for r in rows(mst / "F_NV_EX_CLASS_UP_MST.ndjson"):
        nvx[r["JPW8Vs40"]] = max(nvx[r["JPW8Vs40"]], i(r["f8vk4JrD"]))
    STAT = ("em5hx4FX", "L0MX7edB", "o7Ynu1XP", "6tyb58Kc", "Y9H6TWnv", "sa8Ewx3H")
    used_patterns = set()
    units = []
    for uid, r in U.items():
        series = str(r.get("JPW8Vs40") or "0")
        rar = i(r.get("9fW0TePj"))
        if series != "0":
            form = "nva" if str(r.get("I3SKJ4q0")) == "1" else "nv"
        else:
            form = "7" if rar == 7 else "base"
        line = str(r.get("woghJa61") or uid)
        if series != "0":
            # NV and NV-A belong to the line of the NV series' own base
            line = str((U.get(series) or {}).get("woghJa61") or series)
        lb = lb_rows.get(str(r.get("PR2HIc71") or ""))
        lb_max = max(1, min(lb_lv.get(lb["PR2HIc71"], 1), i(r.get("ENwn42DV"), 1))) if lb else 0
        pots = []
        for tok in STAT:
            parts = (str(r.get(tok) or "0,0,0,0").split(",") + ["0"] * 4)[:4]
            pots.append(i(parts[2]))
        pid = str(r.get("0W7g6YXS") or "")
        used_patterns.add(pid)
        u = {"id": uid, "n": un.get(uid) or "", "r": rar, "f": form, "line": line, "k": i(r.get("a9qg8vnP")),
             "ml": i(r.get("aU3o2D4t"), 1), "xp": pid, "lb": lb_max, "ms": i(r.get("19ykfMgL")), "pc": pots,
             "tmr": str(r.get("9mu4boy7") or ""), "stmr": str(r.get("C74EmZ1I") or ""),
             "nvx": nvx.get(series, 0) if series != "0" else 0, "ser": series if series != "0" else ""}
        units.append(u)
        a_ = art_for(trees, f"unit_icon_{uid}.png", {"equip": ["units/"], "dump": ["unit_icons/"], "sprites": ["unit_icons/"]})
        if a_ is None:   # NV-A / alt forms without their own icon: borrow the series or line icon
            for alt in (series, line):
                if alt and alt != "0":
                    a_ = art_for(trees, f"unit_icon_{alt}.png", {"equip": ["units/"], "dump": ["unit_icons/"], "sprites": ["unit_icons/"]})
                    if a_:
                        break
        if a_:
            art["units"][uid] = a_
    exp_patterns = {p: [pattern[p].get(lv, 0) for lv in range(0, max(pattern[p]) + 1)] for p in used_patterns if p in pattern}

    # ---------------- equipment (type ids named by majority vote against ffbeEquip's own labels)
    eqdb = {x["id"]: x for x in json.load(open(Path(a.equip) / "data.json", encoding="utf-8"))}
    E = rows(mst / "F_EQUIP_ITEM_MST.ndjson")
    en = names(data, "F_TEXT_ITEM_EQUIP_NAME.ndjson", "MST_EQUIP_ITEM_NAME_")
    vote = collections.defaultdict(collections.Counter)
    for r in E:
        x = eqdb.get(r["J1YX9kmM"])
        if x and x.get("type"):
            vote[r["8DZGF4Nn"]][x["type"]] += 1
    tname = {t: c.most_common(1)[0][0] for t, c in vote.items()}
    equipment = []
    for r in E:
        iid = r["J1YX9kmM"]
        equipment.append({"id": iid, "n": en.get(iid, ""), "r": i(r.get("52KBR9qV")), "t": tname.get(r["8DZGF4Nn"], "other"),
                          "s": i(r.get("znGsI4f8")), "cap": i(r.get("9J6uRe8f"), 999)})
        ic = icons.get(r.get("0HUPxDf1"))
        a_ = art_for(trees, ic, item_folders) if ic else None
        if a_:
            art["equipment"][iid] = a_

    # ---------------- materia
    mn = names(data, "F_TEXT_MATERIA_NAME.ndjson", "MST_MATERIA_NAME_")
    materia = []
    for r in rows(mst / "F_MATERIA_MST.ndjson"):
        iid = r["H5jBL0Vf"]
        x = eqdb.get(iid) or {}
        materia.append({"id": iid, "n": mn.get(iid, ""), "r": i(r.get("6m9jvhMF")), "cap": i(r.get("9J6uRe8f"), 999)})
        ic = icons.get(r.get("0HUPxDf1"))
        a_ = art_for(trees, ic, item_folders) if ic else None
        if a_:
            art["materia"][iid] = a_

    # ---------------- items (bag type 20) and important items / tickets (type 23)
    inn = names(data, "F_TEXT_ITEM_NAME.ndjson", "MST_ITEM_NAME_")
    CAT = {1: "consumable", 2: "material", 3: "awakening", 4: "magicite"}
    items = []
    for r in rows(mst / "F_ITEM_MST.ndjson"):
        iid = r["tL6G9egd"]
        items.append({"id": iid, "n": inn.get(iid, ""), "r": i(r.get("52KBR9qV")), "c": CAT.get(i(r.get("H27Vr9UD")), "other"),
                      "cap": i(r.get("9J6uRe8f"), 999)})
        ic = icons.get(r.get("0HUPxDf1"))
        a_ = art_for(trees, ic, item_folders) if ic else None
        if a_:
            art["items"][iid] = a_
    imn = names(data, "F_TEXT_IMPORTANT_ITEM_NAME.ndjson", "MST_IMPORTANT_ITEM_NAME_")
    important = []
    for r in rows(mst / "F_IMPORTANT_ITEM_MST.ndjson"):
        iid = r["2dfixko3"]
        important.append({"id": iid, "n": imn.get(iid, ""), "c": "ticket" if "ticket" in imn.get(iid, "").lower() else "key",
                          "cap": i(r.get("9J6uRe8f"), 99)})
        ic = icons.get(r.get("0HUPxDf1"))
        a_ = art_for(trees, ic, item_folders) if ic else None
        if a_:
            art["important"][iid] = a_

    # ---------------- vision cards
    vn = names(data, "F_TEXT_VISION_CARD_NAME.ndjson", "MST_VISION_CARD_NAME_")
    vcs = []
    for r in rows(mst / "F_VISION_CARD_MST.ndjson"):
        vid = r["5giCMUd2"]
        vcs.append({"id": vid, "n": vn.get(vid, ""), "r": i(r.get("9fW0TePj")), "ml": i(r.get("aU3o2D4t"), 1)})
        a_ = art_for(trees, f"vc_vignette_icon_s_{vid}.png", {"equip": ["items/"], "dump": ["vc_vignette_icon/"]}) or \
             art_for(trees, f"vc_vignette_item_icon_{vid}.png", {"equip": ["items/"], "dump": ["vc_vignette_item/"]})
        if a_:
            art["vision_cards"][vid] = a_

    # ---------------- espers
    bn = names(data, "F_TEXT_BEAST_NAME.ndjson", "MST_BEAST_NAME_")
    cp = {r["5hqFc4ey"]: [i(x) for x in str(r["hbm8t3uK"]).split(",")] for r in rows(mst / "F_BEAST_CP_MST.ndjson")}
    espers = {}
    sw = {r["8vAYn3IX"]: [r["5opcUT9t"], i(r["QLfe23bu"])] for r in rows(mst / "F_SWITCH_MST.ndjson")}
    for r in rows(mst / "F_BEAST_STATUS_MST.ndjson"):
        eid, rr = r["Iwfx42Wo"], i(r["9fW0TePj"])
        e = espers.setdefault(eid, {"id": eid, "n": bn.get(eid, ""), "rar": {}, "pieces": []})
        # ownership flag 820<id:02><rarity>00 and the level-cap flag, as the game sets them when an esper is
        # granted / maxed (switch type + bit index from F_SWITCH_MST)
        own = sw.get(f"820{int(eid):02d}{rr}00")
        capf = sw.get(str(r.get("W2hq4UaG") or ""))
        e["rar"][str(rr)] = {"ml": i(r["aU3o2D4t"]), "cp_add": cp.get(r["5hqFc4ey"], []), "sw": own, "capsw": capf}
    for r in rows(mst / "F_BEAST_BOARD_PIECE_MST.ndjson"):
        e = espers.get(r["Iwfx42Wo"])
        if e is not None:
            e["pieces"].append([i(r["xFsTMd83"]), i(r["9fW0TePj"]), i(r.get("0A1BkNWb"))])
    espers = {k: v for k, v in espers.items() if v["n"]}
    for eid, e in espers.items():
        fn = (e["n"] or "").replace(" ", "_")
        a_ = art_for(trees, fn + ".jpg", {"equip": ["espers/"]}) if fn else None
        if a_:
            art["espers"][eid] = a_

    team = [{"lv": i(r["7wV3QZ80"]), "need": i(r["B6H34Mea"]), "nrg": i(r["B6kyCQ9M"])} for r in rows(mst / "F_TEAM_LV_MST.ndjson")]
    team.sort(key=lambda x: x["lv"])

    cat = {"schema": 1, "game": "Exvius Offline", "data_revision": 54, "units": units, "exp_patterns": exp_patterns,
           "equipment": equipment, "materia": materia, "items": items, "important": important,
           "vision_cards": vcs, "espers": list(espers.values()), "team_levels": team}
    out = Path(a.out)
    out.mkdir(parents=True, exist_ok=True)
    json.dump(cat, open(out / "catalog.json", "w", encoding="utf-8"), ensure_ascii=False, separators=(",", ":"))
    json.dump(art, open(out / "art_manifest.json", "w", encoding="utf-8"), ensure_ascii=False, separators=(",", ":"))
    cov = {k: f"{len(art[k])}/{len(v)}" for k, v in (("units", units), ("equipment", equipment), ("materia", materia),
            ("items", items), ("important", important), ("vision_cards", vcs), ("espers", list(espers.values())))}
    named = lambda L: [x for x in L if x["n"]]
    cov_named = {k: f"{sum(1 for x in named(v) if x['id'] in art[k])}/{len(named(v))}" for k, v in (("units", units), ("equipment", equipment), ("materia", materia),
            ("items", items), ("important", important), ("vision_cards", vcs), ("espers", list(espers.values())))}
    json.dump({"all": cov, "named": cov_named}, open(out / "art_coverage.json", "w"), indent=1)
    print("coverage (all):", cov)
    print("coverage (named):", cov_named)
    print("catalog bytes", os.path.getsize(out / "catalog.json"), "art bytes", os.path.getsize(out / "art_manifest.json"))

if __name__ == "__main__":
    main()
