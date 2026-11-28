# 🚆 Nádražní odjezdová a příjezdová tabule (`tabule-1`)

Webová aplikace simulující informační tabule Správy železnic v reálném čase. Umožňuje zobrazit aktuální odjezdy a příjezdy vlaků pro libovolnou železniční stanici v České republice v autentickém modro-zeleném vizuálu.

## ✨ Hlavní funkce

* **Výběr z kompletního seznamu stanic:** Rychlý vyhledávač s našeptávačem obsahujícím **2 689 stanic a zastávek** ze seznamu Správy železnic (s podporou ovládání šipkami a klávesou Enter).
* **Dva režimy zobrazení:**
  * 🔵 **Odjezdová tabule (*Odjezd / Departure*):** Klasické modré provedení s přehledem vlaků odjíždějících ze stanice.
  * 🟢 **Příjezdová tabule (*Příjezd / Arrival*):** Zelené provedení s přehledem vlaků přijíždějících do stanice.
* **Detailní provozní údaje v reálném čase:**
  * Pravidelný a očekávaný čas (*Time / Estimated*) včetně zvýraznění zpoždění.
  * Číslo a kategorie vlaku i dopravce (např. *EC, IC, SC, R, Os, RJ, ARR*) a označení linky (*Line*).
  * Cílová nebo výchozí stanice (*Destination / From*) a nácestné stanice (*Via*).
  * Číslo koleje / nástupiště (*Platform*) a aktuální čas v pravém horním rohu.
* **Zobrazení mimořádností:** Běžící informační lišta upozorňující na výluky a náhradní dopravu (v češtině i angličtině).
* **Dvojjazyčné popisky:** Autentické česko-anglické záhlaví sloupců podle standardů českých nádraží.
* **Živý provoz:** Data se obnovují každou vteřinu, řádky se při změnách plynule posouvají. Bliká čas, který platí (u zpoždění ten očekávaný), a to od tří minut před odjezdem; dvojtečka v hodinách bliká ve stejné fázi.
* **Kolik se vejde, tolik se ukáže:** Na obrazovku se vejde 10 spojů, u velkých stanic až 14 – žádné stránkování.

## 🖥️ Ovládání

1. Otevřete aplikaci v prohlížeči.
2. V úvodním okně zvolte, zda chcete zobrazit **Odjezdovou tabuli** nebo **Příjezdovou tabuli**.
3. Do vyhledávacího pole začněte psát název stanice (např. *Praha hlavní nádraží*, *Plzeň*, *České Velenice*...).
4. Vyberte stanici ze seznamu (kliknutím nebo šipkami na klávesnici) a potvrďte tlačítkem **Zobrazit tabuli** (nebo klávesou `Enter`).

Tabule nemá žádný ovládací pult, vše jde i z klávesnice — přehled kláves je i v hlavním menu:

| Klávesa | Akce |
| --- | --- |
| `S` | výběr stanice (nejdřív odjezdy/příjezdy, pak název stanice) |
| `↑` `↓` | pohyb v nabídce stanic, `Enter` potvrdí |
| `Esc` | zavře výběr bez změny |
| `F` | celá obrazovka zapnout/vypnout |

Volba stanice a režimu se pamatuje v prohlížeči.

Dole v hlavním menu je drobný odkaz **Stav a nastavení**. Rozbalí **stav aplikace** — verzi buildu, kdy naposledy přišla data (a jak jsou stará) a jestli je tabule online, nebo offline (u offline se ukáže i to, že data jdou z paměti) — a vypínač **Animace posunu řádků**: na slabším počítači (nebo v prohlížeči, kde je posun trhaný) ji vypněte, tabule pak řádky jen přeskládá. Volba animace se pamatuje stejně jako stanice.

## 🛠 Spuštění

Potřebujete Node.js 18 nebo novější.

```bash
npm install          # jen kvůli wrangleru pro nasazení, pro běh stačí Node
npm start            # = node server.mjs, běží na http://localhost:3000
```

Server stahuje stránku tabule ze SŽ, parsuje ji a posílá prohlížeči jen hotový JSON. Prohlížeč tedy nikdy nevolá cizí web přímo a stránka funguje i tam, kde by ji jinak zablokovalo CORS.

## 🔗 Adresa tabule

Chování lze přednastavit v adrese – hodí se to pro zástupce na ploše nebo pro kiosk.

| Parametr | Význam | Příklad |
| --- | --- | --- |
| `key` | klíč stanice | `?key=3444` (Praha hl.n.) |
| `mode` | `dep` odjezdy, `arr` příjezdy | `?key=3444&mode=arr` |
| `kiosk` | `1` = kiosk režim (nezobrazovat výběr při startu, hlásit se serveru) | `?key=3444&mode=dep&kiosk=1` |

Příklady klíčů: Praha hl.n. `3444`, Brno hl.n. `455`, Ostrava hl.n. `3145`, Plzeň hl.n. `3341`, Pardubice hl.n. `3223`, České Budějovice `626`, Přeštice `3541`. Celý seznam vrací `/api/stations`.

## 🖥️ Kiosk režim

V kiosk režimu (`kiosk=1`) se navíc:

- drží obrazovka probuzená (Screen Wake Lock, obnovuje se po přepnutí okna),
- po třech vteřinách nečinnosti zmizí kurzor myši,
- výpadek dat přečká bez restartu a sám se vzpamatuje, jakmile data zase tečou,
- tabule se hlásí serveru (tep), takže `/api/health` ukáže, že zařízení opravdu běží.

Automatické spuštění prohlížeče po zapnutí zařízení je věc operačního systému, ne stránky (Android: aplikace pro kiosk, Windows: plánovač úloh nebo shell místo exploreru).

## 📁 Soubory

```
board-parser.js      parser HTML tabule SŽ – používá ho Worker i lokální server
stations-data.js     seznam stanic pro Worker
stations.json        stejný seznam pro lokální server
worker.js            Cloudflare Worker: /api/* + statické soubory
server.mjs           lokální server (Node, bez závislostí)
monitor.mjs          hlídač /api/health
public/              samotná tabule (index.html, app.js, styles.css, sw.js, ikony)
tests/               testy parseru + uložené stránky ze SŽ
deploy.json          manifest pro nasazení (Freebuff Sites)
wrangler.toml        konfigurace pro Cloudflare Workers
```

## 🔌 API

| Cesta | Odpověď |
| --- | --- |
| `/api/board?key=3444&mode=dep` | `{ key, station, rows: [...], fetchedAt, stale }` |
| `/api/stations` | mapa klíč → název stanice |
| `/api/health` | stav tabule, `200` když data tečou, `503` když ne |

`/api/health` nedělá jen „žiju“ – jednou za 30 vteřin opravdu zkusí stáhnout tabuli Prahy hlavního nádraží a podle výsledku vrátí:

```json
{
  "ok": true,
  "stations": 2689,
  "source": { "ok": true, "ms": 210, "station": "Praha hlavní nádraží", "rows": 24 },
  "kiosk": { "at": 1732700000000, "key": "3444", "mode": "dep", "ageSec": 4, "agent": "..." }
}
```

`kiosk` je `null`, dokud se žádná tabule v kiosk režimu neozvala. Tep se ukládá do paměti instance, takže se po restartu nebo nasazení ztratí a u víc instancí ukazuje jen tu, která odpověděla – pro osobní tabuli to stačí.

## 🩺 Monitoring a výpadky

Data ze SŽ občas vypadnou. Když se nepodaří je stáhnout, server vrátí poslední známý stav (`stale: true`, `error`) a tabule ho dál zobrazuje. První minutu po posledních dobrých datech se nic nehlásí – krátké výpadky jsou běžné – a teprve pak se v patičce objeví „Výpadek dat – zobrazen poslední stav“ s časem posledních dat. Když se data nenačtou vůbec, patička to řekne taky.

Prázdná tabule má vlastní hlášky: dokud nepřijdou první data, stojí uprostřed „Načítám odjezdy…“, když stanice zrovna žádné spoje nemá, „V tuto chvíli nejsou žádné odjezdy.“, a když se data nedaří načíst a nic k dispozici není, „Data ze SŽ se nenačítají“ s časem posledního pokusu. Sloupce, hodiny ani patička přitom nemizí a tabule se ptá dál každou vteřinu, takže se spoj objeví sám.

Na hlídání stačí cokoli, co umí GET na `/api/health` a rozumí stavovým kódům:

- **UptimeRobot / healthchecks.io** – adresa `https://<vaše tabule>/api/health`, kontrola každých 5 minut; `503` berme jako výpadek. Upozornění pak chodí e-mailem nebo na telefon.
- **`monitor.mjs`** – lokální hlídač bez závislostí:

  ```bash
  node monitor.mjs https://tabule.example.com        # každou minutu
  node monitor.mjs https://tabule.example.com --every 300
  node monitor.mjs --once                            # jeden pokus, kód 0/1
  ```

  Při výpadku vypíše `CHYBA …`, pípne a po pěti minutách bez tebu upozorní, že se kiosk neozval. S `--once` vrátí nenulový kód, takže se dá dát do plánovače úloh (Windows Task Scheduler, cron).

## ✅ Testy

```bash
npm test
```

Testy běží nad uloženými stránkami z reálného webu SŽ (`tests/fixtures/praha-dep.html`, `praha-arr.html`, `prestice-dep.html`) a nad několika ručně sestavenými případy, které v živých datech nejsou vždy – výluka pod vlakem, výluka před prvním vlakem, neplatný čas, málo buněk, entity, dlouhá pomlčka. Ověřují se názvy stanic, pořadí sloupců u odjezdů a příjezdů, zpoždění i to, že v datech nezůstane kus HTML.

Když se změní web SŽ, nejdřív se aktualizují vzorky a pak se podle nich opraví parser:

```bash
UA='Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36'
curl -A "$UA" 'https://provoz.spravazeleznic.cz/tabule/Pages/StationTable.aspx?Key=3444'       -o tests/fixtures/praha-dep.html
curl -A "$UA" 'https://provoz.spravazeleznic.cz/tabule/Pages/StationTable.aspx?Key=3444&Arr=1' -o tests/fixtures/praha-arr.html
curl -A "$UA" 'https://provoz.spravazeleznic.cz/tabule/Pages/StationTable.aspx?Key=3541'       -o tests/fixtures/prestice-dep.html
```

## 🚀 Nasazení

**Cloudflare Workers** (doporučeno pro trvalý provoz, zdarma):

```bash
npx wrangler deploy
```

`wrangler.toml` servíruje `public/` jako statické soubory a `worker.js` jako API.

**Freebuff Sites**: `deploy.json` je hotový manifest (`worker.js`, `board-parser.js`, `stations-data.js`, statické soubory z `public/`). Nasazuje se přes `sites_deploy` s tímto manifestem; doména se publikuje jen na výslovné přání.

## 📡 Data a atribuce

Data pocházejí z veřejných tabulí **Správy železnic** – [provoz.spravazeleznic.cz/tabule](https://provoz.spravazeleznic.cz/tabule/), a odkaz na zdroj je proto v hlavním menu, hned vedle přehledu kláves. Projekt je neoficiální, není spojený se Správou železnic ani Českými drahami a data mohou být nepřesná nebo zpožděná; rozhodující je vždy tabule na nádraží.

Server stahuje stránku stanice nejvýš jednou za vteřinu (`CACHE_MS = 950`) a health kontrola jednou za 30 vteřin. Zdroj dat nemá být zatěžován víc, než je nutné.

## ⚠️ Omezení

- Parser závisí na struktuře HTML tabule SŽ; při změně webu ho zachytí testy.
- Kiosk režim (probuzení obrazovky, skrytí kurzoru, tep) funguje podle možností prohlížeče – wake lock některé prohlížeče nepovolí, hlavně mimo HTTPS.
- Tep kiosku je v paměti instance, takže není trvalý.
- Offline zobrazení používá poslední načtená data ze service workeru a je tak označené i v patičce.

## 👤 Autor

* **Matyáš Kiss** – [Instagram (@secrett.matyas)](https://www.instagram.com/secrett.matyas)
