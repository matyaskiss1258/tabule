import http from 'node:http';
import https from 'node:https';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import nodemailer from 'nodemailer';
import crypto from 'node:crypto';
import net from 'node:net';
import tls from 'node:tls';
import { createBoardApi } from '../api-core.js';
import { STATIONS } from '../stations-data.js';
import { PRICING, calcLicense } from './pricing.js';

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
const DATA_DIR = process.env.DATA_DIR ? path.resolve(process.env.DATA_DIR) : path.join(__dirname, 'data');
const ADMIN_TOKEN = process.env.ADMIN_TOKEN || 'admin123';
const SESSION_SECRET = process.env.SESSION_SECRET || crypto.createHash('sha256').update('tabule-session:' + ADMIN_TOKEN).digest('hex');
const SESSION_MAX_AGE = 86400 * 7;
const IP_HASH_SECRET = process.env.IP_HASH_SECRET || SESSION_SECRET;
const RESEND_API_KEY = process.env.RESEND_API_KEY || '';
const EMAIL_FROM = process.env.EMAIL_FROM || 'Tabule <onboarding@resend.dev>';
const TABULE_URL = process.env.TABULE_URL || 'https://tabule-two.vercel.app/tabule/';
const SITE_URL = process.env.SITE_URL || 'https://tabule-two.vercel.app/';
const BOARD_URL = process.env.BOARD_URL || '';
const BOARD_SECRET = process.env.BOARD_SECRET || '';
// Bez sdíleného BOARD_URL/BOARD_SECRET servírujeme tabuli přímo z tohoto serveru.
const EMBED_BOARD = !BOARD_URL || !BOARD_SECRET;
const IS_PROD = process.env.NODE_ENV === 'production' || !!process.env.VERCEL;
const NOTIFY_EMAIL = process.env.NOTIFY_EMAIL || 'matyasekkiss@gmail.com';

// Ensure data directory exists (may fail on read-only filesystems like Vercel without KV)
try {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
} catch (err) {
  console.warn('[DATA] Cannot create data directory:', err.message, '- use Vercel KV for persistence');
}

const REGISTRATIONS_FILE = path.join(DATA_DIR, 'registrations.json');
const ORDERS_FILE = path.join(DATA_DIR, 'orders.json');
const CONTACTS_FILE = path.join(DATA_DIR, 'contacts.json');
const NEWSLETTER_FILE = path.join(DATA_DIR, 'newsletter.json');
const EMAILS_FILE = path.join(DATA_DIR, 'emails.json');
const IP_EVENTS_FILE = path.join(DATA_DIR, 'ip-events.json');
const IP_BLOCKS_FILE = path.join(DATA_DIR, 'ip-blocks.json');
const IP_ALLOWLIST_FILE = path.join(DATA_DIR, 'ip-allowlist.json');
const ACCOUNT_BLOCKS_FILE = path.join(DATA_DIR, 'account-blocks.json');
const ACCOUNT_IP_BLOCKS_FILE = path.join(DATA_DIR, 'account-ip-blocks.json');
const BOARD_LEASES_FILE = path.join(DATA_DIR, 'board-leases.json');
// Jednorázová licence: 3 tabule za 49 Kč, každá další 19 Kč (viz pricing.js).
const PAID_ACCOUNT_TTL_DAYS = 3650;
const PAYMENT_IBAN = (process.env.PAYMENT_IBAN || '').replace(/\s+/g, '');
const PAYMENT_ACCOUNT_NAME = process.env.PAYMENT_ACCOUNT_NAME || 'Matyáš Kiss';
const APP_VERSION = '1.4.0';
const LEASE_TTL_MS = 90000;
const ALLOWED_STATUS = {
  registration: ['pending', 'approved', 'active', 'rejected'],
  contact: ['unread', 'read']
};
const SECURITY_AUDIT_FILE = path.join(DATA_DIR, 'security-audit.json');
const IP_RETENTION_DAYS = 90;
const IP_EVENT_LIMIT = 5000;

// Podpora Vercel/Redis Cloud (REDIS_URL, nativní protokol) i Upstash/Vercel KV (REST).
const REDIS_URL = process.env.REDIS_URL || process.env.UPSTASH_REDIS_URL || '';
// Odvození REST endpointu z REDIS_URL ponecháváme pro případ, že někdo nastaví KV_REST_API_* ručně.
function deriveKvFromRedisUrl(raw) {
  if (!raw) return { url: '', token: '' };
  try {
    const u = new URL(raw);
    const host = u.hostname;
    const token = decodeURIComponent(u.password || u.username || '');
    if (!host) return { url: '', token: '' };
    return { url: `https://${host}`, token };
  } catch {
    return { url: '', token: '' };
  }
}
const _derived = deriveKvFromRedisUrl(REDIS_URL);
const KV_URL = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL || '';
const KV_TOKEN = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN || '';
// Preferujeme nativní Redis (REDIS_URL), protože Vercel Redis neposkytuje REST endpoint.
const USE_NATIVE_REDIS = !!REDIS_URL;
const USE_REST_KV = !USE_NATIVE_REDIS && !!(KV_URL && KV_TOKEN);
const USE_KV = USE_NATIVE_REDIS || USE_REST_KV;
console.log('[KV] USE_KV=', USE_KV, 'native=', USE_NATIVE_REDIS, 'rest=', USE_REST_KV, 'URL=', USE_NATIVE_REDIS ? REDIS_URL.replace(/:[^:@]+@/, ':***@') : (KV_URL || '(none)'));

// TLS-based Redis klient (RESP protokol) bez externí závislosti, aby fungoval
// na Vercelu (node_modules redis se do serverless výstupu nezahrne).
function parseRedisUrl(raw) {
  const u = new URL(raw);
  return {
    host: u.hostname,
    port: Number(u.port) || (u.protocol === 'rediss:' ? 6380 : 6379),
    username: decodeURIComponent(u.username || 'default'),
    password: decodeURIComponent(u.password || ''),
    tls: u.protocol === 'rediss:'
  };
}

function encodeResp(args) {
  let s = '*' + args.length + '\r\n';
  for (const a of args) {
    const str = String(a);
    s += '$' + Buffer.byteLength(str, 'utf8') + '\r\n' + str + '\r\n';
  }
  return s;
}

function parseResp(buf, start) {
  if (start >= buf.length) return null;
  const type = buf[start];
  if (type === '+') {
    const end = buf.indexOf('\r\n', start);
    return { value: buf.slice(start + 1, end), next: end + 2 };
  }
  if (type === '-') {
    const end = buf.indexOf('\r\n', start);
    return { error: buf.slice(start + 1, end), next: end + 2 };
  }
  if (type === ':') {
    const end = buf.indexOf('\r\n', start);
    return { value: parseInt(buf.slice(start + 1, end), 10), next: end + 2 };
  }
  if (type === '$') {
    const end = buf.indexOf('\r\n', start);
    const len = parseInt(buf.slice(start + 1, end), 10);
    if (len === -1) return { value: null, next: end + 2 };
    const s = end + 2;
    const value = buf.slice(s, s + len);
    return { value, next: s + len + 2 };
  }
  if (type === '*') {
    const end = buf.indexOf('\r\n', start);
    const count = parseInt(buf.slice(start + 1, end), 10);
    if (count === -1) return { value: null, next: end + 2 };
    let arr = [];
    let pos = end + 2;
    for (let k = 0; k < count; k++) {
      const r = parseResp(buf, pos);
      if (!r) return null;
      arr.push(r.value);
      pos = r.next;
    }
    return { value: arr, next: pos };
  }
  return null;
}

async function redisExec(args) {
  const { host, port, username, password, tls: useTls } = parseRedisUrl(REDIS_URL);
  return new Promise((resolve, reject) => {
    const mod = useTls ? tls : net;
    const opts = useTls ? { host, port, servername: host, rejectUnauthorized: false } : { host, port };
    const socket = mod.connect(opts);
    let buf = '';
    let settled = false;
    const timer = setTimeout(() => {
      if (!settled) { settled = true; try { socket.destroy(); } catch {} reject(new Error('redis timeout')); }
    }, 5000);
    const finish = (err, val) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try { socket.destroy(); } catch {}
      if (err) reject(err); else resolve(val);
    };
    socket.on(useTls ? 'secureConnect' : 'connect', () => {
      let payload = '';
      if (password) {
        payload += encodeResp(username && username !== 'default' ? ['AUTH', username, password] : ['AUTH', password]);
      }
      payload += encodeResp(args);
      payload += encodeResp(['QUIT']);
      socket.write(payload);
    });
    socket.on('data', (chunk) => { buf += chunk.toString('utf8'); });
    socket.on('end', () => finish(null, buf));
    socket.on('close', () => { if (!settled) finish(null, buf); });
    socket.on('error', (err) => finish(err));
  });
}

async function kvGet(key) {
  if (!USE_KV) return null;
  if (USE_NATIVE_REDIS) {
    try {
      const raw = await redisExec(['GET', key]);
      let pos = 0;
      if (parseRedisUrl(REDIS_URL).password) {
        const r0 = parseResp(raw, pos);
        if (r0) pos = r0.next;
      }
      const r = parseResp(raw, pos);
      if (r && r.error) throw new Error(r.error);
      if (!r || r.value === null || r.value === undefined) return null;
      return JSON.parse(r.value);
    } catch (err) {
      console.error('[KV] GET error:', err && err.message ? err.message : err);
      return null;
    }
  }
  try {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 5000);
    const res = await fetch(`${KV_URL}/get/${encodeURIComponent(key)}`, {
      headers: { Authorization: `Bearer ${KV_TOKEN}` },
      signal: ctrl.signal
    });
    clearTimeout(t);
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
  if (USE_NATIVE_REDIS) {
    try {
      const raw = await redisExec(['SET', key, JSON.stringify(value)]);
      let pos = 0;
      if (parseRedisUrl(REDIS_URL).password) {
        const r0 = parseResp(raw, pos);
        if (r0) pos = r0.next;
      }
      const r = parseResp(raw, pos);
      if (r && r.error) throw new Error(r.error);
      return r && r.value === 'OK';
    } catch (err) {
      console.error('[KV] SET error:', err && err.message ? err.message : err);
      return false;
    }
  }
  try {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 5000);
    const res = await fetch(`${KV_URL}/set/${encodeURIComponent(key)}`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${KV_TOKEN}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(value),
      signal: ctrl.signal
    });
    clearTimeout(t);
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
  let data = [];
  try { data = JSON.parse(fs.readFileSync(file, 'utf-8')); } catch { data = []; }
  if (!data) data = [];
  // Neprázdné úložiště vrátíme rovnou (pole i objekt, např. sessions)
  if (typeof data !== 'object' || Object.keys(data).length > 0) return data;
  // Prázdné registrace → naplnit výchozím adminem ze seed souboru
  if (key === 'registrations') {
    try {
      const seed = JSON.parse(fs.readFileSync(path.join(__dirname, 'seed', 'registrations.json'), 'utf-8'));
      if (Array.isArray(seed) && seed.length > 0) {
        await writeJson(file, seed);
        return seed;
      }
    } catch {}
    return [];
  }
  return data;
}

async function writeJson(file, data) {
  const key = path.basename(file, '.json');
  if (USE_KV) {
    const ok = await kvSet(key, data);
    if (ok) return true;
  }
  try {
    fs.writeFileSync(file, JSON.stringify(data, null, 2), 'utf-8');
    return true;
  } catch (err) {
    console.error('[DATA] Write failed for', file, ':', err.message);
    return false;
  }
}

// ---------- Security: IP logy, blokace, allowlist ----------
function clientIp(req) {
  const xff = req.headers['x-forwarded-for'];
  if (typeof xff === 'string' && xff.trim()) return xff.split(',')[0].trim();
  const real = req.headers['x-real-ip'];
  if (typeof real === 'string' && real.trim()) return real.trim();
  return (req.socket && req.socket.remoteAddress) || '';
}

function hashIp(ip) {
  if (!ip) return '';
  return 'v1:' + crypto.createHmac('sha256', IP_HASH_SECRET).update(String(ip)).digest('hex').slice(0, 32);
}

function normalizeIpHash(value) {
  const v = String(value || '').trim();
  if (/^v1:[a-f0-9]{32}$/.test(v)) return v;
  return v ? hashIp(v) : '';
}

async function logIpEvent(req, data) {
  try {
    const ip = clientIp(req);
    if (!ip) return;
    const cookie = req.headers.cookie || '';
    const match = /(?:^|;\s*)tabule_device=([^;]+)/.exec(cookie);
    const events = await readJson(IP_EVENTS_FILE);
    events.push({
      id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
      at: new Date().toISOString(),
      ipHash: hashIp(ip),
      country: String(req.headers['x-vercel-ip-country'] || '').slice(0, 8),
      ua: String(req.headers['user-agent'] || '').slice(0, 180),
      deviceId: match ? decodeURIComponent(match[1]) : '',
      event: data.event,
      email: String(data.email || '').slice(0, 160)
    });
    const cutoff = Date.now() - IP_RETENTION_DAYS * 86400000;
    const pruned = events.filter(e => new Date(e.at).getTime() >= cutoff).slice(-IP_EVENT_LIMIT);
    await writeJson(IP_EVENTS_FILE, pruned);
  } catch (err) {
    console.error('[SECURITY] IP event failed:', err.message);
  }
}

async function activeBlockFor(ipHash) {
  if (!ipHash) return null;
  const blocks = await readJson(IP_BLOCKS_FILE);
  const now = Date.now();
  return blocks.find(b => b.ipHash === ipHash && new Date(b.until).getTime() > now) || null;
}

async function isAllowlisted(ipHash) {
  if (!ipHash) return false;
  return (await readJson(IP_ALLOWLIST_FILE)).some(a => a.ipHash === ipHash);
}

// Blokace konkrétní IP u konkrétního účtu (jiné zařízení účtu zůstává přístupné).
async function activeAccountIpBlock(email, ipHash) {
  if (!email || !ipHash) return null;
  const e = String(email).trim().toLowerCase();
  const now = Date.now();
  return (await readJson(ACCOUNT_IP_BLOCKS_FILE)).find(b =>
    String(b.email || '').trim().toLowerCase() === e && b.ipHash === ipHash && new Date(b.until).getTime() > now) || null;
}

async function activeAccountBlock(email) {
  if (!email) return null;
  const e = String(email).trim().toLowerCase();
  const blocks = await readJson(ACCOUNT_BLOCKS_FILE);
  const now = Date.now();
  const b = blocks.find(x => String(x.email || '').trim().toLowerCase() === e && new Date(x.until).getTime() > now);
  if (!b) return null;
  return b;
}

function sameOrigin(req) {
  const origin = req.headers.origin;
  const host = req.headers.host;
  if (origin) {
    try { return new URL(origin).host === host; } catch { return false; }
  }
  const sf = req.headers['sec-fetch-site'];
  if (sf) return sf === 'same-origin';
  return true;
}

function sessionFromReq(req) {
  const cookies = {};
  const header = req.headers.cookie || '';
  header.split(';').forEach(pair => {
    const [key, ...val] = pair.trim().split('=');
    if (key) cookies[key] = decodeURIComponent(val.join('='));
  });
  return verifySession(cookies.tabule_session);
}

async function pruneLeases() {
  const leases = await readJson(BOARD_LEASES_FILE);
  const now = Date.now();
  const active = leases.filter(l => l && l.lastSeen && (now - new Date(l.lastSeen).getTime()) <= LEASE_TTL_MS);
  if (active.length !== leases.length) await writeJson(BOARD_LEASES_FILE, active);
  return active;
}

async function userLeases(email) {
  const all = await pruneLeases();
  return all.filter(l => l.userId === email);
}

// Kolik tabulí účet smí mít otevřených. Neschválený účet má 0.
function boardLimitFor(reg) {
  if (!reg || (reg.status !== 'approved' && reg.status !== 'active')) return 0;
  const boards = Math.floor(Number(reg.boardLimit) || PRICING.baseBoards);
  return Math.max(PRICING.baseBoards, Math.min(PRICING.maxSchoolBoards, boards));
}

// Jednorázová cena licence pro daný účet (za aktuální počet tabulí).
function licensePriceFor(reg) {
  if (!reg) return 0;
  const boards = Math.floor(Number(reg.boardLimit) || PRICING.baseBoards);
  return calcLicense(boards).total;
}

function licensePaidFor(reg) {
  if (!reg) return false;
  if (reg.licensePaidAt) return true;
  // Staré měsíční účty považujeme za zaplacené do vypršení paidUntil.
  return !!(reg.paidUntil && new Date(reg.paidUntil).getTime() > Date.now());
}

function licenseSummary(reg) {
  const boards = boardLimitFor(reg) || Math.max(PRICING.baseBoards, Math.floor(Number(reg.boardLimit) || PRICING.baseBoards));
  const price = calcLicense(boards);
  return {
    boards,
    list: price.list,
    total: price.total,
    discount: price.discount,
    rate: price.rate,
    perBoard: price.perBoard,
    paid: licensePaidFor(reg),
    paidAt: reg.licensePaidAt || null,
    paidPrice: Math.max(0, Number(reg.licensePrice) || 0)
  };
}

function publicUser(reg) {
  return {
    firstName: reg.firstName,
    lastName: reg.lastName,
    email: reg.email,
    role: reg.role,
    plan: reg.plan || 'individual',
    boardLimit: boardLimitFor(reg)
  };
}

async function logSecurityAudit(action, ipHash, detail) {
  try {
    const list = await readJson(SECURITY_AUDIT_FILE);
    list.push({
      id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
      at: new Date().toISOString(),
      action,
      ipHash,
      detail: String(detail || '').slice(0, 300)
    });
    await writeJson(SECURITY_AUDIT_FILE, list.slice(-1000));
  } catch (err) {
    console.error('[SECURITY] audit failed:', err.message);
  }
}

function blockResponse(res, block, kind) {
  const untilDate = new Date(block.until);
  const untilText = untilDate.toLocaleString('cs-CZ', { day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit' });
  const prefix = block.message ? block.message + ' · ' : '';
  const subject = kind === 'account' ? 'Přístup k tomuto účtu je dočasně pozastaven' : 'Přístup z této IP je dočasně pozastaven';
  const seconds = Math.max(1, Math.ceil((untilDate.getTime() - Date.now()) / 1000));
  res.setHeader('Retry-After', String(seconds));
  res.setHeader('Cache-Control', 'no-store');
  return jsonResponse(res, 429, {
    error: prefix + subject + ' do ' + untilText + '.',
    blocked: true,
    message: block.message || '',
    until: block.until
  });
}

// ---------- Sessions (stateless, podepsaná cookie) ----------
// Session se neukládá do souboru ani do KV; podepisuje se HMACem.
// Přihlášení proto funguje i na Vercelu bez zapisovatelného úložiště.
function signSession(email) {
  const payload = Buffer.from(JSON.stringify({ email, exp: Date.now() + SESSION_MAX_AGE * 1000 }), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(payload).digest('base64url');
  return payload + '.' + sig;
}

function verifySession(token) {
  if (typeof token !== 'string' || !token) return null;
  const dot = token.lastIndexOf('.');
  if (dot <= 0) return null;
  const payload = token.slice(0, dot);
  const sig = token.slice(dot + 1);
  const expected = crypto.createHmac('sha256', SESSION_SECRET).update(payload).digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    if (!data || typeof data.email !== 'string' || typeof data.exp !== 'number') return null;
    if (data.exp < Date.now()) return null;
    return data;
  } catch {
    return null;
  }
}

// Email sending via Resend (server-side)
async function sendEmail(to, subject, html, replyTo, attachments) {
  const safeAttachments = Array.isArray(attachments) ? attachments : [];
  // SMTP (např. Gmail/Outlook) – zdarma, bez vlastní domény
  if (process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS) {
    try {
      const transporter = nodemailer.createTransport({
        host: process.env.SMTP_HOST,
        port: Number(process.env.SMTP_PORT || 587),
        secure: process.env.SMTP_SECURE === 'true',
        auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS }
      });
      const from = process.env.SMTP_FROM || process.env.SMTP_USER;
      const info = await transporter.sendMail({
        from,
        to: to || NOTIFY_EMAIL,
        subject,
        html,
        replyTo: replyTo || NOTIFY_EMAIL,
        attachments: safeAttachments.map(a => ({ filename: a.filename, content: Buffer.from(a.content, 'base64') }))
      });
      console.log('[EMAIL] SMTP sent:', subject, '->', to, info.messageId);
      return { ok: true, code: null };
    } catch (err) {
      console.error('[EMAIL] SMTP error:', err.message);
      let code = 'send_failed';
      if (/auth|login|credentials/i.test(err.message)) code = 'smtp_auth_failed';
      else if (/recipient|address/i.test(err.message)) code = 'recipient_rejected';
      return { ok: false, code };
    }
  }
  // Try Resend first (server-side, free tier 3000 emails/month)
  if (RESEND_API_KEY) {
    try {
      const res = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${RESEND_API_KEY}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify(Object.assign({
          from: EMAIL_FROM,
          to: [to || NOTIFY_EMAIL],
          subject: subject,
          html: html,
          reply_to: replyTo || NOTIFY_EMAIL
        }, safeAttachments.length ? { attachments: safeAttachments.map(a => ({ filename: a.filename, content: a.content })) } : {}))
      });
      const data = await res.json();
      if (res.ok && data.id) {
        console.log('[EMAIL] Resend sent:', subject, '->', to);
        return { ok: true, code: null };
      }
      const msg = data.message || JSON.stringify(data);
      console.error('[EMAIL] Resend error:', msg);
      let code = 'send_failed';
      if (/own email address/i.test(msg)) code = 'recipient_not_allowed';
      else if (/not verified|domain/i.test(msg)) code = 'domain_not_verified';
      else if (/quota/i.test(msg)) code = 'quota_exceeded';
      else if (/rate limit/i.test(msg)) code = 'rate_limit';
      else if (/attachment/i.test(msg)) code = 'attachment_rejected';
      return { ok: false, code };
    } catch (err) {
      console.error('[EMAIL] Resend fetch error:', err.message);
      return { ok: false, code: 'network_error' };
    }
  }

  console.log('[EMAIL] No email service configured, skipping:', subject);
  return { ok: false, code: 'not_configured' };
}

async function fetchReceivedEmail(emailId) {
  if (!RESEND_API_KEY || !emailId) return null;
  try {
    const res = await fetch(`https://api.resend.com/emails/receiving/${encodeURIComponent(emailId)}`, {
      headers: { 'Authorization': `Bearer ${RESEND_API_KEY}` }
    });
    if (!res.ok) return null;
    return await res.json();
  } catch (err) {
    console.error('[EMAIL] fetchReceivedEmail error:', err.message);
    return null;
  }
}

function verifyResendWebhook(rawBody, headers) {
  const secret = process.env.RESEND_WEBHOOK_SECRET || '';
  if (!secret) return !IS_PROD;
  const id = headers['svix-id'];
  const timestamp = headers['svix-timestamp'];
  const signature = headers['svix-signature'];
  if (!id || !timestamp || !signature) return false;
  const key = secret.startsWith('whsec_') ? secret.slice(6) : secret;
  let secretBytes;
  try { secretBytes = Buffer.from(key, 'base64'); } catch { return false; }
  const signedContent = `${id}.${timestamp}.${rawBody}`;
  const expected = crypto.createHmac('sha256', secretBytes).update(signedContent).digest('base64');
  return String(signature).split(' ').some(part => {
    const [version, sig] = part.split(',');
    return version === 'v1' && sig === expected;
  });
}

async function saveReceivedEmail(full) {
  if (!full || !full.id) return false;
  const emails = await readJson(EMAILS_FILE);
  if (emails.some(e => e.resendId === full.id)) return false;
  emails.unshift({
    id: 'in_' + full.id,
    resendId: full.id,
    folder: 'inbox',
    from: full.from,
    to: full.to || [],
    subject: full.subject || '(bez předmětu)',
    text: full.text || '',
    html: full.html || '',
    attachments: Array.isArray(full.attachments) ? full.attachments.map(a => ({ id: a.id, filename: a.filename, size: a.size, contentType: a.content_type, downloadUrl: a.download_url })) : [],
    createdAt: full.created_at || new Date().toISOString(),
    read: false
  });
  await writeJson(EMAILS_FILE, emails);
  return true;
}

async function saveSentEmail({ to, subject, text, html, attachments }) {
  const emails = await readJson(EMAILS_FILE);
  emails.unshift({
    id: 'sent_' + Date.now().toString(36),
    folder: 'sent',
    from: EMAIL_FROM,
    to: [to],
    subject,
    text,
    html,
    attachments: (attachments || []).map(a => ({ filename: a.filename })),
    createdAt: new Date().toISOString(),
    read: true
  });
  await writeJson(EMAILS_FILE, emails);
}

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}
function nl2br(value) {
  return escapeHtml(value).replace(/\n/g, '<br>');
}

function newsletterEmailHtml({ title, body, unsubscribeUrl }) {
  return `<!DOCTYPE html>
<html lang="cs">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${title}</title>
</head>
<body style="margin:0;padding:0;background:#070b16;color:#eef2f8;font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#070b16;padding:32px 16px;">
    <tr>
      <td align="center">
        <table role="presentation" width="600" cellpadding="0" cellspacing="0" style="max-width:600px;width:100%;background:rgba(14,23,40,0.85);border:1px solid rgba(255,255,255,0.1);border-radius:18px;overflow:hidden;">
          <tr>
            <td style="padding:28px 32px;background:linear-gradient(135deg,#0b3f6b 0%,#1478c8 100%);">
              <div style="font-size:13px;letter-spacing:2px;text-transform:uppercase;color:#ffc42e;font-weight:700;margin-bottom:6px;">Tabule</div>
              <h1 style="margin:0;font-size:22px;line-height:1.2;color:#ffffff;">${title}</h1>
            </td>
          </tr>
          <tr>
            <td style="padding:28px 32px;font-size:16px;line-height:1.6;color:#eef2f8;">
              ${body}
            </td>
          </tr>
          <tr>
            <td style="padding:20px 32px;border-top:1px solid rgba(255,255,255,0.1);font-size:12px;color:#a7b2c7;">
              <p style="margin:0 0 8px;">Tento e-mail jste dostali, protože jste přihlášeni k odběru novinek Tabule.</p>
              <p style="margin:0;"><a href="${unsubscribeUrl}" style="color:#ffc42e;text-decoration:underline;">Odhlásit se z odběru</a></p>
            </td>
          </tr>
        </table>
        <p style="margin:16px 0 0;font-size:11px;color:#7c879e;">© Tabule · Matyáš Kiss</p>
      </td>
    </tr>
  </table>
</body>
</html>`;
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

// Proxy for /tabule and board API -> BOARD_URL (samostatně nasazená tabule).
function proxyToBoard(req, res, targetPath) {
  if (!BOARD_URL) {
    res.writeHead(503, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('BOARD_URL není nastavena.');
    return;
  }
  let target;
  try { target = new URL(targetPath, BOARD_URL); }
  catch { res.writeHead(400); res.end('Neplatná cesta'); return; }
  const mod = target.protocol === 'https:' ? https : http;
  const headers = { ...req.headers };
  delete headers.host;
  delete headers.connection;
  if (BOARD_SECRET) headers['x-board-secret'] = BOARD_SECRET;
  const proxyReq = mod.request(target, { method: req.method, headers }, (proxyRes) => {
    const statusCode = proxyRes.statusCode || 502;
    const contentType = String(proxyRes.headers['content-type'] || '');
    const isBoardDocument = target.pathname === '/' || target.pathname === '/index.html' || target.pathname.endsWith('/');
    if (isBoardDocument && contentType.includes('text/html')) {
      let body = '';
      proxyRes.setEncoding('utf8');
      proxyRes.on('data', chunk => { body += chunk; });
      proxyRes.on('end', () => {
        const injected = injectBoardFix(body);
        const headers = { ...proxyRes.headers };
        headers['content-length'] = Buffer.byteLength(injected);
        res.writeHead(statusCode, headers);
        res.end(injected);
      });
      return;
    }
    res.writeHead(statusCode, proxyRes.headers);
    proxyRes.pipe(res);
  });
  proxyReq.on('error', (err) => {
    if (!res.headersSent) {
      res.writeHead(502, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Proxy chyba: ' + err.message);
    }
  });
  req.pipe(proxyReq);
}

// ---------- Vlastní tabule (když není BOARD_URL/BOARD_SECRET) ----------
const BOARD_PUBLIC_DIR = path.join(__dirname, '..', 'public');

async function fetchBoardText(url) {
  const res = await fetch(url, {
    headers: {
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36',
      'Accept': 'text/html,application/xhtml+xml',
      'Accept-Language': 'cs-CZ,cs;q=0.9'
    }
  });
  if (!res.ok) throw new Error('HTTP ' + res.status);
  return res.text();
}

const boardApi = createBoardApi({ stations: STATIONS, fetchText: fetchBoardText });

const BOARD_TYPES = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon',
  '.webmanifest': 'application/manifest+json'
};

function injectBoardFix(html) {
  if (typeof html !== 'string' || !html.includes('</head>')) return html;
  // Pouze CSS: oprava neviditelného textu v okně limitu a skrytí badge v rohu.
  const style = '<style id="tabule-board-fix">#leaseModal,#leaseModal h2,#leaseModal p,#leaseModal span{color:#111}#leaseModal button{color:#fff}#leaseBadge{display:none!important}</style>';
  return html.replace('</head>', style + '</head>');
}

function serveBoardFile(req, res, subPath) {
  let relativePath;
  try {
    relativePath = decodeURIComponent(subPath).replace(/^\/+/, '');
  } catch {
    res.writeHead(400); res.end('Bad request'); return;
  }
  if (!relativePath) relativePath = 'index.html';
  if (relativePath.includes('..') || relativePath.includes('\\') || relativePath.includes('\0')) {
    res.writeHead(403); res.end('Forbidden'); return;
  }
  const filePath = path.join(BOARD_PUBLIC_DIR, relativePath);
  if (!filePath.startsWith(BOARD_PUBLIC_DIR + path.sep)) {
    res.writeHead(403); res.end('Forbidden'); return;
  }
  fs.readFile(filePath, (err, data) => {
    if (err) { res.writeHead(404); res.end('Not found'); return; }
    const ext = path.extname(filePath).toLowerCase();
    if (ext === '.html' && (relativePath === '' || relativePath === 'index.html')) {
      const body = injectBoardFix(data.toString('utf8'));
      res.writeHead(200, { 'Content-Type': BOARD_TYPES[ext] || 'application/octet-stream' });
      res.end(body);
      return;
    }
    res.writeHead(200, { 'Content-Type': BOARD_TYPES[ext] || 'application/octet-stream' });
    res.end(data);
  });
}

// Veřejné soubory prezentace. Všechno ostatní (server.mjs, seed, data, .env, tests)
// se nikdy nevydává – jinak by šel stáhnout zdroják i hash hesla admina.
const PUBLIC_FILES = new Set(['index.html', 'admin.html', 'ucet.html', 'script.js', 'pricing.js', 'pricing-ui.js', 'favicon.ico', 'manifest.webmanifest', 'sitemap.xml', 'robots.txt', 'changelog.html', 'stats.html']);
const PUBLIC_DIRS = ['css/', 'assets/', 'img/', 'images/', 'fonts/', 'avatars/'];

function serveStatic(req, res) {
  let urlPath = req.url.split('?')[0];
  if (urlPath === '/' || urlPath.endsWith('/')) {
    urlPath = urlPath + 'index.html';
  }
  // Hezká adresa účtu bez .html
  if (urlPath === '/ucet') urlPath = '/ucet.html';
  let relativePath;
  try {
    relativePath = decodeURIComponent(urlPath).replace(/^\/+/, '');
  } catch {
    res.writeHead(400); res.end('Bad request'); return;
  }
  if (relativePath.includes('..') || relativePath.includes('\\') || relativePath.includes('\0')) {
    res.writeHead(403); res.end('Forbidden'); return;
  }
  const isPublic = PUBLIC_FILES.has(relativePath) || PUBLIC_DIRS.some(dir => relativePath.startsWith(dir));
  if (!isPublic) {
    res.writeHead(404); res.end('Not found'); return;
  }
  const filePath = path.join(__dirname, relativePath);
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
    const registerIpHash = hashIp(clientIp(req));
    const registerAllowed = await isAllowlisted(registerIpHash);
    const registerBlock = registerAllowed ? null : await activeBlockFor(registerIpHash);
    if (registerBlock) return blockResponse(res, registerBlock);
    if (!validateCsrf(req)) {
      return jsonResponse(res, 403, { error: 'CSRF token neplatný nebo chybí' });
    }
    const body = await parseBody(req);
    const { errors, data } = validateRegistration(body);

    if (errors.length > 0) {
      return jsonResponse(res, 400, { error: errors.join(', ') });
    }

    const { firstName, lastName, email, source, role, message, password, plan } = data;

    const regAccountBlock = registerAllowed ? null : await activeAccountBlock(email);
    if (regAccountBlock) return blockResponse(res, regAccountBlock, 'account');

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
      status: 'pending',
      plan,
      boardLimit: null,
      licensePaidAt: null,
      licensePrice: null,
      payments: []
    };
    registrations.push(entry);
    const saved = await writeJson(REGISTRATIONS_FILE, registrations);
    if (!saved) {
      return jsonResponse(res, 500, { error: 'Úložiště není dostupné. Na Vercelu nastavte Vercel KV (KV_REST_API_URL, KV_REST_API_TOKEN) v Environment Variables.' });
    }
    await logIpEvent(req, { event: 'register', email });

    // Send email notification to admin
    const regAdminEmailRes = await sendEmail(NOTIFY_EMAIL, `Nová registrace: ${firstName} ${lastName}`,
      `<h2>Nová registrace</h2>
       <p><strong>Jméno:</strong> ${escapeHtml(firstName)} ${escapeHtml(lastName)}</p>
       <p><strong>Email:</strong> ${escapeHtml(email)}</p>
       <p><strong>Zdroj:</strong> ${escapeHtml(source)}</p>
       <p><strong>Role:</strong> ${escapeHtml(role)}</p>
       <p><strong>Plán:</strong> ${plan === 'school' ? 'škola – více tabulí' : 'jednotlivec – 3 tabule'}</p>
       <p><strong>Poznámka:</strong> ${escapeHtml(message || 'žádná')}</p>
       <p><strong>Datum:</strong> ${entry.createdAt}</p>`, email);

    // Send confirmation email to user
    const regUserEmailRes = await sendEmail(email, `Potvrzení registrace – Tabule`,
      `<h2>Děkujeme za registraci!</h2>
       <p>Dobrý den, ${escapeHtml(firstName)} ${escapeHtml(lastName)},</p>
       <p>Registrace je hotová a jsi přihlášený. Účet teď zkontrolujeme a odemkneme ti tabule – obvykle do 24 hodin.</p>
       <p><strong>Shrnutí:</strong></p>
       <ul>
         <li>Jméno: ${escapeHtml(firstName)} ${escapeHtml(lastName)}</li>
         <li>Email: ${escapeHtml(email)}</li>
         <li>Role: ${escapeHtml(role)}</li>
         <li>Plán: ${plan === 'school' ? 'škola – více tabulí' : 'jednotlivec – 3 tabule'}</li>
         <li>Zdroj: ${source}</li>
       </ul>
       <p>Živou tabuli si můžete vyzkoušet zde: <a href="${TABULE_URL}">${TABULE_URL}</a></p>
       <p>S pozdravem,<br>Matyáš Kiss · Tabule</p>`);

    // Po registraci rovnou přihlásíme – uživatel nemusí znovu opisovat heslo.
    if (!parseCookies(req).tabule_device) {
      setCookie(res, 'tabule_device', crypto.randomBytes(16).toString('base64url'), {
        httpOnly: true, secure: IS_PROD, sameSite: 'Lax', maxAge: 86400 * 365
      });
    }
    setCookie(res, 'tabule_session', signSession(entry.email), {
      httpOnly: true, secure: IS_PROD, sameSite: 'Strict', maxAge: SESSION_MAX_AGE
    });
    return jsonResponse(res, 200, { success: true, message: 'Registrace uložena', id: entry.id, user: publicUser(entry), autoLogin: true, emailSent: !!(regAdminEmailRes.ok && regUserEmailRes.ok), emailErrorCode: regAdminEmailRes.ok && regUserEmailRes.ok ? null : (regAdminEmailRes.code || regUserEmailRes.code) });
  }

  // Newsletter – přihlášení k odběru novinek
  if (url.pathname === '/api/newsletter/subscribe' && req.method === 'POST') {
    if (!validateCsrf(req)) {
      return jsonResponse(res, 403, { error: 'CSRF token neplatný nebo chybí' });
    }
    const body = await parseBody(req);
    const email = String(body.email || '').trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return jsonResponse(res, 400, { error: 'Neplatný e-mail' });
    }
    const list = await readJson(NEWSLETTER_FILE);
    let sub = list.find(s => s.email === email);
    if (!sub) {
      sub = { email, token: crypto.randomBytes(24).toString('base64url'), createdAt: new Date().toISOString(), status: 'active' };
      list.push(sub);
    } else {
      sub.status = 'active';
      if (!sub.token) sub.token = crypto.randomBytes(24).toString('base64url');
    }
    const saved = await writeJson(NEWSLETTER_FILE, list);
    if (!saved) {
      return jsonResponse(res, 500, { error: 'Úložiště není dostupné.' });
    }
    const unsubUrl = `${SITE_URL}api/newsletter/unsubscribe?token=${encodeURIComponent(sub.token)}`;
    const html = newsletterEmailHtml({
      title: 'Vítejte v odběru novinek Tabule',
      body: `<p>Dobrý den,</p>
             <p>děkujeme za přihlášení k odběru novinek o projektu <strong>Tabule</strong>. Budeme vás informovat o novinkách, vylepšeních a důležitých změnách.</p>
             <p style="margin-top:18px;"><a href="${SITE_URL}" style="display:inline-block;padding:10px 18px;background:#ffc42e;color:#04121f;border-radius:12px;font-weight:700;text-decoration:none;">Otevřít Tabuli</a></p>`,
      unsubscribeUrl: unsubUrl
    });
    const emailRes = await sendEmail(email, 'Vítejte v odběru novinek – Tabule', html);
    return jsonResponse(res, 200, { success: true, message: 'Přihlášeno k odběru novinek', emailSent: !!emailRes.ok, emailErrorCode: emailRes.ok ? null : emailRes.code });
  }

  // Newsletter – odhlášení
  if (url.pathname === '/api/newsletter/unsubscribe' && req.method === 'GET') {
    const token = url.searchParams.get('token') || '';
    const list = await readJson(NEWSLETTER_FILE);
    const sub = list.find(s => s.token === token);
    if (!sub) {
      res.writeHead(404, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end('<!DOCTYPE html><html lang="cs"><head><meta charset="utf-8"><title>Tabule</title></head><body style="background:#070b16;color:#eef2f8;font-family:system-ui,sans-serif;padding:40px;text-align:center;"><h1>Neplatný odkaz</h1><p>Odkaz pro odhlášení není platný nebo vypršel.</p></body></html>');
      return;
    }
    sub.status = 'unsubscribed';
    sub.unsubscribedAt = new Date().toISOString();
    await writeJson(NEWSLETTER_FILE, list);
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(`<!DOCTYPE html><html lang="cs"><head><meta charset="utf-8"><title>Tabule</title></head><body style="background:#070b16;color:#eef2f8;font-family:system-ui,sans-serif;padding:40px;text-align:center;"><h1>Odhlášeno</h1><p>Byli jste odhlášeni z odběru novinek Tabule.</p><p style="margin-top:20px;"><a href="${SITE_URL}" style="color:#ffc42e;">Zpět na Tabuli</a></p></body></html>`);
    return;
  }

  // Resend inbound webhook – příjem e-mailů
  if (url.pathname === '/api/webhooks/resend' && req.method === 'POST') {
    let raw = '';
    req.setEncoding('utf8');
    for await (const chunk of req) raw += chunk;
    if (!verifyResendWebhook(raw, req.headers)) {
      res.writeHead(401); res.end('Unauthorized'); return;
    }
    let event = null;
    try { event = JSON.parse(raw); } catch { res.writeHead(400); res.end('Bad request'); return; }
    if (event && event.type === 'email.received' && event.data && event.data.email_id) {
      const full = await fetchReceivedEmail(event.data.email_id);
      if (full) await saveReceivedEmail(full);
    }
    res.writeHead(200, { 'Content-Type': 'text/plain' });
    res.end('OK');
    return;
  }

  if (url.pathname === '/api/access-status' && req.method === 'GET') {
    const ipHash = hashIp(clientIp(req));
    const allowed = await isAllowlisted(ipHash);
    const block = allowed ? null : await activeBlockFor(ipHash);
    res.setHeader('Cache-Control', 'no-store');
    return jsonResponse(res, 200, {
      blocked: !!block,
      message: block ? (block.message || '') : '',
      until: block ? block.until : null
    });
  }

  if (url.pathname === '/api/login' && req.method === 'POST') {
    const loginIpHash = hashIp(clientIp(req));
    const loginAllowed = await isAllowlisted(loginIpHash);
    const loginBlock = loginAllowed ? null : await activeBlockFor(loginIpHash);
    if (loginBlock) return blockResponse(res, loginBlock);
    if (!validateCsrf(req)) {
      return jsonResponse(res, 403, { error: 'CSRF token neplatný nebo chybí' });
    }
    const body = await parseBody(req);
    const email = sanitize(body.email || '');
    const password = typeof body.password === 'string' ? body.password : '';

    if (!email || !password) {
      return jsonResponse(res, 400, { error: 'Chybí email nebo heslo' });
    }

    const accountBlock = loginAllowed ? null : await activeAccountBlock(email);
    if (accountBlock) {
      await logIpEvent(req, { event: 'login_blocked_account', email });
      return blockResponse(res, accountBlock, 'account');
    }

    await logIpEvent(req, { event: 'login_attempt', email });

    const registrations = await readJson(REGISTRATIONS_FILE);
    const user = registrations.find(r => r.email === email);
    const loginIpBlock = await activeAccountIpBlock(email, hashIp(clientIp(req)));
    if (loginIpBlock) {
      await logIpEvent(req, { event: 'login_blocked_ip', email });
      return blockResponse(res, loginIpBlock);
    }
    if (!user || !user.passwordHash || !verifyPassword(password, user.passwordHash)) {
      await logIpEvent(req, { event: 'login_fail', email });
      return jsonResponse(res, 401, { error: 'Nesprávný email nebo heslo' });
    }

    await logIpEvent(req, { event: 'login_ok', email: user.email });
    if (!parseCookies(req).tabule_device) {
      setCookie(res, 'tabule_device', crypto.randomBytes(16).toString('base64url'), {
        httpOnly: true, secure: IS_PROD, sameSite: 'Lax', maxAge: 86400 * 365
      });
    }
    const token = signSession(user.email);
    setCookie(res, 'tabule_session', token, { httpOnly: true, secure: IS_PROD, sameSite: 'Strict', maxAge: SESSION_MAX_AGE });
    return jsonResponse(res, 200, {
      success: true,
      user: publicUser(user)
    });
  }

  // Logout endpoint
  if (url.pathname === '/api/logout' && req.method === 'POST') {
    if (!validateCsrf(req)) {
      return jsonResponse(res, 403, { error: 'CSRF token neplatný nebo chybí' });
    }
    setCookie(res, 'tabule_session', '', { httpOnly: true, secure: IS_PROD, sameSite: 'Strict', maxAge: 0 });
    return jsonResponse(res, 200, { success: true });
  }

  // Current user endpoint
  if (url.pathname === '/api/me' && req.method === 'GET') {
    const cookies = parseCookies(req);
    const session = verifySession(cookies.tabule_session);
    if (!session) return jsonResponse(res, 401, { error: 'Nepřihlášen' });
    const registrations = await readJson(REGISTRATIONS_FILE);
    const user = registrations.find(r => r.email === session.email);
    if (!user) return jsonResponse(res, 401, { error: 'Uživatel nenalezen' });
    return jsonResponse(res, 200, { user: publicUser(user), openBoardOnVisit: !!user.openBoardOnVisit, status: user.status, boardLimit: boardLimitFor(user) });
  }

  // ---------- Veřejné statistiky (bez autentizace) ----------
  if (url.pathname === '/api/stats' && req.method === 'GET') {
    const regs = await readJson(REGISTRATIONS_FILE);
    const leases = await pruneLeases();
    res.setHeader('Cache-Control', 'public, max-age=300');
    return jsonResponse(res, 200, {
      users: regs.length,
      approved: regs.filter(r => r.status === 'approved' || r.status === 'active').length,
      pending: regs.filter(r => r.status === 'pending').length,
      openBoards: leases.length,
      stations: 2689
    });
  }

  // ---------- Účet uživatele: přehled, nastavení, uvolnění tabule ----------
  if (url.pathname === '/api/account' && req.method === 'GET') {
    const session = sessionFromReq(req);
    if (!session) return jsonResponse(res, 401, { error: 'Nepřihlášen' });
    const reg = (await readJson(REGISTRATIONS_FILE)).find(r => r.email === session.email);
    if (!reg) return jsonResponse(res, 401, { error: 'Uživatel nenalezen' });
    const leases = await userLeases(reg.email);
    const events = await readJson(IP_EVENTS_FILE);
    const key = String(reg.email || '').trim().toLowerCase();
    const byIp = new Map();
    for (const e of events) {
      if (!e.ipHash || String(e.email || '').trim().toLowerCase() !== key) continue;
      let ip = byIp.get(e.ipHash);
      if (!ip) { ip = { ipHash: e.ipHash, events: 0, lastAt: e.at }; byIp.set(e.ipHash, ip); }
      ip.events++;
      if (new Date(e.at).getTime() > new Date(ip.lastAt).getTime()) ip.lastAt = e.at;
    }
    const ips = [...byIp.values()]
      .sort((a, b) => new Date(b.lastAt) - new Date(a.lastAt))
      .slice(0, 10);
    res.setHeader('Cache-Control', 'no-store');
    return jsonResponse(res, 200, {
      user: publicUser(reg),
      status: reg.status,
      createdAt: reg.createdAt,
      plan: reg.plan || 'individual',
      boardLimit: boardLimitFor(reg),
      license: licenseSummary(reg),
      payments: (Array.isArray(reg.payments) ? reg.payments : []).slice(-24).reverse(),
      leases: leases.map(l => ({ id: l.id, ua: l.ua || '', createdAt: l.createdAt, lastSeen: l.lastSeen })),
      avatarUrl: reg.avatarUrl || null,
      bio: reg.bio || '',
      favoriteStations: Array.isArray(reg.favoriteStations) ? reg.favoriteStations : [],
      boardSettings: (reg.boardSettings && typeof reg.boardSettings === 'object') ? reg.boardSettings : {},
      openBoardOnVisit: !!reg.openBoardOnVisit,
      ips
    });
  }

  if (url.pathname === '/api/account/profile' && req.method === 'POST') {
    if (!validateCsrf(req)) return jsonResponse(res, 403, { error: 'CSRF token neplatný nebo chybí' });
    const session = sessionFromReq(req);
    if (!session) return jsonResponse(res, 401, { error: 'Nepřihlášen' });
    const body = await parseBody(req);
    const firstName = sanitize(body.firstName || '');
    const lastName = sanitize(body.lastName || '');
    const errors = [];
    if (firstName.length < 2 || firstName.length > 50) errors.push('Jméno musí mít 2–50 znaků');
    if (lastName.length < 2 || lastName.length > 50) errors.push('Příjmení musí mít 2–50 znaků');
    if (errors.length) return jsonResponse(res, 400, { error: errors.join(', ') });
    const regs = await readJson(REGISTRATIONS_FILE);
    const reg = regs.find(r => r.email === session.email);
    if (!reg) return jsonResponse(res, 401, { error: 'Uživatel nenalezen' });
    reg.firstName = firstName;
    reg.lastName = lastName;
    const saved = await writeJson(REGISTRATIONS_FILE, regs);
    if (!saved) return jsonResponse(res, 500, { error: 'Úložiště není dostupné.' });
    await logSecurityAudit('account-profile', hashIp(clientIp(req)), session.email);
    return jsonResponse(res, 200, { success: true, user: publicUser(reg) });
  }

  // Avatar: výběr z knihovny nebo nahrání vlastního (base64, max ~200 KB)
  if (url.pathname === '/api/account/avatar' && req.method === 'POST') {
    if (!validateCsrf(req)) return jsonResponse(res, 403, { error: 'CSRF token neplatný nebo chybí' });
    const session = sessionFromReq(req);
    if (!session) return jsonResponse(res, 401, { error: 'Nepřihlášen' });
    const body = await parseBody(req);
    const regs = await readJson(REGISTRATIONS_FILE);
    const reg = regs.find(r => r.email === session.email);
    if (!reg) return jsonResponse(res, 401, { error: 'Uživatel nenalezen' });
    const avatarUrl = typeof body.avatarUrl === 'string' ? body.avatarUrl.trim() : '';
    const avatarData = typeof body.avatar === 'string' ? body.avatar.trim() : '';
    if (avatarUrl) {
      if (!/^avatars\/avatar[1-6]\.jpg$/.test(avatarUrl) && !/^https?:\/\//.test(avatarUrl)) {
        return jsonResponse(res, 400, { error: 'Neplatná URL avataru.' });
      }
      reg.avatarUrl = avatarUrl;
    } else if (avatarData) {
      if (!/^data:image\/(png|jpe?g|webp|gif);base64,/.test(avatarData)) {
        return jsonResponse(res, 400, { error: 'Avatar musí být obrázek (PNG/JPEG/WebP/GIF).' });
      }
      if (avatarData.length > 280000) {
        return jsonResponse(res, 400, { error: 'Avatar je příliš velký (max ~200 KB).' });
      }
      reg.avatarUrl = avatarData;
    } else {
      reg.avatarUrl = null;
    }
    const saved = await writeJson(REGISTRATIONS_FILE, regs);
    if (!saved) return jsonResponse(res, 500, { error: 'Úložiště není dostupné.' });
    await logSecurityAudit('account-avatar', hashIp(clientIp(req)), session.email);
    return jsonResponse(res, 200, { success: true, avatarUrl: reg.avatarUrl });
  }

  // Bio
  if (url.pathname === '/api/account/bio' && req.method === 'POST') {
    if (!validateCsrf(req)) return jsonResponse(res, 403, { error: 'CSRF token neplatný nebo chybí' });
    const session = sessionFromReq(req);
    if (!session) return jsonResponse(res, 401, { error: 'Nepřihlášen' });
    const body = await parseBody(req);
    const bio = sanitize(body.bio || '');
    if (bio.length > 500) return jsonResponse(res, 400, { error: 'Bio může mít nejvýše 500 znaků.' });
    const regs = await readJson(REGISTRATIONS_FILE);
    const reg = regs.find(r => r.email === session.email);
    if (!reg) return jsonResponse(res, 401, { error: 'Uživatel nenalezen' });
    reg.bio = bio;
    const saved = await writeJson(REGISTRATIONS_FILE, regs);
    if (!saved) return jsonResponse(res, 500, { error: 'Úložiště není dostupné.' });
    await logSecurityAudit('account-bio', hashIp(clientIp(req)), session.email);
    return jsonResponse(res, 200, { success: true });
  }

  // Export osobních dat (GDPR)
  if (url.pathname === '/api/account/export' && req.method === 'GET') {
    const session = sessionFromReq(req);
    if (!session) return jsonResponse(res, 401, { error: 'Nepřihlášen' });
    const reg = (await readJson(REGISTRATIONS_FILE)).find(r => r.email === session.email);
    if (!reg) return jsonResponse(res, 401, { error: 'Uživatel nenalezen' });
    const leases = await userLeases(reg.email);
    const events = await readJson(IP_EVENTS_FILE);
    const key = String(reg.email || '').trim().toLowerCase();
    const myEvents = events.filter(e => String(e.email || '').trim().toLowerCase() === key);
    const exportData = {
      exportedAt: new Date().toISOString(),
      user: {
        firstName: reg.firstName, lastName: reg.lastName, email: reg.email,
        role: reg.role, plan: reg.plan || 'individual', status: reg.status,
        createdAt: reg.createdAt, bio: reg.bio || '', avatarUrl: reg.avatarUrl || null
      },
      boards: { limit: boardLimitFor(reg), leases: leases.map(l => ({ id: l.id, ua: l.ua, createdAt: l.createdAt, lastSeen: l.lastSeen })) },
      payments: Array.isArray(reg.payments) ? reg.payments : [],
      license: licenseSummary(reg),
      favoriteStations: Array.isArray(reg.favoriteStations) ? reg.favoriteStations : [],
      boardSettings: (reg.boardSettings && typeof reg.boardSettings === 'object') ? reg.boardSettings : {},
      ipEvents: myEvents.map(e => ({ at: e.at, event: e.event, ipHash: e.ipHash }))
    };
    res.setHeader('Content-Type', 'application/json');
    res.setHeader('Content-Disposition', 'attachment; filename="tabule-ucet-export.json"');
    res.setHeader('Cache-Control', 'no-store');
    return res.end(JSON.stringify(exportData, null, 2));
  }

  // Smazání účtu (s potvrzením heslem)
  if (url.pathname === '/api/account/delete' && req.method === 'POST') {
    if (!validateCsrf(req)) return jsonResponse(res, 403, { error: 'CSRF token neplatný nebo chybí' });
    const session = sessionFromReq(req);
    if (!session) return jsonResponse(res, 401, { error: 'Nepřihlášen' });
    const body = await parseBody(req);
    const password = typeof body.password === 'string' ? body.password : '';
    const regs = await readJson(REGISTRATIONS_FILE);
    const idx = regs.findIndex(r => r.email === session.email);
    if (idx === -1) return jsonResponse(res, 401, { error: 'Uživatel nenalezen' });
    const reg = regs[idx];
    if (reg.passwordHash && !verifyPassword(password, reg.passwordHash)) {
      return jsonResponse(res, 400, { error: 'Nesprávné heslo.' });
    }
    // Uvolnit všechny tabule uživatele
    const allLeases = await pruneLeases();
    await writeJson(BOARD_LEASES_FILE, allLeases.filter(l => l.userId !== session.email));
    // Odstranit registraci
    regs.splice(idx, 1);
    const saved = await writeJson(REGISTRATIONS_FILE, regs);
    if (!saved) return jsonResponse(res, 500, { error: 'Úložiště není dostupné.' });
    await logSecurityAudit('account-delete', hashIp(clientIp(req)), session.email);
    setCookie(res, 'tabule_session', '', { httpOnly: true, secure: IS_PROD, sameSite: 'Strict', maxAge: 0 });
    return jsonResponse(res, 200, { success: true });
  }

  // Oblíbené stanice
  if (url.pathname === '/api/account/favorites' && req.method === 'POST') {
    if (!validateCsrf(req)) return jsonResponse(res, 403, { error: 'CSRF token neplatný nebo chybí' });
    const session = sessionFromReq(req);
    if (!session) return jsonResponse(res, 401, { error: 'Nepřihlášen' });
    const body = await parseBody(req);
    const action = body.action === 'remove' ? 'remove' : 'add';
    const station = sanitize(body.station || '').slice(0, 120);
    if (!station) return jsonResponse(res, 400, { error: 'Chybí název stanice.' });
    const regs = await readJson(REGISTRATIONS_FILE);
    const reg = regs.find(r => r.email === session.email);
    if (!reg) return jsonResponse(res, 401, { error: 'Uživatel nenalezen' });
    if (!Array.isArray(reg.favoriteStations)) reg.favoriteStations = [];
    if (action === 'add') {
      if (!reg.favoriteStations.includes(station)) reg.favoriteStations.push(station);
      if (reg.favoriteStations.length > 50) reg.favoriteStations = reg.favoriteStations.slice(-50);
    } else {
      reg.favoriteStations = reg.favoriteStations.filter(s => s !== station);
    }
    const saved = await writeJson(REGISTRATIONS_FILE, regs);
    if (!saved) return jsonResponse(res, 500, { error: 'Úložiště není dostupné.' });
    return jsonResponse(res, 200, { success: true, favoriteStations: reg.favoriteStations });
  }

  // Nastavení tabulí
  if (url.pathname === '/api/account/board-settings' && req.method === 'POST') {
    if (!validateCsrf(req)) return jsonResponse(res, 403, { error: 'CSRF token neplatný nebo chybí' });
    const session = sessionFromReq(req);
    if (!session) return jsonResponse(res, 401, { error: 'Nepřihlášen' });
    const body = await parseBody(req);
    const settings = (body.settings && typeof body.settings === 'object') ? body.settings : {};
    const clean = {};
    if (typeof settings.sound === 'boolean') clean.sound = settings.sound;
    if (typeof settings.kiosk === 'boolean') clean.kiosk = settings.kiosk;
    if (typeof settings.fontSize === 'string' && ['small','medium','large'].includes(settings.fontSize)) clean.fontSize = settings.fontSize;
    if (typeof settings.theme === 'string' && ['dark','light','auto'].includes(settings.theme)) clean.theme = settings.theme;
    const regs = await readJson(REGISTRATIONS_FILE);
    const reg = regs.find(r => r.email === session.email);
    if (!reg) return jsonResponse(res, 401, { error: 'Uživatel nenalezen' });
    reg.boardSettings = Object.assign({}, reg.boardSettings || {}, clean);
    const saved = await writeJson(REGISTRATIONS_FILE, regs);
    if (!saved) return jsonResponse(res, 500, { error: 'Úložiště není dostupné.' });
    return jsonResponse(res, 200, { success: true, boardSettings: reg.boardSettings });
  }

  if (url.pathname === '/api/account/password' && req.method === 'POST') {
    if (!validateCsrf(req)) return jsonResponse(res, 403, { error: 'CSRF token neplatný nebo chybí' });
    const session = sessionFromReq(req);
    if (!session) return jsonResponse(res, 401, { error: 'Nepřihlášen' });
    const body = await parseBody(req);
    const currentPassword = typeof body.currentPassword === 'string' ? body.currentPassword : '';
    const newPassword = typeof body.newPassword === 'string' ? body.newPassword : '';
    const regs = await readJson(REGISTRATIONS_FILE);
    const reg = regs.find(r => r.email === session.email);
    if (!reg) return jsonResponse(res, 401, { error: 'Uživatel nenalezen' });
    if (!reg.passwordHash) return jsonResponse(res, 400, { error: 'Účet nemá nastavené heslo – napište na matyas.kiss@outlook.cz.' });
    if (!verifyPassword(currentPassword, reg.passwordHash)) {
      await logIpEvent(req, { event: 'password_change_fail', email: reg.email });
      return jsonResponse(res, 400, { error: 'Současné heslo není správné.' });
    }
    if (newPassword.length < 6) return jsonResponse(res, 400, { error: 'Nové heslo musí mít alespoň 6 znaků.' });
    if (newPassword.length > 100) return jsonResponse(res, 400, { error: 'Nové heslo je příliš dlouhé.' });
    if (newPassword === currentPassword) return jsonResponse(res, 400, { error: 'Nové heslo se musí lišit od současného.' });
    reg.passwordHash = hashPassword(newPassword);
    const saved = await writeJson(REGISTRATIONS_FILE, regs);
    if (!saved) return jsonResponse(res, 500, { error: 'Úložiště není dostupné.' });
    await logSecurityAudit('account-password', hashIp(clientIp(req)), reg.email);
    await logIpEvent(req, { event: 'password_change', email: reg.email });
    return jsonResponse(res, 200, { success: true });
  }

  // Přepínač automatického otevření tabule při návštěvě prezentace
  if (url.pathname === '/api/account/board-redirect' && req.method === 'POST') {
    if (!validateCsrf(req)) return jsonResponse(res, 403, { error: 'CSRF token neplatný nebo chybí' });
    const session = sessionFromReq(req);
    if (!session) return jsonResponse(res, 401, { error: 'Nepřihlášen' });
    const body = await parseBody(req);
    const regs = await readJson(REGISTRATIONS_FILE);
    const reg = regs.find(r => r.email === session.email);
    if (!reg) return jsonResponse(res, 401, { error: 'Uživatel nenalezen' });
    reg.openBoardOnVisit = !!body.enabled;
    const saved = await writeJson(REGISTRATIONS_FILE, regs);
    if (!saved) return jsonResponse(res, 500, { error: 'Úložiště není dostupné.' });
    await logSecurityAudit('account-board-redirect', hashIp(clientIp(req)), session.email);
    return jsonResponse(res, 200, { success: true, openBoardOnVisit: reg.openBoardOnVisit });
  }

  if (url.pathname === '/api/account/release-board' && req.method === 'POST') {
    if (!validateCsrf(req)) return jsonResponse(res, 403, { error: 'CSRF token neplatný nebo chybí' });
    const session = sessionFromReq(req);
    if (!session) return jsonResponse(res, 401, { error: 'Nepřihlášen' });
    const body = await parseBody(req);
    const leaseId = typeof body.leaseId === 'string' ? body.leaseId : '';
    if (!leaseId) return jsonResponse(res, 400, { error: 'Chybí leaseId' });
    const all = await pruneLeases();
    const owned = all.some(l => l.id === leaseId && l.userId === session.email);
    if (!owned) return jsonResponse(res, 404, { error: 'Tabule nebyla nalezena.' });
    await writeJson(BOARD_LEASES_FILE, all.filter(l => !(l.id === leaseId && l.userId === session.email)));
    const reg = (await readJson(REGISTRATIONS_FILE)).find(r => r.email === session.email);
    const mine = await userLeases(session.email);
    return jsonResponse(res, 200, { success: true, active: mine.length, limit: boardLimitFor(reg) });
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
    const saved = await writeJson(CONTACTS_FILE, contacts);
    if (!saved) {
      return jsonResponse(res, 500, { error: 'Úložiště není dostupné. Na Vercelu nastavte Vercel KV (KV_REST_API_URL, KV_REST_API_TOKEN) v Environment Variables.' });
    }

    // Send email notification to admin
    const contactAdminEmailRes = await sendEmail(NOTIFY_EMAIL, `Nová zpráva: ${name}`,
      `<h2>Nová zpráva z webu</h2>
       <p><strong>Od:</strong> ${escapeHtml(name)} (${escapeHtml(email)})</p>
       <p><strong>Zpráva:</strong></p>
       <p>${nl2br(message)}</p>
       <p><strong>Datum:</strong> ${entry.createdAt}</p>`, email);

    // Send confirmation email to user
    const contactUserEmailRes = await sendEmail(email, `Potvrzení zprávy – Tabule`,
      `<h2>Vaše zpráva byla odeslána</h2>
       <p>Dobrý den, ${escapeHtml(name)},</p>
       <p>Děkujeme za vaši zprávu. Odpovím co nejdříve.</p>
       <p><strong>Vaše zpráva:</strong></p>
       <p>${nl2br(message)}</p>
       <p>S pozdravem,<br>Matyáš Kiss · Tabule</p>`);

    return jsonResponse(res, 200, { success: true, message: 'Zpráva odeslána', emailSent: !!(contactAdminEmailRes.ok && contactUserEmailRes.ok), emailErrorCode: contactAdminEmailRes.ok && contactUserEmailRes.ok ? null : (contactAdminEmailRes.code || contactUserEmailRes.code) });
  }

  // Objednávka licence bez platební brány. Cena se vždy počítá na serveru.
  if (url.pathname === '/api/order' && req.method === 'POST') {
    if (!validateCsrf(req)) {
      return jsonResponse(res, 403, { error: 'CSRF token neplatný nebo chybí' });
    }
    const body = await parseBody(req);
    const name = sanitize(body.name);
    const email = sanitize(body.email).toLowerCase();
    const schoolName = sanitize(body.schoolName);
    const ico = sanitize(body.ico).replace(/\s+/g, '');
    const note = sanitize(body.note).slice(0, 600);
    const plan = body.plan === 'school' ? 'school' : 'individual';
    const boards = Math.floor(Number(body.boards) || 0);
    if (name.length < 2) return jsonResponse(res, 400, { error: 'Vyplň jméno.' });
    if (!isValidEmail(email)) return jsonResponse(res, 400, { error: 'Vyplň platný e-mail.' });
    if (boards < PRICING.baseBoards || boards > 100) {
      return jsonResponse(res, 400, { error: 'Počet tabulí musí být ' + PRICING.baseBoards + '–100.' });
    }
    if (plan === 'school' && schoolName.length < 2) {
      return jsonResponse(res, 400, { error: 'U školní objednávky vyplň název školy.' });
    }
    if (ico && !/^\d{8}$/.test(ico)) return jsonResponse(res, 400, { error: 'IČO má 8 číslic.' });

    const price = calcLicense(boards);
    const orders = await readJson(ORDERS_FILE);
    const sequence = String(orders.length + 1).padStart(3, '0');
    const orderNumber = 'TAB-' + new Date().getFullYear() + '-' + sequence;
    const entry = {
      id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
      orderNumber, name, email, plan, boards, schoolName, ico, note,
      price, status: 'new', createdAt: new Date().toISOString()
    };
    orders.push(entry);
    const saved = await writeJson(ORDERS_FILE, orders);
    if (!saved) return jsonResponse(res, 500, { error: 'Objednávku teď nejde uložit, napiš na matyas.kiss@outlook.cz.' });

    // Objednávka se objeví i mezi zprávami v administraci, aby se neztratila.
    const contacts = await readJson(CONTACTS_FILE);
    contacts.push({
      id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
      name,
      email,
      message: `Objednávka ${orderNumber}: ${boards} tabulí za ${price.total} Kč (${plan === 'school' ? 'škola' : 'jednotlivec'}).`
        + (schoolName ? ` Škola: ${schoolName}${ico ? ', IČO ' + ico : ''}.` : '')
        + (note ? ` Poznámka: ${note}` : ''),
      createdAt: entry.createdAt,
      status: 'unread'
    });
    await writeJson(CONTACTS_FILE, contacts);

    const summary = `${boards} tabulí za ${price.total} Kč (jednorázově)`;
    await sendEmail(NOTIFY_EMAIL, `Nová objednávka ${orderNumber}: ${name}`,
      `<h2>Nová objednávka licence</h2>
       <p><strong>Číslo:</strong> ${orderNumber}</p>
       <p><strong>Zákazník:</strong> ${name} (${email})</p>
       <p><strong>Typ:</strong> ${plan === 'school' ? 'škola' : 'jednotlivec'}</p>
       ${schoolName ? `<p><strong>Škola:</strong> ${schoolName}${ico ? ' · IČO ' + ico : ''}</p>` : ''}
       <p><strong>Rozsah:</strong> ${summary}</p>
       ${note ? `<p><strong>Poznámka:</strong> ${note.replace(/\n/g, '<br>')}</p>` : ''}`, email);
    await sendEmail(email, `Objednávka ${orderNumber} – Tabule`,
      `<h2>Objednávka přijata</h2>
       <p>Ahoj ${name},</p>
       <p>díky za objednávku. Připravuji licenci na <strong>${summary}</strong>.</p>
       <p>Platební údaje ti pošlu e-mailem do 24 hodin. Licence platí jednorázově, bez předplatného.</p>
       <p>Číslo objednávky: <strong>${orderNumber}</strong></p>
       <p>Matyáš Kiss · Tabule</p>`);

    const payment = PAYMENT_IBAN ? {
      iban: PAYMENT_IBAN,
      accountName: PAYMENT_ACCOUNT_NAME,
      amount: price.total,
      variableSymbol: orderNumber.replace(/\D/g, '').slice(-8),
      spayd: `SPD*1.0*ACC:${PAYMENT_IBAN}*AM:${price.total}.00*CC:CZK*X-VS:${orderNumber.replace(/\D/g, '').slice(-8)}*MSG:Tabule licence ${boards} tabuli`
    } : null;
    return jsonResponse(res, 200, { success: true, orderNumber, boards, price, payment, email });
  }

  // Admin auth check
  function checkAdmin(req) {
    const token = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');
    const given = Buffer.from(token);
    const expected = Buffer.from(ADMIN_TOKEN);
    if (given.length !== expected.length) return false;
    return crypto.timingSafeEqual(given, expected);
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
    // Zachovat už nastavené cookies (device + session v jednom requestu)
    const previous = res.getHeader('Set-Cookie');
    const list = Array.isArray(previous) ? previous.slice() : (previous ? [previous] : []);
    list.push(parts.join('; '));
    res.setHeader('Set-Cookie', list);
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
    const plan = body.plan === 'school' ? 'school' : 'individual';

    if (!firstName || firstName.length < 2) errors.push('Jméno musí mít alespoň 2 znaky');
    if (firstName.length > 50) errors.push('Jméno je příliš dlouhé');
    if (!lastName || lastName.length < 2) errors.push('Příjmení musí mít alespoň 2 znaky');
    if (lastName.length > 50) errors.push('Příjmení je příliš dlouhé');
    if (!email) errors.push('Email je povinný');
    if (!isValidEmail(email)) errors.push('Neplatný formát emailu');
    if (source.length > 50) errors.push('Zdroj je příliš dlouhý');
    if (role.length > 50) errors.push('Role je příliš dlouhá');
    if (message.length > 500) errors.push('Poznámka je příliš dlouhá (max 500 znaků)');
    if (!password) errors.push('Heslo je povinné');
    else if (password.length < 6) errors.push('Heslo musí mít alespoň 6 znaků');
    else if (password.length > 100) errors.push('Heslo je příliš dlouhé');

    return { errors, data: { firstName, lastName, email, source, role, message, password, plan } };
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
    const events = await readJson(IP_EVENTS_FILE);
    const ipBlocks = await readJson(ACCOUNT_IP_BLOCKS_FILE);
    const now = Date.now();
    const safe = regs.map(({ passwordHash, ...rest }) => {
      const key = String(rest.email || '').trim().toLowerCase();
      const byIp = new Map();
      for (const e of events) {
        if (!e.ipHash || String(e.email || '').trim().toLowerCase() !== key) continue;
        let ip = byIp.get(e.ipHash);
        if (!ip) { ip = { ipHash: e.ipHash, events: 0, firstAt: e.at, lastAt: e.at }; byIp.set(e.ipHash, ip); }
        ip.events++;
        if (new Date(e.at).getTime() > new Date(ip.lastAt).getTime()) ip.lastAt = e.at;
        if (new Date(e.at).getTime() < new Date(ip.firstAt).getTime()) ip.firstAt = e.at;
      }
      const ips = [...byIp.values()].map(ip => {
        const block = ipBlocks.find(b => String(b.email || '').trim().toLowerCase() === key
          && b.ipHash === ip.ipHash && new Date(b.until).getTime() > now);
        return { ...ip, blockedUntil: block ? block.until : null };
      }).sort((a, b) => new Date(b.lastAt) - new Date(a.lastAt));
      return { ...rest, ips };
    });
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
    const events = await readJson(IP_EVENTS_FILE);
    const leases = await pruneLeases();
    const audit = await readJson(SECURITY_AUDIT_FILE);
    const now = Date.now();
    const weekAgo = now - 7 * 86400000;
    const orders = await readJson(ORDERS_FILE);
    const activeAccounts = regs.filter(r => r.status === 'approved' || r.status === 'active');
    const paidActive = activeAccounts.filter(licensePaidFor);
    const licenseValue = activeAccounts.reduce((sum, r) => sum + licensePriceFor(r), 0);
    const revenue = regs.reduce((sum, r) => sum + (Array.isArray(r.payments) ? r.payments : [])
      .reduce((a, p) => a + (Number(p.amount) || 0), 0), 0);
    const ordersRevenue = orders.filter(o => o.status === 'paid')
      .reduce((sum, o) => sum + (Number(o.amount) || 0), 0);
    const logins = events.filter(e => e.event === 'login_ok');
    const dailyLogins = [];
    for (let i = 6; i >= 0; i--) {
      const key = new Date(now - i * 86400000).toISOString().slice(0, 10);
      dailyLogins.push({ date: key, count: logins.filter(e => String(e.at).slice(0, 10) === key).length });
    }
    const recentLogins = logins
      .filter(e => new Date(e.at).getTime() >= weekAgo)
      .sort((a, b) => new Date(b.at) - new Date(a.at))
      .slice(0, 12)
      .map(e => ({ email: e.email || '', at: e.at, country: e.country || '' }));
    return jsonResponse(res, 200, {
      totalRegistrations: regs.length,
      totalContacts: conts.length,
      pendingRegistrations: regs.filter(r => r.status === 'pending').length,
      activeAccounts: activeAccounts.length,
      rejectedRegistrations: regs.filter(r => r.status === 'rejected').length,
      unreadContacts: conts.filter(c => c.status === 'unread').length,
      schoolAccounts: regs.filter(r => r.plan === 'school').length,
      schoolBoards: regs.filter(r => r.plan === 'school').reduce((s, r) => s + (Number(r.boardLimit) || 0), 0),
      licenseValue,
      revenue,
      ordersRevenue,
      newOrders: orders.filter(o => o.status === 'new').length,
      paidOrders: orders.filter(o => o.status === 'paid').length,
      paidAccounts: paidActive.length,
      unpaidActive: activeAccounts.length - paidActive.length,
      activeBoards: leases.length,
      logins7d: logins.filter(e => new Date(e.at).getTime() >= weekAgo).length,
      dailyLogins,
      recentLogins,
      recentAudit: audit.slice(-12).reverse(),
      health: {
        uptimeSec: Math.round(process.uptime()),
        node: process.version,
        storage: USE_KV ? 'Vercel KV' : 'Lokální JSON',
        boardMode: EMBED_BOARD ? 'zabudovaná' : 'proxy',
        leases: leases.length,
        serverTime: new Date().toISOString(),
        version: APP_VERSION
      },
      roles: regs.reduce((acc, r) => { acc[r.role] = (acc[r.role] || 0) + 1; return acc; }, {}),
      sources: regs.reduce((acc, r) => { acc[r.source] = (acc[r.source] || 0) + 1; return acc; }, {})
    });
  }

  // Jednorázová licence: zaznamená platbu za aktuální počet tabulí.
  // Pokud už účet zaplatil a počet tabulí se zvýšil, vystaví jen doplatek rozdílu.
  if (url.pathname === '/api/admin/license-payment' && req.method === 'POST') {
    if (!checkAdmin(req)) return jsonResponse(res, 401, { error: 'Neautorizováno' });
    const body = await parseBody(req);
    const regs = await readJson(REGISTRATIONS_FILE);
    const reg = regs.find(r => r.id === body.id);
    if (!reg) return jsonResponse(res, 404, { error: 'Účet nenalezen' });
    const boards = Math.max(PRICING.baseBoards, Math.floor(Number(reg.boardLimit) || PRICING.baseBoards));
    const price = calcLicense(boards).total;
    const alreadyPaid = licensePaidFor(reg) ? Math.max(0, Number(reg.licensePrice) || 0) : 0;
    const amount = Math.max(0, price - alreadyPaid);
    if (amount === 0 && licensePaidFor(reg)) {
      return jsonResponse(res, 200, { success: true, alreadyPaid: true, amount: 0, license: licenseSummary(reg) });
    }
    reg.licensePaidAt = new Date().toISOString();
    reg.licensePrice = price;
    delete reg.paidUntil;
    reg.payments = Array.isArray(reg.payments) ? reg.payments : [];
    reg.payments.push({ at: reg.licensePaidAt, amount, boards, price, type: 'license', method: 'manual' });
    if (reg.payments.length > 60) reg.payments = reg.payments.slice(-60);
    const saved = await writeJson(REGISTRATIONS_FILE, regs);
    if (!saved) return jsonResponse(res, 500, { error: 'Úložiště není dostupné.' });
    await logSecurityAudit('license-payment', '', `${reg.email} ${boards} tabulí, ${amount} Kč`);
    return jsonResponse(res, 200, { success: true, amount, license: licenseSummary(reg) });
  }

  if (url.pathname === '/api/admin/update-status' && req.method === 'POST') {
    if (!checkAdmin(req)) return jsonResponse(res, 401, { error: 'Neautorizováno' });
    const body = await parseBody(req);
    const { type, id, status } = body;
    if (!ALLOWED_STATUS[type]) return jsonResponse(res, 400, { error: 'Neplatný typ záznamu' });
    if (!ALLOWED_STATUS[type].includes(status)) return jsonResponse(res, 400, { error: 'Neplatný stav' });
    const file = type === 'registration' ? REGISTRATIONS_FILE : CONTACTS_FILE;
    const data = await readJson(file);
    const idx = data.findIndex(e => e.id === id);
    if (idx === -1) return jsonResponse(res, 404, { error: 'Nenalezeno' });
    data[idx].status = status;
    await writeJson(file, data);
    return jsonResponse(res, 200, { success: true });
  }

  // Odeslání e-mailu z administrace přes Resend.
  if (url.pathname === '/api/admin/send-email' && req.method === 'POST') {
    if (!checkAdmin(req)) return jsonResponse(res, 401, { error: 'Neautorizováno' });
    const body = await parseBody(req);
    const to = String(body.to || '').trim().toLowerCase();
    const subject = String(body.subject || '').trim();
    const message = String(body.message || '').trim();
    const signature = String(body.signature || '').trim();
    const attachments = Array.isArray(body.attachments) ? body.attachments : [];
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) {
      return jsonResponse(res, 400, { error: 'Neplatný e-mail příjemce' });
    }
    if (!subject) return jsonResponse(res, 400, { error: 'Chybí předmět' });
    if (!message) return jsonResponse(res, 400, { error: 'Chybí zpráva' });
    // Validace příloh podle omezení Resendu.
    const UNSUPPORTED_EXTENSIONS = new Set(['adp','app','asp','bas','bat','cer','chm','cmd','com','cpl','crt','csh','der','exe','fxp','gadget','hlp','hta','inf','ins','isp','its','js','jse','ksh','lib','lnk','mad','maf','mag','mam','maq','mar','mas','mat','mau','mav','maw','mda','mdb','mde','mdt','mdw','mdz','msc','msh','msh1','msh2','mshxml','msh1xml','msh2xml','msi','msp','mst','ops','pcd','pif','plg','prf','prg','reg','scf','scr','sct','shb','shs','sys','ps1','ps1xml','ps2','ps2xml','psc1','psc2','tmp','url','vb','vbe','vbs','vps','vsmacros','vss','vst','vsw','vxd','ws','wsc','wsf','wsh','xnk']);
    const DANGEROUS_MIME_TYPES = new Set(['application/x-msdownload','application/x-sh','application/javascript','application/x-javascript','text/javascript','application/x-executable','application/x-bat']);
    const MAX_ATTACHMENTS = 10;
    const MAX_TOTAL_BASE64_BYTES = 40 * 1024 * 1024;
    const validAttachments = [];
    let totalBase64Bytes = 0;
    for (const a of attachments) {
      if (!a || typeof a.filename !== 'string' || typeof a.content !== 'string') {
        return jsonResponse(res, 400, { error: 'Neplatná příloha' });
      }
      const filename = a.filename.trim();
      if (!filename || filename.length > 255) {
        return jsonResponse(res, 400, { error: 'Neplatný název přílohy' });
      }
      if (/[\\/]/.test(filename) || filename.includes('..') || /[\x00-\x1f\x7f]/.test(filename)) {
        return jsonResponse(res, 400, { error: 'Nebezpečný název přílohy: ' + filename });
      }
      const ext = filename.includes('.') ? filename.split('.').pop().toLowerCase() : '';
      if (ext && UNSUPPORTED_EXTENSIONS.has(ext)) {
        return jsonResponse(res, 400, { error: 'Nepodporovaný typ přílohy: .' + ext });
      }
      const b64 = a.content.replace(/\s/g, '');
      if (!b64 || !/^[A-Za-z0-9+\/=]+$/.test(b64)) {
        return jsonResponse(res, 400, { error: 'Příloha ' + filename + ' není platný base64 obsah' });
      }
      // Base64 délka musí být násobkem 4.
      if (b64.length % 4 !== 0) {
        return jsonResponse(res, 400, { error: 'Příloha ' + filename + ' má neplatnou base64 délku' });
      }
      let decoded;
      try { decoded = Buffer.from(b64, 'base64'); } catch {
        return jsonResponse(res, 400, { error: 'Příloha ' + filename + ' nelze dekódovat' });
      }
      if (!decoded || decoded.length === 0) {
        return jsonResponse(res, 400, { error: 'Příloha ' + filename + ' je prázdná' });
      }
      const contentType = typeof a.contentType === 'string' ? a.contentType.trim() : (typeof a.content_type === 'string' ? a.content_type.trim() : '');
      if (contentType) {
        if (!/^[a-zA-Z0-9][a-zA-Z0-9!#$&^_.+-]*\/[a-zA-Z0-9][a-zA-Z0-9!#$&^_.+-]*$/.test(contentType)) {
          return jsonResponse(res, 400, { error: 'Neplatný MIME typ přílohy: ' + filename });
        }
        if (DANGEROUS_MIME_TYPES.has(contentType.toLowerCase())) {
          return jsonResponse(res, 400, { error: 'Nepodporovaný MIME typ přílohy: ' + contentType });
        }
      }
      totalBase64Bytes += b64.length;
      if (totalBase64Bytes > MAX_TOTAL_BASE64_BYTES) {
        return jsonResponse(res, 400, { error: 'Celková velikost příloh přesahuje 40 MB' });
      }
      const attachment = { filename, content: b64 };
      if (contentType) attachment.content_type = contentType;
      validAttachments.push(attachment);
      if (validAttachments.length >= MAX_ATTACHMENTS) break;
    }
    const sigHtml = signature ? `<div style="margin-top:16px;padding-top:12px;border-top:1px solid rgba(255,255,255,0.1);font-size:14px;color:#a7b2c7;">${nl2br(signature)}</div>` : '';
    const html = `<!DOCTYPE html><html lang="cs"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head><body style="margin:0;padding:0;background:#070b16;color:#eef2f8;font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#070b16;padding:32px 16px;"><tr><td align="center"><table role="presentation" width="600" cellpadding="0" cellspacing="0" style="max-width:600px;width:100%;background:rgba(14,23,40,0.85);border:1px solid rgba(255,255,255,0.1);border-radius:18px;overflow:hidden;"><tr><td style="padding:24px 28px;background:linear-gradient(135deg,#0b3f6b 0%,#1478c8 100%);"><div style="font-size:13px;letter-spacing:2px;text-transform:uppercase;color:#ffc42e;font-weight:700;margin-bottom:6px;">Tabule</div><h1 style="margin:0;font-size:20px;line-height:1.2;color:#ffffff;">${escapeHtml(subject)}</h1></td></tr><tr><td style="padding:24px 28px;font-size:15px;line-height:1.6;color:#eef2f8;">${nl2br(message)}${sigHtml}</td></tr><tr><td style="padding:16px 28px;border-top:1px solid rgba(255,255,255,0.1);font-size:12px;color:#a7b2c7;">Odesláno z administrace Tabule.</td></tr></table></td></tr></table></body></html>`;
    const emailRes = await sendEmail(to, subject, html, undefined, validAttachments);
    if (emailRes.ok) {
      await saveSentEmail({ to, subject, text: message, html, attachments: validAttachments });
    }
    return jsonResponse(res, 200, { success: true, emailSent: !!emailRes.ok, emailErrorCode: emailRes.ok ? null : emailRes.code });

  // Admin: seznam e-mailů (inbox/sent)
  if (url.pathname === '/api/admin/emails' && req.method === 'GET') {
    if (!checkAdmin(req)) return jsonResponse(res, 401, { error: 'Neautorizováno' });
    const folder = url.searchParams.get('folder') === 'sent' ? 'sent' : 'inbox';
    const emails = await readJson(EMAILS_FILE);
    const list = emails.filter(e => e.folder === folder).map(e => ({
      id: e.id, resendId: e.resendId, folder: e.folder, from: e.from, to: e.to, subject: e.subject, createdAt: e.createdAt, read: e.read, attachments: e.attachments || []
    }));
    return jsonResponse(res, 200, { emails: list });
  }

  // Admin: detail e-mailu
  const emailDetailMatch = url.pathname.match(/^\/api\/admin\/emails\/([^/]+)$/);
  if (emailDetailMatch && req.method === 'GET') {
    if (!checkAdmin(req)) return jsonResponse(res, 401, { error: 'Neautorizováno' });
    const emails = await readJson(EMAILS_FILE);
    const email = emails.find(e => e.id === decodeURIComponent(emailDetailMatch[1]) || e.resendId === decodeURIComponent(emailDetailMatch[1]));
    if (!email) return jsonResponse(res, 404, { error: 'Nenalezeno' });
    if (email.folder === 'inbox' && !email.read) {
      email.read = true;
      await writeJson(EMAILS_FILE, emails);
    }
    return jsonResponse(res, 200, { email });
  }

  // Admin: synchronizace příchozích e-mailů z Resend
  if (url.pathname === '/api/admin/emails/sync' && req.method === 'POST') {
    if (!checkAdmin(req)) return jsonResponse(res, 401, { error: 'Neautorizováno' });
    if (!RESEND_API_KEY) return jsonResponse(res, 400, { error: 'Resend není nastaven' });
    let imported = 0;
    try {
      const res = await fetch('https://api.resend.com/emails/receiving?limit=50', {
        headers: { 'Authorization': `Bearer ${RESEND_API_KEY}` }
      });
      const data = await res.json();
      const list = Array.isArray(data.data) ? data.data : [];
      for (const item of list) {
        const full = await fetchReceivedEmail(item.id);
        if (!full) continue;
        const saved = await saveReceivedEmail(full);
        if (saved) imported++;
      }
    } catch (err) {
      console.error('[EMAIL] sync error:', err.message);
      return jsonResponse(res, 500, { error: 'Synchronizace selhala' });
    }
    return jsonResponse(res, 200, { success: true, imported });
  }
  }

  // Licence účtu: počet tabulí (3–500) a typ zákazníka (jednotlivec/škola).
  if (url.pathname === '/api/admin/plan' && req.method === 'POST') {
    if (!checkAdmin(req)) return jsonResponse(res, 401, { error: 'Neautorizováno' });
    const body = await parseBody(req);
    const regs = await readJson(REGISTRATIONS_FILE);
    const reg = regs.find(r => r.id === body.id);
    if (!reg) return jsonResponse(res, 404, { error: 'Nenalezeno' });
    const plan = body.plan === 'school' ? 'school' : 'individual';
    const raw = body.boardLimit;
    const boards = raw === undefined || raw === null || raw === '' ? PRICING.baseBoards : Math.floor(Number(raw));
    if (!Number.isFinite(boards) || boards < PRICING.baseBoards || boards > PRICING.maxSchoolBoards) {
      return jsonResponse(res, 400, { error: 'Počet tabulí musí být ' + PRICING.baseBoards + '–' + PRICING.maxSchoolBoards + '.' });
    }
    reg.plan = plan;
    reg.boardLimit = boards;
    await writeJson(REGISTRATIONS_FILE, regs);
    return jsonResponse(res, 200, { success: true, plan, limit: boardLimitFor(reg), license: licenseSummary(reg) });
  }

  if (url.pathname === '/api/admin/delete' && req.method === 'POST') {
    if (!checkAdmin(req)) return jsonResponse(res, 401, { error: 'Neautorizováno' });
    const body = await parseBody(req);
    const { type, id } = body;
    const file = type === 'registration' ? REGISTRATIONS_FILE : CONTACTS_FILE;
    const before = await readJson(file);
    const removed = before.find(e => e.id === id);
    const data = before.filter(e => e.id !== id);
    await writeJson(file, data);
    if (type === 'registration' && removed) {
      const leases = (await pruneLeases()).filter(l => l.userId !== removed.email);
      await writeJson(BOARD_LEASES_FILE, leases);
    }
    return jsonResponse(res, 200, { success: true });
  }

  if (url.pathname === '/api/admin/ip-events' && req.method === 'GET') {
    if (!checkAdmin(req)) return jsonResponse(res, 401, { error: 'Neautorizováno' });
    const days = Math.min(90, Math.max(1, parseInt(url.searchParams.get('days'), 10) || 7));
    const cutoff = Date.now() - days * 86400000;
    const events = (await readJson(IP_EVENTS_FILE)).filter(e => new Date(e.at).getTime() >= cutoff);
    const blocks = await readJson(IP_BLOCKS_FILE);
    const allow = await readJson(IP_ALLOWLIST_FILE);
    const now = Date.now();
    const map = new Map();
    for (const e of events) {
      let g = map.get(e.ipHash);
      if (!g) {
        g = { ipHash: e.ipHash, country: e.country || '', ua: e.ua || '', events: 0, failures: 0, accounts: [], deviceIds: [], firstAt: e.at, lastAt: e.at };
        map.set(e.ipHash, g);
      }
      g.events++;
      if (e.event === 'login_fail') g.failures++;
      if (e.email && !g.accounts.includes(e.email) && g.accounts.length < 10) g.accounts.push(e.email);
      if (e.deviceId && !g.deviceIds.includes(e.deviceId)) g.deviceIds.push(e.deviceId);
      if (new Date(e.at).getTime() > new Date(g.lastAt).getTime()) {
        g.lastAt = e.at;
        g.country = e.country || g.country;
        g.ua = e.ua || g.ua;
      }
    }
    const groups = Array.from(map.values()).map(g => {
      const block = blocks.find(b => b.ipHash === g.ipHash && new Date(b.until).getTime() > now);
      return {
        ipHash: g.ipHash, country: g.country, ua: g.ua,
        events: g.events, failures: g.failures,
        accounts: g.accounts, devices: g.deviceIds.length,
        firstAt: g.firstAt, lastAt: g.lastAt,
        blocked: !!block, blockUntil: block ? block.until : null,
        allowlisted: allow.some(a => a.ipHash === g.ipHash)
      };
    }).sort((a, b) => new Date(b.lastAt) - new Date(a.lastAt)).slice(0, 200);

    // Účty a jejich IP adresy
    const acctMap = new Map();
    for (const e of events) {
      if (!e.email) continue;
      const key = String(e.email).trim().toLowerCase();
      let a = acctMap.get(key);
      if (!a) {
        a = { email: e.email, ipHashes: [], events: 0, failures: 0, firstAt: e.at, lastAt: e.at };
        acctMap.set(key, a);
      }
      a.events++;
      if (e.event === 'login_fail') a.failures++;
      if (e.ipHash && !a.ipHashes.includes(e.ipHash)) a.ipHashes.push(e.ipHash);
      if (new Date(e.at).getTime() > new Date(a.lastAt).getTime()) a.lastAt = e.at;
      if (new Date(e.at).getTime() < new Date(a.firstAt).getTime()) a.firstAt = e.at;
    }
    const accountBlocks = await readJson(ACCOUNT_BLOCKS_FILE);
    const accounts = Array.from(acctMap.values()).map(a => ({
      ...a,
      blocked: accountBlocks.some(b => String(b.email||'').trim().toLowerCase() === String(a.email).trim().toLowerCase() && new Date(b.until).getTime() > Date.now())
    })).sort((a, b) => new Date(b.lastAt) - new Date(a.lastAt)).slice(0, 200);
    return jsonResponse(res, 200, { days, total: events.length, groups, accounts });
  }

  if (url.pathname === '/api/admin/blocks' && req.method === 'GET') {
    if (!checkAdmin(req)) return jsonResponse(res, 401, { error: 'Neautorizováno' });
    const now = Date.now();
    const blocks = (await readJson(IP_BLOCKS_FILE))
      .map(b => ({ ...b, active: new Date(b.until).getTime() > now }))
      .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
    return jsonResponse(res, 200, { blocks, allowlist: await readJson(IP_ALLOWLIST_FILE) });
  }

  if (url.pathname === '/api/admin/blocks' && req.method === 'POST') {
    if (!checkAdmin(req)) return jsonResponse(res, 401, { error: 'Neautorizováno' });
    const body = await parseBody(req);
    const ipHash = normalizeIpHash(body.ipHash);
    const minutes = Math.min(10080, Math.max(1, Math.floor(Number(body.minutes) || 0)));
    if (!ipHash || !minutes) return jsonResponse(res, 400, { error: 'Zadej IP nebo hash a dobu blokace.' });
    if (await isAllowlisted(ipHash)) return jsonResponse(res, 409, { error: 'Tato IP je v allowlistu. Nejdřív ji z allowlistu odeber.' });
    const message = sanitize(typeof body.message === 'string' ? body.message : '').slice(0, 300);
    const until = new Date(Date.now() + minutes * 60000).toISOString();
    const blocks = (await readJson(IP_BLOCKS_FILE)).filter(b => b.ipHash !== ipHash && new Date(b.until).getTime() > Date.now());
    const block = { ipHash, until, message, createdAt: new Date().toISOString(), createdBy: 'admin', auto: false };
    blocks.push(block);
    const saved = await writeJson(IP_BLOCKS_FILE, blocks);
    if (!saved) return jsonResponse(res, 500, { error: 'Úložiště není dostupné.' });
    await logSecurityAudit('block', ipHash, minutes + ' min: ' + message);
    return jsonResponse(res, 200, { success: true, block });
  }

  if (url.pathname === '/api/admin/unblock' && req.method === 'POST') {
    if (!checkAdmin(req)) return jsonResponse(res, 401, { error: 'Neautorizováno' });
    const body = await parseBody(req);
    const ipHash = normalizeIpHash(body.ipHash);
    if (!ipHash) return jsonResponse(res, 400, { error: 'Chybí IP nebo hash.' });
    const blocks = (await readJson(IP_BLOCKS_FILE)).filter(b => b.ipHash !== ipHash);
    await writeJson(IP_BLOCKS_FILE, blocks);
    await logSecurityAudit('unblock', ipHash, 'ruční odblokování');
    return jsonResponse(res, 200, { success: true });
  }

  if (url.pathname === '/api/admin/allowlist' && req.method === 'POST') {
    if (!checkAdmin(req)) return jsonResponse(res, 401, { error: 'Neautorizováno' });
    const body = await parseBody(req);
    const ipHash = normalizeIpHash(body.ipHash);
    if (!ipHash) return jsonResponse(res, 400, { error: 'Chybí IP nebo hash.' });
    let list = await readJson(IP_ALLOWLIST_FILE);
    if (body.remove) {
      list = list.filter(a => a.ipHash !== ipHash);
      await writeJson(IP_ALLOWLIST_FILE, list);
      await logSecurityAudit('allowlist-remove', ipHash, '');
      return jsonResponse(res, 200, { success: true, removed: true });
    }
    const note = sanitize(typeof body.note === 'string' ? body.note : '').slice(0, 120);
    if (!list.some(a => a.ipHash === ipHash)) {
      list.push({ ipHash, note, createdAt: new Date().toISOString(), createdBy: 'admin' });
      await writeJson(IP_ALLOWLIST_FILE, list);
      const blocks = (await readJson(IP_BLOCKS_FILE)).filter(b => b.ipHash !== ipHash);
      await writeJson(IP_BLOCKS_FILE, blocks);
    }
    await logSecurityAudit('allowlist-add', ipHash, note);
    return jsonResponse(res, 200, { success: true });
  }

  if (url.pathname === '/api/admin/account-blocks' && req.method === 'GET') {
    if (!checkAdmin(req)) return jsonResponse(res, 401, { error: 'Neautorizováno' });
    const now = Date.now();
    const blocks = (await readJson(ACCOUNT_BLOCKS_FILE))
      .map(b => ({ ...b, active: new Date(b.until).getTime() > now }))
      .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
    return jsonResponse(res, 200, { blocks });
  }

  if (url.pathname === '/api/admin/account-blocks' && req.method === 'POST') {
    if (!checkAdmin(req)) return jsonResponse(res, 401, { error: 'Neautorizováno' });
    const body = await parseBody(req);
    const email = sanitize(typeof body.email === 'string' ? body.email : '').toLowerCase();
    if (!email || !email.includes('@')) return jsonResponse(res, 400, { error: 'Zadej platný email účtu.' });
    const minutes = Math.min(43200, Math.max(1, Math.floor(Number(body.minutes) || 0)));
    if (!minutes) return jsonResponse(res, 400, { error: 'Zadej dobu blokace.' });
    const message = sanitize(typeof body.message === 'string' ? body.message : '').slice(0, 300);
    const until = new Date(Date.now() + minutes * 60000).toISOString();
    let blocks = (await readJson(ACCOUNT_BLOCKS_FILE)).filter(b => String(b.email||'').trim().toLowerCase() !== email || new Date(b.until).getTime() <= Date.now());
    const block = { email, until, message, createdAt: new Date().toISOString(), createdBy: 'admin', auto: false };
    blocks.push(block);
    const saved = await writeJson(ACCOUNT_BLOCKS_FILE, blocks);
    if (!saved) return jsonResponse(res, 500, { error: 'Úložiště není dostupné.' });
    await logSecurityAudit('account-block', email, minutes + ' min: ' + message);
    return jsonResponse(res, 200, { success: true, block });
  }

  if (url.pathname === '/api/admin/account-unblock' && req.method === 'POST') {
    if (!checkAdmin(req)) return jsonResponse(res, 401, { error: 'Neautorizováno' });
    const body = await parseBody(req);
    const email = sanitize(typeof body.email === 'string' ? body.email : '').toLowerCase();
    if (!email) return jsonResponse(res, 400, { error: 'Chybí email.' });
    const blocks = (await readJson(ACCOUNT_BLOCKS_FILE)).filter(b => String(b.email||'').trim().toLowerCase() !== email);
    await writeJson(ACCOUNT_BLOCKS_FILE, blocks);
    await logSecurityAudit('account-unblock', email, 'ruční odblokování');
    return jsonResponse(res, 200, { success: true });
  }

  // Blokace IP u jednoho účtu: z ostatních zařízení se účet přihlásí dál.
  if (url.pathname === '/api/admin/account-ip-block' && req.method === 'POST') {
    if (!checkAdmin(req)) return jsonResponse(res, 401, { error: 'Neautorizováno' });
    const body = await parseBody(req);
    const email = sanitize(typeof body.email === 'string' ? body.email : '').toLowerCase();
    const ipHash = normalizeIpHash(body.ipHash);
    if (!email || !email.includes('@')) return jsonResponse(res, 400, { error: 'Zadej platný email účtu.' });
    if (!ipHash) return jsonResponse(res, 400, { error: 'Chybí IP adresa.' });
    const minutes = Math.min(43200, Math.max(1, Math.floor(Number(body.minutes) || 0) || 1440));
    const until = new Date(Date.now() + minutes * 60000).toISOString();
    const next = (await readJson(ACCOUNT_IP_BLOCKS_FILE))
      .filter(b => new Date(b.until).getTime() > Date.now())
      .filter(b => !(String(b.email || '').trim().toLowerCase() === email && b.ipHash === ipHash));
    next.push({ email, ipHash, until, createdAt: new Date().toISOString(), createdBy: 'admin' });
    const saved = await writeJson(ACCOUNT_IP_BLOCKS_FILE, next);
    if (!saved) return jsonResponse(res, 500, { error: 'Úložiště není dostupné.' });
    await logSecurityAudit('account-ip-block', email, minutes + ' min: ' + ipHash);
    return jsonResponse(res, 200, { success: true, email, ipHash, until });
  }

  if (url.pathname === '/api/admin/account-ip-unblock' && req.method === 'POST') {
    if (!checkAdmin(req)) return jsonResponse(res, 401, { error: 'Neautorizováno' });
    const body = await parseBody(req);
    const email = sanitize(typeof body.email === 'string' ? body.email : '').toLowerCase();
    const ipHash = normalizeIpHash(body.ipHash);
    if (!email || !ipHash) return jsonResponse(res, 400, { error: 'Chybí email nebo IP.' });
    const next = (await readJson(ACCOUNT_IP_BLOCKS_FILE))
      .filter(b => !(String(b.email || '').trim().toLowerCase() === email && b.ipHash === ipHash));
    await writeJson(ACCOUNT_IP_BLOCKS_FILE, next);
    await logSecurityAudit('account-ip-unblock', email, ipHash);
    return jsonResponse(res, 200, { success: true });
  }

  // ---------- Leases: jednotlivec 3 tabule, škola podle schváleného počtu ----------
  if (url.pathname === '/api/board/status' && req.method === 'GET') {
    const session = sessionFromReq(req);
    if (!session) return jsonResponse(res, 401, { error: 'Nepřihlášen' });
    const reg = (await readJson(REGISTRATIONS_FILE)).find(r => r.email === session.email);
    if (!reg) return jsonResponse(res, 401, { error: 'Uživatel nenalezen' });
    const leases = await userLeases(session.email);
    const limit = boardLimitFor(reg);
    return jsonResponse(res, 200, { active: leases.length, limit, plan: reg.plan || 'individual', plansPending: limit === 0 });
  }

  if (url.pathname === '/api/board/lease' && req.method === 'POST') {
    if (!sameOrigin(req)) return jsonResponse(res, 403, { error: 'Neplatný původ požadavku' });
    const session = sessionFromReq(req);
    if (!session) return jsonResponse(res, 401, { error: 'Nepřihlášen' });
    const reg = (await readJson(REGISTRATIONS_FILE)).find(r => r.email === session.email);
    if (!reg) return jsonResponse(res, 401, { error: 'Uživatel nenalezen' });
    const leaseIpBlock = await activeAccountIpBlock(reg.email, hashIp(clientIp(req)));
    if (leaseIpBlock) return blockResponse(res, leaseIpBlock);
    const limit = boardLimitFor(reg);
    const all = await pruneLeases();
    const mine = all.filter(l => l.userId === session.email);
    if (limit === 0) {
      return jsonResponse(res, 403, {
        error: 'Plány zatím nejsou dostupné – připravujeme je. Ozveme se, až bude přístup aktivní.',
        plansPending: true,
        active: mine.length,
        limit: 0
      });
    }
    if (mine.length >= limit) {
      return jsonResponse(res, 409, {
        error: 'Dosažen limit otevřených tabulí',
        active: mine.length,
        limit,
        leases: mine.map(l => ({ id: l.id, ua: l.ua, lastSeen: l.lastSeen, createdAt: l.createdAt }))
      });
    }
    const lease = {
      id: crypto.randomUUID(),
      userId: session.email,
      ua: String(req.headers['user-agent'] || '').slice(0, 120),
      createdAt: new Date().toISOString(),
      lastSeen: new Date().toISOString()
    };
    all.push(lease);
    const saved = await writeJson(BOARD_LEASES_FILE, all);
    if (!saved) return jsonResponse(res, 500, { error: 'Úložiště není dostupné.' });
    return jsonResponse(res, 200, { leaseId: lease.id, active: mine.length + 1, limit });
  }

  if (url.pathname === '/api/board/heartbeat' && req.method === 'POST') {
    if (!sameOrigin(req)) return jsonResponse(res, 403, { error: 'Neplatný původ požadavku' });
    const session = sessionFromReq(req);
    if (!session) return jsonResponse(res, 401, { error: 'Nepřihlášen' });
    const body = await parseBody(req);
    const leaseId = typeof body.leaseId === 'string' ? body.leaseId : '';
    if (!leaseId) return jsonResponse(res, 400, { error: 'Chybí leaseId' });
    const all = await pruneLeases();
    const idx = all.findIndex(l => l.id === leaseId && l.userId === session.email);
    if (idx === -1) return jsonResponse(res, 410, { error: 'Lease vypršel nebo neexistuje' });
    all[idx].lastSeen = new Date().toISOString();
    await writeJson(BOARD_LEASES_FILE, all);
    const reg = (await readJson(REGISTRATIONS_FILE)).find(r => r.email === session.email);
    const mine = all.filter(l => l.userId === session.email);
    return jsonResponse(res, 200, { active: mine.length, limit: boardLimitFor(reg) });
  }

  if (url.pathname === '/api/board/lease/release' && req.method === 'POST') {
    if (!sameOrigin(req)) return jsonResponse(res, 403, { error: 'Neplatný původ požadavku' });
    const session = sessionFromReq(req);
    if (!session) return jsonResponse(res, 401, { error: 'Nepřihlášen' });
    const body = await parseBody(req);
    const leaseId = typeof body.leaseId === 'string' ? body.leaseId : '';
    if (leaseId) {
      const all = await pruneLeases();
      const next = all.filter(l => !(l.id === leaseId && l.userId === session.email));
      await writeJson(BOARD_LEASES_FILE, next);
    }
    const reg = (await readJson(REGISTRATIONS_FILE)).find(r => r.email === session.email);
    const mine = await userLeases(session.email);
    return jsonResponse(res, 200, { active: mine.length, limit: boardLimitFor(reg) });
  }

  // Tabule: dokument vyžaduje přihlášení (demo=1 je veřejná ukázka),
  // ale její assety (CSS, JS, ikony) musí jít načíst i bez session.
  if (url.pathname === '/tabule' || url.pathname.startsWith('/tabule/')) {
    const isBoardDocument = url.pathname === '/tabule' || url.pathname === '/tabule/' || url.pathname === '/tabule/index.html';
    const isDemo = url.searchParams.get('demo') === '1';
    if (isBoardDocument && !isDemo) {
      const cookies = parseCookies(req);
      const session = verifySession(cookies.tabule_session);
      const allowed = session && (await readJson(REGISTRATIONS_FILE)).some(r => r.email === session.email);
      if (!allowed) {
        res.writeHead(302, { Location: '/' });
        res.end();
        return;
      }
    }
    if (EMBED_BOARD) {
      if (url.pathname === '/tabule') {
        res.writeHead(302, { Location: '/tabule/' + (url.search || '') });
        res.end();
        return;
      }
      const sub = url.pathname.slice('/tabule'.length) || '/';
      return serveBoardFile(req, res, sub);
    }
    const targetPath = url.pathname === '/tabule' ? '/' : url.pathname.slice('/tabule'.length) || '/';
    const full = targetPath + (url.search || '');
    return proxyToBoard(req, res, full);
  }
  if (url.pathname === '/api/board' || url.pathname === '/api/stations' || url.pathname === '/api/health') {
    if (!EMBED_BOARD) {
      return proxyToBoard(req, res, url.pathname + (url.search || ''));
    }
    if (url.pathname === '/api/stations') return jsonResponse(res, 200, STATIONS);
    if (url.pathname === '/api/health') {
      const health = await boardApi.healthCheck();
      return jsonResponse(res, health.ok ? 200 : 503, health);
    }
    const key = url.searchParams.get('key') || '';
    const mode = url.searchParams.get('mode') === 'arr' ? 'arr' : 'dep';
    if (!/^\d+$/.test(key)) return jsonResponse(res, 400, { error: 'Neplatný klíč stanice' });
    try {
      boardApi.noteKiosk(url.searchParams, req.headers['user-agent']);
      boardApi.pruneCache();
      return jsonResponse(res, 200, await boardApi.boardFor(key, mode));
    } catch (err) {
      return jsonResponse(res, 502, { error: 'Data ze Správy železnic se nepodařilo načíst: ' + String(err.message || err) });
    }
  }

  // Static files (with directory index support)
  serveStatic(req, res);
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`Server běží na http://0.0.0.0:${PORT}`);
  console.log(`Admin token: ${ADMIN_TOKEN === 'admin123' ? 'DEFAULT (change in production)' : 'set'}`);
  console.log(`Resend: ${RESEND_API_KEY ? 'configured' : 'NOT configured'}`);
  console.log(`KV Storage: ${USE_KV ? 'configured (Vercel KV / Upstash)' : 'NOT configured (using local JSON files)'}`);
  console.log(`Notify email: ${NOTIFY_EMAIL}`);
console.log(`Board: ${EMBED_BOARD ? 'served locally (embed)' : BOARD_URL}`);
});