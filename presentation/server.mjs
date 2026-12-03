import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import crypto from 'node:crypto';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// Načtení .env souboru (vlastní parser, bez závislostí)
function loadEnv() {
  const envPath = path.join(__dirname, '.env');
  try {
    const content = fs.readFileSync(envPath, 'utf-8');
    for (const line of content.split('\n')) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const eqIdx = trimmed.indexOf('=');
      if (eqIdx === -1) continue;
      const key = trimmed.slice(0, eqIdx).trim();
      let value = trimmed.slice(eqIdx + 1).trim();
      // Odstranění uvozovek
      if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
        value = value.slice(1, -1);
      }
      // Env proměnné mají přednost
      if (process.env[key] === undefined) {
        process.env[key] = value;
      }
    }
    console.log('[ENV] Načten .env soubor');
  } catch (err) {
    // .env soubor neexistuje – OK, použijeme env proměnné
  }
}
loadEnv();

const PORT = process.env.PORT || 3000;
const DATA_DIR = path.join(__dirname, 'data');
const ADMIN_TOKEN = process.env.ADMIN_TOKEN || 'admin123';
const RESEND_API_KEY = process.env.RESEND_API_KEY || '';
const SMTP_USER = process.env.SMTP_USER || 'matyas.kiss@outlook.cz';
const SMTP_PASS = process.env.SMTP_PASS || '';
const NOTIFY_EMAIL = process.env.NOTIFY_EMAIL || 'matyas.kiss@outlook.cz';

// Ensure data directory exists
if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });

const REGISTRATIONS_FILE = path.join(DATA_DIR, 'registrations.json');
const CONTACTS_FILE = path.join(DATA_DIR, 'contacts.json');
const SESSIONS_FILE = path.join(DATA_DIR, 'sessions.json');

const KV_URL = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL || '';
const KV_TOKEN = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN || '';
const USE_KV = !!(KV_URL && KV_TOKEN);

async function kvGet(key) {
  if (!USE_KV) return null;
  try {
    const res = await fetch(`${KV_URL}/get/${encodeURIComponent(key)}`, {
      headers: { Authorization: `Bearer ${KV_TOKEN}` }
    });
    const data = await res.json();
    if (data.result) {
      return JSON.parse(data.result);
    }
    return null;
  } catch (err) {
    console.error('[KV] GET error:', err.message);
    return null;
  }
}

async function kvSet(key, value) {
  if (!USE_KV) return false;
  try {
    const res = await fetch(`${KV_URL}/set/${encodeURIComponent(key)}`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${KV_TOKEN}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(value)
    });
    const data = await res.json();
    return data.result === 'OK';
  } catch (err) {
    console.error('[KV] SET error:', err.message);
    return false;
  }
}

async function readJson(file) {
  const key = path.basename(file, '.json');
  if (USE_KV) {
    const data = await kvGet(key);
    if (data !== null) return data;
  }
  try { return JSON.parse(fs.readFileSync(file, 'utf-8')); }
  catch { return []; }
}

async function writeJson(file, data) {
  const key = path.basename(file, '.json');
  if (USE_KV) {
    const ok = await kvSet(key, data);
    if (ok) return;
  }
  fs.writeFileSync(file, JSON.stringify(data, null, 2), 'utf-8');
}

// Email sending: Web3Forms (preferred) or SMTP (fallback)
async function sendEmail(to, subject, html, replyTo) {
  // Try Resend first (server-side, free tier 3000 emails/month)
  if (RESEND_API_KEY) {
    try {
      const res = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${RESEND_API_KEY}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          from: 'Tabule <onboarding@resend.dev>',
          to: [to || NOTIFY_EMAIL],
          subject: subject,
          html: html,
          reply_to: replyTo || NOTIFY_EMAIL
        })
      });
      const data = await res.json();
      if (res.ok && data.id) {
        console.log('[EMAIL] Resend sent:', subject, '->', to);
        return true;
      }
      console.error('[EMAIL] Resend error:', data.message || JSON.stringify(data));
    } catch (err) {
      console.error('[EMAIL] Resend fetch error:', err.message);
    }
  }

  // Fallback: SMTP via nodemailer (if available)
  if (SMTP_PASS) {
    try {
      // Dynamic import to avoid hard dependency
      const nodemailer = await import('nodemailer');
      const transporter = nodemailer.default.createTransport({
        host: 'smtp-mail.outlook.com',
        port: 587,
        secure: false,
        auth: { user: SMTP_USER, pass: SMTP_PASS },
        tls: { ciphers: 'SSLv3' }
      });
      await transporter.sendMail({ from: SMTP_USER, to: to || NOTIFY_EMAIL, subject, html });
      console.log('[EMAIL] SMTP sent:', subject);
      return true;
    } catch (err) {
      console.error('[EMAIL] SMTP error:', err.message);
    }
  }

  console.log('[EMAIL] No email service configured, skipping:', subject);
  return false;
}

function parseBody(req) {
  return new Promise((resolve, reject) => {
    let body = '';
    req.on('data', chunk => { body += chunk; if (body.length > 1e6) reject(new Error('Too large')); });
    req.on('end', () => {
      try { resolve(JSON.parse(body)); }
      catch { resolve({}); }
    });
    req.on('error', reject);
  });
}

function jsonResponse(res, status, data) {
  res.writeHead(status, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
  res.end(JSON.stringify(data));
}

function serveStatic(req, res) {
  let filePath = path.join(__dirname, req.url === '/' ? 'index.html' : req.url.split('?')[0]);
  // Security: prevent path traversal
  if (!filePath.startsWith(__dirname)) {
    res.writeHead(403); res.end('Forbidden'); return;
  }
  const ext = path.extname(filePath).toLowerCase();
  const mimeTypes = {
    '.html': 'text/html', '.css': 'text/css', '.js': 'application/javascript',
    '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg',
    '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.webmanifest': 'application/manifest+json'
  };
  fs.readFile(filePath, (err, data) => {
    if (err) {
      res.writeHead(404); res.end('Not found'); return;
    }
    res.writeHead(200, { 'Content-Type': mimeTypes[ext] || 'application/octet-stream' });
    res.end(data);
  });
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);

  // CORS preflight
  if (req.method === 'OPTIONS') {
    res.writeHead(204, {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization'
    });
    res.end();
    return;
  }

  // CSRF token endpoint
  if (url.pathname === '/api/csrf-token' && req.method === 'GET') {
    const token = generateCsrfToken();
    setCookie(res, 'csrf_token', token, { httpOnly: false, sameSite: 'Strict', maxAge: 3600 });
    return jsonResponse(res, 200, { csrfToken: token });
  }

  // API routes
  if (url.pathname === '/api/register' && req.method === 'POST') {
    if (!validateCsrf(req)) {
      return jsonResponse(res, 403, { error: 'CSRF token neplatný nebo chybí' });
    }
    const body = await parseBody(req);
    const { errors, data } = validateRegistration(body);

    if (errors.length > 0) {
      return jsonResponse(res, 400, { error: errors.join(', ') });
    }

    const { firstName, lastName, email, source, role, message, password } = data;

    const registrations = await readJson(REGISTRATIONS_FILE);
    // Check if email already exists
    if (registrations.some(r => r.email === email)) {
      return jsonResponse(res, 400, { error: 'Email je již registrován' });
    }
    const entry = {
      id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
      firstName, lastName, email, source, role, message,
      passwordHash: password ? hashPassword(password) : null,
      createdAt: new Date().toISOString(),
      status: 'pending'
    };
    registrations.push(entry);
    await writeJson(REGISTRATIONS_FILE, registrations);

    // Send email notification to admin
    await sendEmail(NOTIFY_EMAIL, `Nová registrace: ${firstName} ${lastName}`,
      `<h2>Nová registrace</h2>
       <p><strong>Jméno:</strong> ${firstName} ${lastName}</p>
       <p><strong>Email:</strong> ${email}</p>
       <p><strong>Zdroj:</strong> ${source}</p>
       <p><strong>Role:</strong> ${role}</p>
       <p><strong>Poznámka:</strong> ${message || 'žádná'}</p>
       <p><strong>Datum:</strong> ${entry.createdAt}</p>`, email);

    // Send confirmation email to user
    await sendEmail(email, `Potvrzení registrace – Tabule`,
      `<h2>Děkujeme za registraci!</h2>
       <p>Dobrý den, ${firstName} ${lastName},</p>
       <p>Vaše registrace byla úspěšně odeslána. Brzy se vám ozveme s přístupem k tabuli.</p>
       <p><strong>Shrnutí:</strong></p>
       <ul>
         <li>Jméno: ${firstName} ${lastName}</li>
         <li>Email: ${email}</li>
         <li>Role: ${role}</li>
         <li>Zdroj: ${source}</li>
       </ul>
       <p>Živou tabuli si můžete vyzkoušet zde: <a href="https://tabule-two.vercel.app/">https://tabule-two.vercel.app/</a></p>
       <p>S pozdravem,<br>Matyáš Kiss · Tabule</p>`);

    return jsonResponse(res, 200, { success: true, message: 'Registrace uložena', id: entry.id });
  }

  if (url.pathname === '/api/login' && req.method === 'POST') {
    if (!validateCsrf(req)) {
      return jsonResponse(res, 403, { error: 'CSRF token neplatný nebo chybí' });
    }
    const body = await parseBody(req);
    const email = sanitize(body.email || '');
    const password = typeof body.password === 'string' ? body.password : '';

    if (!email || !password) {
      return jsonResponse(res, 400, { error: 'Chybí email nebo heslo' });
    }

    const registrations = await readJson(REGISTRATIONS_FILE);
    const user = registrations.find(r => r.email === email);
    if (!user || !user.passwordHash || !verifyPassword(password, user.passwordHash)) {
      return jsonResponse(res, 401, { error: 'Nesprávný email nebo heslo' });
    }

    const token = crypto.randomBytes(32).toString('hex');
    let sessions = await readJson(SESSIONS_FILE);
    if (Array.isArray(sessions) || !sessions) sessions = {};
    sessions[token] = { email: user.email, createdAt: new Date().toISOString() };
    await writeJson(SESSIONS_FILE, sessions);
    setCookie(res, 'tabule_session', token, { httpOnly: true, secure: false, sameSite: 'Strict', maxAge: 86400 * 7 });
    return jsonResponse(res, 200, {
      success: true,
      user: { firstName: user.firstName, lastName: user.lastName, email: user.email, role: user.role }
    });
  }

  // Logout endpoint
  if (url.pathname === '/api/logout' && req.method === 'POST') {
    if (!validateCsrf(req)) {
      return jsonResponse(res, 403, { error: 'CSRF token neplatný nebo chybí' });
    }
    const cookies = parseCookies(req);
    const token = cookies.tabule_session;
    if (token) {
      let sessions = await readJson(SESSIONS_FILE);
    if (Array.isArray(sessions) || !sessions) sessions = {};
      delete sessions[token];
      await writeJson(SESSIONS_FILE, sessions);
    }
    setCookie(res, 'tabule_session', '', { httpOnly: true, secure: false, sameSite: 'Strict', maxAge: 0 });
    return jsonResponse(res, 200, { success: true });
  }

  // Current user endpoint
  if (url.pathname === '/api/me' && req.method === 'GET') {
    const cookies = parseCookies(req);
    const token = cookies.tabule_session;
    if (!token) return jsonResponse(res, 401, { error: 'Nepřihlášen' });
    let sessions = await readJson(SESSIONS_FILE);
    if (Array.isArray(sessions) || !sessions) sessions = {};
    const session = sessions[token];
    if (!session) return jsonResponse(res, 401, { error: 'Neplatná session' });
    const registrations = await readJson(REGISTRATIONS_FILE);
    const user = registrations.find(r => r.email === session.email);
    if (!user) return jsonResponse(res, 401, { error: 'Uživatel nenalezen' });
    return jsonResponse(res, 200, { user: { firstName: user.firstName, lastName: user.lastName, email: user.email, role: user.role } });
  }

  if (url.pathname === '/api/contact' && req.method === 'POST') {
    if (!validateCsrf(req)) {
      return jsonResponse(res, 403, { error: 'CSRF token neplatný nebo chybí' });
    }
    const body = await parseBody(req);
    const { errors, data } = validateContact(body);

    if (errors.length > 0) {
      return jsonResponse(res, 400, { error: errors.join(', ') });
    }

    const { name, email, message } = data;

    const contacts = await readJson(CONTACTS_FILE);
    const entry = {
      id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
      name, email, message,
      createdAt: new Date().toISOString(),
      status: 'unread'
    };
    contacts.push(entry);
    await writeJson(CONTACTS_FILE, contacts);

    // Send email notification to admin
    await sendEmail(NOTIFY_EMAIL, `Nová zpráva: ${name}`,
      `<h2>Nová zpráva z webu</h2>
       <p><strong>Od:</strong> ${name} (${email})</p>
       <p><strong>Zpráva:</strong></p>
       <p>${message.replace(/\n/g, '<br>')}</p>
       <p><strong>Datum:</strong> ${entry.createdAt}</p>`, email);

    // Send confirmation email to user
    await sendEmail(email, `Potvrzení zprávy – Tabule`,
      `<h2>Vaše zpráva byla odeslána</h2>
       <p>Dobrý den, ${name},</p>
       <p>Děkujeme za vaši zprávu. Odpovím co nejdříve.</p>
       <p><strong>Vaše zpráva:</strong></p>
       <p>${message.replace(/\n/g, '<br>')}</p>
       <p>S pozdravem,<br>Matyáš Kiss · Tabule</p>`);

    return jsonResponse(res, 200, { success: true, message: 'Zpráva odeslána' });
  }

  // Admin auth check
  function checkAdmin(req) {
    const auth = req.headers.authorization || '';
    const token = auth.replace('Bearer ', '');
    return token === ADMIN_TOKEN;
  }

  // Password hashing
  function hashPassword(password) {
    const salt = crypto.randomBytes(16).toString('hex');
    const hash = crypto.pbkdf2Sync(password, salt, 100000, 64, 'sha512').toString('hex');
    return salt + ':' + hash;
  }

  function verifyPassword(password, stored) {
    if (!stored) return false;
    const [salt, hash] = stored.split(':');
    const verifyHash = crypto.pbkdf2Sync(password, salt, 100000, 64, 'sha512').toString('hex');
    return hash === verifyHash;
  }

  // Cookie helpers
  function parseCookies(req) {
    const cookies = {};
    const header = req.headers.cookie || '';
    header.split(';').forEach(pair => {
      const [key, ...val] = pair.trim().split('=');
      if (key) cookies[key] = decodeURIComponent(val.join('='));
    });
    return cookies;
  }

  function setCookie(res, name, value, options = {}) {
    const parts = [`${name}=${encodeURIComponent(value)}`];
    if (options.httpOnly) parts.push('HttpOnly');
    if (options.secure) parts.push('Secure');
    parts.push(`SameSite=${options.sameSite || 'Strict'}`);
    parts.push(`Path=${options.path || '/'}`);
    if (options.maxAge) parts.push(`Max-Age=${options.maxAge}`);
    res.setHeader('Set-Cookie', parts.join('; '));
  }

  function generateCsrfToken() {
    return crypto.randomBytes(32).toString('hex');
  }

  function validateCsrf(req) {
    const cookies = parseCookies(req);
    const headerToken = req.headers['x-csrf-token'];
    return cookies.csrf_token && headerToken && cookies.csrf_token === headerToken;
  }

  // Server-side validace a sanitizace
  function sanitize(str) {
    if (typeof str !== 'string') return '';
    return str.trim().replace(/<[^>]*>/g, '').slice(0, 1000);
  }

  function isValidEmail(email) {
    return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
  }

  function validateRegistration(body) {
    const errors = [];
    const firstName = sanitize(body.firstName);
    const lastName = sanitize(body.lastName);
    const email = sanitize(body.email);
    const source = sanitize(body.source || 'neuvedeno');
    const role = sanitize(body.role || 'neuvedeno');
    const message = sanitize(body.message || '');
    const password = typeof body.password === 'string' ? body.password : '';

    if (!firstName || firstName.length < 2) errors.push('Jméno musí mít alespoň 2 znaky');
    if (firstName.length > 50) errors.push('Jméno je příliš dlouhé');
    if (!lastName || lastName.length < 2) errors.push('Příjmení musí mít alespoň 2 znaky');
    if (lastName.length > 50) errors.push('Příjmení je příliš dlouhé');
    if (!email) errors.push('Email je povinný');
    if (!isValidEmail(email)) errors.push('Neplatný formát emailu');
    if (source.length > 50) errors.push('Zdroj je příliš dlouhý');
    if (role.length > 50) errors.push('Role je příliš dlouhá');
    if (message.length > 500) errors.push('Poznámka je příliš dlouhá (max 500 znaků)');
    if (password && password.length < 6) errors.push('Heslo musí mít alespoň 6 znaků');
    if (password && password.length > 100) errors.push('Heslo je příliš dlouhé');

    return { errors, data: { firstName, lastName, email, source, role, message, password } };
  }

  function validateContact(body) {
    const errors = [];
    const name = sanitize(body.name);
    const email = sanitize(body.email);
    const message = sanitize(body.message);

    if (!name || name.length < 2) errors.push('Jméno musí mít alespoň 2 znaky');
    if (name.length > 100) errors.push('Jméno je příliš dlouhé');
    if (!email) errors.push('Email je povinný');
    if (!isValidEmail(email)) errors.push('Neplatný formát emailu');
    if (!message || message.length < 5) errors.push('Zpráva musí mít alespoň 5 znaků');
    if (message.length > 2000) errors.push('Zpráva je příliš dlouhá (max 2000 znaků)');

    return { errors, data: { name, email, message } };
  }

  if (url.pathname === '/api/admin/registrations' && req.method === 'GET') {
    if (!checkAdmin(req)) return jsonResponse(res, 401, { error: 'Neautorizováno' });
    const regs = await readJson(REGISTRATIONS_FILE);
    const safe = regs.map(({ passwordHash, ...rest }) => rest);
    return jsonResponse(res, 200, safe);
  }

  if (url.pathname === '/api/admin/contacts' && req.method === 'GET') {
    if (!checkAdmin(req)) return jsonResponse(res, 401, { error: 'Neautorizováno' });
    return jsonResponse(res, 200, await readJson(CONTACTS_FILE));
  }

  if (url.pathname === '/api/admin/stats' && req.method === 'GET') {
    if (!checkAdmin(req)) return jsonResponse(res, 401, { error: 'Neautorizováno' });
    const regs = await readJson(REGISTRATIONS_FILE);
    const conts = await readJson(CONTACTS_FILE);
    return jsonResponse(res, 200, {
      totalRegistrations: regs.length,
      totalContacts: conts.length,
      pendingRegistrations: regs.filter(r => r.status === 'pending').length,
      unreadContacts: conts.filter(c => c.status === 'unread').length,
      roles: regs.reduce((acc, r) => { acc[r.role] = (acc[r.role] || 0) + 1; return acc; }, {}),
      sources: regs.reduce((acc, r) => { acc[r.source] = (acc[r.source] || 0) + 1; return acc; }, {})
    });
  }

  if (url.pathname === '/api/admin/update-status' && req.method === 'POST') {
    if (!checkAdmin(req)) return jsonResponse(res, 401, { error: 'Neautorizováno' });
    const body = await parseBody(req);
    const { type, id, status } = body;
    const file = type === 'registration' ? REGISTRATIONS_FILE : CONTACTS_FILE;
    const data = await readJson(file);
    const idx = data.findIndex(e => e.id === id);
    if (idx === -1) return jsonResponse(res, 404, { error: 'Nenalezeno' });
    data[idx].status = status;
    await writeJson(file, data);
    return jsonResponse(res, 200, { success: true });
  }

  if (url.pathname === '/api/admin/delete' && req.method === 'POST') {
    if (!checkAdmin(req)) return jsonResponse(res, 401, { error: 'Neautorizováno' });
    const body = await parseBody(req);
    const { type, id } = body;
    const file = type === 'registration' ? REGISTRATIONS_FILE : CONTACTS_FILE;
    const data = (await readJson(file)).filter(e => e.id !== id);
    await writeJson(file, data);
    return jsonResponse(res, 200, { success: true });
  }

  // Static files
  serveStatic(req, res);
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`Server běží na http://0.0.0.0:${PORT}`);
  console.log(`Admin token: ${ADMIN_TOKEN}`);
  console.log(`Resend: ${RESEND_API_KEY ? 'configured' : 'NOT configured'}`);
  console.log(`SMTP fallback: ${SMTP_PASS ? 'configured' : 'not configured'}`);
  console.log(`KV Storage: ${USE_KV ? 'configured (Vercel KV / Upstash)' : 'NOT configured (using local JSON files)'}`);
  console.log(`Notify email: ${NOTIFY_EMAIL}`);
});