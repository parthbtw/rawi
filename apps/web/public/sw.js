// Service worker for the installable app. It keeps Rawi usable on a weak or
// missing connection without ever serving stale app code when online:
//
//   pages            network first; a copy is kept, so a page opened before
//                    still opens offline, and any other page shows
//                    /offline.html
//   /_next/static/   cache first: these files never change once built
//
// Only this site's own GET requests are handled. The worker's security
// policy (next.config.ts) lets it reach this site only, so the speech
// service, the story audio and anything that is not a GET always go
// straight to the network. A story's audio is kept for offline use by the
// page itself (lib/app/useRecording.ts), in the cache named below.
const VERSION = "rawi-v2";
const PAGES = `${VERSION}-pages`;
const STATIC = `${VERSION}-static`;
// Filled by the page, not by this worker; listed so the name stays in step.
const AUDIO = `${VERSION}-audio`;
const OFFLINE_URL = "/offline.html";
const MAX_PAGES = 60;

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(PAGES).then((cache) => cache.add(OFFLINE_URL)));
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  const keep = [PAGES, STATIC, AUDIO];
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((key) => !keep.includes(key)).map((key) => caches.delete(key))))
      .then(() => self.clients.claim()),
  );
});

// Keeps a cache from growing without end: the oldest entries go first.
async function trim(name, max) {
  const cache = await caches.open(name);
  const keys = await cache.keys();
  for (const key of keys.slice(0, Math.max(0, keys.length - max))) {
    if (new URL(key.url).pathname !== OFFLINE_URL) await cache.delete(key);
  }
}

async function networkFirstPage(request) {
  const cache = await caches.open(PAGES);
  try {
    const response = await fetch(request);
    if (response.ok && response.type === "basic") {
      await cache.put(request, response.clone());
      void trim(PAGES, MAX_PAGES);
    }
    return response;
  } catch {
    return (await cache.match(request, { ignoreSearch: true })) ?? (await cache.match(OFFLINE_URL));
  }
}

async function cacheFirst(request, name) {
  const cache = await caches.open(name);
  const hit = await cache.match(request);
  if (hit) return hit;
  const response = await fetch(request);
  // Only whole answers are kept: a partial (206) answer cannot be replayed.
  if (response.status === 200 && response.type === "basic") {
    await cache.put(request, response.clone());
  }
  return response;
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (request.mode === "navigate") {
    event.respondWith(networkFirstPage(request));
    return;
  }
  if (url.pathname.startsWith("/_next/static/")) {
    event.respondWith(cacheFirst(request, STATIC));
  }
});
