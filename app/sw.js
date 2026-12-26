// Giornex - service worker: funzionamento offline + notifiche push
const CACHE = "giornex-v30";
const SHELL = ["./", "index.html", "config.js", "manifest.webmanifest", "giornex-192.png", "icon-512.png", "giornex-180.png", "giornex-maskable-512.png", "giornex-512.png", "favicon-32.png", "logo.svg", "vendor/jspdf.umd.min.js", "vendor/jspdf.plugin.autotable.min.js", "vendor/xlsx.full.min.js", "vendor/supabase.js", "vendor/qrcode.min.js", "vendor/pdf-preventivo.js", "fonts/pdf-testo.ttf", "fonts/pdf-forte.ttf", "fonts/pdf-titolo.ttf", "fonts/plus-jakarta-sans-latin-wght-normal.woff2", "fonts/bricolage-grotesque-latin-standard-normal.woff2", "fonts/anton-latin-400-normal.woff2"];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const u = new URL(req.url);
  const fonts = u.hostname === "fonts.googleapis.com" || u.hostname === "fonts.gstatic.com";
  if (u.origin !== location.origin && !fonts) return; // il servizio online non passa dalla cache
  if (fonts) {
    e.respondWith(caches.open(CACHE).then(async (c) => { const m = await c.match(req); if (m) return m; try { const r = await fetch(req); c.put(req, r.clone()); return r; } catch (x) { return m || Response.error(); } }));
    return;
  }
  // pagina e file dell'app: prima la rete (per avere gli aggiornamenti), se offline la copia salvata
  e.respondWith(fetch(req).then((r) => { if (r && r.ok) { const cp = r.clone(); caches.open(CACHE).then((c) => c.put(req, cp)); } return r; })
    .catch(() => caches.match(req, { ignoreSearch: true }).then((m) => m || caches.match("./"))));
});

self.addEventListener("push", (e) => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch (x) { d = { title: "Giornex", body: e.data ? e.data.text() : "" }; }
  e.waitUntil(self.registration.showNotification(d.title || "Giornex", {
    body: d.body || "", tag: d.tag || undefined, icon: "giornex-192.png", badge: "giornex-192.png", data: { url: d.url || "./" }, requireInteraction: true, vibrate: [200, 100, 200], renotify: !!d.tag
  }));
});
self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  const url = (e.notification.data && e.notification.data.url) || "./";
  e.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((cs) => {
    for (const c of cs) { if ("focus" in c) { c.postMessage({ type: "open", url }); return c.focus(); } }
    return self.clients.openWindow(url);
  }));
});
