"""Assemble the unified Exvius Forge Companion static web edition (Save Forge + Vision Creation Station v3).
Usage: python3 tools/build_web.py [outdir]
Output: web-dist-site/ by default. 100% local, zero personal data."""
import json
import re
import shutil
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
OUT = Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / "web-dist-site"
PKG = ROOT / "exvius_editor"
SRC = ROOT / "web-src"
FORGE_UI = ROOT / "forge-ui"
APP_VERSION = "3.0.0"
EDITOR_VERSION = re.search(r'__version__ = "([^"]+)"', (PKG / "__init__.py").read_text()).group(1)

if not (FORGE_UI / "dist" / "index.html").exists():
    subprocess.run(["npm", "run", "build"], cwd=FORGE_UI, check=True)

if OUT.exists():
    shutil.rmtree(OUT)
(OUT / "py").mkdir(parents=True)
(OUT / "data").mkdir()

for f in ("app.js", "styles.css", "crystal-64.png", "crystal-128.png", "crystal-256.png", "crystal-300.png",
          "favicon-16.png", "favicon-32.png", "favicon.ico", "apple-touch-icon-180.png", "icon-maskable-512.png", "og-image.png"):
    if (PKG / "web" / f).exists():
        shutil.copy(PKG / "web" / f, OUT / f)

shutil.copytree(PKG / "web" / "fonts", OUT / "fonts")
shutil.copytree(SRC / "pyodide", OUT / "pyodide")
for f in ("forge-web.js", "sw.js"):
    shutil.copy(SRC / f, OUT / f)

for f in ("__init__.py", "model.py", "validate.py", "save_io.py", "equip_convert.py", "server.py", "adb.py", "dialogs.py",
          "engine_check.py", "art.py", "webapi.py", "apkcheck.py", "names.py", "vision_catalog.py"):
    shutil.copy(PKG / f, OUT / "py" / f)

for f in ("catalog.json", "new_save_template.json", "source_tags.json", "equip_maps_GL_r54.json",
          "unit_details.json", "art_manifest.json", "ffbe_forge_index.json"):
    shutil.copy(PKG / "data" / f, OUT / "data" / f)

for f in ("icon-192.png", "icon-512.png"):
    if (SRC / f).exists():
        shutil.copy(SRC / f, OUT / f)

sf_html = (PKG / "web" / "index.html").read_text(encoding="utf-8")
sf_html = sf_html.replace("/static/", "")
sf_html = sf_html.replace(
    '<script>window.FORGE = {token: "__TOKEN__", version: "__VERSION__"};</script>',
    '<meta name="theme-color" content="#060917">\n<link rel="manifest" href="manifest.webmanifest">\n'
    '<meta name="description" content="Exvius Save Forge: visual save editor for Exvius Offline & Exvius Eternal.">\n'
    '<script src="pyodide/pyodide.js"></script>\n<script src="forge-web.js?v=__VERSION__"></script>'
)
sf_html = sf_html.replace("__VERSION__", EDITOR_VERSION)
sf_html = sf_html.replace('content="width=device-width, initial-scale=1"', 'content="width=device-width, initial-scale=1, viewport-fit=cover"')
(OUT / "save-forge.html").write_text(sf_html, encoding="utf-8")

dist_dir = FORGE_UI / "dist"
for item in dist_dir.iterdir():
    dest = OUT / item.name
    if item.is_dir():
        if dest.exists():
            shutil.copytree(item, dest, dirs_exist_ok=True)
        else:
            shutil.copytree(item, dest)
    else:
        shutil.copy(item, dest)

(OUT / "manifest.webmanifest").write_text(json.dumps({
    "name": "Exvius Forge Companion",
    "short_name": "Exvius Forge",
    "description": "Unified Exvius Save Forge & Vision Creation Station v3 with shared local FFBE database.",
    "start_url": "./",
    "display": "standalone",
    "background_color": "#060917",
    "theme_color": "#060917",
    "icons": [
        {"src": "icon-192.png", "sizes": "192x192", "type": "image/png"},
        {"src": "icon-512.png", "sizes": "512x512", "type": "image/png"},
        {"src": "icon-maskable-512.png", "sizes": "512x512", "type": "image/png", "purpose": "maskable"}
    ]
}, indent=2), encoding="utf-8")

(OUT / "_headers").write_text(
    "/*\n  X-Content-Type-Options: nosniff\n  Referrer-Policy: no-referrer\n"
    "/*.js\n  Cache-Control: no-cache\n/*.css\n  Cache-Control: no-cache\n/*.html\n  Cache-Control: no-cache\n"
    "/assets/*\n  Cache-Control: public, max-age=31536000, immutable\n"
    "/py/*\n  Cache-Control: no-cache\n/pyodide/*\n  Cache-Control: public, max-age=31536000, immutable\n"
    "/data/*\n  Cache-Control: no-cache\n/*.wasm\n  Content-Type: application/wasm\n"
    "/data/vision/*\n  Cache-Control: no-store\n/data/vision-icons/*\n  Cache-Control: no-store\n"
    "/version.json\n  Access-Control-Allow-Origin: *\n  Cache-Control: no-cache\n"
    "/downloads/*\n  X-Robots-Tag: noindex\n",
    encoding="utf-8"
)

sw = OUT / "sw.js"
sw.write_text(re.sub(r'forge-shell-v[0-9.]+', 'forge-shell-v' + APP_VERSION, sw.read_text(encoding="utf-8")), encoding="utf-8")
fw = OUT / "forge-web.js"
fw.write_text(re.sub(r'const VERSION = "[^"]+";', 'const VERSION = "' + EDITOR_VERSION + '";', fw.read_text(encoding="utf-8")), encoding="utf-8")

(OUT / "404.html").write_text(
    '<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'
    '<title>Not found - Exvius Forge Companion</title>'
    '<body style="background:#060917;color:#ece8dc;font-family:system-ui,sans-serif;display:grid;place-items:center;min-height:90vh;text-align:center">'
    '<div><h1 style="color:#fde68a">Page not found</h1><p><a style="color:#22d3ee" href="/">Open Exvius Forge Companion</a></p></div>',
    encoding="utf-8"
)
(OUT / "robots.txt").write_text("User-agent: *\nDisallow: /downloads/\n", encoding="utf-8")
(OUT / "LICENSES.txt").write_text(
    "Exvius Forge Companion (Save Forge + Vision Creation Station v3): MIT. Pyodide: MPL-2.0. Cinzel font: SIL OFL 1.1.\n"
    "FINAL FANTASY BRAVE EXVIUS names, data and art belong to Square Enix Co., Ltd. and gumi Inc. Fan-made, non-commercial.\n",
    encoding="utf-8"
)

total = sum(p.stat().st_size for p in OUT.rglob("*") if p.is_file())
big = max((p.stat().st_size, p.name) for p in OUT.rglob("*") if p.is_file())
print(f"Unified Exvius Forge v{APP_VERSION} (Save Forge {EDITOR_VERSION}): {sum(1 for p in OUT.rglob('*') if p.is_file())} files, {total/1e6:.1f} MB, largest {big[1]} {big[0]/1e6:.1f} MB -> {OUT}")
