/* Exvius Save Forge, web edition: runs the editor's own Python (model + validator) in the page with Pyodide.
   Saves never leave the device: files are read with a file picker and handed back as downloads. */
(function () {
  const VERSION = "1.0.10";
  const apk = typeof window.ForgeAndroid !== "undefined";
  window.FORGE = { token: "web", version: VERSION, web: true, apk };
  const realFetch = window.fetch.bind(window);
  const base = new URL(".", location.href).href;
  let ready = null, handle = null, pyRef = null;
  function note(msg) { const s = document.getElementById("status"); if (s) s.textContent = msg; }
  async function init() {
    note("Loading the editor engine (first visit downloads about 14 MB, then it's cached)…");
    const py = await loadPyodide({ indexURL: base + "pyodide/" });
    pyRef = py;
    const files = ["__init__.py", "model.py", "validate.py", "save_io.py", "equip_convert.py", "server.py", "adb.py", "dialogs.py", "engine_check.py", "art.py", "webapi.py", "apkcheck.py", "names.py", "vision_catalog.py"];
    py.FS.mkdirTree("/app/exvius_editor/data");
    py.FS.mkdirTree("/tmp/forge-home");
    await Promise.all(files.map(async f => py.FS.writeFile("/app/exvius_editor/" + f, await (await realFetch(base + "py/" + f)).text())));
    for (const d of ["catalog.json", "new_save_template.json", "source_tags.json", "equip_maps_GL_r54.json"]) {
      py.FS.writeFile("/app/exvius_editor/data/" + d, new Uint8Array(await (await realFetch(base + "data/" + d)).arrayBuffer()));
    }
    py.runPython("import os, sys; os.environ['EXVIUS_EDITOR_HOME']='/tmp/forge-home'; sys.path.insert(0, '/app'); from exvius_editor.webapi import handle");
    handle = py.globals.get("handle");
    note("Ready.");
  }
  window.FORGE_PY = () => ready || (ready = init());
  /* hand an APK to the Python side through the in-memory file system (no base64, no upload) */
  window.FORGE_FS_WRITE = async (name, buf) => {
    await window.FORGE_PY();
    pyRef.FS.mkdirTree("/tmp/forge-apk");
    const p = "/tmp/forge-apk/" + Date.now() + ".apk";
    pyRef.FS.writeFile(p, new Uint8Array(buf));
    return p;
  };
  window.fetch = async (input, init) => {
    const url = typeof input === "string" ? input : input.url;
    const u = new URL(url, location.href);
    const i = u.pathname.indexOf("/api/");
    if (u.origin === location.origin && i >= 0) {
      const p = u.pathname.slice(i);
      if (p === "/api/catalog") return realFetch(base + "data/catalog.json");
      if (p === "/api/details") return realFetch(base + "data/unit_details.json");
      await window.FORGE_PY();
      const out = handle(p, (init && init.body) || "{}");
      return new Response(out, { status: JSON.parse(out).error ? 400 : 200, headers: { "Content-Type": "application/json" } });
    }
    return realFetch(input, init);
  };
  /* icons straight from the public fan archives (the browser / service worker caches them) */
  let ARTM = null;
  window.FORGE_ART = async () => { if (!ARTM) ARTM = await (await realFetch(base + "data/art_manifest.json")).json(); return ARTM; };
  window.FORGE_ART_URLS = (kind, id) => {
    if (!ARTM) return [];
    let c = (ARTM[kind] || {})[id];
    if (!c && kind === "units") { const alt = (ARTM.unit_standins || {})[id]; if (alt) c = (ARTM.units || {})[alt]; }
    if (!c) return [];
    const out = [];
    c.forEach((rel, n) => { if (rel && ARTM.sources[n]) out.push(ARTM.sources[n].base + rel.split("/").map(encodeURIComponent).join("/")); });
    return out;
  };
  /* hand a finished file to the user */
  window.FORGE_DOWNLOAD = (name, b64) => {
    if (apk) { window.ForgeAndroid.saveFile(name, b64); return "apk"; }
    const bin = atob(b64); const a8 = new Uint8Array(bin.length);
    for (let k = 0; k < bin.length; k++) a8[k] = bin.charCodeAt(k);
    const blob = new Blob([a8], { type: name.endsWith(".zip") ? "application/zip" : "application/json" });
    const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = name;
    document.body.append(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 4000);
    return "download";
  };
  if (!apk && "serviceWorker" in navigator && location.protocol === "https:") navigator.serviceWorker.register("sw.js").catch(() => {});
})();
