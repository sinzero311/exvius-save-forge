"""Assemble the static web edition (no server): python tools/build_web.py [outdir]

Output: web-dist-site/ by default. Contents: the same UI (app.js / styles.css), the editor's Python package run by
Pyodide in the browser, the game reference data, and a service worker for caching. No saves, no personal data."""
import json
import shutil
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
OUT = Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / "web-dist-site"
PKG = ROOT / "exvius_editor"
SRC = ROOT / "web-src"
import re
VERSION = re.search(r'__version__ = "([^"]+)"', (PKG / "__init__.py").read_text()).group(1)

if OUT.exists():
    shutil.rmtree(OUT)
(OUT / "py").mkdir(parents=True)
(OUT / "data").mkdir()
for f in ("app.js", "styles.css") + ("crystal-64.png", "crystal-128.png", "crystal-256.png", "crystal-300.png", "favicon-16.png", "favicon-32.png", "favicon.ico", "apple-touch-icon-180.png", "icon-maskable-512.png", "og-image.png"):
    shutil.copy(PKG / "web" / f, OUT / f)
shutil.copytree(PKG / "web" / "fonts", OUT / "fonts")
shutil.copytree(SRC / "pyodide", OUT / "pyodide")
for f in ("forge-web.js", "sw.js"):
    shutil.copy(SRC / f, OUT / f)
for f in ("__init__.py", "model.py", "validate.py", "save_io.py", "equip_convert.py", "server.py", "adb.py", "dialogs.py",
          "engine_check.py", "art.py", "webapi.py", "apkcheck.py", "names.py", "vision_catalog.py"):
    shutil.copy(PKG / f, OUT / "py" / f)
for f in ("catalog.json", "new_save_template.json", "source_tags.json", "equip_maps_GL_r54.json", "unit_details.json", "art_manifest.json"):
    shutil.copy(PKG / "data" / f, OUT / "data" / f)
for f in ("icon-192.png", "icon-512.png"):
    if (SRC / f).exists():
        shutil.copy(SRC / f, OUT / f)

html = (PKG / "web" / "index.html").read_text(encoding="utf-8")
html = html.replace("/static/", "")
html = html.replace('<script>window.FORGE = {token: "__TOKEN__", version: "__VERSION__"};</script>',
                    '<meta name="theme-color" content="#0a1020">\n<link rel="manifest" href="manifest.webmanifest">\n'
                    '<meta name="description" content="Exvius Save Forge: a free visual save editor for Exvius Offline. Runs in your browser; your save never leaves your device.">\n'
                    '<script src="pyodide/pyodide.js"></script>\n<script src="forge-web.js?v=__VERSION__"></script>')
html = html.replace("__VERSION__", VERSION)
html = html.replace('content="width=device-width, initial-scale=1"', 'content="width=device-width, initial-scale=1, viewport-fit=cover"')
(OUT / "index.html").write_text(html, encoding="utf-8")
(OUT / "manifest.webmanifest").write_text(json.dumps({
    "name": "Exvius Save Forge", "short_name": "Save Forge", "start_url": ".", "display": "standalone",
    "background_color": "#0a1020", "theme_color": "#0a1020",
    "icons": [{"src": "icon-192.png", "sizes": "192x192", "type": "image/png"}, {"src": "icon-512.png", "sizes": "512x512", "type": "image/png"},
              {"src": "icon-maskable-512.png", "sizes": "512x512", "type": "image/png", "purpose": "maskable"}]}, indent=1))
(OUT / "_headers").write_text("/*\n  X-Content-Type-Options: nosniff\n  Referrer-Policy: no-referrer\n/*.js\n  Cache-Control: no-cache\n/*.css\n  Cache-Control: no-cache\n/*.html\n  Cache-Control: no-cache\n/py/*\n  Cache-Control: no-cache\n/pyodide/*\n  Cache-Control: public, max-age=31536000, immutable\n"
                              "/data/*\n  Cache-Control: no-cache\n/*.wasm\n  Content-Type: application/wasm\n")
# keep the service worker cache and the page version in step with the package version
sw = OUT / "sw.js"; sw.write_text(re.sub(r'forge-shell-v[0-9.]+', 'forge-shell-v' + VERSION, sw.read_text()))
fw = OUT / "forge-web.js"; fw.write_text(re.sub(r'const VERSION = "[^"]+";', 'const VERSION = "' + VERSION + '";', fw.read_text()))
with open(OUT / "_headers", "a") as hf:
    hf.write("/data/vision/*\n  Cache-Control: no-store\n/data/vision-icons/*\n  Cache-Control: no-store\n")
    hf.write("/version.json\n  Access-Control-Allow-Origin: *\n  Cache-Control: no-cache\n/downloads/*\n  X-Robots-Tag: noindex\n")
(OUT / "404.html").write_text('<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Not found - Exvius Save Forge</title>'
    '<body style="background:#060913;color:#ece8dc;font-family:system-ui,sans-serif;display:grid;place-items:center;min-height:90vh;text-align:center">'
    '<div><h1 style="color:#f7e4a3">Page not found</h1><p><a style="color:#6cdcff" href="/">Open Exvius Save Forge</a> or <a style="color:#6cdcff" href="/downloads.html">get the app</a>.</p></div>')
(OUT / "robots.txt").write_text("User-agent: *\nDisallow: /downloads/\n")
(OUT / "LICENSES.txt").write_text("Exvius Save Forge: MIT. Pyodide: MPL-2.0 (see pyodide/LICENSE). Cinzel font: SIL OFL 1.1 (fonts/OFL-Cinzel.txt).\n"
                                  "FINAL FANTASY BRAVE EXVIUS names, data and art belong to Square Enix Co., Ltd. and gumi Inc. Fan-made, non-commercial.\n")
total = sum(p.stat().st_size for p in OUT.rglob("*") if p.is_file())
big = max((p.stat().st_size, p.name) for p in OUT.rglob("*") if p.is_file())
print(f"web edition {VERSION}: {sum(1 for p in OUT.rglob('*') if p.is_file())} files, {total/1e6:.1f} MB, largest {big[1]} {big[0]/1e6:.1f} MB -> {OUT}")
