const CACHE = 'quizgate-kit-v3';
const FILES = [
  './', './index.html', './css/site.css', './css/themes.css', './js/main.js',
  './favicon.svg', './assets/icons/gate/favicon-96x96.png',
  './assets/illustrations/quizgate-hero.webp'
];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(FILES)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key))))
      .then(() => self.clients.claim())
  );
});

async function fetchAndCache(request) {
  const response = await fetch(request);
  if (response.ok) {
    const cache = await caches.open(CACHE);
    await cache.put(request, response.clone()).catch(() => {});
  }
  return response;
}

self.addEventListener('fetch', (event) => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== location.origin) return;

  // Refresh navigation, feedback code, and the pack index whenever online.
  const onlineFirst = request.mode === 'navigate'
    || url.pathname === '/js/feedback.js'
    || url.pathname === '/curricula/index.json';
  if (onlineFirst) {
    event.respondWith(fetchAndCache(request).catch(async (error) => {
      const cached = await caches.match(request);
      if (cached) return cached;
      if (request.mode === 'navigate') {
        const home = await caches.match('./index.html');
        if (home) return home;
      }
      throw error;
    }));
  } else {
    event.respondWith(caches.match(request).then((cached) => cached || fetchAndCache(request)));
  }
});
