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
  '.ico': 'image/x-icon'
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

/* ---------------- parsování HTML tabule ---------------- */
const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };

function decodeEntities(s) {
  return s.replace(/&(#\d+|#x[0-9a-f]+|[a-z]+);/gi, (m, e) => {
    if (e[0] === '#') {
      const n = e[1] && e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(n) ? String.fromCodePoint(n) : m;
    }
    return ENTITIES[e.toLowerCase()] !== undefined ? ENTITIES[e.toLowerCase()] : ' ';
  });
}

function textOf(html) {
  return decodeEntities(String(html).replace(/<br\s*\/?>/gi, ' ').replace(/<[^>]+>/g, ' '))
    .replace(/\s+/g, ' ').trim();
}

function parseBoard(html, mode) {
  const arrival = mode === 'arr';
  const title = /<title>\s*([\s\S]*?)\s*\((?:odjezdy|p[řr][íi]jezdy)\)/i.exec(html);
  const station = title ? decodeEntities(title[1]).trim() : '';

  const rows = [];
  const rowRe = /<tr id="[^"]*DXDataRow\d+"[^>]*>([\s\S]*?)<\/tr>/g;
  let m;
  while ((m = rowRe.exec(html)) !== null) {
    const cells = [...m[1].matchAll(/<td([^>]*)>([\s\S]*?)<\/td>/g)].map((c) => ({ attrs: c[1], html: c[2] }));
    if (!cells.length) continue;

    /* řádek s výlukou (nepravidelností) je přes celou tabuli a patří k vlaku nad sebou */
    const firstSpan = /colspan="(\d+)"/.exec(cells[0].attrs || '');
    const firstText = textOf(cells[0].html);
    if (firstSpan && Number(firstSpan[1]) >= 10 && firstText) {
      const prev = rows[rows.length - 1];
      if (prev) prev.note = prev.note ? prev.note + ' ' + firstText : firstText;
      continue;
    }
    if (cells.length < (arrival ? 8 : 10)) continue;

    /* příjezdy mají jiné pořadí sloupců než odjezdy */
    const time = textOf(cells[arrival ? 2 : 0].html);
    if (!/^\d{1,2}[:.]\d{2}$/.test(time)) continue;

    const trainCellHtml = cells[arrival ? 5 : 3].html;
    const trainDivs = [...trainCellHtml.matchAll(/<div[^>]*>([\s\S]*?)<\/div>/g)].map((d) => textOf(d[1]));
    const line = textOf(cells[arrival ? 1 : 4].html);
    const platform = textOf(cells[arrival ? 7 : 9].html);
    const row = {
      time: time.replace('.', ':'),
      expected: textOf(cells[arrival ? 3 : 1].html).replace('.', ':'),
      train: trainDivs[0] || textOf(trainCellHtml),
      carrier: trainDivs[1] || '',
      line: line === '–' || line === '-' ? '' : line,
      platform: platform === '–' || platform === '-' ? '' : platform
    };
    if (arrival) {
      row.origin = textOf(cells[0].html);
    } else {
      row.dest = textOf(cells[6].html);
      row.via = textOf(cells[7].html).replace(/\s*—\s*/g, ' – ');
    }
    rows.push(row);
  }
  return { station, rows };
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
      sendJson(res, 200, await boardFor(key, mode));
      return;
    }
    if (url.pathname === '/api/stations') {
      sendJson(res, 200, STATIONS);
      return;
    }
    if (url.pathname === '/api/health') {
      sendJson(res, 200, { ok: true, stations: Object.keys(STATIONS).length });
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
