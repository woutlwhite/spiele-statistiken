/* Räumt auf: Früher lag die App selbst auf diesem Webspace und Browser haben sie zwischengespeichert.
   Diese Datei ersetzt den alten Service Worker, löscht seinen Zwischenspeicher und meldet sich ab. */
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k.startsWith('spiele-statistiken-')) await caches.delete(k);
  await self.registration.unregister();
  for (const c of await self.clients.matchAll({ type: 'window' })) await c.navigate(c.url).catch(() => {});
})()));
