const CACHE = "recipe-book-%VERSION%";
const FILES = "%FILES%";

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.addAll(["/offline-shell", ...FILES]))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((names) =>
        Promise.all(
          names
            .filter((name) => name !== CACHE)
            .map((name) => caches.delete(name)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);
  if (event.request.mode === "navigate") {
    // The saved copy of the page has no user data in it
    event.respondWith(
      fetch(event.request).catch(() => caches.match("/offline-shell")),
    );
  } else if (url.pathname.startsWith("/assets/")) {
    event.respondWith(
      caches
        .match(event.request)
        .then((saved) => saved ?? fetch(event.request)),
    );
  }
});
