// Společné rozhodnutí brány tabule pro Node server (server.mjs) i Cloudflare Worker (worker.js).
// Tabule je dostupná jen přes přihlášenou prezentaci, která posílá X-Board-Secret.
// Bez platného tajemství se přímá URL nikdy neobslouží – v produkci selže zavřeně.

export const GATE_DENIED = 'Přístup jen přes přihlášenou prezentaci';

export const GATE_DENIED_HTML = `<!doctype html><meta charset="utf-8"><title>Přístup jen po přihlášení</title>
<body style="font-family:system-ui,sans-serif;padding:40px;max-width:640px;margin:auto">
<h1>Přístup jen po přihlášení</h1>
<p>Tabuli lze otevřít pouze přes přihlášenou prezentaci (tlačítko Přihlásit se).</p></body>`;

export function isLocalHost(value) {
  return value === 'localhost' || value === '127.0.0.1' || value === '::1' || value === '::ffff:127.0.0.1';
}

// Vrací { allow: true } | { status: 403, json: true } | { status: 302, location } | { status: 403, json: false }.
export function boardGateDecision({ pathname, providedSecret, configuredSecret, webUrl, isLocal }) {
  if (configuredSecret && providedSecret === configuredSecret) return { allow: true };
  if (isLocal) return { allow: true };
  // API vždy jen JSON 403 – nikdy nepřesměrovávat na HTML prezentace
  if (pathname.startsWith('/api/')) return { status: 403, json: true };
  // Stránky → na přihlášení, pokud je WEB_URL adresa; "off" redirect vypne (HTML 403)
  if (webUrl && webUrl.toLowerCase() !== 'off') return { status: 302, location: webUrl };
  return { status: 403, json: false };
}
