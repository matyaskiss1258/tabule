/* ============================================================
   Odjezdová tabule – Cloudflare Worker
   - /api/stations  seznam stanic (klíč -> název)
   - /api/board     živá data z tabule Správy železnic
   - /api/health    kontrola, že data opravdu tečou (+ tep kiosku)
   - ostatní cesty  statické soubory (env.ASSETS)
   Logika API je společná s Node serverem (api-core.js).
   ============================================================ */
import { STATIONS } from './stations-data.js';
import { createBoardApi } from './api-core.js';

function fetchText(url) {
  return fetch(url, {
    headers: {
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36',
      'Accept': 'text/html,application/xhtml+xml',
      'Accept-Language': 'cs-CZ,cs;q=0.9'
    },
    cf: { cacheTtl: 0 }
  }).then((res) => {
    if (!res.ok) throw new Error('HTTP ' + res.status);
    return res.text();
  });
}

const api = createBoardApi({ stations: STATIONS, fetchText });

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

    // Brána: tabule je dostupná jen přes přihlášenou prezentaci (ta přidává X-Board-Secret).
    // Bez platného tajemství se přímá URL nikdy neobslouží – v produkci selže zavřeně.
    const secret = env.BOARD_SECRET || '';
    const provided = request.headers.get('x-board-secret') || '';
    const isLocal = url.hostname === 'localhost' || url.hostname === '127.0.0.1' || url.hostname === '::1';
    if (!((secret && provided === secret) || isLocal)) {
      // API vždy jen JSON 403 – nikdy nepřesměrovávat na HTML prezentace
      if (url.pathname === '/api' || url.pathname.startsWith('/api/')) {
        return json({ error: 'Přístup jen přes přihlášenou prezentaci' }, 403);
      }
      const web = env.WEB_URL || '';
      if (web) return Response.redirect(web, 302);
      return new Response('Přístup jen po přihlášení přes prezentaci.', {
        status: 403,
        headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' }
      });
    }

    if (url.pathname === '/api/stations') {
      return json(STATIONS);
    }

    if (url.pathname === '/api/board') {
      const key = url.searchParams.get('key') || '';
      const mode = url.searchParams.get('mode') === 'arr' ? 'arr' : 'dep';
      if (!/^\d+$/.test(key)) return json({ error: 'Neplatný klíč stanice' }, 400);
      api.noteKiosk(url.searchParams, request.headers.get('user-agent'));
      try {
        api.pruneCache();
        return json(await api.boardFor(key, mode));
      } catch (err) {
        return json({ error: 'Data ze Správy železnic se nepodařilo načíst: ' + String(err.message || err) }, 502);
      }
    }

    if (url.pathname === '/api/health') {
      const health = await api.healthCheck();
      return json(health, health.ok ? 200 : 503);
    }

    return env.ASSETS.fetch(request);
  }
};
