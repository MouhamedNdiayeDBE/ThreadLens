/* ThreadLens offline shell. API responses are deliberately never cached. */
'use strict';

const CACHE_PREFIX = 'threadlens-shell-';
const CACHE_NAME = `${CACHE_PREFIX}0.2.10-r1`;
const PRECACHE_URLS = ['/', '/manifest.webmanifest', '/device-layout.js', '/privacy/', '/support/'];

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    await Promise.all(PRECACHE_URLS.map(async (url) => {
      try {
        const response = await fetch(url, { cache: 'reload', credentials: 'same-origin' });
        if (response.ok && response.type !== 'opaque') await cache.put(url, response);
      } catch {
        // Keep installation possible on restricted networks; runtime caching
        // fills the shell after the first successful visit.
      }
    }));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const names = await caches.keys();
    await Promise.all(names
      .filter((name) => name.startsWith(CACHE_PREFIX) && name !== CACHE_NAME)
      .map((name) => caches.delete(name)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;

  let url;
  try { url = new URL(request.url); } catch { return; }
  if (url.origin !== self.location.origin) return;
  // Metadata URLs, health checks, the worker script itself and requests with
  // query parameters must stay network-only. In particular, source URLs and
  // metadata responses are never written to Cache Storage.
  if (url.pathname === '/api' || url.pathname.startsWith('/api/') ||
      url.pathname === '/healthz' || url.pathname === '/sw.js' || url.search) return;

  if (request.mode === 'navigate') {
    event.respondWith((async () => {
      try {
        const response = await fetch(request);
        if (response.ok && response.type !== 'opaque') {
          const cache = await caches.open(CACHE_NAME);
          await cache.put(request, response.clone());
          if (url.pathname === '/') await cache.put('/', response.clone());
        }
        return response;
      } catch {
        const cache = await caches.open(CACHE_NAME);
        const routeFallback = url.pathname === '/privacy' ? '/privacy/'
          : url.pathname === '/support' ? '/support/' : '/';
        const cached = await cache.match(request) || await cache.match(routeFallback) || await cache.match('/');
        if (cached) return cached;
        return new Response('ThreadLens est hors connexion. Ouvre l’application une première fois avec Internet pour préparer sa bibliothèque hors ligne.', {
          status: 503,
          headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' },
        });
      }
    })());
    return;
  }

  // Cache-first for same-origin static resources: built JS/CSS, local fonts,
  // icons and the web manifest. Hashed build assets are immutable by design;
  // the cache name changes for each application delivery.
  if (url.pathname.startsWith('/assets/') || url.pathname === '/manifest.webmanifest' || url.pathname === '/device-layout.js') {
    event.respondWith((async () => {
      const cache = await caches.open(CACHE_NAME);
      const cached = await cache.match(request);
      if (cached) return cached;
      try {
        const response = await fetch(request);
        if (response.ok && response.type !== 'opaque') await cache.put(request, response.clone());
        return response;
      } catch {
        return new Response('Ressource indisponible hors connexion.', {
          status: 503,
          headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' },
        });
      }
    })());
  }
});
