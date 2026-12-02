/* ============================================================
   Service worker – tabule přežije výpadek sítě
   - shell (HTML, CSS, JS, ikony) se předcachuje při instalaci
   - /api/board a /api/stations: nejdřív síť, při chybě poslední data z cache
   - offline odpověď nese hlavičku X-Tabule-Offline, aby to tabule přiznala
   ============================================================ */
const VERSION = 'v36';
const SHELL_CACHE = 'tabule-shell-' + VERSION;
const DATA_CACHE = 'tabule-data-' + VERSION;

const SHELL = [
  './',
  'index.html',
  'styles.css?v=36',
  'app.js?v=36',
  'version.json',
  'favicon.svg',
  'favicon-32.png',
  'favicon-180.png',
  'manifest.webmanifest'
];

/* adresa do cache: parametry, kterými se kiosk hlásí (kiosk=1, audio=…), do klíče
   nepatří – jinak by se offline kopie ukládala pod jinou adresou, než pod jakou
   by se hledala, a tabule by po výpadku sítě zůstala prázdná */
function cacheKeyFor(request) {
  const url = new URL(request.url);
  if (url.pathname === '/api/board') {
    const key = url.searchParams.get('key') || '';
    const mode = url.searchParams.get('mode') === 'arr' ? 'arr' : 'dep';
    return new Request(
      url.origin + '/api/board?key=' + encodeURIComponent(key) + '&mode=' + mode
    );
  }
  return request;
}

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
  const key = cacheKeyFor(request);
  try {
    const res = await fetch(request);
    if (res && res.ok) cache.put(key, res.clone());
    return res;
  } catch (err) {
    const hit = await cache.match(key);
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
