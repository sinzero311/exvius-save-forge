/* Caches the app shell, the Python engine and icons so repeat visits are fast and work offline. */
const SHELL = "forge-shell-v1.0.10";
const ART = "forge-art-v1";
self.addEventListener("install", e => self.skipWaiting());
self.addEventListener("activate", e => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k !== SHELL && k !== ART) await caches.delete(k);
  await self.clients.claim();
})()));
self.addEventListener("fetch", e => {
  const req = e.request;
  if (req.method !== "GET") return;
  const u = new URL(req.url);
  const art = u.hostname === "raw.githubusercontent.com";
  const own = u.origin === self.location.origin;
  if (!art && !own) return;
  e.respondWith((async () => {
    const cache = await caches.open(art ? ART : SHELL);
    const hit = await cache.match(req);
    if (hit && (art || /\/(pyodide|data)\//.test(u.pathname))) return hit;
    try {
      const res = await fetch(req);
      if (res.ok || res.type === "opaque") cache.put(req, res.clone());
      return res;
    } catch (err) {
      if (hit) return hit;
      throw err;
    }
  })());
});
