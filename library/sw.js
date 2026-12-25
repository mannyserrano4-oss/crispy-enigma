/* Joke Library PWA Service Worker — Instant Launch + Offline Support (iPhone + Android) */
const CACHE_PREFIX = 'joke-library-pwa-';
const CACHE_NAME = 'joke-library-pwa-final-v5';

// Core local files in this app's GitHub Pages folder
const LOCAL_ASSETS = [
  './',
  './index.html',
  './manifest.json',
  './icon.svg',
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

function fetchWithTimeout(req, timeoutMs = 4000) {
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
        ...CORS_ASSETS.map((url) =>
          cache.add(new Request(url, { mode: 'cors' }))
        ),
        // Use fetch + cache.put for no-cors assets because cache.add() rejects opaque responses
        ...NOCORS_ASSETS.map((url) => {
          const req = new Request(url, { mode: 'no-cors' });
          return fetch(req).then((res) => (res ? cache.put(req, res) : null));
        })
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

  // App page loads: Instant Cache-First + silent background update (eliminates launch wait)
  if (req.mode === 'navigate') {
    event.respondWith(
      caches.open(CACHE_NAME).then((cache) =>
        cache.match('./index.html').then((r) => r || cache.match('./')).then((cached) => {
          const bgUpdate = fetchWithTimeout(new Request('./index.html', { cache: 'no-cache' }), 4000)
            .then((res) => {
              if (res && res.status === 200) {
                const copy1 = res.clone();
                const copy2 = res.clone();
                return Promise.all([
                  cache.put('./index.html', copy1),
                  cache.put('./', copy2)
                ]).then(() => res);
              }
              return res;
            })
            .catch(() => cached || Response.error());

          if (cached) {
            event.waitUntil(bgUpdate);
            return cached;
          }
          return bgUpdate;
        })
      )
    );
    return;
  }

  // Static third-party libraries & font files: pure cache-first (no background re-download on every open)
  const isStaticExternal =
    req.url.startsWith('https://fonts.gstatic.com/') ||
    req.url.startsWith('https://cdnjs.cloudflare.com/') ||
    req.url.startsWith('https://cdn.tailwindcss.com');

  if (isStaticExternal) {
    event.respondWith(
      caches.open(CACHE_NAME).then((cache) =>
        cache.match(req).then((cached) => {
          if (cached) return cached;
          return fetch(req)
            .then((res) => {
              if (res && (res.status === 200 || res.type === 'opaque')) {
                event.waitUntil(cache.put(req, res.clone()));
              }
              return res;
            })
            .catch(() => Response.error());
        })
      )
    );
    return;
  }

  // Google Fonts CSS, Icons & Manifest: Cache-first + properly awaited background refresh
  event.respondWith(
    caches.open(CACHE_NAME).then((cache) =>
      cache.match(req).then((cached) => {
        const networkFetch = fetch(req)
          .then((res) => {
            if (res && (res.status === 200 || res.type === 'opaque')) {
              return cache.put(req, res.clone()).then(() => res);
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