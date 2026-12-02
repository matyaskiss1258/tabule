/* ============================================================
   Testy společného API (api-core.js)
   Testují se na uložených stránkách z reálného webu SŽ, aby se
   ověřilo i to, co dělá server a Worker – ne jen samotný parser.
   Spuštění: npm test
   ============================================================ */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createBoardApi, boardUrl } from '../api-core.js';

const FIXTURES = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures');
const fixture = (name) => fs.readFileSync(path.join(FIXTURES, name), 'utf8');

const STATIONS = { 3444: 'Praha hlavní nádraží', 626: 'České Budějovice' };

function harness(options) {
  const opts = options || {};
  let clock = 1000000;
  const calls = [];
  const api = createBoardApi({
    stations: STATIONS,
    fetchText: async (url) => {
      calls.push(url);
      if (opts.fail) throw new Error('HTTP 500');
      return opts.html != null ? opts.html : fixture(opts.fixture || 'praha-dep.html');
    },
    now: () => clock,
    cacheMs: opts.cacheMs,
    healthKey: opts.healthKey
  });
  return {
    api,
    calls,
    advance: (ms) => { clock += ms; },
    at: () => clock
  };
}

test('boardFor: přečte stanici i spoje a dodá čas stažení', async () => {
  const h = harness();
  const data = await h.api.boardFor('3444', 'dep');
  assert.equal(data.station, 'Praha hlavní nádraží');
  assert.equal(data.rows.length, 24);
  assert.equal(data.key, '3444');
  assert.equal(data.fetchedAt, h.at());
  assert.equal(data.stale, false);
  assert.equal(data.drift, false);
  assert.match(h.calls[0], /Key=3444$/);
});

test('boardFor: příjezdy jdou na jinou adresu a mají ze směru', async () => {
  const h = harness({ fixture: 'praha-arr.html' });
  const data = await h.api.boardFor('3444', 'arr');
  assert.match(h.calls[0], /Arr=1$/);
  assert.ok(data.rows[0].origin);
  assert.ok(!('dest' in data.rows[0]));
  assert.equal(boardUrl('3444', 'arr'), h.calls[0]);
});

test('boardFor: stanice se dotazuje nejvýš jednou za vteřinu', async () => {
  const h = harness();
  await h.api.boardFor('3444', 'dep');
  h.advance(400);
  await h.api.boardFor('3444', 'dep');
  assert.equal(h.calls.length, 1, 'do 950 ms se použije cache');
  h.advance(600);
  await h.api.boardFor('3444', 'dep');
  assert.equal(h.calls.length, 2, 'po 950 ms se ptáme znovu');
  /* odjezdy a příjezdy mají vlastní cache */
  await h.api.boardFor('3444', 'arr');
  assert.equal(h.calls.length, 3);
});

test('boardFor: při výpadku vrátí poslední data jako stale', async () => {
  let fail = false;
  let clock = 1000000;
  const api = createBoardApi({
    stations: STATIONS,
    fetchText: async () => {
      if (fail) throw new Error('HTTP 500');
      return fixture('praha-dep.html');
    },
    now: () => clock
  });
  const fresh = await api.boardFor('3444', 'dep');
  assert.equal(fresh.rows.length, 24);
  clock += 2000;
  fail = true;
  const stale = await api.boardFor('3444', 'dep');
  assert.equal(stale.stale, true);
  assert.match(stale.error, /HTTP 500/);
  assert.equal(stale.rows.length, 24, 'poslední dobrá data zůstanou k dispozici');
});

test('boardFor: bez cache se chyba pošle dál', async () => {
  const h = harness({ fail: true });
  await assert.rejects(() => h.api.boardFor('3444', 'dep'), /HTTP 500/);
});

test('boardFor: jiný vzhled stránky SŽ se pozná jako drift, ne prázdná tabule', async () => {
  const h = harness({ html: '<html><body><h1>Tabule se přestěhovala</h1></body></html>' });
  const data = await h.api.boardFor('3444', 'dep');
  assert.equal(data.drift, true);
  assert.equal(data.rows.length, 0);
  assert.equal(data.station, STATIONS['3444'], 'název se doplní ze seznamu stanic');
});

test('kiosk tep: bere jen známé stavy zvuku a počítá stáří', async () => {
  const h = harness();
  h.api.noteKiosk(new URLSearchParams('kiosk=1&key=3444&mode=arr&audio=playing'), 'Test/1.0');
  const ping = h.api.kioskState();
  assert.equal(ping.key, '3444');
  assert.equal(ping.mode, 'arr');
  assert.equal(ping.audio, 'playing');
  assert.equal(ping.ageSec, 0);
  h.advance(5000);
  assert.equal(h.api.kioskState().ageSec, 5);

  h.api.noteKiosk(new URLSearchParams('kiosk=1&key=3444&audio=nesmysl'), 'Test/1.0');
  assert.equal(h.api.kioskState().audio, '', 'neznámý stav se zahodí');
});

test('kiosk tep: bez kiosk=1 se nic neukládá', async () => {
  const h = harness();
  h.api.noteKiosk(new URLSearchParams('key=3444'), 'Test/1.0');
  assert.equal(h.api.kioskState(), null);
});

test('healthCheck: zdravá data hlásí ok i počet spojů', async () => {
  const h = harness();
  const health = await h.api.healthCheck();
  assert.equal(health.ok, true);
  assert.equal(health.stations, 2);
  assert.equal(health.source.station, 'Praha hlavní nádraží');
  assert.equal(health.source.rows, 24);
  assert.ok(!health.source.empty);
  assert.ok(!health.source.drift);
});

test('healthCheck: prázdná mřížka je varování, změněný vzhled je chyba', async () => {
  const h = harness({ html: '<html><body><p>nic</p></body></html>' });
  const health = await h.api.healthCheck();
  assert.equal(health.ok, false);
  assert.equal(health.source.drift, true);
  assert.equal(health.source.empty, true);
  assert.equal(health.source.rows, 0);
});

test('healthCheck: výsledek se na 30 s drží, aby se SŽ nezatěžovalo', async () => {
  let calls = 0;
  let clock = 1000000;
  const api = createBoardApi({
    stations: STATIONS,
    fetchText: async () => { calls++; return fixture('praha-dep.html'); },
    now: () => clock
  });
  await api.healthCheck();
  assert.equal(calls, 1);
  clock += 10000;
  await api.healthCheck();
  assert.equal(calls, 1, 'do 30 s se použije uložený výsledek');
  clock += 25000;
  await api.healthCheck();
  assert.equal(calls, 2);
});

test('createBoardApi: bez fetchText se nedá postavit', () => {
  assert.throws(() => createBoardApi({ stations: STATIONS }), TypeError);
});
