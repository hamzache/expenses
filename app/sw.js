// Stale-while-revalidate: open instantly from cache (fast + offline), refresh the cache in the
// background so the next launch gets any new version — even if VERSION isn't bumped.
const VERSION = 'v3';
const CACHE = `expenses-${VERSION}`;
const FILES = [
  './', 'index.html', 'style.css', 'manifest.webmanifest',
  'js/main.js', 'js/money.js', 'js/summary.js', 'js/backup.js', 'js/db.js', 'js/pocket.js',
  'icons/icon-192.png', 'icons/icon-512.png',
];

self.addEventListener('install', (e) => {
  e.waitUntil(
    caches.open(CACHE)
      .then((c) => c.addAll(FILES.map((u) => new Request(u, { cache: 'reload' })))) // bypass HTTP cache
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('expenses-') && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const key = req.mode === 'navigate' ? './' : req;
    const hit = await cache.match(key, { ignoreSearch: true });
    const refresh = fetch(req, { cache: 'no-cache' })
      .then((res) => {
        if (res.ok) cache.put(key, res.clone());
        return res;
      })
      .catch(() => undefined);
    if (hit) {
      e.waitUntil(refresh);
      return hit;
    }
    return (await refresh) || Response.error();
  })());
});
