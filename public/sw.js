const CACHE_NAME = 'saripos-offline-v2';

const PRECACHE_URLS = [
  '/',
  '/index.html',
  '/manifest.webmanifest',
  '/icon.svg',
  '/product-images/pancit-canton-original.jpg',
  '/product-images/pancit-canton-calamansi.jpg',
  '/product-images/green-tea-apple.jpg',
  '/product-images/cola-mismo.jpg',
  '/product-images/corned-beef.jpg',
  '/product-images/milk-sachet.jpg',
  '/product-images/coffee-sachet.jpg',
  '/product-images/soy-sauce.jpg',
  '/product-images/crackers.jpg',
  '/product-images/dinorado-rice.jpg',
  '/product-images/washed-sugar.jpg',
  '/product-images/fresh-eggs.jpg',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(PRECACHE_URLS)).catch(() => {})
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))
      )
    )
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  // Never intercept local API calls — api.ts handles server vs IndexedDB fallback
  if (url.pathname.startsWith('/api/')) return;
  if (url.origin !== self.location.origin) return;

  // Network-first for HTML navigation so fresh deploys update cleanly, with offline cache fallback
  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req)
        .then((res) => {
          const clone = res.clone();
          caches.open(CACHE_NAME).then((c) => c.put('/index.html', clone));
          return res;
        })
        .catch(() => caches.match('/index.html'))
    );
    return;
  }

  // Cache-first for static JS/CSS/images
  event.respondWith(
    caches.match(req).then((cached) => {
      if (cached) return cached;
      return fetch(req).then((res) => {
        if (res && res.status === 200) {
          const clone = res.clone();
          caches.open(CACHE_NAME).then((c) => c.put(req, clone));
        }
        return res;
      });
    })
  );
});
