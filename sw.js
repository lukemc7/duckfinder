// Marsh Mate service worker: lets the app open with no signal and
// replays the last results of a search that already ran.
const VERSION = "marshmate-v13";
const SHELL = VERSION + "-shell";
const DATA = VERSION + "-data";
const DATA_MAX = 600; // saved lookups (sightings, land checks, weather)

const LOCAL = ["./", "index.html", "manifest.webmanifest", "icon-192.png", "icon-512.png", "icon-maskable-512.png", "apple-touch-icon.png", "favicon.png"];
const CDN = [
  "https://unpkg.com/leaflet@1.9.4/dist/leaflet.css",
  "https://unpkg.com/leaflet@1.9.4/dist/leaflet.js",
  "https://unpkg.com/leaflet.heat@0.2.0/dist/leaflet-heat.js"
];

self.addEventListener("install", e => {
  e.waitUntil((async () => {
    const c = await caches.open(SHELL);
    await c.addAll(LOCAL);
    // The map library is optional: the list still works without it.
    await Promise.all(CDN.map(u => c.add(u).catch(() => {})));
    self.skipWaiting();
  })());
});

self.addEventListener("activate", e => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (!k.startsWith(VERSION)) await caches.delete(k);
    await self.clients.claim();
  })());
});

async function trim(cache) {
  const keys = await cache.keys();
  for (let i = 0; i < keys.length - DATA_MAX; i++) await cache.delete(keys[i]);
}

// Try the network; fall back to the saved copy when there's no signal.
async function networkFirst(req, cacheName, limit) {
  const cache = await caches.open(cacheName);
  try {
    const res = await fetch(req);
    if (res.ok && res.type !== "opaque") {
      await cache.put(req, res.clone());
      if (limit) trim(cache);
    }
    return res;
  } catch (err) {
    const hit = await cache.match(req, { ignoreVary: true });
    if (hit) return hit;
    throw err;
  }
}

self.addEventListener("fetch", e => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);

  // The page itself: newest version when online, saved copy offline.
  if (req.mode === "navigate") {
    e.respondWith(networkFirst(req, SHELL).catch(() => caches.match("index.html")));
    return;
  }
  // App files and the map library: saved copy first (they're versioned).
  if (url.origin === location.origin || url.hostname === "unpkg.com") {
    e.respondWith(caches.match(req, { ignoreVary: true }).then(hit => hit || networkFirst(req, SHELL)));
    return;
  }
  // Satellite map pictures are too large to save; they need signal.
  if (url.hostname === "server.arcgisonline.com") return;
  // Everything else is a data lookup: sightings, land, rules, weather, place search.
  e.respondWith(networkFirst(req, DATA, true));
});
