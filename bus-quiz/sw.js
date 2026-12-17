const CACHE = "bus-quiz-v3";
const ASSETS = [
  "./",
  "./index.html",
  "./packs.js",
  "./manifest.json",
  "./icon-192.png",
  "./icon-512.png",
  "./assets/bg-seoul.jpg",
  "./assets/bg-busan.jpg",
  "./assets/bg-daegu.jpg",
  "./assets/bg-daejeon.jpg",
  "./assets/bg-airport.jpg",
  "./assets/bg-tokyo.jpg",
  "./assets/bg-kyoto.jpg",
  "./assets/bg-nyc.jpg",
  "./assets/bg-sf.jpg",
  "./assets/bg-london.jpg",
  "./assets/bg-berlin.jpg",
  "./assets/bg-heidelberg.jpg"
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE).then((cache) => cache.addAll(ASSETS)).then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))
    ).then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  event.respondWith(
    caches.match(event.request).then((cached) => cached || fetch(event.request))
  );
});
