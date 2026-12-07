// Garde une copie des fichiers de MyMusic. Les demandes vers d'autres sites
// (YouTube, pochettes...) ne passent jamais par ce cache.

const CACHE = 'mymusic-v15';
const FILES = [
  './',
  'manifest.json',
  'css/responsive.css',
  'css/player.css',
  'js/ui.js',
  'js/store.js',
  'js/key-store.js',
  'js/player.js',
  'js/session.js',
  'js/fullscreen.js',
  'js/player-view.js',
  'js/youtube-api.js',
  'js/library.js',
  'js/discover.js',
  'js/genres.js',
  'js/titles.js',
  'js/cloud.js',
  'js/config.js',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'icons/apple-touch-icon.png'
];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(
    FILES.map((file) => new Request(file, { cache: 'reload' }))
  )).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(
        keys.filter((key) => key.startsWith('mymusic-') && key !== CACHE).map((key) => caches.delete(key))
      ))
      .then(() => self.clients.claim())
  );
});

// Version en ligne d'abord, copie locale si le réseau ne répond pas.
// no-cache : vérifie qu'il n'y a pas de version plus récente après une mise à jour.
self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET' || new URL(request.url).origin !== self.location.origin) return;

  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    try {
      const response = await fetch(request, { cache: 'no-cache' });
      if (response.ok) event.waitUntil(cache.put(request, response.clone()));
      return response;
    } catch {
      return (await cache.match(request, { ignoreSearch: true }))
        || (request.mode === 'navigate' && await cache.match('./'))
        || Response.error();
    }
  })());
});
