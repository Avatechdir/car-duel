// Сервис-воркер: игра запускается без сети.
// При установке в кеш кладутся все файлы сборки (список вписывает vite.config.ts при сборке).
// index.html и манифест — сначала из сети, чтобы новая версия приходила сразу; без сети — из кеша.
// Остальное (скрипты с хешем в имени, иконки, звуки) — из кеша.
const VERSION = '__VERSION__';
const PRECACHE = [] /* __PRECACHE__ */;
const CACHE = 'car-duel-' + VERSION;

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(PRECACHE)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  const url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== location.origin) return;
  const fresh = req.mode === 'navigate' || url.pathname.endsWith('.webmanifest');
  if (fresh) {
    // no-cache: мимо HTTP-кеша браузера (GitHub Pages разрешает держать страницу 10 минут), иначе новая версия приходит с опозданием.
    e.respondWith(fetch(req, { cache: 'no-cache' }).then((res) => {
      const copy = res.clone();
      caches.open(CACHE).then((c) => c.put(req, copy));
      return res;
    }).catch(() => caches.match(req, { ignoreSearch: true }).then((hit) => hit || caches.match('./'))));
    return;
  }
  e.respondWith(caches.match(req, { ignoreSearch: true }).then((hit) => hit || fetch(req).then((res) => {
    const copy = res.clone();
    caches.open(CACHE).then((c) => c.put(req, copy));
    return res;
  })));
});
