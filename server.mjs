/* ============================================================
   Staniční odjezdová tabule – lokální server pro PC zobrazení
   - servíruje statické soubory
   - /api/board?key=... stahuje a parsuje tabuli Správy železnic
   - /api/stations vrací seznam stanic (klíč -> název)
   ============================================================ */
import http from 'node:http';
import https from 'node:https';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseBoard } from './board-parser.js';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 3000);
const SZ_BASE = 'https://provoz.spravazeleznic.cz/tabule/Pages/StationTable.aspx?Key=';
const STATIONS = JSON.parse(fs.readFileSync(path.join(ROOT, 'stations.json'), 'utf8'));

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.webmanifest': 'application/manifest+json'
};

/* ---------------- stahování ze SŽ ---------------- */
function getText(url, insecure = false) {
  return new Promise((resolve, reject) => {
    const req = https.get(url, {
      rejectUnauthorized: !insecure,
      timeout: 15000,
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36',
        'Accept': 'text/html,application/xhtml+xml',
        'Accept-Language': 'cs-CZ,cs;q=0.9'
      }
    }, (res) => {
      if (res.statusCode !== 200) {
        res.resume();
        reject(new Error('HTTP ' + res.statusCode));
        return;
      }
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    });
    req.on('timeout', () => req.destroy(new Error('timeout')));
    req.on('error', reject);
  });
}

async function fetchPage(url) {
  try {
    return await getText(url);
  } catch (err) {
    /* na některých strojích chybí kořenový certifikát – zkusíme ještě jednou bez ověření */
    if (/CERT|SSL|self.signed|unable to verify|UNABLE_TO_VERIFY/i.test(String(err.code || '') + err.message)) {
      return getText(url, true);
    }
    throw err;
  }
}

/* ---------------- cache (max 1 dotaz za vteřinu na stanici) ---------------- */
const cache = new Map();

async function boardFor(key, mode) {
  const cacheKey = key + ':' + mode;
  const hit = cache.get(cacheKey);
  const now = Date.now();
  if (hit && now - hit.at < 950) return hit.data;

  try {
    const html = await fetchPage(SZ_BASE + encodeURIComponent(key) + (mode === 'arr' ? '&Arr=1' : ''));
    const parsed = parseBoard(html, mode);
    const data = {
      key,
      station: parsed.station || STATIONS[key] || '',
      rows: parsed.rows,
      fetchedAt: Date.now(),
      stale: false
    };
    cache.set(cacheKey, { at: Date.now(), data });
    return data;
  } catch (err) {
    if (hit) {
      const data = { ...hit.data, stale: true, error: String(err.message || err) };
      cache.set(cacheKey, { at: Date.now(), data });
      return data;
    }
    throw err;
  }
}

/* ---------------- monitoring ---------------- */
/* health kontroluje jednu stálou stanici, aby výsledek nezávisel na tom,
   kdo se zrovna dívá; stačí jednou za 30 s, ať se SŽ nezatěžuje */
const HEALTH_KEY = '3444';
const HEALTH_CACHE_MS = 30000;
let healthCache = null;
/* poslední oznámení z kiosku (pozná se podle parametru kiosk=1) */
let kioskPing = null;

const KIOSK_AUDIO = ['playing', 'starting', 'retrying', 'failed', 'blocked', 'off'];

function noteKiosk(params, agent) {
  if (!/^(1|true|yes)$/i.test((params.get('kiosk') || '').trim())) return;
  const audio = (params.get('audio') || '').trim();
  kioskPing = {
    at: Date.now(),
    key: params.get('key') || '',
    mode: params.get('mode') === 'arr' ? 'arr' : 'dep',
    audio: KIOSK_AUDIO.indexOf(audio) >= 0 ? audio : '',
    agent: String(agent || '').slice(0, 90)
  };
}

function kioskState() {
  if (!kioskPing) return null;
  return { ...kioskPing, ageSec: Math.round((Date.now() - kioskPing.at) / 1000) };
}

async function healthCheck() {
  if (healthCache && Date.now() - healthCache.at < HEALTH_CACHE_MS) {
    return { ...healthCache.data, kiosk: kioskState() };
  }
  const started = Date.now();
  let source;
  try {
    const data = await boardFor(HEALTH_KEY, 'dep');
    source = {
      ok: !data.stale,
      ms: Date.now() - started,
      station: data.station || '',
      rows: (data.rows || []).length
    };
    if (data.error) source.error = data.error;
  } catch (err) {
    source = { ok: false, ms: Date.now() - started, error: String(err.message || err) };
  }
  const payload = { ok: source.ok, stations: Object.keys(STATIONS).length, source };
  healthCache = { at: Date.now(), data: payload };
  if (!source.ok) console.error('[health] data ze Správy železnic se nenačítají:', source.error);
  return { ...payload, kiosk: kioskState() };
}

/* ---------------- HTTP ---------------- */
function sendJson(res, status, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'Content-Length': Buffer.byteLength(body)
  });
  res.end(body);
}

function serveStatic(res, urlPath) {
  const rel = urlPath === '/' ? 'index.html' : urlPath.replace(/^\/+/, '');
  const file = path.resolve(ROOT, 'public', rel);
  if (!file.startsWith(path.join(ROOT, 'public'))) { res.writeHead(403); res.end('Forbidden'); return; }
  fs.readFile(file, (err, buf) => {
    if (err) { res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }); res.end('Nenalezeno'); return; }
    res.writeHead(200, {
      'Content-Type': TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream',
      'Cache-Control': 'no-cache'
    });
    res.end(buf);
  });
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  try {
    if (url.pathname === '/api/board') {
      const key = url.searchParams.get('key') || '';
      const mode = url.searchParams.get('mode') === 'arr' ? 'arr' : 'dep';
      if (!/^\d+$/.test(key)) { sendJson(res, 400, { error: 'Neplatný klíč stanice' }); return; }
      noteKiosk(url.searchParams, req.headers['user-agent']);
      sendJson(res, 200, await boardFor(key, mode));
      return;
    }
    if (url.pathname === '/api/stations') {
      sendJson(res, 200, STATIONS);
      return;
    }
    if (url.pathname === '/api/health') {
      const health = await healthCheck();
      sendJson(res, health.ok ? 200 : 503, health);
      return;
    }
    serveStatic(res, decodeURIComponent(url.pathname));
  } catch (err) {
    sendJson(res, 502, { error: 'Data ze Správy železnic se nepodařilo načíst: ' + String(err.message || err) });
  }
});

server.listen(PORT, '0.0.0.0', () => {
  console.log('Tabule běží na http://localhost:' + PORT + ' · stanic v seznamu: ' + Object.keys(STATIONS).length);
});
