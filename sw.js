// 端末に保存した版を先に表示する。アプリを更新するときは必ず CACHE の番号を上げること
const CACHE = "life-pilot-v12";
const LIBS = "life-pilot-libs";
const FILES = ["./", "index.html", "style.css", "app.js", "import.js", "ai.js", "outing.js", "council.js", "life.js", "link.js", "manifest.webmanifest", "icon.png"];
self.addEventListener("install", e => e.waitUntil(
  caches.open(CACHE).then(c => c.addAll(FILES.map(f => new Request(f, { cache: "reload" })))).then(() => self.skipWaiting())));
self.addEventListener("activate", e => e.waitUntil(
  caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith("life-pilot-") && k !== CACHE && k !== LIBS).map(k => caches.delete(k))))
    .then(() => self.clients.claim())));
self.addEventListener("fetch", e => {
  if (e.request.method !== "GET") return;
  const own = new URL(e.request.url).origin === location.origin;
  e.respondWith(caches.open(own ? CACHE : LIBS).then(async c => {
    const hit = await c.match(e.request, { ignoreSearch: own });
    if (hit) return hit;
    const r = await fetch(e.request);
    if (r.ok) c.put(e.request, r.clone());
    return r;
  }));
});
