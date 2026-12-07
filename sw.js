/* MyStudy Service Worker - PWA 离线支持(PRD 13.2)
   静态资源缓存优先, 数据全部在本机 IndexedDB, 不依赖远程服务。 */
const CACHE = "mystudy-v1";
const ASSETS = [
  "./",
  "./index.html",
  "./styles.css",
  "./manifest.webmanifest",
  "./js/db.js",
  "./js/logic.js",
  "./js/importer.js",
  "./js/app.js",
  "./assets/vue.global.prod.js",
  "./assets/chart.umd.js",
  "./assets/mammoth.browser.min.js",
  "./assets/xlsx.full.min.js",
  "./assets/pdf.min.js",
  "./assets/pdf.worker.min.js",
  "./data/软件测试学习路线.json",
];

self.addEventListener("install", (e) => {
  e.waitUntil(
    caches.open(CACHE).then((c) => c.addAll(ASSETS)).then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys().then((keys) => Promise.all(
      keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))
    )).then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (e) => {
  if (e.request.method !== "GET") return;
  e.respondWith(
    caches.match(e.request).then((cached) => cached || fetch(e.request)
      .then((resp) => {
        const copy = resp.clone();
        caches.open(CACHE).then((c) => c.put(e.request, copy));
        return resp;
      })
      .catch(() => caches.match("./index.html")))
  );
});
