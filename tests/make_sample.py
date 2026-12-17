"""Make a generic sample save (the editor's blank template, no personal data) and check a downloaded file."""
import json, sys
sys.path.insert(0, sys.argv[1])
from exvius_editor import save_io, validate, engine_check
from exvius_editor.model import Catalog
from exvius_editor.server import Session

mode = sys.argv[2]
if mode == "make":
    class S(Session):
        def __init__(self):
            self.cat = Catalog(); self.settings = {"recent": []}; self.model = None; self.container = None; self.last_backup = None
        def remember(self, p): pass
    s = S(); s.new_save("Sample")
    s.model.add_units("100000102", 1)
    data = save_io.build_zip(s.model.s, s.container, "Sample")
    open(sys.argv[3], "wb").write(data)
    print("sample", len(data), "bytes,", len(s.model.s["roster"]), "units")
else:
    st, cont = save_io.load_path(sys.argv[3])
    cat = Catalog()
    v = validate.check(st, cat)
    print("validator ok:", v["ok"], "errors:", v["errors"][:3], "warnings:", len(v["warnings"]))
    print("units:", len(st["roster"]), "gil:", st["currencies"]["gil"], "manifest entries:", sorted((cont.get("manifest") or {}).get("entries", {}).keys()))
    e = engine_check.run(st, None, None)
    print("elvlin loader:", {k: e.get(k) for k in ("available", "ok", "projected_units", "error")}, (e.get("coherence_issues") or [])[:3])
