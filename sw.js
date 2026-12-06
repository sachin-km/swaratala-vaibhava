// Minimal service worker: makes the app installable and work offline.
// Strategy: stale-while-revalidate for same-origin GETs.
const CACHE = "surtaalvaibhav-v20";
// Small app shell: this is all the install step waits for, so installing stays quick and
// reliable even on a slow connection.
const ASSETS = [
  "./",
  "index.html",
  "css/styles.css",
  "js/app.js",
  "js/i18n.js",
  "js/engine.js",
  "js/tanpura.js",
  "js/tabla.js",
  "js/metronome.js",
  "manifest.webmanifest",
  "img/body-green.svg",
  "img/border-green.svg",
  "img/body-pink.svg",
  "img/border-pink.svg",
  "img/body-yellow.svg",
  "img/border-yellow.svg",
  "img/border-maroon.svg",
  "icons/icon.svg",
  "icons/icon-192.png",
  "icons/icon-512.png",
];

// The Sa-Pa loops (about 4.7 MB) are cached afterwards, best-effort: a failed download here
// must never fail the install. (The big Sa-Ma loops are cached the first time you play them.)
const AUDIO = ["c", "c_sharp", "d", "d_sharp", "e", "f", "f_sharp", "g", "g_sharp", "a", "a_sharp", "b"].map(
  (n) => `audio/tanpura/spardha/sapa/${n}.mp3`
);
async function cacheAudio() {
  const c = await caches.open(CACHE);
  for (const url of AUDIO) {
    try {
      if (!(await c.match(url))) await c.add(url);
    } catch (_) {}
  }
}

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(ASSETS)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
      .then(() => {
        cacheAudio(); // not awaited: runs in the background after activation
      })
  );
});

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET" || new URL(req.url).origin !== location.origin) return;
  e.respondWith(
    caches.match(req).then((cached) => {
      const network = fetch(req)
        .then((res) => {
          if (res.ok) {
            const copy = res.clone();
            caches.open(CACHE).then((c) => c.put(req, copy));
          }
          return res;
        })
        .catch(() => cached);
      return cached || network;
    })
  );
});
