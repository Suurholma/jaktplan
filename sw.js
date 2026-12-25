// Service worker for the Jaktplan app. Edit src/sw.js; build.py writes sw.js and stamps the cache name below.
// It keeps an offline copy so the app opens without mobile coverage in the forest.
//  - The page itself: network first (so updates arrive), the saved copy when offline.
//  - Map library and fonts: saved copy first (they never change at these addresses).
//  - SMHI weather: network first; offline, the last forecast that was fetched.
//  - Aerial photo tiles: not saved (too much data); they need coverage.
const CACHE = "jaktplan-eede950b2f1b";
const SHELL = [
  "./", "./manifest.webmanifest", "./icon-192.png", "./icon-512.png",
  "https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.css",
  "https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.js",
];
const STATIC_HOSTS = ["cdnjs.cloudflare.com", "fonts.googleapis.com", "fonts.gstatic.com"];

self.addEventListener("install", e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", e => {  // remove copies from older builds
  e.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(k => k.startsWith("jaktplan-") && k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

function save(req, res) {
  if (res.ok || res.type === "opaque") {
    const copy = res.clone();
    caches.open(CACHE).then(c => c.put(req, copy));
  }
  return res;
}

self.addEventListener("fetch", e => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (req.mode === "navigate" || url.origin === location.origin) {
    e.respondWith(fetch(req).then(r => save(req, r))
      .catch(() => caches.match(req).then(r => r || caches.match("./"))));
  } else if (url.hostname.endsWith("smhi.se")) {
    e.respondWith(fetch(req).then(r => save(req, r)).catch(() => caches.match(req)));
  } else if (STATIC_HOSTS.includes(url.hostname)) {
    e.respondWith(caches.match(req).then(r => r || fetch(req).then(res => save(req, res))));
  }
  // anything else (aerial photo tiles): the browser fetches it as usual
});
