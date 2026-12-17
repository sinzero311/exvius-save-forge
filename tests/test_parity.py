#!/usr/bin/env python3
"""Tests for the v1.0.5 parity features (point bank, unit copies, rank EXP, raw file editor, APK check, backups, name list,
direct phone access with a fake adb). Usage: python tests/test_parity.py <sample_save.json> [more saves...]
Set EXVIUS_ENGINE_SRC / EXVIUS_ENGINE_DATA to also run Elvlin's own loader on every written file."""
import base64, copy, json, os, shutil, stat, subprocess, sys, tempfile, threading, time, traceback, urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
TMP = Path(tempfile.mkdtemp(prefix="forge-parity-"))
os.environ["EXVIUS_EDITOR_HOME"] = str(TMP / "home")
FAKE = TMP / "fakebin"; FAKE.mkdir()
(FAKE / "adb").write_text('#!/bin/sh\nexec python3 "' + str(ROOT / "tests" / "fake_adb.py") + '" "$@"\n')
(FAKE / "adb").chmod(0o755)
os.environ["PATH"] = str(FAKE) + os.pathsep + os.environ["PATH"]
os.environ["FAKE_ADB_ROOT"] = str(TMP / "phone")

from exvius_editor import save_io, validate, engine_check, model as M, apkcheck, names as NM, adb  # noqa: E402
from exvius_editor.server import Session, serve  # noqa: E402

CAT = M.Catalog()
def _bare(p):
    """The tests want a plain campaign.json. A Manage-saves export zip is unpacked to one."""
    if str(p).lower().endswith(".zip"):
        import zipfile
        out = TMP / ("sample-" + str(abs(hash(p)) % 10**6) + ".json")
        with zipfile.ZipFile(p) as z:
            out.write_bytes(z.read("campaign.json"))
        return str(out)
    return str(p)


SAVES = [_bare(p) for p in sys.argv[1:]]
# A sample the built-in checker already refuses (for example the Beta QA save) goes to the back, so the first sample is always a clean one.
def _clean(p):
    st = save_io.load_path(p)[0]
    if not validate.check(st, CAT)["ok"]:
        return 1
    e = engine_check.run(st)
    return 1 if e.get("available") and (e.get("coherence_issues") or e.get("error")) else 0


SAVES.sort(key=_clean)
assert SAVES, "give at least one campaign.json (or Manage-saves .zip) as a sample"
RESULTS = []
APK = os.environ.get("FORGE_TEST_APK") or ""
if not APK:
    _found = sorted((ROOT / "public").glob("ExviusSaveForge-v*.apk"), key=lambda f: f.stat().st_mtime)
    APK = str(_found[-1]) if _found else ""
os.environ["FAKE_ADB_APK"] = str(APK)


def case(name):
    def deco(fn):
        def run(*a):
            t = time.time()
            try:
                RESULTS.append((name, "PASS", fn(*a) or "", round(time.time() - t, 1)))
            except Exception as exc:  # noqa: BLE001
                RESULTS.append((name, "FAIL", f"{type(exc).__name__}: {exc}", round(time.time() - t, 1)))
                traceback.print_exc()
        return run
    return deco


def both_ok(state, label, base=None):
    """Both checkers. 'base' = the untouched original: problems it already had (like the known grown-weapon one) don't count."""
    v = validate.check(state, CAT)
    assert v["ok"], f"{label}: {v['errors'][:3]}"
    e = engine_check.run(state)
    if e.get("available"):
        known = set(engine_check.run(load(base)).get("coherence_issues") or []) if base else set()
        new = [i for i in (e.get("coherence_issues") or []) if i not in known]
        assert not new and (not e.get("error") or known), f"{label}: Elvlin loader says {new or e.get('error')}"
    return e.get("available", False)


def load(p):
    return save_io.load_path(p)[0]


httpd, SESS, TOKEN = serve(0)
PORT = httpd.server_address[1]
threading.Thread(target=httpd.serve_forever, daemon=True).start()


def call(path, body=None):
    req = urllib.request.Request(f"http://127.0.0.1:{PORT}{path}", data=json.dumps(body or {}).encode(), headers={"X-Token": TOKEN, "Content-Type": "application/json"})
    try:
        return json.load(urllib.request.urlopen(req))
    except urllib.error.HTTPError as exc:
        return json.load(exc)


def fresh(p):
    st, cont = save_io.load_path(p)
    SESS.open_state(st, cont)
    return SESS.model


@case("point bank: edit, presets, big numbers, round trip through save + both loaders (every sample save)")
def t_bank():
    out = []
    for p in SAVES:
        m = fresh(p)
        before = json.dumps(m.s.get("exvius_unit_points"), sort_keys=True)
        v = m.bank_view()
        assert len(v["rows"]) == 14 and all(isinstance(r["value"], str) for r in v["rows"])
        m.set_bank("XeRVw3s2", "9,000,000,000,000")
        m.set_bank("LD4UJaf0", 12345)
        m.bank_preset("ninety", ["jWS57HG3"])
        b0 = m.s["exvius_unit_points"]["banks"]["0"]
        assert b0["XeRVw3s2"] == 9_000_000_000_000 and b0["LD4UJaf0"] == 12345 and b0["jWS57HG3"] == M.PRESET_MAX * 9 // 10
        m.bank_preset("max"); assert all(b0[t] == 2_147_483_647 == M.PRESET_MAX for t in M.POINT_TOKENS)
        m.bank_preset("zero"); assert all(b0[t] == 0 for t in M.POINT_TOKENS)
        for bad in ("-5", "abc", "", "1.5"):
            try: m.set_bank("XeRVw3s2", bad); raise AssertionError("accepted " + bad)
            except M.EditError: pass
        try: m.set_bank("nope", 1); raise AssertionError("accepted bad token")
        except M.EditError: pass
        m.set_bank("XeRVw3s2", 10**30); assert m.s["exvius_unit_points"]["banks"]["0"]["XeRVw3s2"] == M.INT64_MAX   # clamped
        m.bank_preset("ninety")
        assert validate.check(m.s, CAT)["ok"]
        SESS.container = {"kind": "json", "path": str(TMP / "bank-out.json"), "name": "bank-out.json"}
        r = SESS.save(str(TMP / "bank-out.json"), "json")
        assert r["saved"], r
        st2 = load(str(TMP / "bank-out.json"))
        eng = both_ok(st2, p, p)
        assert st2["exvius_unit_points"]["banks"]["0"]["XeRVw3s2"] == M.PRESET_MAX * 9 // 10
        other = {k: v for k, v in (json.loads(before) or {}).get("banks", {}).items() if k != "0"}
        assert {k: v for k, v in st2["exvius_unit_points"]["banks"].items() if k != "0"} == other, "series banks must be untouched"
        out.append(f"{Path(p).parent.name[:18]}: ok (engine {'ran' if eng else 'off'})")
    return "; ".join(out)


@case("point bank: a broken bank is refused by the save check")
def t_bank_bad():
    m = fresh(SAVES[0])
    m.s.setdefault("exvius_unit_points", {"banks": {"0": {}}})["banks"]["0"]["XeRVw3s2"] = -1
    assert not validate.check(m.s, CAT)["ok"]
    m.s["exvius_unit_points"]["banks"]["0"]["XeRVw3s2"] = 2**63
    assert not validate.check(m.s, CAT)["ok"]
    return "negative and over-int64 values refused"


@case("rank: EXP editable and clamped to the rank's range")
def t_rank():
    m = fresh(SAVES[0])
    p = m.set_profile("rank", 30); assert p["rank_exp"] == 0 and p["rank_exp_max"] > 0
    p = m.set_profile("rank_exp", 77); assert p["rank_exp"] == 77
    p = m.set_profile("rank_exp", 10**9); assert p["rank_exp"] == p["rank_exp_max"]
    assert validate.check(m.s, CAT)["ok"]
    return f"rank 30 exp max {p['rank_exp_max']}"


@case("unit copies: search by name / instance id / master id; edit level, EXP, LB, LB EXP, EX; clone (with and without gear); undo")
def t_copies():
    m = fresh(SAVES[0])
    n0 = len(m.roster)
    u = next(x for x in m.roster if CAT.units[x["master_id"]]["lb"] and CAT.units[x["master_id"]]["ml"] > 50)
    iid, mid = u["instance_id"], u["master_id"]
    name = CAT.units[mid]["n"]
    for q in (name, iid, mid, name.upper()):
        assert any(r["iid"] == iid for r in m.find_copies(q, 500)["rows"]), q
    assert m.find_copies("zzzzqqq")["total"] == 0
    r = m.set_copy(iid, {"level": 40}); assert r["level"] == 40 and r["exp"] == 0
    r = m.set_copy(iid, {"exp": 123}); assert r["exp"] == 123 and r["total_exp"] == CAT.total_exp(mid, 40) + 123
    r = m.set_copy(iid, {"exp": 10**9}); assert r["exp"] == r["exp_max"]
    r = m.set_copy(iid, {"lb": 2, "lb_exp": 31}); assert (r["lb"], r["lb_exp"]) == (2, 31)
    assert validate.check(m.s, CAT)["ok"], validate.check(m.s, CAT)["errors"][:3]
    r = m.set_copy(iid, {"level": "max"}); assert r["level"] == r["ml"] and r["exp"] == 0
    nv = next((x for x in m.roster if CAT.units[x["master_id"]]["f"] in ("nv", "nva") and CAT.units[x["master_id"]]["nvx"]), None)
    if nv:
        assert m.set_copy(nv["instance_id"], {"ex": 2})["ex"] == 2
    try:
        m.set_copy(iid, {"ex": 1})
        if CAT.units[mid]["f"] not in ("nv", "nva"): raise AssertionError("EX on a non-NV unit was accepted")
    except M.EditError: pass
    geared = next((x for x in m.roster if x.get("equipment") and any(str(v) not in ("", "0") for v in x["equipment"].values())), None)
    c = m.clone_copy(iid, 3); assert c["added"] == 3 and len(m.roster) == n0 + 3
    clone = next(x for x in m.roster if x["instance_id"] == c["ids"][0]); assert clone["level"] == m.roster[m.roster.index(u)]["level"] and clone["lb_level"] == u["lb_level"]
    gnote = ""
    if geared:
        c2 = m.clone_copy(geared["instance_id"], 1, False); cl = next(x for x in m.roster if x["instance_id"] == c2["ids"][0]); assert not cl["equipment"]
        c3 = m.clone_copy(geared["instance_id"], 1, True); cl = next(x for x in m.roster if x["instance_id"] == c3["ids"][0]); assert cl["equipment"] == geared["equipment"] and not cl["vision_card"]
        gnote = "; gear clone ok"
    ids = [x["instance_id"] for x in m.roster]; assert len(ids) == len(set(ids)), "instance ids must stay unique"
    assert m.s["counts"]["unit"] == len(m.roster)
    SESS.container = {"kind": "json", "path": str(TMP / "copies-out.json"), "name": "copies-out.json"}
    assert SESS.save(str(TMP / "copies-out.json"), "json")["saved"]
    eng = both_ok(load(str(TMP / "copies-out.json")), "copies")
    while m.undo_stack: m.undo()
    assert len(m.roster) == n0
    return f"edit+clone saved, engine {'ran' if eng else 'off'}, undo restores {n0} units{gnote}"


@case("raw file editor: check / apply / refuse bad JSON / refuse a save-breaking edit / section edit / too-big whole file")
def t_raw():
    fresh(SAVES[0])
    r = call("/api/raw/get", {"section": "currencies"}); assert "lapis_free" in r["text"]
    sec = json.loads(r["text"]); sec["gil"] = 4242
    c = call("/api/raw/check", {"text": json.dumps(sec), "section": "currencies"}); assert c["ok"] and c["valid_json"]
    a = call("/api/raw/apply", {"text": json.dumps(sec), "section": "currencies"}); assert a["applied"], a
    assert SESS.model.s["currencies"]["gil"] == 4242
    bad = call("/api/raw/check", {"text": '{"a": 1,', "section": "currencies"}); assert not bad["ok"] and bad["valid_json"] is False and "line" in bad["errors"][0]
    sec["gil"] = -5
    a = call("/api/raw/apply", {"text": json.dumps(sec), "section": "currencies"}); assert not a["applied"] and not a["ok"]
    assert SESS.model.s["currencies"]["gil"] == 4242, "a refused edit must not change the save"
    whole = call("/api/raw/get", {}); 
    if not whole.get("too_big"):
        st = json.loads(whole["text"]); st["rank"]["nrg"] = 55
        assert call("/api/raw/apply", {"text": json.dumps(st)})["applied"]
        assert SESS.model.s["rank"]["nrg"] == 55
        brk = json.loads(whole["text"]); brk["roster"][0]["level"] = 9999
        assert not call("/api/raw/apply", {"text": json.dumps(brk)})["applied"]
    assert not call("/api/raw/apply", {"text": "[1,2]"})["applied"]
    SESS.model.undo()
    m = SESS.model
    SESS.container = {"kind": "json", "path": str(TMP / "raw-out.json"), "name": "raw-out.json"}
    assert SESS.save(str(TMP / "raw-out.json"), "json")["saved"]
    both_ok(load(str(TMP / "raw-out.json")), "raw")
    import exvius_editor.server as S2
    old = S2.RAW_FULL_LIMIT; S2.RAW_FULL_LIMIT = 1000
    try: assert call("/api/raw/get", {}).get("too_big")
    finally: S2.RAW_FULL_LIMIT = old
    return "section + whole-file edits applied, bad ones refused and the save untouched"


@case("APK check: matches Android's own aapt2 + apksigner; compare rules")
def t_apk():
    bt = os.environ.get("ANDROID_ROOT", "/opt/android") + "/sdk/build-tools/35.0.0"
    info = apkcheck.inspect(APK)
    assert not info["error"], info
    out = subprocess.run([bt + "/aapt2", "dump", "badging", APK], capture_output=True, text=True).stdout
    assert f"name='{info['package']}' versionCode='{info['versionCode']}' versionName='{info['versionName']}'" in out
    assert f"minSdkVersion:'{info['minSdk']}'" in out and f"targetSdkVersion:'{info['targetSdk']}'" in out
    assert ("application-debuggable" in out) == info["debuggable"]
    env = dict(os.environ, JAVA_HOME=os.environ.get("ANDROID_ROOT", "/opt/android") + "/jdk", PATH=os.environ.get("ANDROID_ROOT", "/opt/android") + "/jdk/bin:" + os.environ["PATH"])
    sg = subprocess.run([bt + "/apksigner", "verify", "--print-certs", APK], capture_output=True, text=True, env=env).stdout
    assert info["signers"][0]["sha256"] in sg, (info["signers"], sg[:300])
    import hashlib
    assert info["sha256"] == hashlib.sha256(Path(APK).read_bytes()).hexdigest()
    dbg = "/tmp/apktest/v1only-debuggable.apk"
    res = "main APK matches aapt2/apksigner"
    if os.path.exists(dbg):
        d = apkcheck.inspect(dbg); assert d["debuggable"] and d["schemes"] == ["v1"] and d["signers"][0]["sha256"] != info["signers"][0]["sha256"]
        cm = apkcheck.compare(d, info); assert cm["verdict"] == "blocked"
        res += "; v1-only debug APK read; different signer -> blocked"
    assert apkcheck.compare(info, info)["verdict"] == "ok"
    older = dict(info, versionCode=info["versionCode"] - 1); assert apkcheck.compare(older, info)["verdict"] == "blocked"
    assert apkcheck.compare(dict(info, package="other.app"), info)["verdict"] == "blocked"
    junk = TMP / "junk.apk"; junk.write_bytes(b"not a zip"); assert apkcheck.inspect(str(junk))["error"]
    r = call("/api/apk/inspect", {"path": APK}); assert r["apk"]["package"] == info["package"]
    r = call("/api/apk/inspect", {"b64": base64.b64encode(Path(APK).read_bytes()).decode(), "name": "x.apk"}); assert r["apk"]["sha256"] == info["sha256"]
    return res


@case("phone (fake adb): detect game, run-as check, pull save, push save with backup + checksum, release build refused politely, APK compare with installed")
def t_phone():
    ph = TMP / "phone"; (ph / "app" / adb.GAME_PACKAGE / "files/exvius/state").mkdir(parents=True)
    (ph / "app" / adb.GAME_PACKAGE / "files/exvius/data/static/text_decoded").mkdir(parents=True)
    src = Path(SAVES[0]); orig = src.read_bytes()
    (ph / "app" / adb.GAME_PACKAGE / adb.SAVE_PATH).write_bytes(orig)
    d = call("/api/adb/devices"); assert d["devices"][0]["serial"] == "FAKE123"
    st = call("/api/adb/status", {"serial": "FAKE123"}); assert st["ok"] and st["pkg"] == adb.GAME_PACKAGE and adb.GAME_PACKAGE in st["found"], st
    r = call("/api/adb/pull_direct", {"serial": "FAKE123", "pkg": adb.GAME_PACKAGE}); assert r["validation"]["ok"], r.get("error")
    assert call("/api/view", {"tab": "units"})["view"]["rows"]
    call("/api/op", {"op": "profile", "args": {"field": "gil", "value": 777}})
    call("/api/op", {"op": "bank_set", "args": {"token": "XeRVw3s2", "value": "5000"}})
    s = call("/api/adb/push_direct", {"serial": "FAKE123", "pkg": adb.GAME_PACKAGE}); assert s["sent"] and s["verified"], s
    assert s["backup"] and Path(s["backup"]).read_bytes() == orig, "phone's old save must be backed up byte for byte"
    on_phone = json.loads((ph / "app" / adb.GAME_PACKAGE / adb.SAVE_PATH).read_bytes())
    assert on_phone["currencies"]["gil"] == 777 and on_phone["exvius_unit_points"]["banks"]["0"]["XeRVw3s2"] == 5000
    assert (ph / "stopped").exists() and not (ph / "app" / adb.GAME_PACKAGE / (adb.SAVE_PATH + ".forge-new")).exists()
    both_ok(on_phone, "phone copy")
    bad = call("/api/adb/status", {"serial": "FAKE123", "pkg": "com.nobody.here"}); assert not bad["ok"] and "isn't installed" in bad["message"]
    inj = call("/api/adb/status", {"serial": "FAKE123", "pkg": "a;rm -rf /"}); assert not inj["ok"]
    inst = call("/api/apk/installed", {"serial": "FAKE123", "pkg": adb.GAME_PACKAGE})["apk"]; assert inst["package"] == "io.github.exviussaveforge"
    cmp = call("/api/apk/compare", {"new": apkcheck.inspect(APK), "installed": inst}); assert cmp["verdict"] == "ok"
    os.environ["FAKE_ADB_RELEASE"] = "1"
    try:
        rel = call("/api/adb/status", {"serial": "FAKE123"}); assert not rel["ok"] and "release" in rel["message"].lower(), rel
        pr = call("/api/adb/pull_direct", {"serial": "FAKE123", "pkg": adb.GAME_PACKAGE}); assert "error" in pr
    finally:
        del os.environ["FAKE_ADB_RELEASE"]
    return "pull/push/backup/verify OK against a FAKE adb (no real phone was available)"


@case("phone push safety: no good backup of the phone's current save -> refused, nothing touched (missing, unreadable, corrupt, empty) and the normal case still works")
def t_push_safety():
    ph = TMP / "phone2"; shutil.rmtree(ph, ignore_errors=True)
    os.environ["FAKE_ADB_ROOT"] = str(ph)
    save = ph / "app" / adb.GAME_PACKAGE / adb.SAVE_PATH
    save.parent.mkdir(parents=True)
    orig = Path(SAVES[0]).read_bytes()
    mine = TMP / "send.json"; mine.write_bytes(orig.replace(b'"gil": ', b'"gil": ', 1))
    bdir = TMP / "push-backups"; shutil.rmtree(bdir, ignore_errors=True)
    def attempt():
        return adb.push_save("FAKE123", adb.GAME_PACKAGE, str(mine), str(bdir))
    def untouched(label, expect_bytes):
        assert not (ph / "stopped").exists(), label + ": the game must not even be stopped"
        got = save.read_bytes() if save.exists() else None
        assert got == expect_bytes, label + ": the phone's file changed"
        assert not (bdir.exists() and any(bdir.iterdir())), label + ": no backup file should have been written for a refused push"
        assert not (ph / "phone" / "data/local/tmp/forge_campaign_push.json").exists(), label + ": nothing should have been copied to the phone"
    try:
        # 1. no save on the phone at all (cat fails)
        try: attempt(); raise AssertionError("pushed with no phone save")
        except adb.PushRefused as e:
            assert "Nothing was sent" in str(e) and "What to do" in str(e), str(e)
        untouched("missing", None)
        # 2. unreadable (permission denied)
        save.write_bytes(orig); os.environ["FAKE_ADB_UNREADABLE"] = "1"
        try: attempt(); raise AssertionError("pushed with an unreadable phone save")
        except adb.PushRefused as e:
            assert "couldn't be read" in str(e) and "backed up" in str(e), str(e)
        finally: del os.environ["FAKE_ADB_UNREADABLE"]
        untouched("unreadable", orig)
        # 3. corrupt and 4. empty
        for label, junk in (("corrupt", b"\x00\xffnot json at all"), ("empty", b"")):
            save.write_bytes(junk)
            try: attempt(); raise AssertionError("pushed over a " + label + " phone save")
            except adb.PushRefused as e:
                assert "empty or damaged" in str(e) and "What to do" in str(e), str(e)
            untouched(label, junk)
        # 5. through the HTTP API the person sees the plain-English reason, not a crash
        save.write_bytes(b"garbage")
        call("/api/open", {"path": SAVES[0]})
        r = call("/api/adb/push_direct", {"serial": "FAKE123", "pkg": adb.GAME_PACKAGE})
        assert not r.get("sent") and "Nothing was sent" in json.dumps(r), r
        assert save.read_bytes() == b"garbage"
        # 6. normal case: readable good save -> backed up byte for byte, then sent and verified
        save.write_bytes(orig)
        res = attempt()
        assert res["verified"] and Path(res["backup"]).read_bytes() == orig and save.read_bytes() == mine.read_bytes()
        # 7. a second push in the same minute never overwrites the first backup
        res2 = attempt(); assert res2["backup"] != res["backup"] and Path(res["backup"]).read_bytes() == orig
        # 8. no backup folder given -> refused
        try: adb.push_save("FAKE123", adb.GAME_PACKAGE, str(mine), None); raise AssertionError("pushed with no backup folder")
        except adb.PushRefused: pass
    finally:
        os.environ["FAKE_ADB_ROOT"] = str(TMP / "phone")
    return "refused (nothing touched) for: missing, unreadable, corrupt, empty, no backup folder; normal push backed up byte for byte and verified"


@case("raw file editor: NaN / Infinity refused, duplicate names warned")
def t_raw_strict():
    fresh(SAVES[0]); call("/api/open", {"path": SAVES[0]})
    sec = call("/api/raw/get", {"section": "currencies"})["text"]
    for tok in ("NaN", "Infinity", "-Infinity"):
        bad = sec.replace(sec.split(":", 1)[1].split(",")[0].split("\n")[0], " " + tok, 1)
        assert tok in bad
        c = call("/api/raw/check", {"text": bad, "section": "currencies"})
        assert c["valid_json"] is False and not c["ok"] and tok in json.dumps(c["errors"]), c
        a = call("/api/raw/apply", {"text": bad, "section": "currencies"}); assert not a["applied"]
    obj = json.loads(sec); first = next(iter(obj))
    dup = sec.rstrip().rstrip("}") + ', "' + first + '": ' + json.dumps(obj[first]) + "\n}"
    c = call("/api/raw/check", {"text": dup, "section": "currencies"})
    assert c["valid_json"] and c["ok"] and any("more than once" in w and first in w for w in c["warnings"]), c
    clean = call("/api/raw/check", {"text": sec, "section": "currencies"})
    assert not any("more than once" in w for w in clean["warnings"])
    return "NaN, Infinity and -Infinity refused with a plain message; a repeated name gives a warning; clean text gives none"


@case("desktop backups: only the newest 12 editor backups are kept; phone-save backups are never deleted")
def t_prune():
    old_home = os.environ["EXVIUS_EDITOR_HOME"]
    os.environ["EXVIUS_EDITOR_HOME"] = str(TMP / "prune-home")
    try:
        bd = save_io.backups_dir()
        keep_me = bd / "Phone save before sending (Dec 1 2026, 1.00 PM).json"; keep_me.write_text("{}")
        src = TMP / "Prune Test.json"; src.write_text("{}")
        for i in range(15):
            src.write_text(json.dumps({"n": i}))        # each backup holds its own number, so we can tell which survived
            save_io.backup_file(str(src), "before-save" if i % 2 else "as-opened"); time.sleep(0.03)
        mine = [f for f in bd.iterdir() if " - backup " in f.name]
        assert len(mine) == save_io.KEEP_BACKUPS == 12, len(mine)
        left = sorted(json.loads(f.read_text())["n"] for f in mine)
        assert left == list(range(3, 15)), "the oldest 3 must go and the newest 12 stay, got " + str(left)
        assert keep_me.exists(), "a phone-save backup must never be pruned"
    finally:
        os.environ["EXVIUS_EDITOR_HOME"] = old_home
    return "15 backups made, 12 newest kept, oldest 3 removed, phone backup untouched"


@case("game names: parse tables, apply (blank filled, differing renamed, unknown counted), cache persists, same data = no changes")
def t_names():
    data = Path(os.environ.get("EXVIUS_ENGINE_DATA", "/nonexistent"))
    if not (data / "text_decoded").is_dir():
        return "skipped (no decoded data folder)"
    cat2 = M.Catalog()
    names = NM.from_folder(str(data))
    rep = NM.apply(cat2, names)
    assert rep["total"] > 10000 and rep["renamed"] == 0 and rep["filled"] == 0, rep
    # a pretend newer game: rename one unit, add one unit the editor doesn't know
    custom = TMP / "newdata" / "text_decoded"; custom.mkdir(parents=True)
    uid = "100000102"
    (custom / "F_TEXT_UNITS_NAME.ndjson").write_text(json.dumps({"key": "MST_UNIT_NAME_" + uid, "v": ["Rain (Renamed)", "x"]}) + "\n" + json.dumps({"key": "MST_UNIT_NAME_999999999", "v": ["Brand New Hero", "x"]}) + "\n")
    (custom / "F_TEXT_ITEM_NAME.ndjson").write_text(json.dumps({"key": "MST_ITEM_NAME_101000100", "v": ["Super Potion", "x"]}) + "\n")
    r = call("/api/names/refresh", {"folder": str(TMP / "newdata")})["report"]
    assert r["renamed"] == 2 and r["unknown"] == 1, r
    cat = json.loads(__import__("gzip").decompress(SESS.catalog_gz)); assert next(u for u in cat["units"] if u["id"] == uid)["n"] == "Rain (Renamed)"
    assert SESS.cat.items["101000100"]["n"] == "Super Potion"
    s2 = Session(); assert s2.cat.units[uid]["n"] == "Rain (Renamed)", "cache is applied at start-up"
    assert call("/api/names/status")["cached"]
    try: call("/api/names/refresh", {"folder": str(TMP)}).get("error") or (_ for _ in ()).throw(AssertionError("accepted a folder without tables"))
    except StopIteration: pass
    # phone path
    ph = TMP / "phone" / "app" / adb.GAME_PACKAGE / "files/exvius/data/static/text_decoded"; ph.mkdir(parents=True, exist_ok=True)
    shutil.copy(custom / "F_TEXT_UNITS_NAME.ndjson", ph / "F_TEXT_UNITS_NAME.ndjson")
    r = call("/api/names/refresh", {"serial": "FAKE123", "pkg": adb.GAME_PACKAGE})["report"]; assert r["total"] == 2
    return f"folder + phone refresh OK ({rep['total']} names parsed from real tables)"


@case("backups: plain-English names, listed newest first; opening one works")
def t_backups():
    m = fresh(SAVES[0])
    p = TMP / "Backup Test.json"; p.write_bytes(Path(SAVES[0]).read_bytes())
    SESS.container = {"kind": "json", "path": str(p), "name": p.name}
    m.set_profile("gil", 5)
    r = SESS.save(str(p), "json"); assert r["saved"] and r["backup"]
    name = Path(r["backup"]).name
    assert name.startswith("Backup Test - backup ") and "(before saving)" in name and not any(ch.isdigit() and len(name.split(".")[0]) > 40 for ch in ""), name
    assert not __import__("re").search(r"\d{8}-\d{6}", name), "no timestamp-style names"
    lst = call("/api/backups")["files"]; assert any(f["name"] == name for f in lst)
    again = call("/api/open", {"path": r["backup"]}); assert again["validation"]["ok"]
    return name


@case("web build: Python modules import without the desktop-only pieces and the web session serves the new endpoints")
def t_web():
    from exvius_editor import webapi
    webapi.S = None
    st = load(SAVES[0])
    b64 = base64.b64encode(json.dumps(st).encode()).decode()
    assert "error" not in json.loads(webapi.handle("/api/open", json.dumps({"name": "x.json", "b64": b64})))
    assert json.loads(webapi.handle("/api/view", json.dumps({"tab": "bank"})))["view"]["bank"]["rows"]
    assert json.loads(webapi.handle("/api/copies", json.dumps({"q": "", "limit": 5})))["copies"]["rows"]
    assert json.loads(webapi.handle("/api/raw/get", json.dumps({"section": "rank"})))["text"]
    shutil.copy(APK, TMP / "t.apk")
    assert "error" in json.loads(webapi.handle("/api/apk/inspect", json.dumps({"path": str(TMP / "t.apk")}))), "web must only read from the in-page file area"
    os.makedirs("/tmp/forge-apk", exist_ok=True); shutil.copy(APK, "/tmp/forge-apk/t.apk")
    r = json.loads(webapi.handle("/api/apk/inspect", json.dumps({"path": "/tmp/forge-apk/t.apk"})))
    assert r["apk"]["package"] == "io.github.exviussaveforge" and not os.path.exists("/tmp/forge-apk/t.apk")
    return "ok"


@case("vision packs: a pack with the wrong shape is skipped with a log line, never a crash")
def t_vision_shape():
    import io, contextlib
    from exvius_editor import vision_catalog as VC
    d = TMP / "vpacks"; shutil.rmtree(d, ignore_errors=True)
    old_env = os.environ.get("EXVIUS_VISION_DIR")
    os.environ["EXVIUS_VISION_DIR"] = str(d)
    empty = TMP / "vnone"; empty.mkdir(exist_ok=True)
    good = {"schema": "saveforge-vision-catalog/3", "units": [{"id": ("777" + "000900"), "n": "Test Unit", "r": 1, "f": "base"}], "items": []}
    cases = {
        "list": json.dumps([good]),
        "units-string": json.dumps({**good, "units": "oops"}),
        "units-object": json.dumps({**good, "units": {"id": ("777" + "000900")}}),
        "number": "42",
    }
    raw = {"units": [{"id": "100000102", "n": "Rain", "r": 2, "f": "base"}], "items": [], "materia": [], "vision_cards": []}
    out = []
    try:
        for name, body in cases.items():
            shutil.rmtree(d, ignore_errors=True); d.mkdir()
            (d / (name + ".json")).write_text(body, encoding="utf-8")
            err = io.StringIO()
            with contextlib.redirect_stderr(err):
                packs = VC.load(empty)
                merged = VC.merge_catalog(raw, packs)
            assert packs == [], name + " should be skipped"
            assert merged["units"] == raw["units"], name
            assert "[vision packs] skipped" in err.getvalue(), name + " should log: " + err.getvalue()
            out.append(name + " skipped")
        # a unit missing fields (or not an object) is skipped entry by entry; the good unit beside it is kept
        shutil.rmtree(d, ignore_errors=True); d.mkdir()
        bad_units = [{"id": ("777" + "000901")}, {"n": "No id", "r": 1}, "text", None, {"id": ("777" + "000902"), "n": 5, "r": 1},
                     {"id": ("777" + "000903"), "n": "No rarity"}, good["units"][0]]
        (d / "vision_catalog.json").write_text(json.dumps({**good, "units": bad_units}), encoding="utf-8")
        err = io.StringIO()
        with contextlib.redirect_stderr(err):
            packs = VC.load(empty)
            merged = VC.merge_catalog(raw, packs)
        ids = [u["id"] for u in merged["units"]]
        assert ids == ["100000102", ("777" + "000900")], ids
        assert err.getvalue().count("skipped a unit entry") == 6, err.getvalue()
        # merge_catalog also survives packs handed to it directly with a bad shape
        for junk in [[good], "x", None, {"units": [{"id": ("777" + "000904")}]}, {**good, "units": "s"}]:
            m2 = VC.merge_catalog(raw, [junk, good])
            assert [u["id"] for u in m2["units"]] == ["100000102", ("777" + "000900")]
        VC.merge_details({"units": {}, "learn": {}, "lbs": {}, "abil": {}, "magic": {}}, [[good], {"unit_details": "x"}])
        VC.icons([[good], {"icons": "x"}, {"icons": {"units": []}, "item_standins": []}])
        out.append("missing fields skipped, good unit kept, direct calls safe")
        # broken JSON is still skipped
        shutil.rmtree(d, ignore_errors=True); d.mkdir()
        (d / "broken.json").write_text("{not json", encoding="utf-8")
        assert VC.load(empty) == []
    finally:
        if old_env is None: os.environ.pop("EXVIUS_VISION_DIR", None)
        else: os.environ["EXVIUS_VISION_DIR"] = old_env
        shutil.rmtree(d, ignore_errors=True)
    return "; ".join(out)


for t in (t_bank, t_bank_bad, t_rank, t_copies, t_raw, t_raw_strict, t_apk, t_phone, t_push_safety, t_names, t_backups, t_prune, t_web, t_vision_shape):
    t()
print("\n" + "=" * 100)
for name, st, info, sec in RESULTS:
    print(f"{st}  {name}  ({sec}s)\n      {info}")
fails = sum(1 for r in RESULTS if r[1] != "PASS")
print(f"\n{len(RESULTS) - fails}/{len(RESULTS)} passed. Engine check configured: {bool(engine_check.configured(None, None))}")
json.dump([dict(zip(("test", "result", "detail", "seconds"), r)) for r in RESULTS], open(ROOT / "tests" / "last_results_parity.json", "w"), indent=1)
shutil.rmtree(TMP, ignore_errors=True)
sys.exit(1 if fails else 0)
