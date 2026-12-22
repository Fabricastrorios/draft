// Primero la red (siempre lo más nuevo) y, sin conexión, la última copia guardada.
const CACHE = 'mi-draft-web';
const FILES = ['./', 'app.webmanifest', 'icono.png'];
self.addEventListener('install', e => { self.skipWaiting(); e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES))); });
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith((async () => {
    const c = await caches.open(CACHE), key = e.request.mode === 'navigate' ? './' : e.request;
    try {
      const r = await fetch(e.request);
      if (r.ok) await c.put(key, r.clone());
      return r;
    } catch (err) { const old = await c.match(key); if (old) return old; throw err; }
  })());
});
