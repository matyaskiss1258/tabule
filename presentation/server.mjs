import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = process.env.PORT || 3000;
const DATA_DIR = path.join(__dirname, 'data');
const ADMIN_TOKEN = process.env.ADMIN_TOKEN || 'admin123';
const WEB3FORMS_KEY = process.env.WEB3FORMS_KEY || '';
const SMTP_USER = process.env.SMTP_USER || 'matyas.kiss@outlook.cz';
const SMTP_PASS = process.env.SMTP_PASS || '';
const NOTIFY_EMAIL = process.env.NOTIFY_EMAIL || 'matyas.kiss@outlook.cz';

// Ensure data directory exists
if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });

const REGISTRATIONS_FILE = path.join(DATA_DIR, 'registrations.json');
const CONTACTS_FILE = path.join(DATA_DIR, 'contacts.json');

function readJson(file) {
  try { return JSON.parse(fs.readFileSync(file, 'utf-8')); }
  catch { return []; }
}

function writeJson(file, data) {
  fs.writeFileSync(file, JSON.stringify(data, null, 2), 'utf-8');
}

// Email sending: Web3Forms (preferred) or SMTP (fallback)
async function sendEmail(subject, html, replyTo) {
  // Try Web3Forms first
  if (WEB3FORMS_KEY) {
    try {
      const res = await fetch('https://api.web3forms.com/submit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          access_key: WEB3FORMS_KEY,
          subject: subject,
          from_name: 'Tabule Web',
          email: NOTIFY_EMAIL,
          replyto: replyTo || NOTIFY_EMAIL,
          message: html.replace(/<[^>]*>/g, ''),
          html: html
        })
      });
      const data = await res.json();
      if (data.success) {
        console.log('[EMAIL] Web3Forms sent:', subject);
        return true;
      }
      console.error('[EMAIL] Web3Forms error:', data.message);
    } catch (err) {
      console.error('[EMAIL] Web3Forms fetch error:', err.message);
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
      await transporter.sendMail({ from: SMTP_USER, to: NOTIFY_EMAIL, subject, html });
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

  // API routes
  if (url.pathname === '/api/register' && req.method === 'POST') {
    const body = await parseBody(req);
    const { firstName, lastName, email, source, role, message } = body;

    if (!firstName || !lastName || !email) {
      return jsonResponse(res, 400, { error: 'Chybí povinná pole' });
    }

    const registrations = readJson(REGISTRATIONS_FILE);
    const entry = {
      id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
      firstName, lastName, email, source: source || 'neuvedeno',
      role: role || 'neuvedeno', message: message || '',
      createdAt: new Date().toISOString(),
      status: 'pending'
    };
    registrations.push(entry);
    writeJson(REGISTRATIONS_FILE, registrations);

    // Send email notification
    await sendEmail(`Nová registrace: ${firstName} ${lastName}`,
      `<h2>Nová registrace</h2>
       <p><strong>Jméno:</strong> ${firstName} ${lastName}</p>
       <p><strong>Email:</strong> ${email}</p>
       <p><strong>Zdroj:</strong> ${source || 'neuvedeno'}</p>
       <p><strong>Role:</strong> ${role || 'neuvedeno'}</p>
       <p><strong>Poznámka:</strong> ${message || 'žádná'}</p>
       <p><strong>Datum:</strong> ${entry.createdAt}</p>`);

    return jsonResponse(res, 200, { success: true, message: 'Registrace uložena', id: entry.id });
  }

  if (url.pathname === '/api/contact' && req.method === 'POST') {
    const body = await parseBody(req);
    const { name, email, message } = body;

    if (!name || !email || !message) {
      return jsonResponse(res, 400, { error: 'Chybí povinná pole' });
    }

    const contacts = readJson(CONTACTS_FILE);
    const entry = {
      id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
      name, email, message,
      createdAt: new Date().toISOString(),
      status: 'unread'
    };
    contacts.push(entry);
    writeJson(CONTACTS_FILE, contacts);

    await sendEmail(`Nová zpráva: ${name}`,
      `<h2>Nová zpráva z webu</h2>
       <p><strong>Od:</strong> ${name} (${email})</p>
       <p><strong>Zpráva:</strong></p>
       <p>${message.replace(/\n/g, '<br>')}</p>
       <p><strong>Datum:</strong> ${entry.createdAt}</p>`,
      email);

    return jsonResponse(res, 200, { success: true, message: 'Zpráva odeslána' });
  }

  // Admin auth check
  function checkAdmin(req) {
    const auth = req.headers.authorization || '';
    const token = auth.replace('Bearer ', '');
    return token === ADMIN_TOKEN;
  }

  if (url.pathname === '/api/admin/registrations' && req.method === 'GET') {
    if (!checkAdmin(req)) return jsonResponse(res, 401, { error: 'Neautorizováno' });
    return jsonResponse(res, 200, readJson(REGISTRATIONS_FILE));
  }

  if (url.pathname === '/api/admin/contacts' && req.method === 'GET') {
    if (!checkAdmin(req)) return jsonResponse(res, 401, { error: 'Neautorizováno' });
    return jsonResponse(res, 200, readJson(CONTACTS_FILE));
  }

  if (url.pathname === '/api/admin/stats' && req.method === 'GET') {
    if (!checkAdmin(req)) return jsonResponse(res, 401, { error: 'Neautorizováno' });
    const regs = readJson(REGISTRATIONS_FILE);
    const conts = readJson(CONTACTS_FILE);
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
    const data = readJson(file);
    const idx = data.findIndex(e => e.id === id);
    if (idx === -1) return jsonResponse(res, 404, { error: 'Nenalezeno' });
    data[idx].status = status;
    writeJson(file, data);
    return jsonResponse(res, 200, { success: true });
  }

  if (url.pathname === '/api/admin/delete' && req.method === 'POST') {
    if (!checkAdmin(req)) return jsonResponse(res, 401, { error: 'Neautorizováno' });
    const body = await parseBody(req);
    const { type, id } = body;
    const file = type === 'registration' ? REGISTRATIONS_FILE : CONTACTS_FILE;
    const data = readJson(file).filter(e => e.id !== id);
    writeJson(file, data);
    return jsonResponse(res, 200, { success: true });
  }

  // Static files
  serveStatic(req, res);
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`Server běží na http://0.0.0.0:${PORT}`);
  console.log(`Admin token: ${ADMIN_TOKEN}`);
  console.log(`Web3Forms: ${WEB3FORMS_KEY ? 'configured' : 'NOT configured'}`);
  console.log(`SMTP fallback: ${SMTP_PASS ? 'configured' : 'not configured'}`);
  console.log(`Notify email: ${NOTIFY_EMAIL}`);
});