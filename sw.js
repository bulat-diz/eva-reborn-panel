/* EVA Control Center — service worker: кэширует только статические файлы, никогда не /api/. */
'use strict';

const CACHE_PREFIX = 'eva-control-static-';
const CACHE_NAME = CACHE_PREFIX + 'v2.0.1c';

const STATIC_ASSETS = [
  './',
  './index.html',
  './manifest.webmanifest',
  './assets/css/style.css',
  './assets/js/icons.js?v=2.0.1c',
  './assets/js/theme.js?v=2.0.1c',
  './assets/js/ui.js?v=2.0.1c',
  './assets/js/api.js?v=2.0.1c',
  './assets/js/player.js?v=2.0.1c',
  './assets/js/settings.js?v=2.0.1c',
  './assets/js/home.js?v=2.0.1c',
  './assets/js/ai.js?v=2.0.1c',
  './assets/js/voice.js?v=2.0.1c',
  './assets/js/personality.js?v=2.0.1c',
  './assets/js/memory.js?v=2.0.1c',
  './assets/js/radio.js?v=2.0.1c',
  './assets/js/news.js?v=2.0.1c',
  './assets/js/podcasts.js?v=2.0.1c',
  './assets/js/music.js?v=2.0.1c',
  './assets/js/automation.js?v=2.0.1c',
  './assets/js/system.js?v=2.0.1c',
  './assets/js/eva.js?v=2.0.1c',
  './assets/js/music-hub.js?v=2.0.1c',
  './assets/js/news-hub.js?v=2.0.1c',
  './assets/js/settings-hub.js?v=2.0.1c',
  './assets/js/app.js?v=2.0.1c',
  './assets/icons/icon.svg',
  './assets/icons/icon-192.png',
  './assets/icons/icon-512.png',
  './assets/icons/icon-maskable-512.png',
  './assets/icons/apple-touch-icon.png'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) => cache.addAll(STATIC_ASSETS))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(
        keys
          .filter((key) => key.indexOf(CACHE_PREFIX) === 0 && key !== CACHE_NAME)
          .map((key) => caches.delete(key))
      ))
      .then(() => self.clients.claim())
  );
});

function isApiPath(pathname) {
  // /api/... и вложенные пути вида /eva-control/api/... не кэшируем никогда.
  return /(^|\/)api(\/|$)/.test(pathname);
}

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;

  let url;
  try {
    url = new URL(request.url);
  } catch (e) {
    return;
  }
  if (url.origin !== self.location.origin) return;
  if (isApiPath(url.pathname)) return;

  // Навигация: сеть важнее, при отсутствии сети — сохранённый index.html.
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response && response.ok) {
            const copy = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put('./index.html', copy)).catch(() => {});
          }
          return response;
        })
        .catch(() => caches.match('./index.html').then((cached) => cached || caches.match('./')))
    );
    return;
  }

  // Статика: из кэша, иначе из сети с сохранением ответа.
  event.respondWith(
    caches.match(request).then((cached) => {
      if (cached) return cached;
      return fetch(request).then((response) => {
        if (response && response.ok && response.type === 'basic') {
          const copy = response.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(request, copy)).catch(() => {});
        }
        return response;
      });
    })
  );
});
