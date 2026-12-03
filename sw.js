/* Service worker: la app funciona sin internet.
   Cada versión tiene su propio caché y se instala completa o no se instala (nunca mezcla archivos viejos y nuevos).
   La versión la escribe "npm run version"; no la edites a mano. */
const VERSION = '2026.12.03-d31fd92';
const CACHE = 'micaja-' + VERSION;
const ASSETS = ['./', 'index.html', 'styles.css', 'manifest.webmanifest', 'js/version.js', 'js/core.js', 'js/seed.js', 'js/store.js', 'js/sync.js', 'js/lock.js', 'js/charts.js', 'js/importer.js', 'js/app.js', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/apple-touch-icon.png'];

self.addEventListener('install', e => {
  // cache: 'reload' evita copiar al caché archivos viejos que el navegador aún tenga guardados.
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(ASSETS.map(u => new Request(u, { cache: 'reload' })))));
});
self.addEventListener('activate', e => {
  // Solo borra cachés de Mi Caja: el dominio github.io se comparte con otros proyectos tuyos.
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('micaja-') && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
// La versión nueva espera hasta que el usuario toque "Actualizar".
self.addEventListener('message', e => { if (e.data === 'SKIP_WAITING') self.skipWaiting(); });
self.addEventListener('fetch', e => {
  const req = e.request, u = new URL(req.url);
  if (req.method !== 'GET' || u.origin !== location.origin) return; // Google/Drive van directo a la red
  e.respondWith(caches.open(CACHE).then(async c => {
    const hit = await c.match(req, { ignoreSearch: true });
    if (hit) return hit;
    try { return await fetch(req); } catch (err) {
      if (req.mode === 'navigate') { const home = await c.match('index.html'); if (home) return home; }
      throw err;
    }
  }));
});
