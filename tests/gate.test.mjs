// Testy brány tabule (root server.mjs): chování X-Board-Secret a fail-closed.
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const SECRET = 'test-board-secret';

function freePort() {
  return new Promise((resolve, reject) => {
    const s = http.createServer();
    s.once('error', reject);
    s.listen(0, '127.0.0.1', () => {
      const port = s.address().port;
      s.close(() => resolve(port));
    });
  });
}

// Spustí server.mjs s danými env proměnnými a počká, až začne poslouchat.
async function runServer(overrides, fn) {
  const port = await freePort();
  const env = { ...process.env, PORT: String(port) };
  delete env.VERCEL;
  Object.assign(env, overrides);

  const child = spawn(process.execPath, ['server.mjs'], {
    cwd: ROOT,
    env,
    stdio: ['ignore', 'ignore', 'pipe']
  });
  let stderr = '';
  child.stderr.on('data', d => { stderr += d; });

  try {
    const deadline = Date.now() + 20000;
    for (;;) {
      if (child.exitCode !== null) throw new Error('server spadl: ' + stderr);
      try {
        await fetch(`http://127.0.0.1:${port}/`);
        break;
      } catch { /* ještě neposlouchá */ }
      if (Date.now() > deadline) throw new Error('server nezačal poslouchat včas');
      await new Promise(r => setTimeout(r, 100));
    }
    return await fn({ base: `http://127.0.0.1:${port}` });
  } finally {
    if (child.exitCode === null) {
      await new Promise(resolve => {
        child.once('exit', resolve);
        child.kill('SIGTERM');
      });
    }
  }
}

test('bez X-Board-Secret vrací 403 (produkce)', async () => {
  // Platné tajemství je nastaveno, ale požadavek ho neposílá
  await runServer({ NODE_ENV: 'production', BOARD_SECRET: SECRET, WEB_URL: '' }, async ({ base }) => {
    const page = await fetch(base + '/');
    assert.equal(page.status, 403);

    const api = await fetch(base + '/api/stations');
    assert.equal(api.status, 403);
    assert.match(api.headers.get('content-type') || '', /application\/json/);
  });
});

test('se správným X-Board-Secret vrací 200', async () => {
  await runServer({ NODE_ENV: 'production', BOARD_SECRET: SECRET, WEB_URL: '' }, async ({ base }) => {
    const headers = { 'x-board-secret': SECRET };

    const api = await fetch(base + '/api/stations', { headers });
    assert.equal(api.status, 200);
    assert.match(api.headers.get('content-type') || '', /application\/json/);

    const page = await fetch(base + '/', { headers });
    assert.equal(page.status, 200);
  });
});

test('produkce bez BOARD_SECRET selže zavřeně (403)', async () => {
  // Prázdné BOARD_SECRET musí zabránit načtení z .env (loadEnv přeskočí definované klíče).
  await runServer({ NODE_ENV: 'production', BOARD_SECRET: '', WEB_URL: '' }, async ({ base }) => {
    const page = await fetch(base + '/');
    assert.equal(page.status, 403);

    const api = await fetch(base + '/api/stations');
    assert.equal(api.status, 403);
    assert.match(api.headers.get('content-type') || '', /application\/json/);

    // ani špatné tajemství nesmí projít
    const wrong = await fetch(base + '/api/stations', { headers: { 'x-board-secret': 'neco-jineho' } });
    assert.equal(wrong.status, 403);
  });
});
