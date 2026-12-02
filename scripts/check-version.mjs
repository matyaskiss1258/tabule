/* Hlídá, že verze frontendu sedí na všech místech.
   Když se `?v=` v index.html rozejdou s VERSION v sw.js, prohlížeč si
   může držet starou cache a změny se neprojeví. Stejně tak nové tlačítko
   „je k dispozici nová verze“ stojí na tom, že version.json nelže. */
import fs from 'node:fs';

const read = (path) => fs.readFileSync(new URL(path, import.meta.url), 'utf8');
const html = read('../public/index.html');
const sw = read('../public/sw.js');
const app = read('../public/app.js');
const version = JSON.parse(read('../public/version.json'));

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

/* číslo vydání v app.js a build – podle nich tabule pozná, že je na serveru novější verze */
const releaseMatch = /const APP_RELEASE = '([^']+)'/.exec(app);
if (!releaseMatch) errors.push("app.js nemá `const APP_RELEASE = '...'`");
const appRelease = releaseMatch ? releaseMatch[1] : '';

const buildMatch = /const APP_BUILD = '([^']+)'/.exec(app);
if (!buildMatch) errors.push("app.js nemá `const APP_BUILD = '...'`");
const appBuild = buildMatch ? buildMatch[1] : '';

if (appBuild && swVersion && appBuild !== swVersion) {
  errors.push(`app.js APP_BUILD je '${appBuild}', ale sw.js VERSION je '${swVersion}'`);
}
if (appBuild && htmlVersion && appBuild !== `v${htmlVersion}`) {
  errors.push(`app.js APP_BUILD je '${appBuild}', ale index.html používá ?v=${htmlVersion}`);
}
if (version.build !== swVersion) {
  errors.push(`public/version.json má build '${version.build}', ale sw.js VERSION je '${swVersion}'`);
}
if (appRelease !== version.release) {
  errors.push(`app.js APP_RELEASE je '${appRelease}', ale public/version.json má '${version.release}'`);
}

if (errors.length) {
  console.error('Verze frontendu nesedí:');
  for (const e of errors) console.error('  - ' + e);
  process.exit(1);
}
console.log(
  `Verze frontendu v pořádku: index.html ?v=${htmlVersion}, sw.js VERSION=${swVersion}, ` +
  `app.js ${appRelease}, version.json ${version.release}/${version.build}`
);
