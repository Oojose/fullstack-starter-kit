/* TES service worker. Its only jobs: make the app shell installable and show a friendly offline page.
 * It NEVER stores anything personal: no API responses, no Supabase, no storage, no documents, no authenticated pages' data.
 * Rules: only same-origin GET requests are considered; only build assets (/assets/*), icons, brand and the offline page are cached;
 * navigations go to the network and fall back to the offline page. Everything else is passed straight through. */
const VERSION = "tes-shell-v1";
const PRECACHE = ["/offline.html", "/favicon.svg", "/icons/icon-192.png", "/icons/icon-512.png"];
const STATIC = [/^\/assets\//, /^\/icons\//, /^\/brand\//, /^\/favicon\.svg$/];

self.addEventListener("install", (e) => { e.waitUntil(caches.open(VERSION).then((c) => c.addAll(PRECACHE)).then(() => self.skipWaiting())); });
self.addEventListener("activate", (e) => { e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== VERSION).map((k) => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener("message", (e) => { if (e.data === "clear-caches") e.waitUntil(caches.keys().then((ks) => Promise.all(ks.map((k) => caches.delete(k))))); });

self.addEventListener("fetch", (e) => {
  const req = e.request; const url = new URL(req.url);
  if (req.method !== "GET" || url.origin !== self.location.origin) return;            // APIs, Supabase and uploads are cross-origin or non-GET: untouched
  if (req.mode === "navigate") { e.respondWith(fetch(req).catch(() => caches.match("/offline.html"))); return; }
  if (!STATIC.some((r) => r.test(url.pathname))) return;
  e.respondWith(caches.match(req).then((hit) => hit || fetch(req).then((res) => { if (res.ok && res.type === "basic") { const copy = res.clone(); caches.open(VERSION).then((c) => c.put(req, copy)); } return res; })));
});
