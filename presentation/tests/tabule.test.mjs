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
  async function login(email, password, extraHeaders = {}) {
    const csrfRes = await req('/api/csrf-token');
    const { csrfToken } = await csrfRes.json();
    const res = await req('/api/login', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-csrf-token': csrfToken, ...extraHeaders },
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
  delete env.REDIS_URL;
  delete env.UPSTASH_REDIS_URL;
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

test('/tabule bez session přesměruje na přihlášení', async () => {
  const client = makeClient();
  const res = await client.req('/tabule');
  assert.equal(res.status, 302);
  assert.equal(res.headers.get('location'), '/?tabule=login');
});

test('/tabule/ bez session přesměruje na přihlášení', async () => {
  const client = makeClient();
  const res = await client.req('/tabule/');
  assert.equal(res.status, 302);
  assert.equal(res.headers.get('location'), '/?tabule=login');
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
  delete env.REDIS_URL;
  delete env.UPSTASH_REDIS_URL;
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

test('IP log, blokace, odblokování a allowlist', async () => {
  const ip = '203.0.113.77';
  const ipHeaders = { 'x-forwarded-for': ip };
  const adminHeaders = { 'content-type': 'application/json', authorization: 'Bearer test-admin' };
  const client = makeClient();

  // admin endpoint bez tokenu
  const noAuth = await fetch(base + '/api/admin/blocks');
  assert.equal(noAuth.status, 401);

  // přihlášení z konkrétní IP zapíše jen hashovanou IP
  const first = await client.login(ADMIN_EMAIL, ADMIN_PASSWORD, ipHeaders);
  assert.equal(first.res.status, 200);

  const eventsFile = path.join(dataDir, 'ip-events.json');
  const events = JSON.parse(fs.readFileSync(eventsFile, 'utf-8'));
  const last = events[events.length - 1];
  assert.match(last.ipHash, /^v1:[a-f0-9]{32}$/);
  assert.equal(last.event, 'login_ok');
  assert.ok(!JSON.stringify(events).includes(ip), 'surová IP se nesmí ukládat');
  const ipHash = last.ipHash;

  // blokace
  const blockRes = await fetch(base + '/api/admin/blocks', {
    method: 'POST', headers: adminHeaders,
    body: JSON.stringify({ ipHash, minutes: 15, message: 'Testovací blok' })
  });
  assert.equal(blockRes.status, 200);

  const blocked = await client.login(ADMIN_EMAIL, ADMIN_PASSWORD, ipHeaders);
  assert.equal(blocked.res.status, 429);
  assert.equal(blocked.data.blocked, true);
  assert.equal(blocked.data.message, 'Testovací blok');
  assert.ok(blocked.data.until, 'blok musí mít čas vypršení');

  // access-status pro přihlašovací stránku
  const status = await client.req('/api/access-status', { headers: ipHeaders });
  assert.equal(status.status, 200);
  const statusData = await status.json();
  assert.equal(statusData.blocked, true);
  assert.equal(statusData.message, 'Testovací blok');

  // odblokování
  const unblockRes = await fetch(base + '/api/admin/unblock', {
    method: 'POST', headers: adminHeaders,
    body: JSON.stringify({ ipHash })
  });
  assert.equal(unblockRes.status, 200);
  const afterUnblock = await client.login(ADMIN_EMAIL, ADMIN_PASSWORD, ipHeaders);
  assert.equal(afterUnblock.res.status, 200);

  // blok znovu a allowlist má přednost
  await fetch(base + '/api/admin/blocks', {
    method: 'POST', headers: adminHeaders,
    body: JSON.stringify({ ipHash, minutes: 15, message: 'Znovu' })
  });
  const allowRes = await fetch(base + '/api/admin/allowlist', {
    method: 'POST', headers: adminHeaders,
    body: JSON.stringify({ ipHash, note: 'test' })
  });
  assert.equal(allowRes.status, 200);

  const allowed = await client.login(ADMIN_EMAIL, ADMIN_PASSWORD, ipHeaders);
  assert.equal(allowed.res.status, 200);

  // úklid allowlistu
  const removeRes = await fetch(base + '/api/admin/allowlist', {
    method: 'POST', headers: adminHeaders,
    body: JSON.stringify({ ipHash, remove: true })
  });
  assert.equal(removeRes.status, 200);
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


test('blokace účtu: 429 se zprávou a časem, odblokování a allowlist priorita', async () => {
  const ip = '203.0.113.88';
  const ipHeaders = { 'x-forwarded-for': ip };
  const adminHeaders = { 'content-type': 'application/json', authorization: 'Bearer test-admin' };
  const client = makeClient();
  const email = ADMIN_EMAIL;

  try {
    // admin zablokuje účet
    const blockRes = await fetch(base + '/api/admin/account-blocks', {
      method: 'POST', headers: adminHeaders,
      body: JSON.stringify({ email, minutes: 15, message: 'Zablokovany ucet' })
    });
    assert.equal(blockRes.status, 200);
    const blockData = await blockRes.json();
    assert.ok(blockData.block && blockData.block.until, 'blok musí mít čas vypršení');

    // /api/login vrátí 429 se zprávou a časem
    const blocked = await client.login(email, ADMIN_PASSWORD, ipHeaders);
    assert.equal(blocked.res.status, 429);
    assert.equal(blocked.data.blocked, true);
    assert.equal(blocked.data.message, 'Zablokovany ucet');
    assert.ok(blocked.data.until, 'response musí obsahovat čas vypršení (until)');

    // odblokování
    const unblockRes = await fetch(base + '/api/admin/account-unblock', {
      method: 'POST', headers: adminHeaders,
      body: JSON.stringify({ email })
    });
    assert.equal(unblockRes.status, 200);

    const afterUnblock = await client.login(email, ADMIN_PASSWORD, ipHeaders);
    assert.equal(afterUnblock.res.status, 200);
    assert.equal(afterUnblock.data.success, true);

    // allowlist priorita: znovu zablokovat účet, přidat IP do allowlistu -> login úspěšný
    await fetch(base + '/api/admin/account-blocks', {
      method: 'POST', headers: adminHeaders,
      body: JSON.stringify({ email, minutes: 15, message: 'Znovu' })
    });
    const allowRes = await fetch(base + '/api/admin/allowlist', {
      method: 'POST', headers: adminHeaders,
      body: JSON.stringify({ ipHash: ip, note: 'test' })
    });
    assert.equal(allowRes.status, 200);

    const allowed = await client.login(email, ADMIN_PASSWORD, ipHeaders);
    assert.equal(allowed.res.status, 200);
    assert.equal(allowed.data.success, true);
  } finally {
    await fetch(base + '/api/admin/allowlist', {
      method: 'POST', headers: adminHeaders,
      body: JSON.stringify({ ipHash: ip, remove: true })
    });
    await fetch(base + '/api/admin/account-unblock', {
      method: 'POST', headers: adminHeaders,
      body: JSON.stringify({ email })
    });
  }
});


test('F2 lease: 3 projdou, 4. vrátí 409', async () => {
  const client = makeClient();
  await client.login(ADMIN_EMAIL, ADMIN_PASSWORD);
  const origin = new URL(base).origin;
  const headers = { 'content-type': 'application/json', origin };
  fs.writeFileSync(path.join(dataDir, 'board-leases.json'), '[]');

  const ids = [];
  for (let i = 0; i < 3; i++) {
    const res = await client.req('/api/board/lease', { method: 'POST', headers, body: JSON.stringify({}) });
    assert.equal(res.status, 200, 'lease ' + (i + 1) + ' musí projít');
    const d = await res.json();
    assert.equal(d.active, i + 1);
    assert.equal(d.limit, 3);
    ids.push(d.leaseId);
  }
  const r4 = await client.req('/api/board/lease', { method: 'POST', headers, body: JSON.stringify({}) });
  assert.equal(r4.status, 409, '4. lease musí být odmítnut');
  const d4 = await r4.json();
  assert.equal(d4.active, 3);
  assert.equal(d4.leases.length, 3);

  for (const id of ids) {
    await client.req('/api/board/lease/release', { method: 'POST', headers, body: JSON.stringify({ leaseId: id }) });
  }
  fs.writeFileSync(path.join(dataDir, 'board-leases.json'), '[]');
});

test('F2 lease: heartbeat obnoví a neexistující lease vrátí 410', async () => {
  const client = makeClient();
  await client.login(ADMIN_EMAIL, ADMIN_PASSWORD);
  const origin = new URL(base).origin;
  const headers = { 'content-type': 'application/json', origin };
  fs.writeFileSync(path.join(dataDir, 'board-leases.json'), '[]');

  const r = await client.req('/api/board/lease', { method: 'POST', headers, body: JSON.stringify({}) });
  assert.equal(r.status, 200);
  const { leaseId } = await r.json();

  const hb = await client.req('/api/board/heartbeat', { method: 'POST', headers, body: JSON.stringify({ leaseId }) });
  assert.equal(hb.status, 200);
  const hbd = await hb.json();
  assert.ok(hbd.active >= 1);

  const hb2 = await client.req('/api/board/heartbeat', { method: 'POST', headers, body: JSON.stringify({ leaseId: 'neexistuje' }) });
  assert.equal(hb2.status, 410);

  await client.req('/api/board/lease/release', { method: 'POST', headers, body: JSON.stringify({ leaseId }) });
  fs.writeFileSync(path.join(dataDir, 'board-leases.json'), '[]');
});

test('F2 lease: expirovaný lease uvolní místo', async () => {
  const client = makeClient();
  await client.login(ADMIN_EMAIL, ADMIN_PASSWORD);
  const origin = new URL(base).origin;
  const headers = { 'content-type': 'application/json', origin };
  fs.writeFileSync(path.join(dataDir, 'board-leases.json'), '[]');

  for (let i = 0; i < 3; i++) {
    const r = await client.req('/api/board/lease', { method: 'POST', headers, body: JSON.stringify({}) });
    assert.equal(r.status, 200);
  }
  // všechny lease označíme jako prošlé
  const file = path.join(dataDir, 'board-leases.json');
  const leases = JSON.parse(fs.readFileSync(file, 'utf-8'));
  const old = new Date(Date.now() - 120000).toISOString();
  for (const l of leases) l.lastSeen = old;
  fs.writeFileSync(file, JSON.stringify(leases));

  const r4 = await client.req('/api/board/lease', { method: 'POST', headers, body: JSON.stringify({}) });
  assert.equal(r4.status, 200, 'po expiraci musí projít nový lease');
  const d4 = await r4.json();
  assert.equal(d4.active, 1);

  fs.writeFileSync(file, '[]');
});

test('F2 lease: release je idempotentní', async () => {
  const client = makeClient();
  await client.login(ADMIN_EMAIL, ADMIN_PASSWORD);
  const origin = new URL(base).origin;
  const headers = { 'content-type': 'application/json', origin };
  fs.writeFileSync(path.join(dataDir, 'board-leases.json'), '[]');

  const r = await client.req('/api/board/lease', { method: 'POST', headers, body: JSON.stringify({}) });
  assert.equal(r.status, 200);
  const { leaseId } = await r.json();

  const r1 = await client.req('/api/board/lease/release', { method: 'POST', headers, body: JSON.stringify({ leaseId }) });
  assert.equal(r1.status, 200);
  const r2 = await client.req('/api/board/lease/release', { method: 'POST', headers, body: JSON.stringify({ leaseId }) });
  assert.equal(r2.status, 200, 'opakované uvolnění nesmí selhat');

  fs.writeFileSync(path.join(dataDir, 'board-leases.json'), '[]');
});

test('licence: admin nastaví počet tabulí, neplatné vstupy vrátí 400', async () => {
  const adminHeaders = { 'content-type': 'application/json', authorization: 'Bearer test-admin' };
  const list = async () => (await fetch(base + '/api/admin/registrations', { headers: adminHeaders })).json();
  const target = (await list())[0];
  assert.ok(target, 'v datech musí být alespoň jeden účet');

  const noAuth = await fetch(base + '/api/admin/plan', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ id: target.id, plan: 'school', boardLimit: 5 })
  });
  assert.equal(noAuth.status, 401, 'plán smí měnit jen admin');

  const zero = await fetch(base + '/api/admin/plan', {
    method: 'POST', headers: adminHeaders,
    body: JSON.stringify({ id: target.id, plan: 'school', boardLimit: 0 })
  });
  assert.equal(zero.status, 400, 'licence pod 3 tabule nesmí projít');

  const okRes = await fetch(base + '/api/admin/plan', {
    method: 'POST', headers: adminHeaders,
    body: JSON.stringify({ id: target.id, plan: 'school', boardLimit: 7 })
  });
  assert.equal(okRes.status, 200);
  const saved = (await list()).find(r => r.id === target.id);
  assert.equal(saved.plan, 'school');
  assert.equal(saved.boardLimit, 7);

  const badStatus = await fetch(base + '/api/admin/update-status', {
    method: 'POST', headers: adminHeaders,
    body: JSON.stringify({ type: 'registration', id: target.id, status: 'hacked' })
  });
  assert.equal(badStatus.status, 400, 'neznámý stav se nesmí uložit');

  const badType = await fetch(base + '/api/admin/update-status', {
    method: 'POST', headers: adminHeaders,
    body: JSON.stringify({ type: 'nonsense', id: target.id, status: 'approved' })
  });
  assert.equal(badType.status, 400, 'neznámý typ se nesmí uložit');

  await fetch(base + '/api/admin/plan', {
    method: 'POST', headers: adminHeaders,
    body: JSON.stringify({ id: target.id, plan: 'individual' })
  });
  const restored = (await list()).find(r => r.id === target.id);
  assert.equal(restored.plan, 'individual');
  assert.equal(restored.boardLimit, 3);
});

test('IP adresy účtu: zobrazí se a blokace platí jen pro danou IP', async () => {
  const ipA = '203.0.113.201';
  const ipB = '203.0.113.202';
  const adminHeaders = { 'content-type': 'application/json', authorization: 'Bearer test-admin' };

  const first = makeClient();
  const loginA = await first.login(ADMIN_EMAIL, ADMIN_PASSWORD, { 'x-forwarded-for': ipA });
  assert.equal(loginA.res.status, 200);

  const regs = await (await fetch(base + '/api/admin/registrations', { headers: adminHeaders })).json();
  const account = regs.find(r => r.email === ADMIN_EMAIL);
  assert.ok(Array.isArray(account.ips) && account.ips.length > 0, 'účet má u sebe IP z přihlášení');
  const targetIp = account.ips[0].ipHash;
  assert.match(targetIp, /^v1:[a-f0-9]{32}$/);

  const blocked = await fetch(base + '/api/admin/account-ip-block', {
    method: 'POST', headers: adminHeaders,
    body: JSON.stringify({ email: ADMIN_EMAIL, ipHash: targetIp, minutes: 60 })
  });
  assert.equal(blocked.status, 200);

  const retry = makeClient();
  const sameIp = await retry.login(ADMIN_EMAIL, ADMIN_PASSWORD, { 'x-forwarded-for': ipA });
  assert.equal(sameIp.res.status, 429, 'blokovaná IP účtu dostane 429');

  const otherDevice = makeClient();
  const otherIp = await otherDevice.login(ADMIN_EMAIL, ADMIN_PASSWORD, { 'x-forwarded-for': ipB });
  assert.equal(otherIp.res.status, 200, 'jiná IP stejného účtu se přihlásí');

  const removed = await fetch(base + '/api/admin/account-ip-unblock', {
    method: 'POST', headers: adminHeaders,
    body: JSON.stringify({ email: ADMIN_EMAIL, ipHash: targetIp })
  });
  assert.equal(removed.status, 200);

  const after = makeClient();
  const again = await after.login(ADMIN_EMAIL, ADMIN_PASSWORD, { 'x-forwarded-for': ipA });
  assert.equal(again.res.status, 200, 'po odblokování se IP znovu přihlásí');
});

test('účet: přehled, změna jména a hesla, evidence platby a statistiky', async () => {
  const email = 'ucet.test@example.com';
  const password = 'TestHeslo123';
  const client = makeClient();
  const csrf = async () => (await (await client.req('/api/csrf-token')).json()).csrfToken;
  async function postCsrf(pathname, body) {
    return client.req(pathname, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-csrf-token': await csrf() },
      body: JSON.stringify(body)
    });
  }

  const reg = await postCsrf('/api/register', {
    firstName: 'Účet', lastName: 'Test', email, source: 'internet', role: 'student', message: '', password, plan: 'individual'
  });
  assert.equal(reg.status, 200);

  const anon = await makeClient().req('/api/account');
  assert.equal(anon.status, 401, 'nepřihlášený účet nedostane data');

  const login = await client.login(email, password);
  assert.equal(login.res.status, 200);

  const account = await client.req('/api/account');
  assert.equal(account.status, 200);
  const a = await account.json();
  assert.equal(a.user.email, email);
  assert.equal(a.license.total, 49, '3 tabule stojí 49 Kč jednorázově');
  assert.equal(a.license.paid, false);
  assert.equal(a.license.boards, 3);
  assert.ok(Array.isArray(a.leases) && Array.isArray(a.ips) && Array.isArray(a.payments));

  const profile = await postCsrf('/api/account/profile', { firstName: 'Nové', lastName: 'Jméno' });
  assert.equal(profile.status, 200);
  assert.equal((await profile.json()).user.firstName, 'Nové');

  const badPw = await postCsrf('/api/account/password', { currentPassword: 'spatne', newPassword: 'NoveHeslo123' });
  assert.equal(badPw.status, 400, 'špatné současné heslo se odmítne');

  const changed = await postCsrf('/api/account/password', { currentPassword: password, newPassword: 'NoveHeslo123' });
  assert.equal(changed.status, 200);

  const relogin = await makeClient().login(email, 'NoveHeslo123');
  assert.equal(relogin.res.status, 200, 'nové heslo funguje');

  const adminHeaders = { authorization: 'Bearer test-admin' };
  const regs = await (await client.req('/api/admin/registrations', { headers: adminHeaders })).json();
  const target = regs.find(r => r.email === email);
  assert.ok(target, 'účet je v administraci');

  const pay = await client.req('/api/admin/license-payment', {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...adminHeaders },
    body: JSON.stringify({ id: target.id })
  });
  assert.equal(pay.status, 200);
  const payData = await pay.json();
  assert.equal(payData.amount, 49, 'platba za 3 tabule je 49 Kč');
  assert.equal(payData.license.paid, true);

  const stats = await (await client.req('/api/admin/stats', { headers: adminHeaders })).json();
  assert.ok(stats.licenseValue >= 49, 'hodnota licencí počítá aktivní účet');
  assert.ok(stats.revenue >= 49, 'celkový obrat počítá zaznamenané platby');
  assert.equal(stats.dailyLogins.length, 7, 'graf přihlášení má 7 dní');
  assert.ok(stats.health && stats.health.version, 'stav serveru je součástí statistik');
});
