/* ============================================================
   Společné jádro API
   Používá ho Node server (server.mjs) i Cloudflare Worker (worker.js),
   aby se obě prostředí chovala stejně – a testy (tests/api.test.mjs)
   testují přesně ten kód, který běží v provozu.
   ============================================================ */
import { parseBoard } from './board-parser.js';

export const SZ_BASE = 'https://provoz.spravazeleznic.cz/tabule/Pages/StationTable.aspx?Key=';

/* stavy zvuku, které tabule hlásí v /api/board?kiosk=1&audio=… */
export const KIOSK_AUDIO = ['playing', 'starting', 'retrying', 'failed', 'blocked', 'off'];

export function boardUrl(key, mode) {
  return SZ_BASE + encodeURIComponent(key) + (mode === 'arr' ? '&Arr=1' : '');
}

/* `fetchText(url)` dodá prostředí: Node přes https, Worker přes fetch.
   `now()` jde podstrčit v testech, aby cache a stáří tepu byly ověřitelné. */
export function createBoardApi(options) {
  const opts = options || {};
  const stations = opts.stations || {};
  const fetchText = opts.fetchText;
  const now = typeof opts.now === 'function' ? opts.now : () => Date.now();
  const cacheMs = Number.isFinite(opts.cacheMs) ? opts.cacheMs : 950;
  /* health kontroluje jednu stálou stanici, aby výsledek nezávisel na tom,
     kdo se zrovna dívá; stačí jednou za 30 s, ať se SŽ nezatěžuje */
  const healthKey = opts.healthKey || '3444';
  const healthCacheMs = Number.isFinite(opts.healthCacheMs) ? opts.healthCacheMs : 30000;

  if (typeof fetchText !== 'function') throw new TypeError('createBoardApi: chybí fetchText(url)');

  const cache = new Map();
  let healthCache = null;
  let kioskPing = null;

  async function fetchBoard(key, mode) {
    const html = await fetchText(boardUrl(key, mode));
    const parsed = parseBoard(html, mode);
    return {
      key,
      station: parsed.station || stations[key] || '',
      rows: parsed.rows,
      fetchedAt: now(),
      stale: false,
      /* 200 + prázdno + nerozpoznaná stránka = SŽ změnila vzhled, ne prázdná stanice */
      drift: !!parsed.drift
    };
  }

  async function boardFor(key, mode) {
    const cacheKey = key + ':' + mode;
    const hit = cache.get(cacheKey);
    if (hit && now() - hit.at < cacheMs) return hit.data;
    try {
      const data = await fetchBoard(key, mode);
      cache.set(cacheKey, { at: now(), data });
      return data;
    } catch (err) {
      if (hit) {
        const data = { ...hit.data, stale: true, error: String(err.message || err) };
        cache.set(cacheKey, { at: now(), data });
        return data;
      }
      throw err;
    }
  }

  /* omezíme velikost cache, aby isolate/nodový proces nepamatoval tisíce stanic */
  function pruneCache(max = 400, maxAgeMs = 60000) {
    if (cache.size < max) return;
    const at = now();
    for (const [k, v] of cache) {
      if (at - v.at > maxAgeMs) cache.delete(k);
    }
  }

  function noteKiosk(params, agent) {
    if (!params) return;
    if (!/^(1|true|yes)$/i.test(String(params.get('kiosk') || '').trim())) return;
    const audio = String(params.get('audio') || '').trim();
    kioskPing = {
      at: now(),
      key: params.get('key') || '',
      mode: params.get('mode') === 'arr' ? 'arr' : 'dep',
      audio: KIOSK_AUDIO.indexOf(audio) >= 0 ? audio : '',
      agent: String(agent || '').slice(0, 90)
    };
  }

  function kioskState() {
    if (!kioskPing) return null;
    return { ...kioskPing, ageSec: Math.round((now() - kioskPing.at) / 1000) };
  }

  async function healthCheck() {
    if (healthCache && now() - healthCache.at < healthCacheMs) {
      return { ...healthCache.data, kiosk: kioskState() };
    }
    const started = now();
    let source;
    try {
      const data = await boardFor(healthKey, 'dep');
      source = {
        ok: !data.stale && !data.drift,
        ms: now() - started,
        station: data.station || '',
        rows: (data.rows || []).length
      };
      /* prázdná tabule není výpadek, ale je to varování: data možná jen nejdou přečíst */
      if (!source.rows) source.empty = true;
      if (data.drift) source.drift = true;
      if (data.error) source.error = data.error;
    } catch (err) {
      source = { ok: false, ms: now() - started, rows: 0, empty: true, error: String(err.message || err) };
    }
    const payload = { ok: source.ok, stations: Object.keys(stations).length, source };
    healthCache = { at: now(), data: payload };
    if (!source.ok) {
      console.error('[health] data ze Správy železnic se nenačítají:',
        source.error || (source.drift ? 'stránka SŽ má jiný vzhled než parser čeká' : 'žádná data'));
    }
    return { ...payload, kiosk: kioskState() };
  }

  return { boardFor, healthCheck, noteKiosk, kioskState, pruneCache, boardUrl, cache };
}
