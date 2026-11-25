/* ============================================================
   Odjezdová tabule – Cloudflare Worker
   - /api/stations  seznam stanic (klíč -> název)
   - /api/board     živá data z tabule Správy železnic
   - ostatní cesty  statické soubory (env.ASSETS)
   ============================================================ */
import { STATIONS } from './stations-data.js';

const SZ_BASE = 'https://provoz.spravazeleznic.cz/tabule/Pages/StationTable.aspx?Key=';
const CACHE_MS = 950;
const cache = new Map();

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

async function fetchBoard(key, mode) {
  const url = SZ_BASE + encodeURIComponent(key) + (mode === 'arr' ? '&Arr=1' : '');
  const res = await fetch(url, {
    headers: {
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36',
      'Accept': 'text/html,application/xhtml+xml',
      'Accept-Language': 'cs-CZ,cs;q=0.9'
    },
    cf: { cacheTtl: 0 }
  });
  if (!res.ok) throw new Error('HTTP ' + res.status);
  const parsed = parseBoard(await res.text(), mode);
  return {
    key,
    station: parsed.station || STATIONS[key] || '',
    rows: parsed.rows,
    fetchedAt: Date.now(),
    stale: false
  };
}

async function boardFor(key, mode) {
  const cacheKey = key + ':' + mode;
  const hit = cache.get(cacheKey);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.data;
  try {
    const data = await fetchBoard(key, mode);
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

/* omezíme velikost cache, aby isolate nepamatoval tisíce stanic */
function pruneCache() {
  if (cache.size < 400) return;
  const now = Date.now();
  for (const [k, v] of cache) {
    if (now - v.at > 60000) cache.delete(k);
  }
}

function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'Access-Control-Allow-Origin': '*'
    }
  });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.pathname === '/api/stations') {
      return json(STATIONS);
    }

    if (url.pathname === '/api/board') {
      const key = url.searchParams.get('key') || '';
      const mode = url.searchParams.get('mode') === 'arr' ? 'arr' : 'dep';
      if (!/^\d+$/.test(key)) return json({ error: 'Neplatný klíč stanice' }, 400);
      try {
        pruneCache();
        return json(await boardFor(key, mode));
      } catch (err) {
        return json({ error: 'Data ze Správy železnic se nepodařilo načíst: ' + String(err.message || err) }, 502);
      }
    }

    if (url.pathname === '/api/health') {
      return json({ ok: true, stations: Object.keys(STATIONS).length });
    }

    return env.ASSETS.fetch(request);
  }
};
