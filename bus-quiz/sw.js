const CACHE = "bus-quiz-v17";
/* 버전 쿼리(?v=25)를 붙인 파일은 index.html의 <script src>와 같은 주소로 맞춰 미리 캐시한다 */
const PRECACHE = [
  "./",
  "./index.html",
  "./packs.js?v=25",
  "./sch-data.js?v=25",
  "./transit-modes.js?v=25",
  "./manifest.json",
  "./icon-192.png",
  "./icon-512.png",
  "./icon-maskable-192.png",
  "./icon-maskable-512.png",
  "./apple-touch-icon.png",
  "./favicon-32.png",
  "./assets/bg-airport-2.jpg",
  "./assets/bg-airport.jpg",
  "./assets/bg-berlin-2.jpg",
  "./assets/bg-berlin.jpg",
  "./assets/bg-busan-2.jpg",
  "./assets/bg-busan.jpg",
  "./assets/bg-daegu-2.jpg",
  "./assets/bg-daegu.jpg",
  "./assets/bg-daejeon-2.jpg",
  "./assets/bg-daejeon.jpg",
  "./assets/bg-heidelberg-2.jpg",
  "./assets/bg-heidelberg.jpg",
  "./assets/bg-kyoto-2.jpg",
  "./assets/bg-kyoto.jpg",
  "./assets/bg-la-2.jpg",
  "./assets/bg-la.jpg",
  "./assets/bg-london-2.jpg",
  "./assets/bg-london.jpg",
  "./assets/bg-munich-2.jpg",
  "./assets/bg-munich.jpg",
  "./assets/bg-nyc-2.jpg",
  "./assets/bg-nyc.jpg",
  "./assets/bg-osaka-2.jpg",
  "./assets/bg-osaka.jpg",
  "./assets/bg-seoul-2.jpg",
  "./assets/bg-seoul.jpg",
  "./assets/bg-sf-2.jpg",
  "./assets/bg-sf.jpg",
  "./assets/bg-tokyo-2.jpg",
  "./assets/bg-tokyo.jpg",
  "./assets/bus-interior.png"
];

/* 설치: 앱 껍데기와 게임 에셋 전체를 미리 캐시해 오프라인에서도 바로 실행 */
self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE).then((cache) => cache.addAll(PRECACHE)).then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE && k.startsWith("bus-quiz-")).map((k) => caches.delete(k)))
    ).then(() => self.clients.claim())
  );
});

/* index.html · packs.js · sch-data.js 는 항상 네트워크 먼저(옛 캐시가 남지 않게), 오프라인이면 캐시.
   이미지 등 정적 에셋은 캐시 먼저. */
self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  const isPage = req.mode === "navigate" || url.pathname.endsWith("/") || url.pathname.endsWith("index.html");
  const isData = /\/(sch-data|packs|transit-modes)\.js$/.test(url.pathname);

  if (isPage || isData) {
    event.respondWith(
      fetch(req, { cache: "no-store" })
        .then((res) => {
          if (res && res.ok) {
            const copy = res.clone();
            caches.open(CACHE).then((cache) => cache.put(req, copy)).catch(() => {});
          }
          return res;
        })
        .catch(() =>
          caches.match(req, { ignoreSearch: true }).then((cached) => {
            if (cached) return cached;
            if (isPage) return caches.match("./index.html");
            return new Response("", { status: 504, statusText: "offline" });
          })
        )
    );
    return;
  }

  event.respondWith(
    caches.match(req, { ignoreSearch: true }).then((cached) => {
      if (cached) return cached;
      return fetch(req).then((res) => {
        if (res.ok) {
          const copy = res.clone();
          caches.open(CACHE).then((cache) => cache.put(req, copy)).catch(() => {});
        }
        return res;
      });
    })
  );
});
