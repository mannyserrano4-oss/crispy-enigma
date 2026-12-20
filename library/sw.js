/* Joke Library PWA Service Worker — Scoped Offline Support (iPhone + Android) */
const CACHE_PREFIX = 'joke-library-pwa-';
const CACHE_NAME = 'joke-library-pwa-final-v4';

// Core local files in this app's GitHub Pages folder
const LOCAL_ASSETS = [
  './',
  './index.html',
  './manifest.json',
  './apple-touch-icon.png?v=3',
  './apple-touch-icon.png'
];

// External assets loaded WITH CORS (QR generator + Google Fonts CSS)
const CORS_ASSETS = [
  'https://cdnjs.cloudflare.com/ajax/libs/qrcodejs/1.0.0/qrcode.min.js',
  'https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&family=Space+Grotesk:wght@600;700&display=swap'
];

// External assets loaded WITHOUT CORS (Tailwind CDN)
const NOCORS_ASSETS = [
  'https://cdn.tailwindcss.com'
];

function fetchWithTimeout(req, timeoutMs = 3000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  return fetch(req, { signal: controller.signal }).finally(() => clearTimeout(timer));
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => {
      const tasks = [
        ...LOCAL_ASSETS.map((url) =>
          cache.add(new Request(url, { mode: 'same-origin', cache: 'reload' }))
        ),
        ...CORS_ASSETS.map((url) => cache.add(new Request(url, { mode: 'cors' }))),
        ...NOCORS_ASSETS.map((url) => cache.add(new Request(url, { mode: 'no-cors' })))
      ];
      return Promise.allSettled(tasks);
    }).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((k) => k.startsWith(CACHE_PREFIX) && k !== CACHE_NAME)
          .map((k) => caches.delete(k))
      )
    ).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET' || !req.url.startsWith('http')) return;

  // Never cache live Gemini API calls or the service worker script itself
  if (req.url.includes('generativelanguage.googleapis.com') || req.url.endsWith('/sw.js')) {
    return;
  }

  // App page loads: Network-first with 3s lie-fi timeout, scoped cache fallback offline
  if (req.mode === 'navigate') {
    event.respondWith(
      fetchWithTimeout(req, 3000)
        .then((res) => {
          if (res && res.status === 200) {
            const copy1 = res.clone();
            const copy2 = res.clone();
            event.waitUntil(
              caches.open(CACHE_NAME).then((cache) =>
                Promise.all([
                  cache.put('./index.html', copy1),
                  cache.put('./', copy2)
                ])
              )
            );
          }
          return res;
        })
        .catch(() =>
          caches.open(CACHE_NAME).then((cache) =>
            cache.match('./index.html').then((r) => r || cache.match('./') || Response.error())
          )
        )
    );
    return;
  }

  // Immutable Google Font files: pure cache-first (no redundant background re-fetch)
  if (req.url.startsWith('https://fonts.gstatic.com/')) {
    event.respondWith(
      caches.open(CACHE_NAME).then((cache) =>
        cache.match(req).then((cached) => {
          if (cached) return cached;
          return fetch(req).then((res) => {
            if (res && (res.status === 200 || res.type === 'opaque')) {
              event.waitUntil(cache.put(req, res.clone()));
            }
            return res;
          });
        })
      )
    );
    return;
  }

  // Scripts, Tailwind, Google Fonts CSS, QR library, Icons & Manifest: Cache-first + safe background refresh
  event.respondWith(
    caches.open(CACHE_NAME).then((cache) =>
      cache.match(req).then((cached) => {
        const networkFetch = fetch(req)
          .then((res) => {
            if (res && (res.status === 200 || res.type === 'opaque')) {
              cache.put(req, res.clone());
            }
            return res;
          })
          .catch(() => cached || Response.error());

        if (cached) {
          event.waitUntil(networkFetch);
          return cached;
        }
        return networkFetch;
      })
    )
  );
});