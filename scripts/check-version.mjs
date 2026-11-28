/* Hlídá, že verze frontendu sedí na všech místech.
   Když se `?v=` v index.html rozejde s VERSION v sw.js, prohlížeč si
   může držet starou cache a změny se neprojeví. */
import fs from 'node:fs';

const read = (path) => fs.readFileSync(new URL(path, import.meta.url), 'utf8');
const html = read('../public/index.html');
const sw = read('../public/sw.js');

const errors = [];

const htmlVersions = new Set(
  [...html.matchAll(/(?:styles\.css|app\.js)\?v=([^"'&\s]+)/g)].map((m) => m[1])
);
if (htmlVersions.size !== 1) {
  errors.push(`index.html musí mít jednu verzi, má: ${[...htmlVersions].join(', ') || 'žádnou'}`);
}

const versionMatch = /const VERSION = '([^']+)'/.exec(sw);
if (!versionMatch) errors.push("sw.js nemá `const VERSION = '...'`");
const swVersion = versionMatch ? versionMatch[1] : '';

const shellVersions = new Set(
  [...sw.matchAll(/(?:styles\.css|app\.js)\?v=([^'"]+)/g)].map((m) => m[1])
);
for (const v of shellVersions) {
  if (`v${v}` !== swVersion) errors.push(`sw.js SHELL používá ?v=${v}, ale VERSION je '${swVersion}'`);
}

const htmlVersion = [...htmlVersions][0] || '';
if (htmlVersion && swVersion && `v${htmlVersion}` !== swVersion) {
  errors.push(`index.html používá ?v=${htmlVersion}, ale sw.js má VERSION '${swVersion}'`);
}

if (errors.length) {
  console.error('Verze frontendu nesedí:');
  for (const e of errors) console.error('  - ' + e);
  process.exit(1);
}
console.log(`Verze frontendu v pořádku: index.html ?v=${htmlVersion}, sw.js VERSION=${swVersion}`);
