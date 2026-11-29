// Service worker: gör sajten installerbar och användbar utan uppkoppling.
// Allt från den egna sajten hämtas från nätet i första hand (så att nya
// resultat alltid syns) och från cachen om nätet inte svarar.
const CACHE = 'skidskytte-v9';
const SHELL = ['./', 'index.html', 'assets/style.css', 'assets/app.js', 'assets/ui.js', 'assets/stats.js', 'assets/live.js', 'assets/model.js', 'assets/analysis.js', 'assets/core.js', 'assets/views.js', 'assets/views2.js', 'manifest.webmanifest', 'assets/icons/icon-192.png'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  const key = url.origin + url.pathname; // ignorera ?t= så att cachen återanvänds offline
  // Avslutade säsonger, avgjorda lopp och ikoner ändras inte: ta dem från cachen direkt.
  if (/\/data\/(seasons\/\d{4}|races\/|photos\/)|\/assets\/icons\//.test(url.pathname)) {
    e.respondWith(caches.match(key).then((hit) => hit ?? fetch(e.request).then((res) => {
      if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(key, copy)); }
      return res;
    })));
    return;
  }
  e.respondWith(fetch(e.request, { cache: 'no-cache' }).then((res) => {
    if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(key, copy)); }
    return res;
  }).catch(() => caches.match(key).then((hit) => hit ?? caches.match('index.html'))));
});
