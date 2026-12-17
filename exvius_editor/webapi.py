"""Browser build: the same Session / model / validator code, driven from JavaScript (Pyodide). No server, no disk.

Everything stays in this page's memory; a saved file is handed back to the page as bytes to download."""
from __future__ import annotations

import base64
import json
import traceback

from . import __version__, save_io, validate
from .model import Catalog, EditError
from .save_io import SaveFileError
from .server import Session


class WebSession(Session):
    def __init__(self):  # noqa: D401 - no settings file, no art cache, no gzip
        self.cat = Catalog()
        self.art = None
        self.model = None
        self.container = None
        self.settings = {"recent": []}
        self._equip_maps = None
        self.last_backup = None
        self.opened_json = None
        self._baseline = None

    def save_settings(self):
        pass

    def _apk_path(self, path):
        if not str(path).startswith("/tmp/forge-apk/") or ".." in str(path):
            raise EditError("Pick the APK with the file button.")
        return path

    def apk_inspect(self, b):
        import os
        if not b.get("path"):
            raise EditError("Pick an APK file first.")
        try:
            return super().apk_inspect(b)
        finally:
            try:
                os.remove(b["path"])
            except OSError:
                pass

    def remember(self, path):
        pass

    def engine(self, state):
        return {"available": False}

    def info(self):
        i = super().info()
        i["file"] = None
        return i

    def export(self, name=None):
        m = self.need()
        cont = self.container or {}
        name = (name or cont.get("name") or (((m.s.get("identity") or {}).get("handle_name") or "Exvius") + "-forged.zip")).strip()
        if not name.lower().endswith((".zip", ".json")):
            name += ".zip"
        fmt = "zip" if name.lower().endswith(".zip") else "json"
        v = self.full_check(engine=False)
        if not v["ok"]:
            return {"saved": False, "validation": v}
        st = m.s
        data = save_io.build_zip(st, cont, (st.get("identity") or {}).get("handle_name") or "Exvius") if fmt == "zip" else save_io.serialise(st)
        # read the bytes back exactly like the game would and check them again
        st2, cont2 = save_io.load_bytes(name, data)
        v2 = self.full_check(st2, engine=False)
        if not v2["ok"]:
            raise EditError("The file failed its re-check, so nothing was downloaded: " + "; ".join(v2["errors"][:3]))
        cont2["name"] = name
        self.container = cont2
        m.dirty = False
        return {"saved": True, "name": name, "b64": base64.b64encode(data).decode(), "bytes": len(data), "validation": v2}


S = None


def _route(path, b):
    global S
    if S is None:
        S = WebSession()
    sess = S
    if path == "/api/ping":
        return {"ok": True}
    extra = sess.new_route(path, b)
    if extra is not None:
        return extra
    if path == "/api/boot":
        return {"version": __version__, "info": sess.info(), "settings": sess.settings, "art": None, "platform": "web",
                "backups": "", "home": "", "engine": False, "web": True}
    if path == "/api/info":
        return sess.info()
    if path == "/api/dialog":
        return {"supported": False, "paths": []}
    if path == "/api/open":
        st, cont = save_io.load_bytes(b.get("name", "upload.json"), base64.b64decode(b.get("b64", "")))
        r = sess.open_state(st, cont)
        r["info"] = sess.info()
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
        return sess.full_check(engine=False)
    if path == "/api/save":
        return {**sess.export(b.get("name")), "info": sess.info()}
    if path == "/api/equip_import":
        files = [(f.get("name", "file"), base64.b64decode(f.get("b64", ""))) for f in b.get("files") or []]
        units, inv, esp, names = sess.read_equip(files)
        if sess.model is None:
            sess.new_save(b.get("name") or "Hero")
        rep = sess.model.import_equip(units, inv, esp, sess.equip_maps(), b.get("mode", "merge"), b.get("opts") or {})
        rep["files"] = names
        rep["validation"] = validate.check(sess.model.s, sess.cat)
        return {"report": rep, "info": sess.info()}
    if path == "/api/settings":
        return {"settings": sess.settings, "engine": False}
    if path == "/api/art/status":
        return {"running": False, "done": 0, "total": 0, "failed": 0, "cached": 0}
    raise EditError("That isn't available in the web version.")


def handle(path, body):
    try:
        b = json.loads(body or "{}")
        return json.dumps(_route(path, b))
    except (EditError, SaveFileError, KeyError, ValueError) as exc:
        return json.dumps({"error": str(exc)})
    except Exception as exc:  # noqa: BLE001
        traceback.print_exc()
        return json.dumps({"error": f"Unexpected error: {exc}"})
