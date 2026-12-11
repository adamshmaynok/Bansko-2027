// Keeps the trip page usable offline (on the mountain without signal): the page, its icons and the
// last lift status come from the cache when the network is down. Everything else goes to the network.
const CACHE = 'bansko-2027-v24';
const CORE = ['./', './index.html', './trip.ics', './qr-villa.svg', './qr-site.svg', './manifest.webmanifest', './apple-touch-icon.png', './icon-192.png', './icon-512.png', './fonts/heebo-hebrew.woff2', './fonts/heebo-latin.woff2'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(CORE)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin || url.pathname.includes('/game/')) return;
  // Network first, so the page and status are always fresh when there is signal.
  e.respondWith(
    fetch(e.request).then((res) => {
      if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)); }
      return res;
    }).catch(() => caches.match(e.request, { ignoreSearch: true }).then((r) => r || caches.match('./index.html')))
  );
});
