/* ============================================================
   Odjezdová tabule – Cloudflare Worker
   - /api/stations  seznam stanic (klíč -> název)
   - /api/board     živá data z tabule Správy železnic
   - /api/health    kontrola, že data opravdu tečou (+ tep kiosku)
   - ostatní cesty  statické soubory (env.ASSETS)
   ============================================================ */
import { STATIONS } from './stations-data.js';
import { parseBoard } from './board-parser.js';

const SZ_BASE = 'https://provoz.spravazeleznic.cz/tabule/Pages/StationTable.aspx?Key=';
const CACHE_MS = 950;
const cache = new Map();

/* ---------------- monitoring ---------------- */
/* health kontroluje jednu stálou stanici, aby výsledek nezávisel na tom,
   kdo se zrovna dívá; stačí jednou za 30 s, ať se SŽ nezatěžuje */
const HEALTH_KEY = '3444';
const HEALTH_CACHE_MS = 30000;
let healthCache = null;
/* poslední oznámení z kiosku – drží se v paměti instance Workeru */
let kioskPing = null;

/* stavy zvuku, které tabule hlásí v /api/board?kiosk=1&audio=… */
const KIOSK_AUDIO = ['playing', 'starting', 'retrying', 'failed', 'blocked', 'off'];

function noteKiosk(request, url) {
  if (!/^(1|true|yes)$/i.test((url.searchParams.get('kiosk') || '').trim())) return;
  const audio = (url.searchParams.get('audio') || '').trim();
  kioskPing = {
    at: Date.now(),
    key: url.searchParams.get('key') || '',
    mode: url.searchParams.get('mode') === 'arr' ? 'arr' : 'dep',
    audio: KIOSK_AUDIO.indexOf(audio) >= 0 ? audio : '',
    agent: (request.headers.get('user-agent') || '').slice(0, 90)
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

/* ---------------- stahování ze SŽ ---------------- */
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
      noteKiosk(request, url);
      try {
        pruneCache();
        return json(await boardFor(key, mode));
      } catch (err) {
        return json({ error: 'Data ze Správy železnic se nepodařilo načíst: ' + String(err.message || err) }, 502);
      }
    }

    if (url.pathname === '/api/health') {
      const health = await healthCheck();
      return json(health, health.ok ? 200 : 503);
    }

    return env.ASSETS.fetch(request);
  }
};
