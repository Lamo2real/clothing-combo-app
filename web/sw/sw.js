/* global self, caches, fetch, Request, Response, URL, __VERSION__, __PRECACHE__ */
// Wardrobe service worker. The build fills in VERSION and PRECACHE (see vite.config.ts).
// - The app itself is precached, so it opens at once and offline.
// - Garment pictures (/img/...) never change under the same name: cache first. Sign-out removes them.
// - /config.json is network first. The API is never touched.
// - A new worker waits until the page asks it to take over.
const VERSION = __VERSION__;
const PRECACHE = __PRECACHE__;
const SHELL = `wardrobe-shell-${VERSION}`;
const IMAGES = "wardrobe-img";
const RUNTIME = "wardrobe-runtime";
const MAX_IMAGES = 4000;
// Goes up at sign-out, so a picture still on its way is not stored afterwards.
let user = 0;

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(SHELL).then((cache) => cache.addAll(PRECACHE.map((url) => new Request(url, { cache: "reload" })))));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith("wardrobe-shell-") && k !== SHELL).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("message", (event) => {
  if (event.data?.type === "SKIP_WAITING") self.skipWaiting();
  if (event.data?.type === "CLEAR_USER") {
    user++;
    event.waitUntil(caches.delete(IMAGES));
  }
});

// Some servers send "Vary: Origin", and a module script asks with an Origin while the precache did not.
const fromCache = (request) => caches.match(request, { ignoreVary: true });

async function image(event) {
  const cache = await caches.open(IMAGES);
  const cached = await cache.match(event.request);
  if (cached) return cached;
  const owner = user;
  const response = await fetch(event.request);
  if (response.status === 200 && owner === user) {
    const copy = response.clone();
    event.waitUntil(
      (async () => {
        await cache.put(event.request, copy);
        const keys = await cache.keys();
        for (const old of keys.slice(0, keys.length - MAX_IMAGES)) await cache.delete(old);
        if (owner !== user) await caches.delete(IMAGES);
      })().catch(() => {}),
    );
  }
  return response;
}

async function networkFirst(request) {
  try {
    const response = await fetch(request);
    if (response.ok) await (await caches.open(RUNTIME)).put(request, response.clone());
    return response;
  } catch (error) {
    const cached = await fromCache(request);
    if (cached) return cached;
    throw error;
  }
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin || url.pathname.startsWith("/v1/")) return;

  if (url.pathname.startsWith("/img/")) event.respondWith(image(event));
  else if (url.pathname === "/config.json") event.respondWith(networkFirst(request));
  // Every page is index.html. The newest when online, the cached one otherwise.
  else if (request.mode === "navigate") {
    event.respondWith(fetch(request).catch(async () => (await fromCache("/index.html")) ?? Response.error()));
  } else if (url.pathname.startsWith("/assets/") || PRECACHE.includes(url.pathname)) {
    event.respondWith(fromCache(request).then((cached) => cached ?? fetch(request)));
  }
});
