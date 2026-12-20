const version="b91e0446f3804104e682cbd3bd34796f9d878c1f997f9c2757d394a35483ebc2",files=["192.png","512.png","core.wasm.js","covers.png","icon.svg","index.html","kor.traineddata.gz","lake.png","licenses.txt","manifest.webmanifest","ocr-worker.js","assets/index-DN28lG19.css","assets/index-D__CF528.js","assets/src-BW00cga1.js"];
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
