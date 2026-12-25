// Service Worker: nimmt nur entgegen, was andere Apps an Laufrudel teilen (share_target im Manifest).
// Er speichert keine App-Dateien zwischen, damit nach einem Update nie eine alte Fassung läuft.
const CACHE = 'laufrudel-geteilt'; // gleicher Name wie in src/share.js

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', e => {
  if (e.request.method === 'POST' && new URL(e.request.url).pathname.endsWith('/teilen')) e.respondWith(receive(e.request));
});

async function receive(request) {
  try {
    const form = await request.formData(), file = form.getAll('datei').find(f => f instanceof File && f.size);
    const text = ['title', 'text', 'url'].map(k => form.get(k)).filter(Boolean).join('\n').slice(0, 5000);
    await caches.delete(CACHE);
    const cache = await caches.open(CACHE);
    // Das Bild bleibt auf dem Gerät und wird gelöscht, sobald die App es abgeholt hat
    if (file) await cache.put('./geteilt/datei', new Response(file));
    await cache.put('./geteilt/info', Response.json({ text, name: file?.name || '', type: file?.type || '', at: Date.now() }));
  } catch (e) { console.error(e); }
  return Response.redirect('./#teilen', 303);
}
