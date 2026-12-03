/* Synchronizuje živou tabuli (root/public/) do prezentačního webu (presentation/tabule/),
   aby nasazení prezentace nikdy neodchýlilo od hlavní tabule.
   Spouštějte z kořene repozitáře: npm run sync:board */
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(process.cwd());
const SRC = path.join(ROOT, 'public');
const DEST = path.join(ROOT, 'presentation', 'tabule');
const SHARED = ['api-core.js', 'board-parser.js', 'stations.json'];

function copyDir(src, dest) {
  fs.mkdirSync(dest, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const s = path.join(src, entry.name);
    const d = path.join(dest, entry.name);
    if (entry.isDirectory()) copyDir(s, d);
    else if (entry.isFile()) fs.copyFileSync(s, d);
  }
}

// 1) celá složka public/ -> presentation/tabule/
if (!fs.existsSync(SRC)) {
  console.error('Chybí složka public/.');
  process.exit(1);
}
fs.rmSync(DEST, { recursive: true, force: true });
copyDir(SRC, DEST);

// 2) sdílené soubory z kořene -> presentation/
for (const f of SHARED) {
  const s = path.join(ROOT, f);
  const d = path.join(ROOT, 'presentation', f);
  if (!fs.existsSync(s)) {
    console.error('Chybí soubor ' + f + ' v kořeni.');
    process.exit(1);
  }
  fs.copyFileSync(s, d);
}

console.log('Synchronizace dokončena: public/ -> presentation/tabule/, sdílené soubory aktualizovány.');