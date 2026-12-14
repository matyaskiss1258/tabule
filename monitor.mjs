/* ============================================================
   Hlídač tabule
   Každou minutu se ptá /api/health, jestli opravdu tečou data ze SŽ.
   Když ne, vypíše CHYBU, pípne a (při --once) skončí nenulovým kódem,
   takže si toho všimne i plánovač úloh nebo uptime monitoring.

   Použití:
     node monitor.mjs                                  # http://localhost:3000
     node monitor.mjs https://tabule.example.com       # nasazená tabule
     node monitor.mjs https://tabule.example.com --every 300
     node monitor.mjs --once                           # jeden pokus, kód 0/1
   ============================================================ */

const args = process.argv.slice(2);
const base = (args.find((a) => !a.startsWith('--')) || process.env.TABULE_URL || 'http://localhost:3000')
  .replace(/\/+$/, '');
const once = args.includes('--once');

function numeric(flag, fallback) {
  const i = args.indexOf(flag);
  const value = i >= 0 ? Number(args[i + 1]) : fallback;
  return Number.isFinite(value) && value > 0 ? value : fallback;
}

const EVERY = numeric('--every', Number(process.env.MONITOR_EVERY || 60));
/* kiosk posílá tep po každém načtení dat; když se pět minut neozve, je něco špatně */
const KIOSK_STALE_SEC = 300;
/* stavy, které tabule posílá v tepu (viz app.js, audioStatusParam) */
const AUDIO_CZ = {
  playing: 'hraje',
  starting: 'spouští se',
  retrying: 'obnovuje se',
  failed: 'chyba',
  blocked: 'blokováno prohlížečem',
  off: 'vypnuto'
};
let fails = 0;

function stamp() {
  return new Date().toLocaleTimeString('cs-CZ', { hour12: false });
}

async function check() {
  try {
    const res = await fetch(base + '/api/health', {
      cache: 'no-store',
      signal: AbortSignal.timeout(10000)
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok || !body.ok) {
      const src = (body && body.source) || {};
      const detail = src.error
        ? ' – ' + src.error
        : (src.drift ? ' – stránka SŽ má jiný vzhled, data nejdou přečíst' : '');
      throw new Error('health ' + res.status + detail);
    }
    fails = 0;
    const source = body.source || {};
    let line = stamp() + '  OK    ' + (source.station || 'tabule') +
      ' · ' + (source.rows == null ? '?' : source.rows) + ' spojů' +
      ' · ' + (source.ms == null ? '?' : source.ms) + ' ms';
    /* prázdná tabule není výpadek, ale může znamenat, že web SŽ změnil vzhled */
    if (source.empty) line += '  (zdroj vrací 0 spojů – zkontrolujte, jestli se nezměnil vzhled stránky SŽ)';
    const kiosk = body.kiosk;
    if (kiosk) {
      line += ' · kiosk ' + kiosk.ageSec + ' s';
      if (kiosk.ageSec > KIOSK_STALE_SEC) line += '  (kiosk se dlouho neozval)';
      /* zvuk je jediná část tabule, kterou z logu nepoznáte – hlídač ji řekne nahlas */
      if (kiosk.audio) {
        line += ' · zvuk ' + (AUDIO_CZ[kiosk.audio] || kiosk.audio);
        if (kiosk.audio === 'failed' || kiosk.audio === 'blocked') line += '  (zkontrolujte zvuk na kiosku)';
      }
    } else {
      line += ' · kiosk se ještě neozval';
    }
    console.log(line);
    return true;
  } catch (err) {
    fails++;
    console.error(stamp() + '  CHYBA ' + (err && err.message ? err.message : err) + '  (po sobě ' + fails + '×)');
    /* pípnutí, ať je výpadek slyšet i když log nikdo nečte */
    process.stderr.write('\x07');
    return false;
  }
}

if (once) {
  process.exit((await check()) ? 0 : 1);
}

console.log('Hlídám ' + base + '/api/health každých ' + EVERY + ' s (Ctrl+C ukončí).');
await check();
setInterval(check, EVERY * 1000);
