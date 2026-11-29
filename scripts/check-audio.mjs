/* ============================================================
   Kontrola živého vysílání
   - public/audio.json musí mít platné klíče stanic (jsou ve stations.json)
   - každá položka musí být odkaz na YouTube video (nebo samotné ID)
   - s --online navíc ověří u YouTube, že video existuje a jde vložit

   Použití:
     npm run check                           # offline kontrola (součást CI)
     npm run check:audio:online              # navíc dotaz na YouTube
   ============================================================ */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const online = process.argv.includes('--online');
const errors = [];
const warnings = [];

function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (err) {
    errors.push(path.relative(root, file) + ': ' + (err && err.message ? err.message : err));
    return null;
  }
}

/* stejné pravidlo jako v app.js – ať kontrola pozná přesně to, co přehraje tabule */
function youtubeId(value) {
  const v = String(value || '').trim();
  if (!v) return '';
  if (/^[\w-]{11}$/.test(v)) return v;
  const m = /(?:youtu\.be\/|v=|\/live\/|\/embed\/|\/shorts\/)([\w-]{11})/.exec(v);
  return m ? m[1] : '';
}

const audio = readJson(path.join(root, 'public', 'audio.json'));
const stations = readJson(path.join(root, 'stations.json'));

if (audio && (typeof audio !== 'object' || Array.isArray(audio))) {
  errors.push('public/audio.json: očekávám objekt "klíč stanice" → nastavení');
}

const seen = new Map();

if (audio && stations && typeof audio === 'object' && !Array.isArray(audio)) {
  Object.keys(audio).forEach((key) => {
    const cfg = audio[key];
    if (!/^\d+$/.test(key)) errors.push(key + ': klíč stanice musí být číslo');
    else if (!stations[key]) errors.push(key + ': stanice není ve stations.json (překlep?)');
    if (!cfg || typeof cfg !== 'object' || Array.isArray(cfg)) {
      errors.push(key + ': hodnota musí být objekt ({ stream } nebo { dep, arr })');
      return;
    }
    if (!cfg.label) warnings.push(key + ': chybí "label" (popis pro dokumentaci)');
    const fields = [['stream', cfg.stream], ['dep', cfg.dep], ['arr', cfg.arr]].filter(([, v]) => v);
    if (!fields.length) errors.push(key + ': chybí "stream" (nebo "dep"/"arr")');
    fields.forEach(([field, value]) => {
      const id = youtubeId(value);
      if (!id) {
        errors.push(key + ': "' + field + '" není odkaz na YouTube video ani ID');
        return;
      }
      if (seen.has(id) && seen.get(id) !== key) {
        warnings.push(key + ': stejné video jako ' + seen.get(id) + ' (' + id + ')');
      }
      seen.set(id, key);
    });
  });
}

/* ověření u YouTube: video musí existovat a nesmí mít zakázané vkládání.
   Datacentra ale YouTube občas omezuje, proto je to samostatný příkaz, ne součást CI. */
async function checkOnline(id, key) {
  const url = 'https://www.youtube.com/oembed?format=json&url=' +
    encodeURIComponent('https://www.youtube.com/watch?v=' + id);
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(8000) });
    if (res.status === 401 || res.status === 403) {
      errors.push(key + ': video ' + id + ' nedovoluje vkládání (HTTP ' + res.status + ')');
    } else if (res.status === 404) {
      errors.push(key + ': video ' + id + ' neexistuje nebo je soukromé (HTTP 404)');
    } else if (!res.ok) {
      errors.push(key + ': YouTube odpověděl HTTP ' + res.status + ' u videa ' + id);
    } else {
      const body = await res.json().catch(() => ({}));
      if (!body || !body.title) warnings.push(key + ': video ' + id + ' nemá titulek (možná není živé)');
    }
  } catch (err) {
    errors.push(key + ': video ' + id + ' se nepodařilo ověřit (' + (err && err.message ? err.message : err) + ')');
  }
}

if (online && seen.size) {
  for (const [id, key] of seen) await checkOnline(id, key);
}

warnings.forEach((w) => console.warn('  ! ' + w));
if (errors.length) {
  errors.forEach((e) => console.error('  CHYBA ' + e));
  console.error('Živé vysílání: ' + errors.length + ' chyb');
  process.exit(1);
}
console.log('Živé vysílání: ' + seen.size + ' odkazů v pořádku' + (online ? ' (ověřeno u YouTube)' : ''));
