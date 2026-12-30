/* =========================================================
   SERENE OFFLINE — SERVICE WORKER (iOS / iPadOS PWA)
   ========================================================= */

const CACHE_NAME = 'serene-offline-v6';

// Core files pre-cached on first online visit
const CORE_ASSETS = [
  './',
  './index.html',
  './manifest.json',
  'https://cdn.tailwindcss.com'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then(async (cache) => {
      for (const url of CORE_ASSETS) {
        try {
          const req = url.startsWith('http') ? new Request(url, { mode: 'no-cors' }) : url;
          const res = await fetch(req);
          if (res && (res.ok || res.type === 'opaque')) {
            await cache.put(url, res);
          }
        } catch (err) {
          console.warn('[SW] Pre-cache skipped for:', url);
        }
      }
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
  if (req.method !== 'GET') return;

  // Never intercept iOS audio range requests or Gemini API calls
  if (req.headers.has('range')) return;
  const url = new URL(req.url);
  if (url.hostname.includes('generativelanguage.googleapis.com')) return;

  // 1. Network-First with 5-second timeout for HTML & manifest
  const isNavOrDoc = req.mode === 'navigate' || url.pathname.endsWith('.html') || url.pathname.endsWith('manifest.json');
  if (isNavOrDoc) {
    let timerId;
    const timeoutPromise = new Promise((_, reject) => {
      timerId = setTimeout(() => reject(new Error('Timeout')), 5000);
    });

    const networkFetch = fetch(req)
      .then((res) => {
        clearTimeout(timerId);
        if (res && res.ok) {
          const copy = res.clone();
          caches.open(CACHE_NAME).then((c) => c.put(req, copy));
        }
        return res;
      })
      .catch((err) => {
        clearTimeout(timerId);
        throw err;
      });

    event.respondWith(
      Promise.race([networkFetch, timeoutPromise]).catch(() => {
        networkFetch.catch(() => {});
        return caches.match(req).then((hit) => hit || caches.match('./index.html'));
      })
    );
    return;
  }

  // 2. Cache-First for sounds/*.mp3, Tailwind CDN & fonts (instant zero-buffer playback)
  event.respondWith(
    caches.match(req).then((cached) => {
      if (cached) return cached;
      return fetch(req)
        .then((res) => {
          if (res && (res.ok || res.type === 'opaque')) {
            const copy = res.clone();
            caches.open(CACHE_NAME).then((c) => c.put(req, copy));
          }
          return res;
        })
        .catch(() => new Response('', { status: 504, statusText: 'Offline' }));
    })
  );
});