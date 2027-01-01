// Caches only the app itself, never weather or airspace answers: stale safety data is worse than none.
const C = 'drone-check-12', FILES = ['./', 'index.html', 'style.css', 'app.js', 'logic.js', 'drones.js', 'sources.js', 'countries.js', 'manifest.webmanifest', 'icon-192.png', 'icon-512.png', 'vendor/leaflet.js', 'vendor/saira.woff2', 'vendor/saira-ext.woff2', 'data/countries.json', 'data/start.json', 'packs.js', 'vendor/leaflet.css'];
self.addEventListener('install', (e) => e.waitUntil(caches.open(C).then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting())));
// After an update, open pages reload once so that old and new files never mix.
self.addEventListener('activate', (e) => e.waitUntil((async () => {
  const old = (await caches.keys()).filter((n) => n.startsWith('drone-check-') && n !== C); await Promise.all(old.map((n) => caches.delete(n)));
  await self.clients.claim();
  if (old.length) for (const w of await self.clients.matchAll({ type: 'window' })) w.navigate(w.url).catch(() => {});
})()));
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  // no-cache: always ask the server whether a file changed, because GitHub lets browsers reuse files for 10 minutes
  e.respondWith(fetch(e.request.mode === 'navigate' ? e.request.url : e.request, { cache: 'no-cache' }).then((r) => { if (r.ok) { const k = r.clone(); e.waitUntil(caches.open(C).then((c) => c.put(e.request, k))); } return r; }).catch(() => caches.match(e.request, { ignoreSearch: true })));
});
