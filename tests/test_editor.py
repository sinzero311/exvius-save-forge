#!/usr/bin/env python3
"""Functional tests for Exvius Save Forge.

Runs every edit the UI can make against real saves, saves them (json + Manage-saves zip), and re-checks the
written files with the built-in validator AND Elvlin's own loader (when EXVIUS_ENGINE_SRC/EXVIUS_ENGINE_DATA
point at his source and the decoded data). Also tests FFBE Equip import and the HTTP API.

Usage: python tests/test_editor.py <sample_save.json> [equip_dir_or_zip ...]
"""
import base64, copy, hashlib, io, json, os, shutil, sys, tempfile, time, traceback, urllib.request, zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
TMP = Path(tempfile.mkdtemp(prefix="forge-test-"))
os.environ["EXVIUS_EDITOR_HOME"] = str(TMP / "home")

from exvius_editor import save_io, validate, engine_check, model as M  # noqa: E402
from exvius_editor.server import Session, serve  # noqa: E402

RESULTS = []


def case(name):
    def deco(fn):
        def run(*a):
            t = time.time()
            try:
                info = fn(*a)
                RESULTS.append((name, "PASS", info or "", round(time.time() - t, 1)))
            except Exception as exc:  # noqa: BLE001
                RESULTS.append((name, "FAIL", f"{type(exc).__name__}: {exc}", round(time.time() - t, 1)))
                traceback.print_exc()
        return run
    return deco


def engine_ok(state, label):
    v = validate.check(state, CAT)
    assert v["ok"], f"{label}: built-in check failed: {v['errors'][:3]}"
    e = engine_check.run(state)
    if e.get("available"):
        assert e["ok"], f"{label}: Elvlin engine check failed: {e.get('coherence_issues') or e.get('error')}"
    return e.get("available", False)


CAT = M.Catalog()
def _bare(p):
    """The tests want a plain campaign.json. A Manage-saves export zip is unpacked to one."""
    if p.lower().endswith(".zip"):
        import zipfile, tempfile
        out = Path(tempfile.mkdtemp(prefix="forge-sample-")) / "campaign.json"
        with zipfile.ZipFile(p) as z:
            out.write_bytes(z.read("campaign.json"))
        return str(out)
    return p


SAMPLE = _bare(sys.argv[1])
EQUIP = sys.argv[2:]
assert validate.check(save_io.load_path(SAMPLE)[0], CAT)["ok"], "The first sample has to be a normal save the checker accepts (a campaign.json, or a Manage-saves .zip). The Beta QA save belongs in FORGE_BETA_SAVE."



@case("open sample save (json) + both validators")
def t_open():
    st, cont = save_io.load_path(SAMPLE)
    eng = engine_ok(st, "sample")
    return f"{len(st['roster'])} units, engine check {'ran' if eng else 'not configured'}"


@case("units: add / amount / level / LB / EX / pots / trust / form / remove")
def t_units():
    st, _ = save_io.load_path(SAMPLE)
    m = M.SaveModel(st, CAT)
    n0 = len(m.roster)
    nv = next(u for u in CAT.raw["units"] if u["f"] == "nv" and u["nvx"] >= 3 and u["k"] == 5 and u["n"] and u["stmr"])
    r = m.add_units(nv["id"], 3, "max", "max", 2, True, True, True)
    key = r["key"]
    assert len(m.roster) == n0 + 3
    g = next(x for x in m.unit_groups() if x["key"] == key)
    assert g["count"] == 3 and g["ex"] == 2 and g["level"] == nv["ml"] and g["tmr"]["state"] == "done" and g["stmr"]["state"] == "done", g
    t = g["tmr"]
    # the TMR item was granted to the bag
    kind = {21: "equipment", 22: "materia"}.get(t["kind"])
    if kind:
        assert any(x["id"] == t["id"] and x["count"] >= 3 for x in m.bag_rows(kind)), "TMR not granted"
    m.set_unit_count(key, 5)
    assert sum(1 for u in m.roster if u["master_id"] == nv["id"]) >= 5
    k2 = m.edit_unit_group(key, "level", 50)["key"]
    u = next(u for u in m.roster if m.unit_key(u) == k2)
    assert u["level"] == 50 and u["exp"] == 0 and u["total_exp"] == CAT.total_exp(nv["id"], 50) > 0
    k2 = m.edit_unit_group(k2, "lb", 1)["key"]
    k2 = m.edit_unit_group(k2, "ex", 3)["key"]
    k2 = m.edit_unit_group(k2, "pots", False)["key"]
    k2 = m.edit_unit_group(k2, "stmr", False)["key"]
    base = next(x for x in CAT.form_siblings(nv["id"]) if x["f"] == "7")
    k2 = m.edit_unit_group(k2, "form", base["id"])["key"]
    u = next(u for u in m.roster if m.unit_key(u) == k2)
    assert u["master_id"] == base["id"] and u["nv_ex_level"] == 0 and len(u["materia"]) == base["ms"] and u["level"] <= base["ml"]
    m.set_unit_count(k2, 2)
    m.remove_unit_group(k2)
    assert not any(x["key"] == k2 for x in m.unit_groups())
    # a unit in a party cannot be removed
    pid = next(iter(m.party_ids()))
    pu = next(u for u in m.roster if str(u["instance_id"]) == pid)
    res = m.remove_unit_group(m.unit_key(pu))
    assert any(str(u["instance_id"]) == pid for u in m.roster) and res.get("message"), "party unit was removed"
    # bad input is refused
    try:
        m.edit_unit_group(m.unit_key(pu), "ex", 2) if CAT.units[pu["master_id"]]["f"] not in ("nv", "nva") else None
    except M.EditError:
        pass
    for lv in (0, 99999):
        k = m.unit_key(pu)
        m.edit_unit_group(k, "level", lv)
    assert 1 <= pu["level"] <= CAT.units[pu["master_id"]]["ml"]
    engine_ok(m.s, "after unit edits")
    return f"{nv['n']} NV added/edited, party protection OK"


@case("bags: equipment / materia / items / tickets, caps, replace, remove")
def t_bags():
    st, _ = save_io.load_path(SAMPLE)
    m = M.SaveModel(st, CAT)
    eq = next(x for x in CAT.raw["equipment"] if x["n"] and x["cap"] == 999)
    r = m.add_bag("equipment", eq["id"], 5)
    r = m.set_bag("equipment", eq["id"], 5000)
    assert r["count"] == 999 and r["message"], r
    mat = next(x for x in CAT.raw["materia"] if x["n"])
    m.add_bag("materia", mat["id"], 7)
    it = next(x for x in CAT.raw["items"] if x["n"] and x["cap"] >= 9999)
    m.set_bag("item", it["id"], 12345)
    tk = next(x for x in CAT.raw["important"] if x["n"] and "ticket" in x["n"].lower())
    m.set_bag("important", tk["id"], 10)
    other = next(x for x in CAT.raw["equipment"] if x["n"] and x["id"] != eq["id"] and not m._find_bag("equipment", x["id"]))
    m.replace_bag("equipment", eq["id"], other["id"])
    assert m._find_bag("equipment", eq["id"]) is None and m._find_bag("equipment", other["id"])["count"] == 999
    m.set_bag("materia", mat["id"], 0)
    assert not any(r["id"] == mat["id"] and r["count"] == 7 for r in m.bag_rows("materia"))
    try:
        m.set_bag("equipment", "123", 1)
        raise AssertionError("unknown id accepted")
    except M.EditError:
        pass
    engine_ok(m.s, "after bag edits")
    return f"{eq['n']} capped at 999, ticket '{tk['n']}' x10, swap/remove OK"


@case("vision cards: add / level / amount / remove an equipped card")
def t_vcs():
    st, _ = save_io.load_path(SAMPLE)
    m = M.SaveModel(st, CAT)
    vc = next(x for x in CAT.raw["vision_cards"] if x["n"] and x["ml"] > 1)
    key = m.add_vcs(vc["id"], 4, "max")["key"]
    key = m.edit_vc_group(key, "level", 1)["key"]
    m.set_vc_count(key, 6)
    g = next(x for x in m.vc_groups() if x["key"] == key)
    assert g["count"] == 6
    # equip one on a unit, then remove all copies: the unit must be un-equipped
    vid = g["ids"][0]
    m.roster[0]["vision_card"] = vid
    m.set_vc_count(key, 0)
    assert m.roster[0]["vision_card"] == "" and not any(c["user_vc_id"] == vid for c in m._vcs())
    engine_ok(m.s, "after vision card edits")
    return f"{vc['n']} added x4, level/amount edits, equipped copy safely removed"


@case("espers: add / awaken / level / board / remove + ownership switches")
def t_espers():
    st, _ = save_io.load_path(SAMPLE)
    m = M.SaveModel(st, CAT)
    owned = {b["esper_id"] for b in m._beasts()}
    if len(owned) == len(CAT.espers):
        m.remove_esper(sorted(owned)[-1])
        owned = {b["esper_id"] for b in m._beasts()}
    eid = next(e for e in CAT.espers if e not in owned)
    m.set_esper(eid, add=True)
    row = next(r for r in m.esper_rows() if r["id"] == eid)
    assert row["rarity"] == row["rmax"] and row["level"] == row["ml"] and row["nodes"] == row["nodes_max"], row
    sw = CAT.espers[eid]["rar"][str(row["rarity"])]["sw"]
    if sw:
        assert sw[1] in m.s["progress"]["switches"][str(sw[0])], "ownership switch not set"
    m.set_esper(eid, rarity=1)
    m.set_esper(eid, level=5, board="clear")
    row = next(r for r in m.esper_rows() if r["id"] == eid)
    assert row["rarity"] == 1 and row["level"] == 5 and row["nodes"] == 0 and row["cp"] > 0
    try:
        m.set_esper(eid, add=True)
        raise AssertionError("duplicate esper accepted")
    except M.EditError:
        pass
    engine_ok(m.s, "after esper edits")
    m.remove_esper(eid)
    assert eid not in {b["esper_id"] for b in m._beasts()}
    engine_ok(m.s, "after esper removal")
    return f"{CAT.espers[eid]['n']} added at max, edited, removed"


@case("profile: name / rank / lapis / gil caps")
def t_profile():
    st, _ = save_io.load_path(SAMPLE)
    m = M.SaveModel(st, CAT)
    m.set_profile("lapis_free", 5_000_000_000)
    m.set_profile("gil", 123456789)
    m.set_profile("rank", 9999)
    m.set_profile("handle_name", "A very long player name here")
    p = m.profile()
    assert p["lapis_free"] == M.CURRENCY_CAP and p["gil"] == 123456789 and p["rank"] == CAT.max_rank and len(p["handle_name"]) == 14
    engine_ok(m.s, "after profile edits")
    return f"rank {p['rank']}, lapis capped at {p['lapis_free']:,}"


@case("undo / redo")
def t_undo():
    st, _ = save_io.load_path(SAMPLE)
    m = M.SaveModel(st, CAT)
    before = json.dumps(m.s, sort_keys=True)
    m.set_profile("gil", 777)
    m.add_vcs(next(iter(CAT.vision_cards)), 2)
    m.undo(); m.undo()
    assert json.dumps(m.s, sort_keys=True) == before
    m.redo()
    assert m.profile()["gil"] == 777
    return "2 undos restore the exact original; redo re-applies"


@case("save: json + Manage-saves zip, backups, manifest hash, re-validate written file")
def t_save():
    sess = Session()
    work = TMP / "work"
    work.mkdir(exist_ok=True)
    src = work / "campaign.json"
    shutil.copy(SAMPLE, src)
    st, cont = save_io.load_path(str(src))
    sess.open_state(st, cont)
    sess.model.set_profile("gil", 4242)
    r = sess.save()
    assert r["saved"] and r["backup"] and Path(r["backup"]).is_file(), r
    again = json.load(open(src))
    assert again["currencies"]["gil"] == 4242
    eng = r["validation"]["engine"]["available"]
    # save as zip
    z = work / "edited-export.zip"
    r2 = sess.save(str(z))
    assert r2["saved"], r2
    with zipfile.ZipFile(z) as zf:
        man = json.loads(zf.read("manifest.json"))
        camp = zf.read("campaign.json")
    assert man["format"] == "exvius-save-1" and man["entries"]["campaign.json"]["sha256"] == hashlib.sha256(camp).hexdigest()
    assert json.loads(camp)["currencies"]["gil"] == 4242
    # second save over the zip makes another backup and keeps the manifest valid
    sess.model.set_profile("gil", 99)
    r3 = sess.save()
    assert r3["saved"] and r3["backup"] and r3["path"] == str(z)
    # a zip that carries the client stores keeps them
    full = work / "with-stores.zip"
    with zipfile.ZipFile(full, "w") as zf:
        zf.writestr("manifest.json", json.dumps({"game": "exvius.offline", "format": "exvius-save-1", "entries": {}}))
        zf.writestr("campaign.json", src.read_bytes())
        zf.writestr("client/gamedata.xml", "<map/>")
        zf.writestr("Cocos2dxPrefsFile.xml", "<map/>")
    st, cont = save_io.load_path(str(full))
    sess.open_state(st, cont)
    sess.model.set_profile("lapis_free", 50000)
    assert sess.save()["saved"]
    with zipfile.ZipFile(full) as zf:
        names = set(zf.namelist())
    assert {"client/gamedata.xml", "Cocos2dxPrefsFile.xml", "campaign.json", "manifest.json"} <= names, names
    nb = len(list(save_io.backups_dir().iterdir()))
    return f"json + zip saved, {nb} backups, client stores kept, engine re-check {'ran' if eng else 'not configured'}"


@case("save refuses a broken save and leaves the file untouched")
def t_refuse():
    sess = Session()
    src = TMP / "work" / "refuse.json"
    shutil.copy(SAMPLE, src)
    before = src.read_bytes()
    st, cont = save_io.load_path(str(src))
    sess.open_state(st, cont)
    sess.model.s["roster"][0]["level"] = 9999          # something the UI can't produce
    sess.model.s["party"]["decks"][0]["members"].append({"member_type": 0, "disp_order": 4, "instance_id": "1"})
    r = sess.save()
    assert not r["saved"] and r["validation"]["errors"], r
    assert src.read_bytes() == before
    return f"refused with {len(r['validation']['errors'])} problems: {r['validation']['errors'][0][:70]}"


def load_equip(path):
    p = Path(path)
    files = []
    if p.is_dir():
        for n in ("units_GL.json", "itemInventory_GL.json", "espers_GL.json"):
            if (p / n).exists():
                files.append((n, (p / n).read_bytes()))
    else:
        files.append((p.name, p.read_bytes()))
    return files


@case("FFBE Equip import: merge, replace, and new save")
def t_equip():
    if not EQUIP:
        return "skipped (no Equip input given)"
    out = []
    for src in EQUIP:
        sess = Session()
        units, inv, esp, names = sess.read_equip(load_equip(src))
        # merge into the sample save
        st, cont = save_io.load_path(SAMPLE)
        sess.open_state(st, cont)
        n0 = len(sess.model.roster)
        rep = sess.model.import_equip(units, inv, esp, sess.equip_maps(), "merge", {"max_copies_per_form": 2})
        assert len(sess.model.roster) > n0 or not units
        engine_ok(sess.model.s, f"merge {Path(src).name}")
        # replace
        st, cont = save_io.load_path(SAMPLE)
        sess.open_state(st, cont)
        rep2 = sess.model.import_equip(units, inv, esp, sess.equip_maps(), "replace", {})
        engine_ok(sess.model.s, f"replace {Path(src).name}")
        # into a brand-new save, then write it as an import zip and re-check
        sess.new_save("Tester")
        rep3 = sess.model.import_equip(units, inv, esp, sess.equip_maps(), "merge", {})
        z = TMP / "work" / f"new-{Path(src).stem}.zip"
        r = sess.save(str(z))
        assert r["saved"], r["validation"]["errors"][:3]
        out.append(f"{Path(src).name}: {rep3['units_added']} units, {rep3['equipment']} equip, {rep3['materia']} materia, "
                   f"{rep3['vision_cards']} VCs, {rep3['espers']} espers (unmapped units {rep3['unmapped_units']}, items {rep3['unmapped_items']})")
    return " | ".join(out)


@case("HTTP API: token required, open, op, view, validate, art")
def t_http():
    httpd, sess, token = serve(0, "tok-123")
    import threading
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    base = f"http://127.0.0.1:{httpd.server_address[1]}"

    def post(path, body, tok=token):
        req = urllib.request.Request(base + path, data=json.dumps(body).encode(), method="POST",
                                     headers={"Content-Type": "application/json", "X-Token": tok})
        try:
            with urllib.request.urlopen(req, timeout=60) as r:
                return r.status, json.loads(r.read())
        except urllib.error.HTTPError as e:
            return e.code, None
    code, _ = post("/api/boot", {}, "wrong")
    assert code == 403
    code, j = post("/api/open", {"name": "c.json", "b64": base64.b64encode(open(SAMPLE, "rb").read()).decode()})
    assert code == 200 and j["info"]["open"]
    code, j = post("/api/op", {"op": "profile", "args": {"field": "gil", "value": 5}, "tab": "profile"})
    assert code == 200 and j["view"]["profile"]["gil"] == 5
    code, j = post("/api/view", {"tab": "units"})
    assert code == 200 and j["view"]["rows"]
    code, j = post("/api/validate", {"engine": False})
    assert code == 200 and j["ok"]
    code, j = post("/api/op", {"op": "bag_set", "args": {"kind": "equipment", "id": "1", "count": 1}})
    assert code == 400
    with urllib.request.urlopen(base + "/api/catalog?t=" + token) as r:
        assert r.status == 200
    httpd.shutdown()
    return "403 without token, edits via API OK, bad ids rejected with 400"


BETA = os.environ.get("FORGE_BETA_SAVE", "")


@case("community units: Akstar -Ultimate Summon- (810000107/810000127) in catalog, tagged, addable")
def t_community():
    u = CAT.units["810000127"]
    assert u["n"] == "Akstar -Ultimate Summon-" and u["src"] == "cm" and u.get("p") == 1, u
    assert CAT.units["810000107"]["src"] == "cm"
    st, _ = save_io.load_path(SAMPLE)
    m = M.SaveModel(st, CAT)
    m.add_units("810000127", 2)
    m.add_units("810000107", 1, "max", "max", 3)
    engine_ok(m.s, "after adding Akstar -Ultimate Summon-")
    n = sum(1 for x in CAT.raw["units"] if x["src"] == "cm")
    return f"{n} community units; 810000127 x2 + 810000107 EX3 pass both checks"


@case("Beta save: grown weapon + over-cap QA stacks are warnings; pre-existing loader issue doesn't block saving")
def t_beta():
    if not BETA:
        return "skipped (FORGE_BETA_SAVE not set)"
    sess = Session()
    work = TMP / "work"
    work.mkdir(exist_ok=True)
    z = work / "beta.zip"
    shutil.copy(BETA, z)
    st, cont = save_io.load_path(str(z))
    v = sess.open_state(st, cont)["validation"]
    assert v["ok"], v["errors"][:3]
    assert any("grown weapon 1520000001" in w for w in v["warnings"])
    g = [x for x in sess.model.unit_groups() if x["mid"] == "810000127"]
    assert g, "Akstar -Ultimate Summon- row missing"
    sess.model.add_units("810000127", 1)
    r = sess.save()
    assert r["saved"], r["validation"]["errors"][:3]
    eng = r["validation"]["engine"]
    if eng["available"]:
        assert eng["baseline_only"], eng
        # everything except the pre-existing grown weapon passes Elvlin's loader
        st2, _ = save_io.load_path(str(z))
        for u in st2["roster"]:
            if (u.get("equipment") or {}).get("1") == "1520000001":
                u["equipment"]["1"] = "0"
        e = engine_check.run(st2)
        assert e["ok"], e.get("coherence_issues") or e.get("error")
        return f"saved with Akstar x{g[0]['count'] + 1}; loader passes once the grown weapon slot is cleared ({e['projected_units']} units)"
    return "saved (engine not configured)"


@case("Add Random Vision: rolls never touch the save; kept units commit in one undo step")
def t_random():
    st, _ = save_io.load_path(SAMPLE)
    m = M.SaveModel(st, CAT)
    before = json.dumps(m.s, sort_keys=True)
    r = m.roll_units(20, [7], ["cm"], None, seed=7)
    assert json.dumps(m.s, sort_keys=True) == before and len(r["picked"]) == 20
    assert all(CAT.units[x]["src"] == "cm" and CAT.units[x]["r"] == 7 and not CAT.units[x]["sp"] for x in r["picked"])
    kept = r["picked"][::2]
    n0 = len(m.roster)
    m.add_units_many(kept)
    assert len(m.roster) == n0 + len(kept)
    engine_ok(m.s, "after random adds")
    m.undo()
    assert len(m.roster) == n0
    whole = M.SaveModel(save_io.load_path(SAMPLE)[0], CAT).roll_units(100, None, None, None, seed=3)
    return f"pool {r['pool']} community 7★; {len(kept)} kept added + undone; any-filter pool {whole['pool']}"


@case("Merge Up: preview changes nothing; approve follows the game's awakening chain and passes the loader")
def t_merge():
    st, _ = save_io.load_path(SAMPLE)
    m = M.SaveModel(st, CAT)
    before = json.dumps(m.s, sort_keys=True)
    p = m.merge_plan({})["lines"]
    assert json.dumps(m.s, sort_keys=True) == before
    awk = CAT.raw["awk"]
    for x in p:
        mid = x["start"]
        for s in x["steps"]:
            assert awk[s["from"]][0] == s["to"]
        assert x["end"] in CAT.units
    copies = [x for x in p if x["uses_copies"]]
    if not copies:
        return f"{len(p)} lines, none with spare copies"
    n0 = len(m.roster)
    r = m.merge_apply([x["line"] for x in copies], {})
    assert len(m.roster) == n0 - r["removed"]
    party = m.party_ids()
    engine_ok(m.s, "after merge")
    m.undo()
    assert json.dumps(m.s, sort_keys=True) == before
    return f"{len(copies)} merges using {r['removed']} copies; loader OK; undo restores"


@case("Ownership: every rarity / 7-star / NV form of a character counts as owned (family match)")
def t_owned():
    st, _ = save_io.load_path(SAMPLE)
    m = M.SaveModel(st, CAT)
    fam = m.owned_families()
    assert sum(fam.values()) == len(m.roster)
    lines = {}
    for u in CAT.units.values():
        lines.setdefault(u["line"], []).append(u["id"])
    line = next(l for l, ids in lines.items() if len(ids) >= 3 and l not in fam and CAT.units[ids[0]].get("n"))
    ids = sorted(lines[line])
    assert all(CAT.family(i) == line for i in ids)
    m.add_units(ids[-1], count=2)
    fam2 = m.owned_families()
    assert fam2[line] == 2, fam2.get(line)
    assert all(fam2.get(CAT.family(i)) == 2 for i in ids)
    return f"line {line} ({CAT.units[ids[0]]['n']}): {len(ids)} forms share one family; adding 2 of the top form = Owned x2 on every form"


@case("Pinning: units added this session sort to the top, newest first; toggle off and clear work")
def t_pins():
    st, _ = save_io.load_path(SAMPLE)
    m = M.SaveModel(st, CAT)
    pick = [u["id"] for u in CAT.units.values() if u.get("n") and not u.get("sp") and u["f"] == "base"][:3]
    first = m.unit_groups()[0]["key"]
    ka = m.add_units(pick[0])["key"]
    kb = m.add_units_many([pick[1], pick[2]])["key"]
    g = m.unit_groups()
    assert g[0]["key"] == kb and ka in [x["key"] for x in g[:3]]
    news = [x["new"] for x in g if x["new"]]
    assert news == sorted(news, reverse=True) and not g[len(news)]["new"]
    assert m.recent_mids()[0] == pick[2]
    m.set_pin(False)
    assert m.unit_groups()[0]["key"] == first
    m.set_pin(True)
    m.clear_recent()
    assert not any(x["new"] for x in m.unit_groups()) and m.unit_groups()[0]["key"] == first
    return f"{len(news)} new rows pinned newest-first; pin off restores game order; clear removes NEW"


@case("Equipment data: +N upgrade stages labelled, identical twins merged, stats/passives present")
def t_equip_data():
    eq = {x["id"]: x for x in CAT.raw["equipment"]}
    bs = sorted(i for i, x in eq.items() if x.get("n") == "Bastard Sword (FFXVI)")
    assert bs == ["302028000", "302028100", "302028200", "302028300", "302028400"]
    assert [eq[i].get("up", 0) for i in bs] == [0, 1, 2, 3, 4]
    assert [eq[i]["st"][2] for i in bs] == [96, 130, 164, 198, 232]
    dups = [x for x in eq.values() if x.get("dup")]
    for x in dups:
        o = eq[x["dup"]]
        assert o["n"] == x["n"] and o["st"] == x["st"] and not o.get("dup")
    det = json.load(open(ROOT / "exvius_editor" / "data" / "unit_details.json", encoding="utf-8"))
    assert det["equip"]["302028400"]["pa"] and det["units"]
    return f"Bastard Sword = base + 4 upgrade stages; {len(dups)} identical twins merged; {len(det['units'])} units with stats"


for t in (t_open, t_units, t_bags, t_vcs, t_espers, t_profile, t_undo, t_save, t_refuse, t_equip, t_http, t_community, t_beta, t_random, t_merge, t_owned, t_pins, t_equip_data):
    t()
print("\n" + "=" * 100)
for name, st, info, sec in RESULTS:
    print(f"{st}  {name}  ({sec}s)\n      {info}")
fails = sum(1 for r in RESULTS if r[1] != "PASS")
print(f"\n{len(RESULTS) - fails}/{len(RESULTS)} passed. Engine check configured: {bool(engine_check.configured(None, None))}")
json.dump([dict(zip(("test", "result", "detail", "seconds"), r)) for r in RESULTS], open(ROOT / "tests" / "last_results.json", "w"), indent=1)
shutil.rmtree(TMP, ignore_errors=True)
sys.exit(1 if fails else 0)
