// Kino's service worker: what makes the interface installable as an app (phone, tablet, computer), and
// what lets it open without a connection to play the films downloaded on the device (downloads.js).
// Kino's own files always come from the network first, so a `git pull` is seen at once; a copy of each is
// kept and used only when the network is gone. The server (/server/: library, pictures, video) and the
// TV app (/tv/) are never kept: they always go straight through.
'use strict';

const CACHE = 'kino-shell-4';
const OFFLINE = ['offline.html', 'icons/icon-192.png'];
const NEVER_KEPT = /\/(server|tv|requests-api|keys-api|backup-api|cleanup-api|update-api)\//;

function isPrivateRequest(request, url) {
  return request.headers.has('authorization') || request.headers.has('x-kino-token')
    || url.searchParams.has('ApiKey') || url.searchParams.has('api_key');
}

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

/** The network, and a copy kept for later; without a network, the copy (the page: Kino's start page). */
async function networkFirst(event) {
  const request = event.request;
  const page = request.mode === 'navigate';
  // Every page load is Kino's single page, whatever comes after it in the address.
  const key = page ? new URL('./', self.registration.scope).href : request;
  const cache = await caches.open(CACHE);
  try {
    const response = await fetch(request);
    if (response.ok && response.type === 'basic') event.waitUntil(cache.put(key, response.clone()));
    return response;
  } catch (err) {
    const kept = await cache.match(key);
    if (kept) return kept;
    if (page) return (await cache.match('offline.html')) || Response.error();
    throw err;
  }
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin || NEVER_KEPT.test(url.pathname) || request.headers.has('range') || isPrivateRequest(request, url)) return;
  event.respondWith(networkFirst(event));
});
