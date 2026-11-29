/* ============================================================
   Service worker – tabule přežije výpadek sítě
   - shell (HTML, CSS, JS, ikony) se předcachuje při instalaci
   - /api/board a /api/stations: nejdřív síť, při chybě poslední data z cache
   - offline odpověď nese hlavičku X-Tabule-Offline, aby to tabule přiznala
   ============================================================ */
const VERSION = 'v23';
const SHELL_CACHE = 'tabule-shell-' + VERSION;
const DATA_CACHE = 'tabule-data-' + VERSION;

const SHELL = [
  './',
  'index.html',
  'styles.css?v=23',
  'app.js?v=23',
  'favicon.svg',
  'favicon-32.png',
  'favicon-180.png',
  'manifest.webmanifest'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(SHELL_CACHE)
      .then((cache) => cache.addAll(SHELL))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(
        keys
          .filter((key) => key !== SHELL_CACHE && key !== DATA_CACHE)
          .map((key) => caches.delete(key))
      ))
      .then(() => self.clients.claim())
  );
});

/* soubory: vždy nejdřív síť, aby se nová verze tabule opravdu projevila,
   a z cache jen když síť není – na tom stojí offline režim */
async function shellFirst(request) {
  const cache = await caches.open(SHELL_CACHE);
  try {
    const res = await fetch(request);
    if (res && res.ok) cache.put(request, res.clone());
    return res;
  } catch (err) {
    const hit = await cache.match(request);
    if (hit) return hit;
    throw err;
  }
}

/* stránka samotná: vždy zkusit síť, aby se projevily nové verze souborů */
async function pageFirst(request) {
  const cache = await caches.open(SHELL_CACHE);
  try {
    const res = await fetch(request);
    if (res && res.ok) cache.put('index.html', res.clone());
    return res;
  } catch (err) {
    const hit = await cache.match('index.html');
    if (hit) return hit;
    throw err;
  }
}

async function dataFirst(request) {
  const cache = await caches.open(DATA_CACHE);
  try {
    const res = await fetch(request);
    if (res && res.ok) cache.put(request, res.clone());
    return res;
  } catch (err) {
    const hit = await cache.match(request);
    if (!hit) throw err;
    const body = await hit.text();
    return new Response(body, {
      status: 200,
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
        'X-Tabule-Offline': '1'
      }
    });
  }
}

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  if (url.pathname === '/api/board' || url.pathname === '/api/stations') {
    event.respondWith(dataFirst(request));
    return;
  }
  if (url.pathname.indexOf('/api/') === 0) return;

  if (request.mode === 'navigate') {
    event.respondWith(pageFirst(request));
    return;
  }
  event.respondWith(shellFirst(request));
});
