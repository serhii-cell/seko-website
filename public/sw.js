/* Not this site's worker: it has none, and nothing here registers this file.
   Until 2026-12-29 seko.design was a GoDaddy builder page whose worker, at
   this address, serves images and fonts from its cache for up to 30 days.
   Browsers that still have it fetch this file as its update, which empties
   its caches and removes it. */
self.addEventListener("install", () => self.skipWaiting());

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.map((key) => caches.delete(key))))
      .then(() => self.registration.unregister()),
  );
});
