#!/usr/bin/env python3
"""Second catalog pass: source tags, NV+ flags, fodder flags, Elvlin's public unit icons and stand-in art.

Run after tools/build_catalog.py:
    python tools/tag_sources.py --data <decoded data dir> --equip <ffbeEquip checkout> --elvlin <exvius-offline checkout>

Source tags ("src"):
  gl  Global     the unit line / item is in the FFBE Equip Global database (released in Global).
  jp  JP         in the game tables but never released in Global (JP-only, JP collab versions, unreleased).
  cm  Community  JP Season 5+ content that only Exvius Offline restores, named from community translations
                 (810/891/892 unit ids, and entries named from the "Japan content/Season" sources).
Only ids that already exist in the game tables are tagged; nothing new is invented, so everything stays loadable.
"""
import argparse, collections, json, re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / "exvius_editor" / "data"
SEASON = re.compile(r"Japan content|Season \d|prepared-summons|crosswalk", re.I)
CM_PREFIX = ("810", "891", "892")
ELVLIN_SRC = {"id": "elvlin", "label": "Exvius Offline (Elvlin) public unit icons",
              "base": "https://raw.githubusercontent.com/Elvlin/exvius-offline/main/source/server/assets/"}
KINDS = ("units", "equipment", "materia", "items", "important", "vision_cards", "espers")


def text_sources(data, fname, prefix):
    out = {}
    p = Path(data) / "text_decoded" / fname
    if p.exists():
        for line in open(p, encoding="utf-8"):
            d = json.loads(line)
            out[d["key"].replace(prefix, "")] = d.get("source") or ""
    return out


def char_name(n):
    n = re.sub(r"\s*-[^-]+-\s*$", "", n or "")
    n = re.sub(r"\s*\((?:jp|JP|FF[^)]*|BD|KH[^)]*|WOFF|VP)\)\s*$", "", n)
    n = re.sub(r"\s+JP$", "", n)
    return n.strip()


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--data", required=True)
    ap.add_argument("--equip", required=True)
    ap.add_argument("--elvlin", default="")
    a = ap.parse_args()
    cat = json.load(open(DATA / "catalog.json", encoding="utf-8"))
    art = json.load(open(DATA / "art_manifest.json", encoding="utf-8"))

    gl_txt = ""
    for f in ("units.json", "releasedUnits.json", "data.json", "visionCards.json"):
        p = Path(a.equip) / "static" / "GL" / f
        if p.exists():
            gl_txt += p.read_text(encoding="utf-8")
    GL = set(re.findall(r"\b\d{9,10}\b", gl_txt))

    # ---- units
    us = text_sources(a.data, "F_TEXT_UNITS_NAME.ndjson", "MST_UNIT_NAME_")
    lines_gl = {u["line"] for u in cat["units"] if u["id"] in GL or u["line"] in GL}
    by_line_f = collections.defaultdict(list)
    for u in cat["units"]:
        by_line_f[(u["line"], u["f"])].append(u)
    for u in cat["units"]:
        uid = u["id"]
        if uid.startswith(CM_PREFIX) or SEASON.search(us.get(uid, "")):
            u["src"] = "cm"
        elif u["line"] in lines_gl and not re.search(r"\bJP\b|\(jp\)", u["n"] or ""):
            u["src"] = "gl"
        else:
            u["src"] = "jp"
        u["sp"] = 1 if (uid.startswith("9") or uid.startswith("199")) else 0
        u.pop("p", None)
        if u["f"] in ("nv", "nva"):
            sib = by_line_f[(u["line"], u["f"])]
            if len(sib) > 1 and u["ml"] > min(x["ml"] for x in sib):
                u["p"] = 1

    # ---- items
    def tag(rows, fname, prefix, use_gl):
        src = text_sources(a.data, fname, prefix)
        for x in rows:
            s = src.get(x["id"], "")
            if SEASON.search(s):
                x["src"] = "cm"
            elif use_gl:
                x["src"] = "gl" if x["id"] in GL else "jp"
            else:
                x["src"] = "jp" if s else "gl"
    tag(cat["equipment"], "F_TEXT_ITEM_EQUIP_NAME.ndjson", "MST_EQUIP_ITEM_NAME_", True)
    tag(cat["materia"], "F_TEXT_MATERIA_NAME.ndjson", "MST_MATERIA_NAME_", True)
    tag(cat["vision_cards"], "F_TEXT_VISION_CARD_NAME.ndjson", "MST_VISION_CARD_NAME_", True)
    tag(cat["items"], "F_TEXT_ITEM_NAME.ndjson", "MST_ITEM_NAME_", False)
    tag(cat["important"], "F_TEXT_IMPORTANT_ITEM_NAME.ndjson", "MST_IMPORTANT_ITEM_NAME_", False)
    for e in cat["espers"]:
        e["src"] = "gl"

    # ---- art: Elvlin's public adventurer icons as a 4th source
    srcs = [s for s in art["sources"] if s["id"] != "elvlin"] + [ELVLIN_SRC]
    art["sources"] = srcs
    nsrc = len(srcs)
    for k in KINDS:
        for iid, c in list(art.get(k, {}).items()):
            art[k][iid] = (list(c) + [""] * nsrc)[:nsrc]
    if a.elvlin:
        adv = Path(a.elvlin) / "source" / "server" / "assets" / "adventurer"
        uids = {u["id"] for u in cat["units"]}
        for f in (sorted(adv.glob("*.png")) if adv.is_dir() else []):
            if f.stem in uids:
                c = art["units"].get(f.stem) or [""] * nsrc
                c[nsrc - 1] = "adventurer/" + f.name
                art["units"][f.stem] = c

    # ---- stand-in art: same character, newest form that has its own art (marked as a stand-in in the UI)
    have = set(art["units"])
    by_char = collections.defaultdict(list)
    for u in cat["units"]:
        if u["id"] in have and u["n"] and not u["sp"]:
            cn = char_name(u["n"]).lower()
            by_char[cn].append(u)
            last = cn.split(" ")[-1]
            if last != cn:
                by_char["~" + last].append(u)
    rank = {"nva": 3, "nv": 4, "7": 2, "base": 1}
    alt = {}
    for u in cat["units"]:
        u.pop("alt", None)
        if u["id"] in have or not u["n"] or u["sp"]:
            continue
        cn = char_name(u["n"]).lower()
        pool = by_char.get(cn, []) + by_char.get("~" + cn, [])
        if not pool:
            continue
        best = max(pool, key=lambda x: (rank.get(x["f"], 0), x["id"]))
        alt[u["id"]] = best["id"]
        u["alt"] = best["id"]
    art["unit_standins"] = alt


    # ---- awakening chain + unit conversion (sacrifice) yields, straight from the game tables
    mst = Path(a.data) / "mst_decoded"
    def trip(text):
        out = []
        for part in str(text or "").split(","):
            bits = part.split(":")
            if len(bits) == 3 and bits[0] == "20" and bits[1].isdigit():
                out.append([bits[1], int(bits[2])])
        return out
    uids = {u["id"] for u in cat["units"]}
    awk = {}
    for line in open(mst / "F_UNIT_CLASS_UP_MST.ndjson", encoding="utf-8"):
        d = json.loads(line)
        src, dst = str(d.get("3HriTp6B")), str(d.get("t74crqAL"))
        if src in uids and dst in uids:
            awk[src] = [dst, int(d.get("7UR4J2SE") or 0), trip(d.get("KCk8u0am"))]
    sac = {}
    for line in open(mst / "F_SACRIFICE_MST.ndjson", encoding="utf-8"):
        d = json.loads(line)
        items = trip(d.get("1swM3H4T") or d.get("q1PJQ3eE"))
        prism = str(d.get("tL6G9egd") or "0")
        if prism != "0":
            items = [[prism, 1]] + items
        if items:
            sac[str(d.get("woghJa61"))] = items
    raw = {}
    for line in open(mst / "F_UNIT_MST.ndjson", encoding="utf-8"):
        d = json.loads(line)
        raw[str(d["3HriTp6B"])] = d
    for u in cat["units"]:
        u.pop("sk", None)
        r = raw.get(u["id"]) or {}
        for k in (u["id"], str(r.get("JPW8Vs40") or ""), str(r.get("woghJa61") or "")):
            if k in sac:
                u["sk"] = k
                break
    cat["awk"] = awk
    cat["sac"] = sac
    json.dump(cat, open(DATA / "catalog.json", "w", encoding="utf-8"), ensure_ascii=False, separators=(",", ":"))
    json.dump(art, open(DATA / "art_manifest.json", "w", encoding="utf-8"), ensure_ascii=False, separators=(",", ":"))
    rep = {k: dict(collections.Counter(x.get("src") for x in cat[k])) for k in KINDS}
    rep["units_named_playable_by_src"] = dict(collections.Counter(x["src"] for x in cat["units"] if x["n"] and not x["sp"]))
    rep["unit_art"] = {"own": sum(1 for u in cat["units"] if u["id"] in art["units"]), "stand_in": len(alt),
                       "none": sum(1 for u in cat["units"] if u["id"] not in art["units"] and u["id"] not in alt)}
    rep["community_unit_art"] = {"own": sum(1 for u in cat["units"] if u["src"] == "cm" and u["id"] in art["units"]),
                                 "stand_in": sum(1 for u in cat["units"] if u["src"] == "cm" and u["id"] in alt),
                                 "total": sum(1 for u in cat["units"] if u["src"] == "cm")}
    rep["awakening_steps"] = len(awk)
    rep["conversion_rows"] = len(sac)
    rep["nv_plus_forms"] = sum(1 for u in cat["units"] if u.get("p"))
    json.dump(rep, open(DATA / "source_tags.json", "w"), indent=1)
    print(json.dumps(rep))


if __name__ == "__main__":
    main()
