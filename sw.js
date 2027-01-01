// Caches only the app itself, never weather or airspace answers: stale safety data is worse than none.
const C = 'drone-check-4', FILES = ['./', 'index.html', 'style.css', 'app.js', 'logic.js', 'sources.js', 'countries.js', 'manifest.webmanifest', 'icon-192.png', 'icon-512.png', 'vendor/leaflet.js', 'vendor/saira.woff2', 'vendor/saira-ext.woff2', 'data/countries.json', 'data/start.json', 'packs.js', 'vendor/leaflet.css'];
self.addEventListener('install', (e) => e.waitUntil(caches.open(C).then((c) => c.addAll(FILES)).then(() => self.skipWaiting())));
self.addEventListener('activate', (e) => e.waitUntil(caches.keys().then((k) => Promise.all(k.filter((n) => n.startsWith('drone-check-') && n !== C).map((n) => caches.delete(n)))).then(() => self.clients.claim())));
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(fetch(e.request).then((r) => { if (r.ok) { const k = r.clone(); e.waitUntil(caches.open(C).then((c) => c.put(e.request, k))); } return r; }).catch(() => caches.match(e.request, { ignoreSearch: true })));
});
