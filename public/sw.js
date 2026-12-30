// Caches game files so repeat visits load without re-downloading assets.
// Bump VERSION whenever files under /assets change.
const VERSION = "sakura-rift-v4";
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== location.origin || url.pathname.startsWith("/api/")) return;
  const immutable = url.pathname.startsWith("/assets/") || url.pathname.startsWith("/_next/static/");
  e.respondWith(
    caches.open(VERSION).then(async (cache) => {
      if (immutable) {
        const hit = await cache.match(e.request);
        if (hit) return hit;
      }
      try {
        const res = await fetch(e.request);
        if (res.ok) cache.put(e.request, res.clone());
        return res;
      } catch (err) {
        const hit = await cache.match(e.request);
        if (hit) return hit;
        throw err;
      }
    }),
  );
});
