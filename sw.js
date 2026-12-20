const prefix = "reading-" + self.registration.scope;
const name = prefix + version;
self.addEventListener("install", (event) =>
  event.waitUntil(caches.open(name).then((cache) => cache.addAll(files))),
);
self.addEventListener("activate", (event) =>
  event.waitUntil(
    (async () => {
      for (const key of await caches.keys())
        if (key.startsWith(prefix) && key !== name) await caches.delete(key);
      await clients.claim();
    })(),
  ),
);
self.addEventListener("fetch", (event) => {
  const path = event.request.url.split("?")[0];
  if (!path.startsWith(self.registration.scope)) return;
  const file = path.slice(self.registration.scope.length) || "index.html";
  if (files.includes(file))
    event.respondWith(
      caches
        .open(name)
        .then(
          async (cache) => (await cache.match(file)) || fetch(event.request),
        ),
    );
});
