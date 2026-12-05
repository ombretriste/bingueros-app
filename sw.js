// Cambia la versión al modificar archivos para que los móviles descarguen la nueva versión
const CACHE = 'bingapp-v0.2.1';
const ASSETS = [
  './',
  'index.html',
  'styles.css',
  'logo.css',
  'logo.js',
  'app.js',
  'boot.js',
  'manifest.webmanifest',
  'icons/icon.svg',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'icons/apple-touch-icon.png',
  'icons/icon-maskable-512.png',
];

// Se guarda archivo a archivo: si uno falla, el resto queda disponible sin conexión.
self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE).then((cache) => Promise.allSettled(ASSETS.map((a) => cache.addAll([a]))))
  );
  self.skipWaiting();
});

// Solo se borran cachés antiguas de BingAPP.
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('bingapp-') && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

// Red primero (para recibir actualizaciones); caché si no hay conexión. La API nunca se cachea.
self.addEventListener('fetch', (event) => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin || url.pathname.match(/\/api\/|^\/_vercel\//)) return;
  event.respondWith(
    fetch(request)
      .then((response) => {
        if (response.ok) {
          const copy = response.clone();
          event.waitUntil(caches.open(CACHE).then((cache) => cache.put(request, copy)));
        }
        return response;
      })
      .catch(async () => {
        const cached = await caches.match(request, { ignoreSearch: request.mode === 'navigate' });
        if (cached) return cached;
        if (request.mode === 'navigate') {
          const home = await caches.match('./') || await caches.match('index.html');
          if (home) return home;
        }
        return Response.error();
      })
  );
});
