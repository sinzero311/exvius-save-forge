"""Local web server for the editor UI (127.0.0.1 only, random port, per-run access token)."""
from __future__ import annotations

import base64
import copy
import gzip
import io
import json
import mimetypes
import os
import secrets
import sys
import threading
import time
import traceback
import zipfile
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlparse, parse_qs, unquote

from . import __version__, adb, dialogs, engine_check, names as names_mod, save_io, validate
from .art import Art
from .model import Catalog, EditError, SaveModel
from . import vision_catalog

RAW_FULL_LIMIT = 4_000_000   # bigger saves are edited one section at a time
HERE = Path(__file__).resolve().parent
WEB = HERE / "web"
DATA = HERE / "data"


def _norm_issue(text):
    """Issue text without counts that shift with roster size (so pre-existing problems still match)."""
    import re as _re
    return _re.sub(r"roster\[\d+\]", "roster[]", str(text))


class Session:
    def __init__(self):
        self.cat = Catalog()
        self.art = Art()
        self.model: SaveModel | None = None
        self.container: dict | None = None
        self.lock = threading.RLock()
        self.last_ping = time.time()
        self.busy = 0            # requests being handled right now (a file dialog or a phone copy can take minutes)
        self.dialog_lock = threading.Lock()
        self.settings_path = save_io.app_home() / "settings.json"
        try:
            self.settings = json.load(open(self.settings_path, encoding="utf-8"))
        except (OSError, ValueError):
            self.settings = {}
        self.settings.setdefault("recent", [])
        self._equip_maps = None
        self.last_backup = None
        self.catalog_gz = gzip.compress(json.dumps(self.cat.raw).encode("utf-8"), 6)  # includes Vision units and items
        self._details_gz = None
        self.names_report = None
        cached = names_mod.load_cache()
        if cached:
            self.names_report = {**names_mod.apply(self.cat, cached["names"]), "saved": cached.get("saved"), "source": cached.get("source")}
            self.catalog_gz = gzip.compress(json.dumps(self.cat.raw, ensure_ascii=False).encode("utf-8"), 6)

    # ---- name list from the game's own tables
    def names_status(self):
        c = names_mod.load_cache()
        return {"cached": bool(c), "saved": (c or {}).get("saved"), "source": (c or {}).get("source"), "report": self.names_report,
                "engine_data": self.settings.get("engine_data") or ""}

    def refresh_names(self, b):
        if b.get("serial"):
            pkg = b.get("pkg") or adb.GAME_PACKAGE
            res = adb.runas_status(b["serial"], pkg)
            if not res["ok"]:
                raise EditError(res["message"])
            names, source = names_mod.from_phone(b["serial"], pkg), "your phone (" + pkg + ")"
        else:
            folder = (b.get("folder") or self.settings.get("engine_data") or "").strip().strip('"')
            if not folder:
                raise EditError("Pick the folder that holds the game's text_decoded tables.")
            names, source = names_mod.from_folder(folder), "the folder " + folder
        names_mod.save_cache(names, source)
        rep = names_mod.apply(self.cat, names)
        rep["source"] = source
        self.names_report = rep
        self.catalog_gz = gzip.compress(json.dumps(self.cat.raw, ensure_ascii=False).encode("utf-8"), 6)
        self._details_gz = None
        return {"report": rep}

    # ---- settings
    def save_settings(self):
        try:
            save_io.write_atomic(str(self.settings_path), json.dumps(self.settings, indent=1).encode())
        except OSError:
            pass

    def remember(self, path):
        if not path:
            return
        rec = [p for p in self.settings.get("recent", []) if p != path]
        self.settings["recent"] = [path] + rec[:7]
        self.settings["last_dir"] = str(Path(path).parent)
        self.save_settings()

    def equip_maps(self):
        if self._equip_maps is None:
            self._equip_maps = json.load(open(DATA / "equip_maps_GL_r54.json", encoding="utf-8"))
        return self._equip_maps

    def engine(self, state):
        return engine_check.run(state, self.settings.get("engine_src"), self.settings.get("engine_data"))

    # ---- state info
    def info(self):
        m = self.model
        return {"open": m is not None, "file": (self.container or {}).get("path"), "name": (self.container or {}).get("name"),
                "kind": (self.container or {}).get("kind"), "summary": m.summary() if m else None,
                "profile": m.profile() if m else None, "last_backup": self.last_backup}

    def need(self):
        if self.model is None:
            raise EditError("Open a save first.")
        return self.model

    # ---- open / new
    def open_state(self, state, container):
        self.opened_json = json.dumps(state, separators=(",", ":"))
        self._baseline = None
        self.model = SaveModel(state, self.cat)
        self.container = container
        self.last_backup = None
        if container.get("path"):
            self.remember(container["path"])
        v = validate.check(state, self.cat)
        return {"validation": v}

    def new_save(self, name):
        st = json.load(open(DATA / "new_save_template.json", encoding="utf-8"))
        st["meta"]["created_utc"] = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())
        st["rank"]["nrg_regen_anchor_utc"] = st["meta"]["created_utc"]
        base = int(time.time() * 1000)
        remap = {}
        for n, u in enumerate(st["roster"]):
            remap[u["instance_id"]] = str(base + n)
            u["instance_id"] = str(base + n)
        for d in st["party"]["decks"]:
            for mem in d["members"]:
                mem["instance_id"] = remap.get(mem["instance_id"], mem["instance_id"])
        st["identity"]["handle_name"] = (name or "Hero").strip()[:14] or "Hero"
        return self.open_state(st, {"kind": "zip", "path": None, "name": "New save", "entries": {}, "manifest": None})

    # ---- validation + save
    def full_check(self, state=None, engine=True):
        st = state if state is not None else self.need().s
        v = validate.check(st, self.cat)
        e = self.engine(st) if engine else {"available": False, "skipped": True}
        baseline_only = False
        if e.get("available") and not e.get("ok"):
            issues = list(e.get("coherence_issues") or [])
            base = self.baseline_issues() if issues else set()
            new = [x for x in issues if _norm_issue(x) not in base]
            old = [x for x in issues if _norm_issue(x) in base]
            if issues and not new:
                # Elvlin's loader already refused the file exactly like this when it was opened; the edits added nothing.
                baseline_only = True
                v["warnings"] = v["warnings"] + [f"Elvlin engine (already in the file when opened): {x}" for x in old]
            else:
                v["ok"] = False
                v["errors"] = v["errors"] + [f"Elvlin engine: {x}" for x in new] + \
                    [f"Elvlin engine (already in the file when opened): {x}" for x in old] + \
                    ([f"Elvlin engine: {e['error']}"] if e.get("error") and not issues else [])
        v["engine"] = {k: e.get(k) for k in ("available", "ok", "projected_units", "roundtrip_ok", "error")}
        v["engine"]["baseline_only"] = baseline_only
        return v

    def baseline_issues(self):
        if self._baseline is None:
            self._baseline = set()
            if getattr(self, "opened_json", None):
                e = self.engine(json.loads(self.opened_json))
                self._baseline = {_norm_issue(x) for x in (e.get("coherence_issues") or [])}
        return self._baseline

    def save(self, path=None, fmt=None):
        m = self.need()
        path = path or (self.container or {}).get("path")
        if not path:
            raise EditError("Choose where to save (Save As).")
        fmt = fmt or ("zip" if str(path).lower().endswith(".zip") else "json")
        v = self.full_check()
        if not v["ok"]:
            return {"saved": False, "validation": v}
        st = m.s
        if fmt == "zip":
            data = save_io.build_zip(st, self.container, (st.get("identity") or {}).get("handle_name") or "Exvius")
        else:
            data = save_io.serialise(st)
        backup = save_io.backup_file(path)
        save_io.write_atomic(path, data)
        # re-read what is on disk and check it again; put the backup back if anything is off
        try:
            st2, cont2 = save_io.load_path(path)
            v2 = self.full_check(st2)
            if not v2["ok"]:
                raise EditError("; ".join(v2["errors"][:3]))
        except Exception as exc:  # noqa: BLE001
            if backup:
                save_io.write_atomic(path, Path(backup).read_bytes())
            raise EditError(f"The written file failed its re-check, so the old file was restored. ({exc})")
        self.container = cont2
        m.dirty = False
        self.last_backup = backup
        self.remember(str(path))
        return {"saved": True, "path": str(path), "backup": backup, "validation": v2, "bytes": len(data)}

    # ---- views
    def view(self, tab):
        m = self.need()
        if tab == "units":
            g = m.unit_groups()
            for x in g:
                x.pop("ids", None)
            return {"rows": g, "owned_families": m.owned_families(), "recent": m.recent_mids(), "pin": m.pin}
        if tab in ("equipment", "materia", "item", "important"):
            return {"rows": m.bag_rows(tab)}
        if tab == "vision_cards":
            g = m.vc_groups()
            for x in g:
                x.pop("ids", None)
            return {"rows": g}
        if tab == "espers":
            return {"rows": m.esper_rows()}
        if tab == "profile":
            return {"profile": m.profile()}
        if tab == "bank":
            return {"bank": m.bank_view()}
        raise EditError(f"Unknown tab {tab}")

    OPS = {
        "add_units": lambda m, a: m.add_units(a["mid"], a.get("count", 1), a.get("level", "max"), a.get("lb", "max"),
                                              a.get("ex", 0), a.get("pots", True), a.get("tmr", False), a.get("stmr", False)),
        "add_units_many": lambda m, a: m.add_units_many(a["mids"], a.get("level", "max"), a.get("lb", "max"), a.get("pots", True)),
        "clear_recent": lambda m, a: m.clear_recent(),
        "pin": lambda m, a: m.set_pin(a.get("on", True)),
        "merge_apply": lambda m, a: m.merge_apply(a.get("lines"), a.get("opts")),
        "unit_count": lambda m, a: m.set_unit_count(a["key"], a["count"]),
        "unit_edit": lambda m, a: m.edit_unit_group(a["key"], a["field"], a["value"]),
        "unit_remove": lambda m, a: m.remove_unit_group(a["key"]),
        "bag_set": lambda m, a: m.set_bag(a["kind"], a["id"], a["count"]),
        "bag_add": lambda m, a: m.add_bag(a["kind"], a["id"], a.get("count", 1)),
        "bag_replace": lambda m, a: m.replace_bag(a["kind"], a["old"], a["new"]),
        "vc_add": lambda m, a: m.add_vcs(a["id"], a.get("count", 1), a.get("level", "max")),
        "vc_count": lambda m, a: m.set_vc_count(a["key"], a["count"]),
        "vc_edit": lambda m, a: m.edit_vc_group(a["key"], a["field"], a["value"]),
        "esper_add": lambda m, a: m.set_esper(a["id"], a.get("rarity"), a.get("level"), a.get("board"), add=True),
        "esper_edit": lambda m, a: m.set_esper(a["id"], a.get("rarity"), a.get("level"), a.get("board")),
        "esper_remove": lambda m, a: m.remove_esper(a["id"]),
        "profile": lambda m, a: m.set_profile(a["field"], a["value"]),
        "bank_set": lambda m, a: m.set_bank(a["token"], a["value"]),
        "bank_preset": lambda m, a: m.bank_preset(a["preset"], a.get("tokens")),
        "copy_set": lambda m, a: m.set_copy(a["iid"], a["fields"]),
        "copy_clone": lambda m, a: m.clone_copy(a["iid"], a.get("count", 1), a.get("gear", False)),
    }

    def op(self, name, args):
        m = self.need()
        fn = self.OPS.get(name)
        if fn is None:
            raise EditError(f"Unknown operation {name}")
        return fn(m, args or {})

    # ---- FFBE Equip import
    def read_equip(self, files):
        """files: [(name, bytes)] -> (units, inventory, espers)"""
        found = {}
        for name, data in files:
            low = name.lower()
            if data[:2] == b"PK":
                z = zipfile.ZipFile(io.BytesIO(data))
                for n in z.namelist():
                    base = n.rsplit("/", 1)[-1]
                    if base in ("units_GL.json", "itemInventory_GL.json", "espers_GL.json"):
                        found[base] = z.read(n)
                    elif base.endswith(".json") and "_JP" in base:
                        found.setdefault("_jp", True)
            elif low.endswith(".json"):
                found[Path(name).name] = data
        if not any(k in found for k in ("units_GL.json", "itemInventory_GL.json", "espers_GL.json")):
            if found.get("_jp"):
                raise EditError("Only Japan (_JP) files were found. This editor imports the Global (_GL) files.")
            raise EditError("No FFBE Equip files found. Pick the recovery ZIP, or units_GL.json / itemInventory_GL.json / espers_GL.json.")
        def j(n):
            if n not in found:
                return {}
            try:
                return json.loads(found[n].decode("utf-8-sig"))
            except ValueError:
                raise EditError(f"{n} is not valid JSON.")
        return j("units_GL.json"), j("itemInventory_GL.json"), j("espers_GL.json"), sorted(k for k in found if not k.startswith("_"))

    # ================================================================== extra tools (v1.0.5)
    def raw_sections(self):
        st = self.need().s
        return [{"key": k, "bytes": len(json.dumps(v, separators=(",", ":"), ensure_ascii=False)),
                 "kind": "list" if isinstance(v, list) else "table" if isinstance(v, dict) else "value",
                 "count": len(v) if isinstance(v, (list, dict)) else None} for k, v in st.items()]

    def raw_get(self, section=None):
        st = self.need().s
        if section:
            if section not in st:
                raise EditError(f"There is no section called {section!r}.")
            obj = st[section]
        else:
            obj = st
        text = json.dumps(obj, indent=1, ensure_ascii=False)
        if not section and len(text) > RAW_FULL_LIMIT:
            return {"too_big": True, "bytes": len(text), "sections": self.raw_sections()}
        return {"text": text, "bytes": len(text), "section": section or "", "sections": self.raw_sections()}

    def _raw_candidate(self, text, section):
        st = self.need().s
        dups = []

        def _pairs(pairs):
            seen = set()
            for k, _v in pairs:
                if k in seen and k not in dups:
                    dups.append(k)
                seen.add(k)
            return dict(pairs)

        def _no_constant(name):
            raise ValueError("%s is not a number JSON allows (use a normal number, or null)" % name)
        try:
            obj = json.loads(text, object_pairs_hook=_pairs, parse_constant=_no_constant)
        except ValueError as exc:
            line, col = getattr(exc, "lineno", 0), getattr(exc, "colno", 0)
            return None, {"valid_json": False, "ok": False, "errors": [f"This isn't valid JSON: {getattr(exc, 'msg', exc)} (line {line}, column {col})."], "warnings": []}
        if section:
            if section not in st:
                raise EditError(f"There is no section called {section!r}.")
            cand = dict(st)
            cand[section] = obj
        else:
            if not isinstance(obj, dict):
                return None, {"valid_json": True, "ok": False, "errors": ["A save has to be one JSON object { ... } at the top level."], "warnings": []}
            cand = obj
        v = validate.check(cand, self.cat)
        v["valid_json"] = True
        if dups:
            shown = ", ".join(repr(k) for k in dups[:5]) + (" and %d more" % (len(dups) - 5) if len(dups) > 5 else "")
            v.setdefault("warnings", []).append("Some names appear more than once in this text (%s). JSON keeps only the LAST one of each, "
                                                 "so the earlier values are thrown away. Check this is what you meant." % shown)
        return cand, v

    def raw_check(self, text, section=None):
        cand, v = self._raw_candidate(text, section)
        return v

    def raw_apply(self, text, section=None):
        m = self.need()
        cand, v = self._raw_candidate(text, section)
        if cand is None or not v["ok"]:
            v["applied"] = False
            return v
        m.snapshot()
        m.s = cand
        v["applied"] = True
        return v

    def apk_inspect(self, b):
        from . import apkcheck
        path, tmp = b.get("path"), None
        if not path:
            if not b.get("b64"):
                raise EditError("Pick an APK file first.")
            import tempfile
            fd, tmp = tempfile.mkstemp(suffix=".apk")
            os.close(fd)
            with open(tmp, "wb") as fh:
                fh.write(base64.b64decode(b["b64"]))
            path = tmp
        try:
            info = apkcheck.inspect(self._apk_path(path))
            if b.get("name"):
                info["name"] = b["name"]
            return info
        finally:
            if tmp:
                try:
                    os.remove(tmp)
                except OSError:
                    pass

    def _apk_path(self, path):
        return path

    def new_route(self, path, b):
        """Endpoints added in v1.0.5. Returns None when the path isn't one of them."""
        if path == "/api/bank":
            return {"bank": self.need().bank_view()}
        if path == "/api/copies":
            return {"copies": self.need().find_copies(b.get("q", ""), b.get("limit", 60), b.get("offset", 0)), "info": self.info()}
        if path == "/api/raw/get":
            return self.raw_get(b.get("section") or None)
        if path == "/api/raw/check":
            return self.raw_check(b.get("text", ""), b.get("section") or None)
        if path == "/api/raw/apply":
            r = self.raw_apply(b.get("text", ""), b.get("section") or None)
            r["info"] = self.info()
            return r
        if path == "/api/apk/inspect":
            return {"apk": self.apk_inspect(b)}
        if path == "/api/apk/compare":
            from . import apkcheck
            return apkcheck.compare(b.get("new") or {}, b.get("installed") or {})
        return None


def make_handler(sess: Session, token: str):
    class H(BaseHTTPRequestHandler):
        server_version = "ExviusSaveForge"

        def log_message(self, fmt, *args):
            if os.environ.get("EXVIUS_EDITOR_DEBUG"):
                sys.stderr.write("%s\n" % (fmt % args))

        def _send(self, code, body: bytes, ctype="application/json", extra=None):
            self.send_response(code)
            self.send_header("Content-Type", ctype)
            self.send_header("Content-Length", str(len(body)))
            self.send_header("Cache-Control", "no-store" if ctype.startswith("application/json") else ("no-cache" if self.path.startswith("/static/") or self.path in ("/", "/index.html") else "max-age=86400"))
            self.send_header("X-Content-Type-Options", "nosniff")
            for k, v in (extra or {}).items():
                self.send_header(k, v)
            self.end_headers()
            self.wfile.write(body)

        def _json(self, obj, code=200):
            self._send(code, json.dumps(obj).encode())

        def _authed(self, q=None):
            t = self.headers.get("X-Token") or ((q or {}).get("t") or [""])[0]
            return secrets.compare_digest(t, token)

        def do_GET(self):
            u = urlparse(self.path)
            q = parse_qs(u.query)
            path = u.path
            if path in ("/", "/index.html"):
                html = (WEB / "index.html").read_text(encoding="utf-8").replace("__TOKEN__", token).replace("__VERSION__", __version__)
                return self._send(200, html.encode(), "text/html; charset=utf-8")
            if path.startswith("/static/"):
                f = (WEB / unquote(path[len("/static/"):])).resolve()
                if WEB.resolve() not in f.parents or not f.is_file():
                    return self._send(404, b"not found", "text/plain")
                ctype = mimetypes.guess_type(str(f))[0] or "application/octet-stream"
                if f.suffix == ".js":
                    ctype = "text/javascript"
                return self._send(200, f.read_bytes(), ctype)
            if not self._authed(q):
                return self._send(403, b"forbidden", "text/plain")
            if path == "/api/details":
                if sess._details_gz is None:
                    sess._details_gz = gzip.compress(json.dumps(vision_catalog.merge_details(
                        json.load(open(DATA / "unit_details.json", encoding="utf-8")), vision_catalog.load(DATA))).encode("utf-8"), 6)
                return self._send(200, sess._details_gz, "application/json", {"Content-Encoding": "gzip"})
            if path == "/api/catalog":
                return self._send(200, sess.catalog_gz, "application/json", {"Content-Encoding": "gzip"})
            if path.startswith("/art/"):
                parts = path.split("/")
                if len(parts) == 4:
                    got = sess.art.get(parts[2], unquote(parts[3]))
                    if got:
                        return self._send(200, got[0], got[1])
                return self._send(404, b"", "text/plain")
            return self._send(404, b"not found", "text/plain")

        def do_POST(self):
            u = urlparse(self.path)
            if not self._authed():
                return self._send(403, b"forbidden", "text/plain")
            n = int(self.headers.get("Content-Length") or 0)
            if n > 300 * 1024 * 1024:
                return self._json({"error": "That file is too big."}, 413)
            try:
                body = json.loads(self.rfile.read(n) or b"{}")
            except ValueError:
                return self._json({"error": "bad request"}, 400)
            sess.last_ping = time.time()
            sess.busy += 1
            try:
                if u.path == "/api/dialog":
                    # The native file dialog waits for the user, so it must not hold the editor's lock:
                    # otherwise every other request (including the window's keep-alive ping) waits behind it.
                    with sess.dialog_lock:
                        res = dialogs.ask(body.get("mode", "open"), body.get("kind", "save"), sess.settings.get("last_dir", ""),
                                          body.get("default_name", ""), body.get("multi", False))
                    return self._json({"supported": res is not None, "paths": res or []})
                with sess.lock:
                    out = self.route(u.path, body)
                return self._json(out)
            except (EditError, save_io.SaveFileError, RuntimeError) as exc:
                return self._json({"error": str(exc)}, 400)
            except Exception as exc:  # noqa: BLE001
                traceback.print_exc()
                return self._json({"error": f"Unexpected problem: {type(exc).__name__}: {exc}"}, 500)
            finally:
                sess.busy -= 1
                sess.last_ping = time.time()

        def route(self, path, b):
            sess.last_ping = time.time()
            if path == "/api/ping":
                return {"ok": True}
            extra = sess.new_route(path, b)
            if extra is not None:
                return extra
            if path == "/api/boot":
                return {"version": __version__, "info": sess.info(), "settings": sess.settings,
                        "art": {"coverage": sess.art.coverage(), "cached": sess.art.cached_count(), "sources": sess.art.sources},
                        "platform": sys.platform, "backups": str(save_io.backups_dir()), "home": str(save_io.app_home()),
                        "engine": bool(engine_check.configured(sess.settings.get("engine_src"), sess.settings.get("engine_data")))}
            if path == "/api/info":
                return sess.info()
            if path == "/api/open":
                if b.get("path"):
                    st, cont = save_io.load_path(b["path"])
                else:
                    st, cont = save_io.load_bytes(b.get("name", "upload.json"), base64.b64decode(b.get("b64", "")))
                if cont.get("path"):
                    sess.last_backup = None
                    snap = save_io.backup_file(cont["path"], "as-opened")
                else:
                    snap = None
                r = sess.open_state(st, cont)
                r["info"] = sess.info()
                r["opened_backup"] = snap
                return r
            if path == "/api/new":
                r = sess.new_save(b.get("name", "Hero"))
                r["info"] = sess.info()
                return r
            if path == "/api/view":
                return {"view": sess.view(b["tab"]), "info": sess.info()}
            if path == "/api/merge_preview":
                return sess.need().merge_plan(b.get("opts"))
            if path == "/api/roll":
                return sess.need().roll_units(b.get("count", 1), b.get("rarity"), b.get("src"), b.get("form"), b.get("seed"))
            if path == "/api/op":
                res = sess.op(b["op"], b.get("args"))
                out = {"result": res, "info": sess.info()}
                if b.get("tab"):
                    out["view"] = sess.view(b["tab"])
                return out
            if path in ("/api/undo", "/api/redo"):
                m = sess.need()
                (m.undo if path.endswith("undo") else m.redo)()
                out = {"info": sess.info()}
                if b.get("tab"):
                    out["view"] = sess.view(b["tab"])
                return out
            if path == "/api/validate":
                return sess.full_check(engine=b.get("engine", True))
            if path == "/api/save":
                return {**sess.save(b.get("path"), b.get("format")), "info": sess.info()}
            if path == "/api/equip_import":
                files = []
                for f in b.get("files") or []:
                    if f.get("path"):
                        files.append((Path(f["path"]).name, Path(f["path"]).read_bytes()))
                    else:
                        files.append((f.get("name", "file"), base64.b64decode(f.get("b64", ""))))
                units, inv, esp, names = sess.read_equip(files)
                if sess.model is None:
                    sess.new_save(b.get("name") or "Hero")
                opts = b.get("opts") or {}
                rep = sess.model.import_equip(units, inv, esp, sess.equip_maps(), b.get("mode", "merge"), opts)
                rep["files"] = names
                rep["validation"] = validate.check(sess.model.s, sess.cat)
                return {"report": rep, "info": sess.info()}
            if path == "/api/settings":
                for k in ("engine_src", "engine_data"):
                    if k in b:
                        sess.settings[k] = b[k]
                sess.save_settings()
                return {"settings": sess.settings,
                        "engine": bool(engine_check.configured(sess.settings.get("engine_src"), sess.settings.get("engine_data")))}
            if path == "/api/art/prefetch":
                m = sess.model
                wanted = []
                if b.get("scope") == "all":
                    for k in ("units", "equipment", "materia", "items", "important", "vision_cards", "espers"):
                        wanted += [(k, i) for i in sess.art.m.get(k, {})]
                elif m is not None:
                    wanted += [("units", u.get("master_id")) for u in m.roster]
                    wanted += [("equipment", r["id"]) for r in m.bag_rows("equipment")]
                    wanted += [("materia", r["id"]) for r in m.bag_rows("materia")]
                    wanted += [("items", r["id"]) for r in m.bag_rows("item")]
                    wanted += [("important", r["id"]) for r in m.bag_rows("important")]
                    wanted += [("vision_cards", r["id"]) for r in m.vc_groups()]
                    wanted += [("espers", r["id"]) for r in m.esper_rows()]
                return sess.art.prefetch(list(dict.fromkeys(wanted)))
            if path == "/api/art/status":
                return {**sess.art.job, "cached": sess.art.cached_count()}
            if path == "/api/adb/devices":
                return {"devices": adb.devices(), "adb": adb.find_adb()}
            if path == "/api/adb/list":
                return {"files": adb.list_saves(b["serial"]), "remote": adb.REMOTE_DIR}
            if path == "/api/adb/pull":
                dst = adb.pull(b["serial"], b["name"], str(save_io.app_home() / "phone-saves"))
                st, cont = save_io.load_path(dst)
                r = sess.open_state(st, cont)
                r["info"] = sess.info()
                return r
            if path == "/api/adb/push":
                p = (sess.container or {}).get("path")
                if not p or not p.lower().endswith(".zip"):
                    raise EditError("Save as a Manage-saves .zip first, then send it to the phone.")
                if sess.model and sess.model.dirty:
                    raise EditError("Save your changes first.")
                return {"remote": adb.push(b["serial"], p)}
            if path == "/api/adb/status":
                pkg = b.get("pkg") or sess.settings.get("game_package") or adb.GAME_PACKAGE
                found = adb.find_game_packages(b["serial"])
                if not b.get("pkg") and not sess.settings.get("game_package") and found and pkg not in found:
                    pkg = found[0]
                return {"pkg": pkg, "found": found, **adb.runas_status(b["serial"], pkg)}
            if path == "/api/adb/set_package":
                if not adb.valid_package(b.get("pkg", "")):
                    raise EditError("That doesn't look like an app name (it should look like com.something.game).")
                sess.settings["game_package"] = b["pkg"]
                sess.save_settings()
                return {"pkg": b["pkg"]}
            if path == "/api/adb/pull_direct":
                dst = adb.pull_save(b["serial"], b["pkg"], str(save_io.app_home() / "phone-saves"))
                st, cont = save_io.load_path(dst)
                snap = save_io.backup_file(dst, "as-opened")
                r = sess.open_state(st, cont)
                r["info"] = sess.info()
                r["opened_backup"] = snap
                return r
            if path == "/api/adb/push_direct":
                m = sess.need()
                v = sess.full_check()
                if not v["ok"]:
                    return {"sent": False, "validation": v}
                tmp = save_io.app_home() / "phone-saves" / "Save to send to phone.json"
                tmp.parent.mkdir(parents=True, exist_ok=True)
                save_io.write_atomic(str(tmp), save_io.serialise(m.s))
                res = adb.push_save(b["serial"], b["pkg"], str(tmp), str(save_io.backups_dir()))
                return {"sent": True, **res}
            if path == "/api/names/refresh":
                return sess.refresh_names(b)
            if path == "/api/names/status":
                return sess.names_status()
            if path == "/api/backups":
                return {"dir": str(save_io.backups_dir()), "files": save_io.list_backups()}
            if path == "/api/apk/installed":
                return {"apk": adb.installed_apk(b["serial"], b["pkg"])}
            if path == "/api/open_folder":
                target = save_io.backups_dir() if b.get("what") == "backups" else Path((sess.container or {}).get("path") or save_io.app_home()).parent
                if sys.platform == "win32":
                    os.startfile(str(target))  # noqa: S606
                return {"path": str(target)}
            if path == "/api/quit":
                threading.Timer(0.3, lambda: os._exit(0)).start()
                return {"bye": True}
            raise EditError(f"Unknown endpoint {path}")
    return H


def serve(port=0, token=None):
    token = token or secrets.token_urlsafe(24)
    sess = Session()
    httpd = ThreadingHTTPServer(("127.0.0.1", port), make_handler(sess, token))
    httpd.daemon_threads = True
    return httpd, sess, token
