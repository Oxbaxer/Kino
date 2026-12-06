// Kino's service worker: what makes the interface installable as an app (phone, tablet, computer).
// It keeps nothing but a small "no connection" page: the interface itself, the server, pictures
// and video always come from the network, so a `git pull` is seen at once and nothing goes stale.
'use strict';

const CACHE = 'kino-shell-2';
const OFFLINE = ['offline.html', 'icons/icon-192.png'];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(OFFLINE)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key))))
      .then(() => self.clients.claim()),
  );
});

// Only page loads are looked at: when the network is gone, show the offline page instead of the
// browser's error. Every other request (API, pictures, video) goes straight through untouched.
self.addEventListener('fetch', (event) => {
  if (event.request.mode !== 'navigate') return;
  event.respondWith(fetch(event.request).catch(() => caches.match('offline.html')));
});
