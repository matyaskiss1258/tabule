// Testy pro /tabule: gating podle session, veřejná ukázka demo=1 a seed admin účtu.
// Spustí prezentaci jako podproces proti mock tabuli a s dočasným DATA_DIR.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PRES_DIR = path.resolve(__dirname, '..');
const ADMIN_EMAIL = 'matyasekkiss@gmail.com';
const ADMIN_PASSWORD = 'Kesynka1258';
const BOARD_SECRET = 'test-secret';

let base;
let presProc;
let boardServer;
let boardPort;
let dataDir;
let presPort;
const boardHits = [];

// --- pomocné funkce -------------------------------------------------------

function listenFreePort() {
  return new Promise((resolve, reject) => {
    const s = http.createServer();
    s.once('error', reject);
    s.listen(0, '127.0.0.1', () => {
      const p = s.address().port;
      s.close(() => resolve(p));
    });
  });
}

async function startMockBoard() {
  boardServer = http.createServer((req, res) => {
    boardHits.push({ url: req.url, secret: req.headers['x-board-secret'] || null });
    res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('MOCK_BOARD:' + req.url);
  });
  await new Promise((resolve, reject) => {
    boardServer.once('error', reject);
    boardServer.listen(0, '127.0.0.1', resolve);
  });
  boardPort = boardServer.address().port;
}

async function waitForServer(port, timeoutMs = 20000) {
  const start = Date.now();
  for (;;) {
    try {
      const res = await fetch(`http://127.0.0.1:${port}/`);
      if (res.status === 200) return;
    } catch { /* server ještě neposlouchá */ }
    if (Date.now() - start > timeoutMs) throw new Error('Prezentace nezačala poslouchat včas');
    await new Promise(r => setTimeout(r, 100));
  }
}

function storeCookies(jar, res) {
  let list = [];
  if (typeof res.headers.getSetCookie === 'function') list = res.headers.getSetCookie();
  else {
    const raw = res.headers.get('set-cookie');
    if (raw) list = raw.split(/,(?=[^;,]+=)/);
  }
  for (const cookie of list) {
    const pair = cookie.split(';')[0];
    const eq = pair.indexOf('=');
    if (eq === -1) continue;
    const name = pair.slice(0, eq).trim();
    const value = pair.slice(eq + 1).trim();
    if (value === '') jar.delete(name);
    else jar.set(name, value);
  }
}

// Klient s vlastní cookie sadou, aby na sobě testy nezávisely.
function makeClient() {
  const jar = new Map();
  async function req(pathname, opts = {}) {
    const headers = { ...(opts.headers || {}) };
    const cookie = [...jar].map(([k, v]) => `${k}=${v}`).join('; ');
    if (cookie) headers.cookie = cookie;
    const res = await fetch(base + pathname, { ...opts, headers, redirect: 'manual' });
    storeCookies(jar, res);
    return res;
  }
  async function login(email, password) {
    const csrfRes = await req('/api/csrf-token');
    const { csrfToken } = await csrfRes.json();
    const res = await req('/api/login', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-csrf-token': csrfToken },
      body: JSON.stringify({ email, password })
    });
    const data = await res.json().catch(() => null);
    return { res, data };
  }
  return { jar, req, login };
}

// --- životní cyklus -------------------------------------------------------

before(async () => {
  await startMockBoard();
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tabule-pres-test-'));
  presPort = await listenFreePort();
  base = `http://127.0.0.1:${presPort}`;

  const env = { ...process.env };
  delete env.VERCEL;
  delete env.KV_REST_API_URL;
  delete env.KV_REST_API_TOKEN;
  delete env.UPSTASH_REDIS_REST_URL;
  delete env.UPSTASH_REDIS_REST_TOKEN;
  env.NODE_ENV = 'test';
  env.PORT = String(presPort);
  env.DATA_DIR = dataDir;
  env.BOARD_URL = `http://127.0.0.1:${boardPort}`;
  env.BOARD_SECRET = BOARD_SECRET;
  env.ADMIN_TOKEN = 'test-admin';

  presProc = spawn(process.execPath, ['server.mjs'], {
    cwd: PRES_DIR,
    env,
    stdio: ['ignore', 'ignore', 'pipe']
  });
  presProc.stderr.on('data', d => process.stderr.write('[presentation] ' + d));
  await waitForServer(presPort);
});

after(async () => {
  if (presProc && presProc.exitCode === null) {
    await new Promise(resolve => {
      presProc.once('exit', resolve);
      presProc.kill('SIGTERM');
    });
  }
  if (boardServer) await new Promise(resolve => boardServer.close(resolve));
  if (dataDir) fs.rmSync(dataDir, { recursive: true, force: true });
});

// --- testy ----------------------------------------------------------------

test('/tabule bez session přesměruje na /', async () => {
  const client = makeClient();
  const res = await client.req('/tabule');
  assert.equal(res.status, 302);
  assert.equal(res.headers.get('location'), '/');
});

test('/tabule/ bez session přesměruje na /', async () => {
  const client = makeClient();
  const res = await client.req('/tabule/');
  assert.equal(res.status, 302);
  assert.equal(res.headers.get('location'), '/');
});

test('/tabule?demo=1 bez session vrátí 200 (veřejná ukázka)', async () => {
  const client = makeClient();
  const res = await client.req('/tabule/?demo=1');
  assert.equal(res.status, 200);
  const body = await res.text();
  assert.match(body, /MOCK_BOARD/);
  // proxy musí na tabuli poslat sdílené tajemství
  const hit = boardHits[boardHits.length - 1];
  assert.equal(hit.secret, BOARD_SECRET);
});

test('seed účet matyasekkiss@gmail.com / Kesynka1258 se přihlásí', async () => {
  const client = makeClient();
  const { res, data } = await client.login(ADMIN_EMAIL, ADMIN_PASSWORD);
  assert.equal(res.status, 200);
  assert.equal(data.success, true);
  assert.equal(data.user.email, ADMIN_EMAIL);
  assert.equal(data.user.role, 'admin');

  // seed se musí skutečně zapsat do úložiště (dočasný DATA_DIR)
  const regs = JSON.parse(fs.readFileSync(path.join(dataDir, 'registrations.json'), 'utf-8'));
  const admin = regs.find(r => r.email === ADMIN_EMAIL);
  assert.ok(admin, 'admin účet musí být v registracích');
  assert.ok(admin.passwordHash, 'admin musí mít uložený hash hesla');
  assert.equal(admin.status, 'active');
});

test('nesprávné heslo k seed účtu vrátí 401', async () => {
  const client = makeClient();
  const { res } = await client.login(ADMIN_EMAIL, 'spatne-heslo');
  assert.equal(res.status, 401);
});

test('/tabule s platnou session vrátí 200', async () => {
  const client = makeClient();
  const { res: loginRes } = await client.login(ADMIN_EMAIL, ADMIN_PASSWORD);
  assert.equal(loginRes.status, 200);

  const res = await client.req('/tabule');
  assert.equal(res.status, 200);
  const body = await res.text();
  assert.match(body, /MOCK_BOARD/);
  const hit = boardHits[boardHits.length - 1];
  assert.equal(hit.secret, BOARD_SECRET);
});

test('po přihlášení /api/me vrátí přihlášeného uživatele', async () => {
  const client = makeClient();
  const { res: loginRes } = await client.login(ADMIN_EMAIL, ADMIN_PASSWORD);
  assert.equal(loginRes.status, 200);

  const me = await client.req('/api/me');
  assert.equal(me.status, 200);
  const data = await me.json();
  assert.equal(data.user.email, ADMIN_EMAIL);
  assert.equal(data.user.role, 'admin');
});

test('server nevydává interní soubory (server.mjs, seed, data)', async () => {
  const client = makeClient();
  for (const p of ['/server.mjs', '/seed/registrations.json', '/package.json', '/data/registrations.json', '/.env']) {
    const res = await client.req(p);
    assert.equal(res.status, 404, p + ' musí být 404');
  }
  const css = await client.req('/css/base.css');
  assert.equal(css.status, 200);
});

test('bez BOARD_URL servíruje tabuli přímo (embed)', async () => {
  const embedPort = await listenFreePort();
  const embedData = fs.mkdtempSync(path.join(os.tmpdir(), 'tabule-embed-test-'));
  const env = { ...process.env };
  delete env.VERCEL;
  delete env.KV_REST_API_URL;
  delete env.KV_REST_API_TOKEN;
  delete env.UPSTASH_REDIS_REST_URL;
  delete env.UPSTASH_REDIS_REST_TOKEN;
  env.NODE_ENV = 'test';
  env.PORT = String(embedPort);
  env.DATA_DIR = embedData;
  env.ADMIN_TOKEN = 'test-admin';
  // prázdné (ne chybějící) hodnoty zabrání tomu, aby je doplnil .env
  env.BOARD_URL = '';
  env.BOARD_SECRET = '';

  const proc = spawn(process.execPath, ['server.mjs'], {
    cwd: PRES_DIR,
    env,
    stdio: ['ignore', 'ignore', 'pipe']
  });
  proc.stderr.on('data', d => process.stderr.write('[embed] ' + d));
  try {
    await waitForServer(embedPort);
    const embedBase = `http://127.0.0.1:${embedPort}`;

    const page = await fetch(embedBase + '/tabule/?key=3444&mode=dep&kiosk=1&demo=1');
    assert.equal(page.status, 200);
    assert.match(await page.text(), /Odjezdová tabule/);

    const stations = await fetch(embedBase + '/api/stations');
    assert.equal(stations.status, 200);
    const data = await stations.json();
    assert.ok(Object.keys(data).length > 1000, 'seznam stanic musí být naplněný');

    const css = await fetch(embedBase + '/tabule/styles.css');
    assert.equal(css.status, 200);
  } finally {
    await new Promise(resolve => {
      proc.once('exit', resolve);
      proc.kill('SIGTERM');
    });
    fs.rmSync(embedData, { recursive: true, force: true });
  }
});

test('po odhlášení /api/me vrátí 401', async () => {
  const client = makeClient();
  await client.login(ADMIN_EMAIL, ADMIN_PASSWORD);

  const csrfRes = await client.req('/api/csrf-token');
  const { csrfToken } = await csrfRes.json();
  const out = await client.req('/api/logout', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-csrf-token': csrfToken }
  });
  assert.equal(out.status, 200);

  const me = await client.req('/api/me');
  assert.equal(me.status, 401);
});
