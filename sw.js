/* QualiDesk service worker – keeps the app working offline.
 * Change VERSION on every release so phones pick up the update and show the refresh banner. */
const VERSION = 'acaddesk-v5.5.1';
const SHELL = [
  './', 'index.html', 'manifest.webmanifest', 'config.js', 'css/app.css',
  'js/version.js', 'js/boot.js', 'js/lang/en.js', 'js/util.js', 'js/db.js', 'js/parser.js', 'js/reports.js', 'js/ncr.js', 'js/qa.js', 'js/app.js', 'js/schedule.js', 'js/commands.js', 'js/schedule-ui.js', 'js/exam.js', 'js/exam-ui.js', 'js/phase4.js', 'js/zip.js', 'js/phase5.js', 'js/checklists.js', 'js/inspect.js',
  'icons/icon-192.png', 'icons/icon-512.png', 'icons/icon-maskable-512.png'
];
// Export tools are large, so they are cached the first time they are used (or in the background after install).
const LIBS = ['lib/xlsx.min.js', 'lib/jspdf.umd.min.js', 'lib/jspdf.plugin.autotable.min.js', 'lib/docx.min.js'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION).then(async (c) => {
    // 'reload' skips the browser's own cache, so an update never picks up old files
    await c.addAll(SHELL.map((u) => new Request(u, { cache: 'reload' })));
    // fetch export tools in the background; failure (poor network) is fine – they load on first use
    LIBS.forEach((u) => c.add(u).catch(() => {}));
  }));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});

self.addEventListener('message', (e) => { if (e.data === 'skipWaiting') self.skipWaiting(); });

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) return;

  // page loads (including WhatsApp "share to QualiDesk" with ?text=…): cached app shell first, works offline
  if (req.mode === 'navigate') {
    // information pages (get.html, privacy.html, delete-data.html) are normal web pages, not the app
    if (/\/(?!index\.html$)[^/]+\.html$/.test(url.pathname)) {
      e.respondWith(fetch(req).catch(() => caches.match('index.html')));
      return;
    }
    e.respondWith(caches.match('index.html').then((r) => r || fetch(req)));
    return;
  }
  // everything else: cache first, then network (and store for next time)
  e.respondWith(caches.match(req, { ignoreSearch: true }).then((hit) => hit || fetch(req).then((res) => {
    if (res.ok) { const copy = res.clone(); caches.open(VERSION).then((c) => c.put(req, copy)); }
    return res;
  })));
});
