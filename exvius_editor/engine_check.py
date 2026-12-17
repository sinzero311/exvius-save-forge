"""Optional deep check with Elvlin's own loader (Exvius Offline source/server/player_state.py).

The editor does NOT ship Elvlin's code. If you have his repository and the decoded data tables on this
computer (for example a clone of github.com/Elvlin/exvius-offline plus a data folder holding mst_decoded/
and text_decoded/), point the editor at them in Settings (or set EXVIUS_ENGINE_SRC and EXVIUS_ENGINE_DATA)
and every save is also loaded by his PlayerState before it is written:

  * the in-app importer's shape check,
  * state_coherence_issues() on the upgraded state,
  * PlayerState.load() (raises on an incoherent save) and the player-reply projection,
  * a save/reload round trip through his serialiser.
"""
from __future__ import annotations

import contextlib
import copy
import io
import json
import os
import sys
import tempfile
import threading
from pathlib import Path

_lock = threading.Lock()
_mod = None
_where = None


def configured(src: str | None, data: str | None):
    src = src or os.environ.get("EXVIUS_ENGINE_SRC") or ""
    data = data or os.environ.get("EXVIUS_ENGINE_DATA") or ""
    if not src or not data:
        return None
    s = Path(src)
    if (s / "source" / "server" / "player_state.py").exists():
        s = s / "source" / "server"
    if not (s / "player_state.py").exists():
        return None
    d = Path(data)
    if not (d / "mst_decoded").is_dir():
        return None
    return str(s), str(d)


def _load(src, data):
    global _mod, _where
    if _mod is not None:
        if _where != (src, data):
            raise RuntimeError("Restart the editor to switch to a different engine folder.")
        return _mod
    os.environ["MST_DIR"] = str(Path(data) / "mst_decoded")
    os.environ["TEXT_DIR"] = str(Path(data) / "text_decoded")
    if src not in sys.path:
        sys.path.insert(0, src)
    with contextlib.redirect_stdout(io.StringIO()):
        import player_state  # noqa: E402  (Elvlin's module, loaded from the user's own copy)
    _mod, _where = player_state, (src, data)
    return _mod


def run(state: dict, src: str | None = None, data: str | None = None) -> dict:
    where = configured(src, data)
    if where is None:
        return {"available": False}
    with _lock:
        out = io.StringIO()
        res = {}
        try:
            with contextlib.redirect_stdout(out):
                ps = _load(*where)
                res = {"available": True, "ok": False}
                upgraded = ps._upgrade(copy.deepcopy(state))
                issues = ps.state_coherence_issues(upgraded)
                res["coherence_issues"] = issues[:50]
                fd, tmp = tempfile.mkstemp(suffix=".json")
                os.close(fd)
                try:
                    with open(tmp, "w", encoding="utf-8") as fh:
                        json.dump(state, fh)
                    p = ps.PlayerState.load(tmp, slot="default", mode="ephemeral")
                    g = p.groups()
                    res["projected_units"] = len(g.get("B71MekS8", []))
                    p.save(tmp + ".rt", force=True)
                    again = json.load(open(tmp + ".rt", encoding="utf-8"))
                    res["roundtrip_ok"] = len(again.get("roster", [])) == len(state.get("roster", []))
                finally:
                    for f in (tmp, tmp + ".rt"):
                        with contextlib.suppress(OSError):
                            os.remove(f)
                res["ok"] = not issues and res["roundtrip_ok"]
        except Exception as exc:  # noqa: BLE001 - report, never crash the editor
            prev = res.get("coherence_issues") if isinstance(locals().get("res"), dict) else None
            res = {"available": True, "ok": False, "error": f"{type(exc).__name__}: {exc}"}
            if prev:
                res["coherence_issues"] = prev
        res["log"] = out.getvalue()[-2000:]
        return res
