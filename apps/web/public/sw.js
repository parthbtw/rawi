// Service worker for the installable app. It keeps Rawi usable on a weak or
// missing connection without ever serving stale app code when online:
//
//   pages            network first; a copy is kept, so a page opened before
//                    still opens offline, and any other page shows
//                    /offline.html
//   /_next/static/   cache first: these files never change once built
//
// A screen reached through one of the app's own links never reaches this
// worker as a page load: the app's router fetches it in its own format. So
// each screen also asks the worker to keep it (lib/app/offline.ts), with the
// build files it loaded before this worker was in charge.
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
// Never pushed out by newer pages: the offline page and the two screens the
// app opens on.
const ALWAYS_KEPT = new Set([OFFLINE_URL, "/", "/home"]);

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
    if (!ALWAYS_KEPT.has(new URL(key.url).pathname)) await cache.delete(key);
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
    return (
      (await cache.match(request, { ignoreSearch: true, ignoreVary: true })) ?? (await cache.match(OFFLINE_URL))
    );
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

function isBuildFile(url) {
  return url.origin === self.location.origin && url.pathname.startsWith("/_next/static/");
}

// Keeps a page the visitor opened through a link. A copy that is already
// kept stays: a page load refreshes it.
async function keepPage(path) {
  const url = new URL(path, self.location.origin);
  if (url.origin !== self.location.origin || url.pathname.startsWith("/_next/")) return;
  const address = url.origin + url.pathname;
  const cache = await caches.open(PAGES);
  if (await cache.match(address, { ignoreVary: true })) return;
  const response = await fetch(address, { credentials: "same-origin" });
  const isPage = (response.headers.get("Content-Type") ?? "").startsWith("text/html");
  if (response.ok && response.type === "basic" && isPage) {
    await cache.put(address, response);
    void trim(PAGES, MAX_PAGES);
  }
}

async function keepBuildFile(href) {
  const url = new URL(href);
  if (!isBuildFile(url)) return;
  const cache = await caches.open(STATIC);
  if (await cache.match(url.href)) return;
  const response = await fetch(url.href);
  if (response.status === 200 && response.type === "basic") await cache.put(url.href, response);
}

// { type: "rawi:keep", page: "/story/heritage-2", files: [build file URLs] }
self.addEventListener("message", (event) => {
  const data = event.data;
  if (!data || data.type !== "rawi:keep") return;
  const jobs = [];
  if (typeof data.page === "string" && data.page.startsWith("/") && !data.page.startsWith("//")) {
    jobs.push(keepPage(data.page));
  }
  if (Array.isArray(data.files)) {
    for (const file of data.files.slice(0, 300)) {
      if (typeof file === "string") jobs.push(keepBuildFile(file));
    }
  }
  event.waitUntil(Promise.allSettled(jobs));
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (request.mode === "navigate") {
    event.respondWith(networkFirstPage(request));
    return;
  }
  if (isBuildFile(url)) {
    event.respondWith(cacheFirst(request, STATIC));
  }
});
