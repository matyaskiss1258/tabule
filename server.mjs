/* ============================================================
   Staniční odjezdová tabule – lokální server pro PC zobrazení
   - servíruje statické soubory
   - /api/board?key=... stahuje a parsuje tabuli Správy železnic
   - /api/stations vrací seznam stanic (klíč -> název)
   Logika API je společná s Cloudflare Workerem (api-core.js).
   ============================================================ */
import http from 'node:http';
import https from 'node:https';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createBoardApi } from './api-core.js';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
// Načtení .env (vlastní parser, bez závislostí)
try {
  const envContent = fs.readFileSync(path.join(ROOT, '.env'), 'utf-8');
  for (const line of envContent.split('\n')) {
    const t = line.trim();
    if (!t || t.startsWith('#')) continue;
    const i = t.indexOf('=');
    if (i === -1) continue;
    const k = t.slice(0, i).trim();
    let v = t.slice(i + 1).trim();
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
    if (process.env[k] === undefined) process.env[k] = v;
  }
} catch {}
const PORT = Number(process.env.PORT || 3000);
const BOARD_SECRET = process.env.BOARD_SECRET || '';
const WEB_URL = process.env.WEB_URL || '';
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

async function fetchText(url) {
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

const api = createBoardApi({ stations: STATIONS, fetchText });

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
    let body = buf;
    if (rel === 'index.html' && WEB_URL) {
      const injected = '<script>window.WEB_URL=' + JSON.stringify(WEB_URL) + ';</script>';
      body = Buffer.from(buf.toString('utf-8').replace('</head>', injected + '</head>'));
    }
    res.writeHead(200, {
      'Content-Type': TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream',
      'Cache-Control': 'no-cache'
    });
    res.end(body);
  });
}

// Brána: tabule je dostupná jen přes přihlášenou prezentaci (ta přidává X-Board-Secret).
// Bez platného tajemství se přímá URL nikdy neobslouží – v produkci selže zavřeně.
function isLoopbackRequest(req) {
  const ip = req.socket.remoteAddress;
  return ip === '127.0.0.1' || ip === '::1' || ip === '::ffff:127.0.0.1';
}

function boardGate(req, res, pathname) {
  const isProd = process.env.NODE_ENV === 'production' || !!process.env.VERCEL;
  // 1) Platné sdílené tajemství (prezentace ho posílá v hlavičce)
  if (BOARD_SECRET && req.headers['x-board-secret'] === BOARD_SECRET) return true;
  // 2) Lokální vývoj: localhost bez tajemství je povolen jen mimo produkci
  if (!isProd && isLoopbackRequest(req)) return true;
  // 3) API vždy jen JSON 403 – nikdy nepřesměrovávat na HTML prezentace
  if (pathname === '/api' || pathname.startsWith('/api/')) {
    sendJson(res, 403, { error: 'Přístup jen přes přihlášenou prezentaci' });
    return false;
  }
  // 4) Stránky → na přihlášení (pokud známe prezentaci), jinak 403
  if (WEB_URL) {
    res.writeHead(302, { Location: WEB_URL });
    res.end();
    return false;
  }
  res.writeHead(403, { 'Content-Type': 'text/html; charset=utf-8' });
  res.end(`<!doctype html><meta charset="utf-8"><title>Přístup jen po přihlášení</title>
<body style="font-family:system-ui,sans-serif;padding:40px;max-width:640px;margin:auto">
<h1>Přístup jen po přihlášení</h1>
<p>Tabuli lze otevřít pouze přes přihlášenou prezentaci (tlačítko Přihlásit se).</p></body>`);
  return false;
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  if (!boardGate(req, res, url.pathname)) return;
  try {
    if (url.pathname === '/api/board') {
      const key = url.searchParams.get('key') || '';
      const mode = url.searchParams.get('mode') === 'arr' ? 'arr' : 'dep';
      if (!/^\d+$/.test(key)) { sendJson(res, 400, { error: 'Neplatný klíč stanice' }); return; }
      api.noteKiosk(url.searchParams, req.headers['user-agent']);
      api.pruneCache();
      sendJson(res, 200, await api.boardFor(key, mode));
      return;
    }
    if (url.pathname === '/api/stations') {
      sendJson(res, 200, STATIONS);
      return;
    }
    if (url.pathname === '/api/health') {
      const health = await api.healthCheck();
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
