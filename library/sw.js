/* Joke Library PWA Service Worker — Final Offline Support (iPhone + Android) */
const CACHE_NAME = 'joke-library-pwa-final-v2';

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
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    ).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET' || !req.url.startsWith('http')) return;

  // Never cache live Gemini API calls (if a user ever adds an optional key)
  if (req.url.includes('generativelanguage.googleapis.com')) return;

  // App page loads: Network-first when online (so updates appear), instant cache fallback offline
  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (res && res.status === 200) {
            const copy1 = res.clone();
            const copy2 = res.clone();
            caches.open(CACHE_NAME).then((cache) => {
              cache.put('./index.html', copy1);
              cache.put('./', copy2);
            });
          }
          return res;
        })
        .catch(() =>
          caches.match('./index.html').then((r) => r || caches.match('./'))
        )
    );
    return;
  }

  // Scripts, Tailwind, Google Fonts, QR library, Icons & Manifest: Cache-first + background refresh
  event.respondWith(
    caches.match(req).then((cached) => {
      const networkFetch = fetch(req)
        .then((res) => {
          if (res && (res.status === 200 || res.type === 'opaque')) {
            const copy = res.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(req, copy));
          }
          return res;
        })
        .catch(() => cached);

      return cached || networkFetch;
    })
  );
});