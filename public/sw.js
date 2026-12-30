// Service worker for the installed app. It only keeps public, unchanging files plus the home page
// for offline use. Personal pages, API replies and photos are never written to disk.
const CACHE_NAME = "rotary-connect-v2";
const OFFLINE_FILES = ["/", "/manifest.json", "/icons/icon.svg", "/rotary-wheel.svg"];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      // One missing file must not stop the others from being saved.
      .then((cache) => Promise.allSettled(OFFLINE_FILES.map((file) => cache.add(file)))),
  );
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((names) =>
        Promise.all(names.filter((name) => name !== CACHE_NAME).map((name) => caches.delete(name))),
      )
      .then(() => self.clients.claim()),
  );
});

const isPublicFile = (path) =>
  path.startsWith("/assets/") ||
  path.startsWith("/icons/") ||
  OFFLINE_FILES.slice(1).includes(path);

self.addEventListener("fetch", (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== self.location.origin) return;

  if (isPublicFile(url.pathname)) {
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response.ok) {
            const copy = response.clone();
            event.waitUntil(caches.open(CACHE_NAME).then((cache) => cache.put(request, copy)));
          }
          return response;
        })
        .catch(async () => (await caches.match(request)) ?? Response.error()),
    );
  } else if (request.mode === "navigate") {
    event.respondWith(
      fetch(request).catch(async () => (await caches.match("/")) ?? Response.error()),
    );
  }
});
