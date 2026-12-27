// Service worker: aplikacja działa offline.
// Strona – najpierw sieć (żeby od razu łapać nowe wersje), przy braku sieci kopia z cache.
// Ikony, manifest i dekoder HEIC z CDN – najpierw cache.
const CACHE = "plansze-v3";
const CORE = ["./", "index.html", "manifest.webmanifest",
  "icons/icon-192.png", "icons/icon-512.png", "icons/icon-maskable-512.png", "icons/apple-touch-icon.png"];
const HEIF = "https://cdn.jsdelivr.net/npm/libheif-js@1.23.5/libheif-wasm/libheif-bundle.js";

self.addEventListener("install", (e) => {
  e.waitUntil((async () => {
    const c = await caches.open(CACHE);
    await c.addAll(CORE);
    // dekoder HEIC jest duży i z obcej domeny – pobierany w tle, jego brak nie blokuje instalacji
    fetch(HEIF, { mode: "no-cors" }).then((r) => c.put(HEIF, r)).catch(() => {});
    self.skipWaiting();
  })());
});

self.addEventListener("activate", (e) => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k !== CACHE) await caches.delete(k);
    await self.clients.claim();
  })());
});

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);

  if (req.mode === "navigate") {
    e.respondWith((async () => {
      try {
        const r = await fetch(req);
        const c = await caches.open(CACHE);
        c.put("./", r.clone());
        return r;
      } catch (err) {
        return (await caches.match("./")) || (await caches.match("index.html")) || Response.error();
      }
    })());
    return;
  }

  if (url.origin === location.origin || /libheif-js@/.test(url.pathname)) {
    e.respondWith((async () => {
      const hit = await caches.match(req);
      if (hit) return hit;
      const r = await fetch(req);
      if (r.ok || r.type === "opaque") (await caches.open(CACHE)).put(req, r.clone());
      return r;
    })());
  }
});
