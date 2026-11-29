# 🚆 Nádražní odjezdová a příjezdová tabule (`tabule-1`)

Webová aplikace simulující informační tabule Správy železnic v reálném čase. Umožňuje zobrazit aktuální odjezdy a příjezdy vlaků pro libovolnou železniční stanici v České republice v autentickém modro-zeleném vizuálu — bez ovládacího pultu, bez přihlašování a bez databáze.

Aplikace je stavěná jako **kiosková tabule**: otevřete adresu, vyberete stanici a necháte ji běžet. Data se obnovují každou vteřinu, tabule přežije krátké výpadky sítě i dat a sama se vzpamatuje.

Dokumentace má dvě úrovně. Kapitola [💡 Jak to funguje jednoduše](#-jak-to-funguje-jednoduše) je pro každého, kdo nikdy neprogramoval – vysvětluje bez zkratek, co se na obrazovce děje. Odborná část (architektura, API, parser, nasazení) následuje níž a zůstává v plném rozsahu.

---

## 📸 Ukázka

Odjezdová tabule v režimu kiosku: modrá varianta pro odjezdy, hodiny vpravo nahoře, žlutě jen očekávané časy a výluka pod vlakem, ke kterému patří.

![Odjezdová tabule Praha hlavní nádraží](docs/tabule.png)

Hlavní menu: výběr odjezdové nebo příjezdové tabule, hledání stanice, přehled kláves a dole schované „Stav a nastavení“.

![Hlavní menu tabule](docs/menu.png)

---

## 📑 Obsah

- 📑 [Obsah](#-obsah)
- 📸 [Ukázka](#-ukázka)
- ⚡ [Rychlý start](#-rychlý-start)
- ✨ [Hlavní funkce](#-hlavní-funkce)
- 💡 [Jak to funguje jednoduše](#-jak-to-funguje-jednoduše)
- 🏗️ [Jak to funguje](#️-jak-to-funguje)
- 🖥️ [Ovládání](#️-ovládání)
- ⚙️ [Nastavení a stav](#️-nastavení-a-stav)
- 🔗 [Adresa tabule (parametry v URL)](#-adresa-tabule-parametry-v-url)
- 📺 [Kiosk režim](#-kiosk-režim)
- 🔊 [Živé audio stanice](#-živé-audio-stanice)
- 📋 [Co tabule ukazuje](#-co-tabule-ukazuje)
- 🩺 [Chování při výpadku a prázdné tabuli](#-chování-při-výpadku-a-prázdné-tabuli)
- 💾 [Offline režim a cache](#-offline-režim-a-cache)
- 🔌 [API](#-api)
- 📈 [Monitoring](#-monitoring)
- ✅ [Testy](#-testy)
- 📁 [Struktura projektu](#-struktura-projektu)
- 🛠️ [Spuštění lokálně](#️-spuštění-lokálně)
- 🚀 [Nasazení](#-nasazení)
- 🔄 [Údržba a aktualizace](#-údržba-a-aktualizace)
- 🧯 [Řešení potíží](#-řešení-potíží)
- ❓ [Časté otázky](#-časté-otázky)
- 🧭 [Slovníček pojmů](#-slovníček-pojmů)
- ⚠️ [Omezení](#️-omezení)
- 📡 [Data a atribuce](#-data-a-atribuce)
- 👤 [Autor](#-autor)

---

## ⚡ Rychlý start

```bash
git clone <repo>            # nebo stačí složka s projektem
cd tabule
npm start                   # = node server.mjs → http://localhost:3000
```

Otevřete `http://localhost:3000`, zvolte odjezdy/příjezdy, napište začátek názvu stanice a potvrďte. Pro běh stačí **Node.js 18+**, žádné runtime závislosti. `npm install` je potřeba jen kvůli `wrangler`u, když chcete nasazovat na Cloudflare.

**Živá adresa:** https://tabule-two.vercel.app/ – tenhle projekt už běží jako hotová webová aplikace, nemusíte nic instalovat ani vytvářet účet; stačí přejít, vybrat stanici a vidět odjezdy/příjezdy. Ta adresa se vyvíjí přímo z tohoto repozitáře – pokud do něj přivedete změny, zobrazí se tam také.

Rovnou na konkrétní stanici: `http://localhost:3000/?key=3444&mode=dep` (Praha hlavní nádraží).

---

## ✨ Hlavní funkce

* **Výběr z kompletního seznamu stanic:** Rychlý vyhledávač s našeptávačem obsahujícím **2 689 stanic a zastávek** ze seznamu Správy železnic (s podporou ovládání šipkami a klávesou Enter). Hledání ignoruje diakritiku i velikost písmen, napřed nabízí stanice začínající hledaným textem.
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
* **Kolik se vejde, tolik se ukáže:** Na obrazovku se vejde 10 spojů, u velkých stanic až 14 – žádné stránkování, žádné převracení na další stranu.
* **Přežije výpadek:** Service worker drží poslední data i celou aplikaci v cache, tabule to v patičce přizná a dál se ptá, dokud data zase netečou.
* **Kiosk režim:** Probuzená obrazovka, skrytý kurzor, žádné vyskakovací okno při startu a tep pro monitoring.
* **Živé audio stanice:** ke stanici jde připojit odkaz na YouTube stream a tabule ho přehraje jen jako zvuk – video zůstává mimo obraz. Zvuk se spouští sám při otevření tabule stanice, hlasitost je v menu. Viz [Živé audio stanice](#-živé-audio-stanice).
* **Všechno jde z klávesnice:** `S`, `↑` `↓`, `Enter`, `Esc`, `F` a nastavení v menu ovladatelné `Tab`em a mezerníkem.

---

## 💡 Jak to funguje jednoduše

Tahle kapitola je pro toho, kdo nikdy nic neprogramoval. Nejsou v ní zkratky ani příkazy – jen lidsky, co se děje mezi otevřením adresy a rozsvícenou tabulí. Odborná verze následuje hned po ní a nic se v ní nemění.

### Tři postavy, které spolu mluví

Představte si tabuli jako výlohu, do které někdo pořád dopisuje nové spoje. Jsou na to potřeba tři:

| Kdo | Lidsky | V projektu |
| --- | --- | --- |
| **Prohlížeč** | To, co vidíte na obrazovce – Chrome, Edge, Firefox, Safari. Umí kreslit, obnovovat a pamatovat si věci, ale nesmí si sám číst cizí weby. | složka `public/` (HTML, CSS, JS) |
| **Náš server** | Prostředník neboli poslík. Malý program, který běží na internetu (nebo na vašem počítači) a smí stahovat cizí stránky. | `worker.js` na Cloudflare, nebo `server.mjs` lokálně |
| **SŽ** | Oficiální zdroj dat. Má webovou stránku určenou lidem, ne data pro programy. | `provoz.spravazeleznic.cz` |

Prohlížeč tedy nikdy neosloví SŽ přímo. Požádá náš server a ten mu pošle už hotový seznam spojů. Je to jako když nechcete stát frontu na nádraží: zavoláte kamarádovi, který tam je, a on vám řekne, co na tabuli svítí.

### Co se stane, když otevřete adresu

1. **Prohlížeč si stáhne tři soubory.** Jeden je kostra stránky (HTML), druhý barvy a písmo (CSS), třetí chování (JavaScript). Je to stejné jako stáhnout si z internetu obrázek – jen se z něj rovnou něco vykreslí.
2. **Zeptá se na seznam stanic.** Náš server mu pošle jména 2 689 stanic a zastávek. Z nich se skládá našeptávač, který ignoruje diakritiku.
3. **Vyberete stanici a režim.** Tabule si volbu nepamatuje – po zavření se příště otevře znovu výběr stanice. Pro kiosk se stanice dává přímo do adresy.
4. **Každou vteřinu se ptá: „co je nového?“** Ne načtením celé stránky, ale tichým dotazem na pozadí. Proto tabule nikdy neblikne ani nezmizí.
5. **Server se ptá SŽ nejvýš jednou za vteřinu.** I když má tabuli otevřenou pět lidí, SŽ dostane zhruba jeden dotaz. Odpověď si navíc chvíli pamatuje, aby se zdroj zbytečně nezatěžoval.
6. **Z odpovědi SŽ vytáhne řádky.** Oficiální stránka je určená lidem, takže je to tabulka v HTML. Náš kód z ní vyčte časy, vlak, cíl, kolej a výluky – a pošle je prohlížeči jako jednoduchá data.
7. **Prohlížeč překreslí tabuli.** Dorovná řádky, rozbliká čas, který právě platí, a posune řádky, když vlak zmizí.
8. **Když se nic nestane, jen se aktualizují hodiny.** Žádné načítání znovu, žádné vyskakovací okno.

### Co znamená „cache“, lidsky

Cache je papírek s posledním opsaným jízdním řádem. Když se data podaří stáhnout, opsaný papírek se obnoví. Když internet vypadne, tabule si papírek přečte a **řekne to nahlas** v patičce – nikdy nepředstírá, že jde o čerstvá data.

Stejný princip má i „paměť“ serveru: poslední odpověď drží chvilku, aby se SŽ neptal stokrát za minutu.

### Co je service worker, lidsky

Service worker je malý pomocník, kterého si prohlížeč uloží k sobě. Umí dvě věci:

- **podržet aplikaci**, aby se dala otevřít i bez internetu (a aby se nemusela pořád stahovat znovu),
- **podržet poslední data**, když spojení vypadne.

Díky němu jde tabuli „nainstalovat“ na plochu tabletu nebo telefonu a chovat se jako aplikace. Vyžaduje to adresu s **HTTPS** – na obyčejném `http://` ho prohlížeč nepovolí.

### Proč se po úpravě někdy nic nezmění

Prohlížeč je opatrný a drží si stažené soubory, aby byl rychlý. Když se tedy v projektu změní vzhled, musí se změnit i **číslo verze v odkazu** (`styles.css?v=16`). Prohlížeč vidí jiné číslo, takže si soubor stáhne znovu. Bez toho byste mohli mít na obrazovce měsíc starou verzi a divit se, proč se nic neprojevilo. Číslo verze je vidět i v menu v „Stav a nastavení“.

### Co z toho plyne pro vás

| Co chcete | Co udělat | Kapitola |
| --- | --- | --- |
| Jen se dívat na svoji stanici | Otevřít adresu tabule, vybrat stanici, nechat běžet | [🖥️ Ovládání](#️-ovládání) |
| Tabule na zdi nebo na tabletu | Přidat na plochu a zapnout kiosk režim | [📺 Kiosk režim](#-kiosk-režim) |
| Rovnou na jednu stanici | Napsat ji do adresy (`?key=3444`) | [🔗 Adresa tabule](#-adresa-tabule-parametry-v-url) |
| Spustit si to na svém počítači | Nainstalovat Node.js a spustit `npm start` | [🛠️ Spuštění lokálně](#️-spuštění-lokálně) |
| Změnit barvy nebo texty | Upravit tři soubory ve složce `public/` | [📁 Struktura projektu](#-struktura-projektu) |
| Dát to na internet | Nasadit na Cloudflare nebo Freebuff Sites | [🚀 Nasazení](#-nasazení) |

Nic z toho nepotřebuje účet, přihlášení ani databázi. Aplikace si v prohlížeči pamatuje jen hlasitost zvuku a vypínač animací – ne stanici.

---

## 🏗️ Jak to funguje

Prohlížeč nikdy nevolá web Správy železnic přímo. Stahuje a parsuje ho server, který prohlížeči posílá jen hotový JSON. Díky tomu funguje tabule i tam, kde by přímé volání zablokovalo CORS, a zdroj dat se zbytečně nezatěžuje.

```
┌──────────────────┐   1× za vteřinu     ┌───────────────────┐   max 1× za 950 ms   ┌──────────────────────────┐
│  prohlížeč       │ ──────────────────► │  server / Worker  │ ───────────────────► │  provoz.spravazeleznic.cz │
│  public/app.js   │ ◄────────────────── │  /api/board       │ ◄─────────────────── │  tabule stanice (HTML)   │
└──────────────────┘   hotový JSON        └───────────────────┘      HTML stránky    └──────────────────────────┘
        │                                          │
        │ service worker: poslední data v cache    │ board-parser.js: HTML → řádky tabule
        ▼                                          ▼
   offline zobrazení                          cache v paměti instance
```

Tři vrstvy:

1. **`public/` – frontend.** Statické HTML, CSS a JS bez frameworku. `app.js` se ptá na `/api/board`, vykresluje řádky, řeší blikání, fullscreen, wake lock a service worker.
2. **`board-parser.js` – parser.** Z HTML tabule SŽ vytáhne název stanice a řádky spojů. Je to samostatný modul, takže ho používá Worker i lokální server a testy ověřují přesně ten kód, který běží v provozu.
3. **`worker.js` / `server.mjs` – API.** Stahují stránku stanice, cachují ji (max jeden dotaz na stanici a režim za ~vteřinu) a vracejí JSON. Když stahování selže, vrátí poslední známý stav označený `stale: true`.

Doba odezvy: server drží odpověď 950 ms, takže i když se tabule ptá každou vteřinu, SŽ dostane maximálně zhruba jeden dotaz za vteřinu na stanici a režim — i když je otevřených tabulí víc.

---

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
| `←` `→` | v prvním kroku menu přepíná mezi odjezdy a příjezdy |
| `Esc` | zavře výběr bez změny (z kteréhokoli kroku) |
| `F` | celá obrazovka zapnout/vypnout |
| `Tab` | pohyb po prvcích menu, `mezerník` přepíná vypínač v „Stav a nastavení“ |

Po vybrání stanice se tabule rovnou zkusí přepnout do celé obrazovky (prohlížeč to může odmítnout, pokud nebyl klik nebo stisk klávesy). Volbu stanice ani režimu si tabule nepamatuje – po zavření se otevře znovu výběr stanice a pro kiosk se stanice předává v adrese.

Menu se při startu neotevírá, pokud jde o kiosk s přednastavenou stanicí (`?key=…&kiosk=1`).

---

## ⚙️ Nastavení a stav

Dole v hlavním menu je drobný odkaz **Stav a nastavení**. Nic nepřekáží, dokud ho nerozbalíte — pak ukáže:

| Údaj | Význam |
| --- | --- |
| **Verze** | verze buildu, čte se přímo z odkazu na `app.js?v=…`, takže se nemůže rozejít s nasazením |
| **Poslední data** | čas, kdy naposledy přišla čerstvá data ze SŽ, a jak jsou stará („právě teď“, „před 45 s“, „před 3 min“); dokud nic nedorazí, „zatím žádná“ |
| **Online / Offline** | zelená tečka = online, oranžová = offline; když data vrátí service worker z paměti, ukáže se „Offline · data z paměti“ |

Stav se obnovuje každou vteřinu, dokud je panel otevřený, a hned při přepnutí sítě.

Pod stavem je vypínač **Animace posunu řádků**. Zapnutý (výchozí) znamená plynulý FLIP posun, když vlak z tabule zmizí nebo přibude. Na slabším počítači nebo v prohlížeči, kde je posun trhaný, ho vypněte — tabule pak řádky jen přeskládá. Volba se pamatuje v prohlížeči (`cdTabule.anim.v1`).

Dokud si v menu nic nevyberete, řídí se posun **systémovým nastavením „omezit pohyb“** (`prefers-reduced-motion`). Kdo ho má v počítači nebo telefonu zapnuté, dostane tabuli bez animací rovnou a nemusí nic hledat.

---

## 🔗 Adresa tabule (parametry v URL)

Chování lze přednastavit v adrese – hodí se to pro zástupce na ploše, do kiosku nebo do plánovače úloh.

| Parametr | Význam | Příklad |
| --- | --- | --- |
| `key` | klíč stanice (jen číslice) | `?key=3444` (Praha hl.n.) |
| `mode` | `dep` odjezdy, `arr` příjezdy | `?key=3444&mode=arr` |
| `kiosk` | `1` = kiosk režim (nezobrazovat výběr při startu, hlásit se serveru) | `?key=3444&mode=dep&kiosk=1` |

Příklady:

```
https://<vaše tabule>/?key=3444                # Praha hl.n., odjezdy
https://<vaše tabule>/?key=3444&mode=arr       # Praha hl.n., příjezdy
https://<vaše tabule>/?key=3541&kiosk=1        # Přeštice, kiosk
```

Parametry v adrese mají přednost před uloženou volbou v prohlížeči; neplatný klíč (nečíselný) se ignoruje a použije se poslední uložená stanice.

Příklady klíčů: Praha hl.n. `3444`, Brno hl.n. `455`, Ostrava hl.n. `3145`, Plzeň hl.n. `3341`, Pardubice hl.n. `3223`, České Budějovice `626`, Přeštice `3541`. Celý seznam vrací `/api/stations`.

---

## 📺 Kiosk režim

V kiosk režimu (`kiosk=1`) se navíc:

- drží obrazovka probuzená (Screen Wake Lock, obnovuje se po přepnutí okna zpátky na tabuli),
- po třech vteřinách nečinnosti zmizí kurzor myši (pohyb myši, dotyk nebo klávesa ho vrátí; ve výběru stanice zůstává),
- výpadek dat přečká bez restartu a sám se vzpamatuje, jakmile data zase tečou,
- tabule se hlásí serveru (tep), takže `/api/health` ukáže, že zařízení opravdu běží.

Automatické spuštění prohlížeče po zapnutí zařízení je věc operačního systému, ne stránky:

- **Android / tablet:** aplikace pro kiosk (např. režim pevného zařízení) s adresou tabule.
- **Windows:** plánovač úloh při přihlášení, nebo shell místo `explorer.exe` s prohlížečem v kiosk režimu (`--kiosk`).
- **Raspberry Pi / Linux:** prohlížeč v kiosk režimu přes `systemd` nebo autostart v session.

Probuzení obrazovky i service worker vyžadují **HTTPS** (nebo `localhost`); na obyčejném `http://` je prohlížeč nepovolí a tabule poběží bez nich.

### Zvuk na kiosku bez kliknutí

Prohlížeč pustí zvuk bez gesta jen po předchozí interakci s doménou. Když se tabule otevře sama po zapnutí zařízení a nikdo na ni neklikne, živý stream zůstane ztlumený – tabule ho zkusí spustit znovu při prvním kliknutí nebo stisku klávesy.

Pro plně bezobslužný kiosk se to dá obejít spuštěním prohlížeče s vypnutou autoplay politikou:

```bash
chrome.exe --kiosk --autoplay-policy=no-user-gesture-required "https://tabule-two.vercel.app/?key=3444&mode=dep&kiosk=1"
```

Platí pro Chrome i Edge (u Edge `msedge.exe`, na Linuxu `google-chrome` nebo `chromium`). Vypnutá politika pustí zvuk i jiným stránkám, proto se hodí jen na zařízení, které slouží výhradně tabuli.

---

## 🔊 Živé audio stanice

Ke stanici lze připojit živý stream (webkamera, rozhlas, dopravní kanál) a tabule ho přehraje **jen jako zvuk**. Přehrávač zůstává mimo obraz, takže tabule vypadá pořád stejně.

Odkaz se vkládá do `public/app.js` do konstanty `STATION_AUDIO`; klíč je klíč stanice:

```js
const STATION_AUDIO = {
  '3444': { stream: 'https://www.youtube.com/watch?v=tmlE1ct0cYk', label: 'Praha hlavní nádraží' },
  '4485': { stream: 'https://www.youtube.com/watch?v=gRdT0HnAd4I', label: 'Ústí nad Orlicí' }
};
```

- Funguje odkaz `youtube.com/watch?v=…`, `youtu.be/…`, `youtube.com/live/…` i samotné ID videa.
- Zvuk se spouští **sám při otevření tabule stanice** – u odjezdové i příjezdové tabule. Na tabuli ani v menu není žádné tlačítko pro jeho zapínání; u stanic bez odkazu se nehraje nic.
- Vysílání se vybírá **podle otevřené tabule**: přechod na jinou stanici staré vysílání zastaví a spustí její. Když má stanice jiné vysílání pro odjezdy a příjezdy, stačí místo `stream` použít klíče `dep` a `arr`.
- Zvuk nezačne rázem: při vstupu na tabuli **plynule zesílí z ticha** na nastavenou hlasitost (zhruba 2,5 vteřiny), takže kiosk nepráskne do ticha.
- **Hlasitost** se nastavuje v menu v části „Stav a nastavení“ a jde upravit **vždy, i u stanice bez vysílání** – nastavení platí pro každou stanici, která stream má, a tabule si ji pamatuje v prohlížeči. Nula znamená ticho.
- Když stream nejde přehrát (blokované přehrávání, zakázané vkládání, nedostupný stream), ukáže menu u hlasitosti hlášku s důvodem – ticho na kiosku tak nevypadá jako chyba tabule. Když zvuk zablokuje prohlížeč, tabule ho zkusí spustit znovu při prvním kliknutí nebo stisku klávesy.
- Stream musí být veřejný a mít povolené vkládání (embed); neveřejný nebo zakázaný stream se nepřehraje.

---

## 📋 Co tabule ukazuje

### Odjezdy

| # | Sloupec | Anglicky | Obsah |
| --- | --- | --- | --- |
| 1 | Pravidelný | Time | plánovaný čas odjezdu |
| 2 | Očekávaný | Estimated | očekávaný čas, žlutě při zpoždění |
| 3 | Vlak | Train | číslo a kategorie, pod ním dopravce |
| 4 | Linka | Line | označení linky, je-li |
| 5 | Cíl | Destination | cílová stanice |
| 6 | přes | Via | nácestné stanice |
| 7 | Kolej | Platform | kolej / nástupiště |

### Příjezdy

| # | Sloupec | Anglicky | Obsah |
| --- | --- | --- | --- |
| 1 | Ze směru | From | odkud vlak přijíždí |
| 2 | Linka | Line | označení linky, je-li |
| 3 | Pravidelný | Time | plánovaný čas příjezdu |
| 4 | Očekávaný | Estimated | očekávaný čas, žlutě při zpoždění |
| 5 | Vlak | Train | číslo a kategorie, pod ním dopravce |
| 6 | Kolej | Platform | kolej / nástupiště |

### Pravidla zobrazení

* **Počet řádků:** 10 spojů na běžné stanici, 14 na velké (když SŽ pro stanici posílá aspoň 16 spojů). Vejde-li se na obrazovku méně, ukáže se méně; pokud řádky obrazovku vyplňují, roztáhnou se do její výšky.
* **Zpoždění:** očekávaný čas se objeví jen když se liší od pravidelného, a to žlutě.
* **Blikání:** bliká čas, který právě platí — při zpoždění ten očekávaný — a to od **3 minut** před ním až do zmizení spoje. Všechny časy blikají ve stejné fázi, kterou určují hodiny.
* **Výluky:** řádek přes celou šířku pod vlakem, ke kterému patří.
* **Posun řádků:** když vlak zmizí, zbývající se plynule posunou nahoru (FLIP). Vypnout to jde v menu.
* **Hodiny:** vpravo nahoře, v českém pásmu `Europe/Prague`, se blikající dvojtečkou ve stejné fázi jako tabule.

---

## 🩺 Chování při výpadku a prázdné tabuli

Data ze SŽ občas vypadnou. Aplikace to neřeší panikou ani prázdnou obrazovkou:

* **Krátký výpadok do minuty** se nehlásí vůbec — takové mezery jsou běžné.
* **Delší výpadek** ukáže v patičce `Výpadek dat – zobrazen poslední stav · HH:MM:SS`; poslední data zůstávají na tabuli.
* **Data ze SŽ nejdou vůbec:** `Data ze SŽ se nenačítají · HH:MM:SS`.
* **Prohlížeč je offline:** `Offline – poslední načtená data · HH:MM:SS`, data dodá service worker z cache.

Prázdná tabule má vlastní hlášky, aby se daly rozlišit:

| Stav | Co tabule napíše |
| --- | --- |
| ještě nic nedorazilo | „Načítám odjezdy…“ (nebo „příjezdy“) |
| stanice zrovna žádné spoje nemá | „V tuto chvíli nejsou žádné odjezdy.“ + „Tabule se aktualizuje každou vteřinu, spoj se objeví sám.“ |
| data se nedaří načíst a nic není k dispozici | „Data ze SŽ se nenačítají“ + „Zkouším to dál · naposledy HH:MM:SS“ |
| není vybraná stanice | „Vyberte stanici pro zobrazení tabule.“ |

Sloupce, hodiny ani patička přitom nemizí a tabule se ptá dál každou vteřinu. Žádné automatické obnovování stránky — to by jen zbytečně zatěžovalo SŽ i prohlížeč.

---

## 💾 Offline režim a cache

`public/sw.js` je service worker se dvěma cache:

| Cache | Co drží | Strategie |
| --- | --- | --- |
| `tabule-shell-v16` | HTML, CSS, JS, ikony, manifest | při instalaci předcachuje, při požadavku nejdřív síť (nová verze se projeví), z cache jen při výpadku |
| `tabule-data-v16` | poslední odpovědi `/api/board` a `/api/stations` | nejdřív síť, při chybě poslední data + hlavička `X-Tabule-Offline: 1` |

Podle hlavičky `X-Tabule-Offline` tabule pozná, že data nejsou čerstvá, a napíše to do patičky i do „Stav a nastavení“. Při aktivaci nové verze se staré cache smažou.

**Proč jsou soubory verzované (`styles.css?v=16`):** první verze service workeru držela staré `app.js` a `styles.css` a změny se v prohlížeči neprojevovaly. Proto se při každé změně zvedá číslo verze v `index.html` i v `sw.js` — prohlížeč si tak vynutí nový soubor a stará cache se zahodí.

---

## 🔌 API

Všechno vrací JSON s `Cache-Control: no-store`. Worker navíc posílá `Access-Control-Allow-Origin: *`.

| Cesta | Odpověď |
| --- | --- |
| `GET /api/board?key=3444&mode=dep` | `{ key, station, rows: [...], fetchedAt, stale }` |
| `GET /api/stations` | mapa klíč → název stanice (2 689 položek) |
| `GET /api/health` | stav tabule, `200` když data tečou, `503` když ne |

### `/api/board`

| Parametr | Povinný | Význam |
| --- | --- | --- |
| `key` | ano | klíč stanice, jen číslice; jinak `400` |
| `mode` | ne | `dep` (výchozí) nebo `arr` |
| `kiosk` | ne | `1`/`true`/`yes` = zaznamenat tep kiosku pro `/api/health` |

Příklad odpovědi:

```json
{
  "key": "3444",
  "station": "Praha hlavní nádraží",
  "rows": [
    {
      "time": "13:06",
      "expected": "13:12",
      "train": "R 1234",
      "carrier": "České dráhy",
      "line": "",
      "dest": "Plzeň hl.n.",
      "via": "Beroun – Rokycany",
      "platform": "4",
      "note": ""
    }
  ],
  "fetchedAt": 1732700000000,
  "stale": false
}
```

Pole řádku: `time`, `expected`, `train`, `carrier`, `line`, `platform`, `note` a podle režimu `dest` + `via` (odjezdy) nebo `origin` (příjezdy). Prázdný řádek s výlukou má jen `note`.

Když se stahování nepodaří a existuje předchozí odpověď, vrátí se stejná data s `stale: true` a `error`; když není co vrátit, přijde `502` s chybou.

### `/api/health`

Nedělá jen „žiju“ – jednou za 30 vteřin opravdu zkusí stáhnout tabuli Prahy hlavního nádraží a podle výsledku vrátí stav:

```json
{
  "ok": true,
  "stations": 2689,
  "source": { "ok": true, "ms": 210, "station": "Praha hlavní nádraží", "rows": 24 },
  "kiosk": { "at": 1732700000000, "key": "3444", "mode": "dep", "ageSec": 4, "agent": "..." }
}
```

| Pole | Význam |
| --- | --- |
| `ok` | `true` = data ze SŽ opravdu tečou (jinak `503`) |
| `stations` | počet stanic v seznamu |
| `source.ok`, `source.ms` | výsledek a doba poslední kontroly |
| `source.station`, `source.rows` | co se podařilo stáhnout |
| `source.error` | chyba, když kontrola selhala |
| `kiosk` | poslední tep kiosku, nebo `null` |

`kiosk` je `null`, dokud se žádná tabule v kiosk režimu neozvala. Tep se ukládá do paměti instance, takže se po restartu nebo nasazení ztratí a u víc instancí ukazuje jen tu, která odpověděla – pro osobní tabuli to stačí.

---

## 📈 Monitoring

Data ze SŽ občas vypadnou, proto je snadné hlídat, jestli tabule opravdu žije. Na hlídání stačí cokoli, co umí GET na `/api/health` a rozumí stavovým kódům.

- **UptimeRobot / healthchecks.io** – adresa `https://<vaše tabule>/api/health`, kontrola každých 5 minut; `503` berme jako výpadek. Upozornění pak chodí e-mailem nebo na telefon.
- **`monitor.mjs`** – lokální hlídač bez závislostí:

  ```bash
  node monitor.mjs https://tabule.example.com        # každou minutu
  node monitor.mjs https://tabule.example.com --every 300
  node monitor.mjs --once                            # jeden pokus, kód 0/1
  ```

  Při výpadku vypíše `CHYBA …`, pípne a po pěti minutách bez tebu upozorní, že se kiosk neozval. S `--once` vrátí nenulový kód, takže se dá dát do plánovače úloh (Windows Task Scheduler, cron).

Ve „Stav a nastavení“ v menu je navíc vidět totéž z pohledu tabule: kdy naposledy přišla data a jestli je zařízení online.

---

## ✅ Testy

```bash
npm test
```

Testy běží nad uloženými stránkami z reálného webu SŽ (`tests/fixtures/praha-dep.html`, `praha-arr.html`, `prestice-dep.html`) a nad několika ručně sestavenými případy, které v živých datech nejsou vždy – výluka pod vlakem, výluka před prvním vlakem, neplatný čas, málo buněk, entity, dlouhá pomlčka. Ověřují se názvy stanic, pořadí sloupců u odjezdů a příjezdů, zpoždění i to, že v datech nezůstane kus HTML.

Každý push na `main` (a každý pull request) navíc projde **GitHub Actions** (`.github/workflows/ci.yml`): syntaxe frontendu, kontrola verzí a testy. Když se rozbije parser nebo se rozejde `?v=` s `VERSION`, pozná to CI, ne až prázdná tabule na zdi. Lokálně totéž spustí `npm run check && npm test`.

Když se změní web SŽ, nejdřív se aktualizují vzorky a pak se podle nich opraví parser:

```bash
UA='Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36'
curl -A "$UA" 'https://provoz.spravazeleznic.cz/tabule/Pages/StationTable.aspx?Key=3444'       -o tests/fixtures/praha-dep.html
curl -A "$UA" 'https://provoz.spravazeleznic.cz/tabule/Pages/StationTable.aspx?Key=3444&Arr=1' -o tests/fixtures/praha-arr.html
curl -A "$UA" 'https://provoz.spravazeleznic.cz/tabule/Pages/StationTable.aspx?Key=3541'       -o tests/fixtures/prestice-dep.html
```

Na strojích, kde chybí kořenový certifikát, jde `curl` spustit s `-k`; lokální server má stejný fallback (jednou zkusí ověření TLS vypnout).

---

## 📁 Struktura projektu

```
.
├── README.md               tato dokumentace
├── .github/workflows/      CI na GitHub Actions
│   └── ci.yml              syntaxe frontendu, kontrola verzí, testy parseru
├── board-parser.js         parser HTML tabule SŽ – používá ho Worker i lokální server
├── stations-data.js        seznam stanic pro Worker (ES modul)
├── stations.json           stejný seznam pro lokální server (JSON)
├── worker.js               Cloudflare Worker: /api/* + statické soubory
├── server.mjs              lokální server (Node, bez závislostí)
├── monitor.mjs             hlídač /api/health
├── scripts/                pomocné skripty pro vývoj
│   └── check-version.mjs   hlídá souhlas ?v= v index.html a VERSION v sw.js
├── package.json            skripty start/check/test/monitor + wrangler
├── package-lock.json       uzamčené verze závislostí (jen wrangler)
├── deploy.json             manifest pro nasazení (Freebuff Sites)
├── wrangler.toml           konfigurace pro Cloudflare Workers
├── .gitignore              ignoruje node_modules a lokální soubory
├── public/                 samotná tabule (jediná veřejná část)
│   ├── index.html          kostra tabule + hlavní menu
│   ├── app.js              logika: polling, vykreslení, blikání, klávesy, nastavení
│   ├── styles.css          vzhled odjezdů (modrá) a příjezdů (zelená)
│   ├── sw.js               service worker – offline cache
│   ├── manifest.webmanifest PWA manifest (ikona na plochu, celoobrazovkový režim)
│   ├── favicon.svg         vektorová ikona (prohlížeče)
│   ├── favicon-32.png      32px ikona pro kartu prohlížeče
│   └── favicon-180.png     180px ikona pro přidání na plochu (iOS)
├── tests/                  testy parseru
│   ├── parse.test.mjs      testy nad reálnými i ručně sestavenými vzorky
│   └── fixtures/           uložené stránky ze SŽ
│       ├── praha-dep.html  Praha hl.n., odjezdy
│       ├── praha-arr.html  Praha hl.n., příjezdy
│       └── prestice-dep.html Přeštice, odjezdy
├── docs/                   snímky obrazovky pro tuto dokumentaci
│   ├── tabule.png          náhled odjezdové tabule
│   └── menu.png            náhled hlavního menu
└── artifacts/              náhledy obrazovek a ikon z vývoje (do aplikace nevstupují)
```

Do prohlížeče se dostane jen obsah `public/`; zbytek jsou serverové soubory, testy a dokumentace.

---

## 🛠️ Spuštění lokálně

Potřebujete Node.js 18 nebo novější.

```bash
npm install          # jen kvůli wrangleru pro nasazení, pro běh stačí Node
npm start            # = node server.mjs, běží na http://localhost:3000
```

Server stahuje stránku tabule ze SŽ, parsuje ji a posílá prohlížeči jen hotový JSON. Prohlížeč tedy nikdy nevolá cizí web přímo a stránka funguje i tam, kde by ji jinak zablokovalo CORS.

Port jde změnit proměnnou `PORT`:

```bash
PORT=8080 npm start
```

Statické soubory se servírují z `public/` s `Cache-Control: no-cache` (vývoj), API vždy s `no-store`. Server chrání i proti cestě mimo `public/`.

### 🧰 Když jste to nikdy nedělali

Následující postup nevyžaduje žádné programování – jen trpělivost a tři kliknutí navíc. Terminál je okno, do kterého se píšou příkazy místo klikání; nic v něm nemůže „rozbít“ počítač, jen se případně vypíše chyba, kterou jde opravit.

1. **Nainstalujte Node.js.** Otevřete [nodejs.org](https://nodejs.org), stáhněte verzi označenou **LTS** a proklikejte se instalací (u Windows zaškrtněte „Add to PATH“, ostatní volby nechte být).
2. **Otevřete terminál.** Windows: Start → napište `PowerShell` → Enter. macOS: Spotlight (`⌘+mezerník`) → `Terminál`. Linux: `Ctrl+Alt+T`.
3. **Ověřte instalaci.** Napište `node -v` a Enter. Musí se objevit číslo `v18` nebo vyšší; pokud ne, restartujte počítač a zkuste to znovu.
4. **Stáhněte projekt.** Na GitHubu zelené tlačítko **Code → Download ZIP**, pak archiv rozbalte (nechte si ho ve složce, kterou najdete – např. na ploše). Kdo má Git, může místo toho napsat `git clone https://github.com/matyaskiss1258/tabule.git`.
5. **Přejděte do složky.** Napište `cd ` (s mezerou) a pak přetáhněte rozbalenou složku do okna terminálu – cesta se doplní sama. Enter.
6. **(Nepovinné) doinstalujte nástroje.** `npm install` stáhne `wrangler` pro nasazení. Pro samotné spuštění ho nepotřebujete, takže tenhle krok můžete přeskočit.
7. **Spusťte tabuli.** `npm start` a počkejte na řádek s adresou. Do prohlížeče napište `http://localhost:3000`.
8. **Ukončete ji.** V terminálu `Ctrl+C`. Zavřením okna terminálu se server také zastaví – to je správně.

Když se něco nepovede, nejčastější hlášky znamenají tohle:

| Hláška | Co to je | Řešení |
| --- | --- | --- |
| `node: command not found` / `'node' is not recognized` | Node.js není nainstalovaný nebo se po instalaci neobnovil terminál | zavřít a otevřít terminál znovu, případně restartovat |
| `EADDRINUSE` | port 3000 už někdo používá | `PORT=8080 npm start` a otevřít `http://localhost:8080` |
| `Cannot find module` | příkaz se spustil v jiné složce | krok 5, `cd` do složky s projektem |
| `npm ERR!` při `install` | chybí internet nebo se nepodařilo stáhnout `wrangler` | zkontrolovat připojení; pro běh tabule není `npm install` potřeba |

Když tabule běží na vašem počítači, vidíte ji jen vy. Aby ji viděli ostatní, musí se nasadit – viz [🚀 Nasazení](#-nasazení).

---

## 🚀 Nasazení

Aplikaci lze nasadit, nikoliv jen zkusit. Ta na https://tabule-two.vercel.app/ už běží jako hotový projekt, ale pro vlastní zařízení (kiosk, celá obrazovka, vlastní styl) je potřeba nasadit svůj kód:

* **Cloudflare Workers** (doporučeno, zdarma, trvalý provoz): `worker.js` obsahuje stejnou logiku jako `server.mjs`; nasadí se jedním příkazem `npx wrangler deploy`.
* **Vlastní server**: stačí `node server.mjs` za HTTPS reverzní proxy (Caddy, nginx). HTTPS je potřeba kvůli service workeru a wake locku.
* **Freebuff Sites**: `deploy.json` je hotový manifest (`worker.js`, `board-parser.js`, `stations-data.js`, statické soubory z `public/`, `compatibilityDate`). Nasazuje se přes `sites_deploy` s tímto manifestem; doména se publikuje jen na výslovné přání. Aktuální preview: `https://tabule-yxdoxc-preview.freebuff.site`.

Aplikace nepotřebuje žádné klíče, tajemství ani databázi.

---

## 🔄 Údržba a aktualizace

Když se mění frontend (`app.js`, `styles.css`, `index.html`, ikony), je potřeba zvednout verzi, jinak si prohlížeč může držet starý soubor:

1. v `public/index.html` změnit `styles.css?v=N` a `app.js?v=N`,
2. v `public/sw.js` změnit `const VERSION = 'vN'` a stejné odkazy v `SHELL`,
3. spustit `npm run check` (syntaxe + soulad verzí), pak `npm test`,
4. nasadit (wrangler / Freebuff Sites) a ověřit, že stránka servíruje nové `?v=`.

Číslo verze se v menu zobrazuje samo (čte se z odkazu na `app.js`), takže je hned vidět, co na zařízení běží.

Když se změní web SŽ, postupujte podle části [Testy](#testy): aktualizovat vzorky, opravit `board-parser.js`, projít testy.

---

## 🧯 Řešení potíží

| Problém | Příčina a řešení |
| --- | --- |
| Po nasazení se neprojevují změny | Stará cache service workeru. Zkontrolujte, že jste zvedli `?v=` v `index.html` i `VERSION` v `sw.js`, a obnovte stránku tvrdě (`Ctrl+F5`). |
| „Seznam stanic se nepodařilo načíst“ | Stránka běží bez serveru (otevřená jako soubor) nebo spadl `server.mjs`. Spusťte `npm start` a otevřete `http://localhost:3000`. |
| `/api/health` vrací `503` | Data ze SŽ se právě nedaří stáhnout; tabule dál zobrazuje poslední stav. Zkontrolujte `source.error`. |
| Tabule je prázdná s hláškou „V tuto chvíli nejsou žádné odjezdy.“ | Stanice v tuto chvíli žádné spoje nemá (nebo je SŽ neposílá). Tabule se ptá dál, spoj se objeví sám. |
| Nejde zapnout celá obrazovka | Prohlížeč fullscreen povolí jen po kliknutí nebo stisku klávesy; zkuste `F` nebo tlačítko v menu. |
| Obrazovka se vypíná | Wake lock vyžaduje HTTPS a podporu prohlížeče; mimo HTTPS ho prohlížeč nepovolí. |
| Kiosk se v `/api/health` nehlásí | V adrese chybí `kiosk=1`, nebo tabule neposílá požadavky (spadl server, zavřená stránka). |
| Posun řádků je trhaný | Vypněte „Animace posunu řádků“ v „Stav a nastavení“ v hlavním menu. |
| Časy nesedí s tabulí na nádraží | Data jsou z veřejné tabule SŽ a mohou být zpožděná; rozhodující je vždy tabule na nádraží. |

---

## ❓ Časté otázky

Otázky, které napadnou každého, kdo se na tabuli poprvé podívá – bez ohledu na to, jestli programuje.

**Musím něco instalovat, když se chci jen dívat?**
Ne. Stačí otevřít adresu v prohlížeči. Instalace se týká jen toho, kdo chce tabuli provozovat na vlastním počítači nebo si upravit vzhled.

**Funguje to na telefonu a tabletu?**
Ano, tabule je stavěná na výšku i na šířku obrazovky. V prohlížeči ji lze přidat na plochu a spouštět jako aplikaci.

**Proč se časy občas liší od tabule na nádraží?**
Data jsou z veřejné tabule SŽ, která se sama obnovuje později než ta na nádraží. Rozhodující je vždy tabule přímo na nádraží; tahle aplikace je jen pohodlná kopie.

**Kolik to stojí?**
Nic. Provoz na Cloudflare Workers i na Freebuff Sites je v tomto rozsahu zdarma a zdroj dat je veřejný. Nejsou potřeba žádné klíče ani platby.

**Ukládá aplikace moje data?**
Ne. Nemá přihlašování, databázi ani cookies pro sledování. V prohlížeči si pamatuje jen hlasitost zvuku a vypínač animací posunu; stanici ani režim ne.

**Proč tabule po chvíli ztmavne nebo se vypne?**
To dělá operační systém nebo spořič, ne aplikace. V kiosk režimu na HTTPS se obrazovka drží probuzená, ale i to může prohlížeč odmítnout.

**Můžu mít otevřených víc tabulí najednou?**
Ano. Každé okno je samostatná tabule a server díky cache posílá SŽ pořád jen zhruba jeden dotaz za vteřinu na stanici.

**Proč se po úpravě souborů nic neprojeví?**
Prohlížeč si drží starou verzi. Zvedněte `?v=` v `index.html` a `VERSION` v `sw.js`, pak obnovte stránku tvrdě (`Ctrl+F5`).

**Co když SŽ změní svůj web?**
Přestane fungovat čtení dat, ale aplikace to pozná – testy nad uloženými stránkami ukážou, co se změnilo. Postup je v [🔄 Údržba a aktualizace](#-údržba-a-aktualizace).

**Můžu přidat stanici, která v seznamu chybí?**
Seznam je statický soubor ze SŽ. Stačí ho aktualizovat podle kapitoly [🔄 Údržba a aktualizace](#-údržba-a-aktualizace); zbytek aplikace se nemění.

---

## 🧭 Slovníček pojmů

Pro rychlé dohledání, když někde v textu narazíte na slovo, které neznáte. Prostřední sloupec je vysvětlení pro člověka, pravý sloupec říká, kde se to v projektu potká.

| Pojem | Lidsky | V projektu |
| --- | --- | --- |
| **soubor / složka** | Jednotlivý dokument a šanon, do kterého se ukládají. | `public/app.js` je soubor ve složce `public` |
| **repozitář (repo)** | Složka s projektem, která si pamatuje všechny změny. | GitHub `matyaskiss1258/tabule` |
| **Git** | Nástroj, který změny zaznamenává a umí se k nim vrátit. | historie commitů |
| **commit** | Uložená poznámka „takhle to vypadalo v tuto chvíli“. | např. `b74af38` |
| **push** | Odeslání commitů z počítače na GitHub. | `git push` |
| **GitHub** | Web, kde repozitář leží a kde je i tahle dokumentace. | stránka projektu |
| **terminál** | Okno, do kterého se píšou příkazy místo klikání. | PowerShell, Terminál, bash |
| **příkaz** | Řádek napsaný v terminálu, který něco udělá. | `npm start` |
| **Node.js** | Program, který umí spustit JavaScript i mimo prohlížeč. | pohání `server.mjs` |
| **npm** | „App store“ pro vývojáře – stahuje cizí knihovny. | `npm install`, `npm test` |
| **závislost** | Cizí knihovna, kterou projekt používá. | jediná: `wrangler` (na nasazení) |
| **klient / server** | Ten, kdo se ptá (prohlížeč) / ten, kdo odpovídá (náš program). | `app.js` ↔ `/api/board` |
| **HTML** | Kostra stránky – co kde je. | `public/index.html` |
| **CSS** | Vzhled – barvy, písmo, rozměry. | `public/styles.css` |
| **JavaScript** | Chování – co se má stát po kliknutí nebo po vteřině. | `public/app.js` |
| **JSON** | Data zapsaná jako text, čitelná pro lidi i programy. | odpověď `/api/board` |
| **API** | Výdejní okénko serveru: pošlete dotaz, dostanete data. | `/api/*` |
| **endpoint** | Konkrétní adresa v API. | `/api/board`, `/api/health` |
| **HTTP stavový kód** | Číslo, kterým server řekne, jak to dopadlo. `200` = dobře, `400` = špatný dotaz, `502`/`503` = zdroj zlobí. | odpovědi API |
| **cache** | Paměť na poslední odpovědi, aby se nic nestahovalo dvakrát. | 950 ms v serveru, `tabule-data-v16` v prohlížeči |
| **service worker** | Pomocník uložený v prohlížeči, který drží aplikaci a data i bez internetu. | `public/sw.js` |
| **PWA** | Web, který se chová jako aplikace – ikona na ploše, celá obrazovka. | `manifest.webmanifest` |
| **HTTPS** | Adresa se zámkem. Bez ní prohlížeč nepovolí offline režim ani probuzení obrazovky. | nasazení |
| **CORS** | Pravidlo prohlížeče: stránka nesmí číst data z cizí adresy. Proto existuje náš server. | důvod `worker.js` |
| **deploy / nasazení** | Nahrání projektu na internet, aby běžel pořád. | `wrangler deploy`, Freebuff Sites |
| **lokálně** | Na vašem počítači, dostupné jen vám. | `http://localhost:3000` |
| **cloud / Worker** | Cizí počítač, který běží nonstop a odpovídá komukoli. | Cloudflare Workers |
| **parser** | Kód, který z HTML vytáhne užitečná data. | `board-parser.js` |
| **polling** | Opakované dotazování v pravidelném intervalu. | každou vteřinu |
| **FLIP animace** | Trik, kterým se řádky plynule posunou místo skokového přeskládání. | jde vypnout v menu |
| **wake lock** | Zákaz vypnutí obrazovky, dokud je tabule otevřená. | kiosk režim |
| **kiosk** | Režim „jen se dívat“ – bez menu, s probuzenou obrazovkou. | `?kiosk=1` |

---

## ⚠️ Omezení

- Parser závisí na struktuře HTML tabule SŽ; při změně webu ho zachytí testy.
- Kiosk režim (probuzení obrazovky, skrytí kurzoru, tep) funguje podle možností prohlížeče – wake lock některé prohlížeče nepovolí, hlavně mimo HTTPS.
- Tep kiosku je v paměti instance, takže není trvalý a u víc instancí ukazuje jen tu, která odpověděla.
- Offline zobrazení používá poslední načtená data ze service workeru a je tak označené i v patičce.
- Cache v paměti instance (Worker i server) se po restartu vyprázdní; první dotaz po restartu tedy jde vždy na SŽ.
- Aplikace je jednostránková a bez přihlašování – kdokoli s adresou vidí stejnou tabuli.
- Seznam stanic je statický soubor; nová zastávka se objeví až po aktualizaci `stations.json` a `stations-data.js`.

---

## 📡 Data a atribuce

Data pocházejí z veřejných tabulí **Správy železnic** – [provoz.spravazeleznic.cz/tabule](https://provoz.spravazeleznic.cz/tabule/), a odkaz na zdroj je proto v hlavním menu, hned vedle přehledu kláves. Projekt je neoficiální, není spojený se Správou železnic ani Českými drahami a data mohou být nepřesná nebo zpožděná; rozhodující je vždy tabule na nádraží.

Server stahuje stránku stanice nejvýš jednou za vteřinu (`CACHE_MS = 950`) a health kontrola jednou za 30 vteřin. Zdroj dat nemá být zatěžován víc, než je nutné.

---

## 👤 Autor

* **Matyáš Kiss** – [Instagram (@secrett.matyas)](https://www.instagram.com/secrett.matyas)

---

## 📄 Licence a komunita

Kód je uvolněn pod licencí **MIT** – viz soubor [`LICENSE`](LICENSE). Příspěvky jsou vítány: viz [`CONTRIBUTING.md`](CONTRIBUTING.md). Problémy s chováním řeší [`CODE_OF_CONDUCT.md`](CODE_OF_CONDUCT.md), bezpečnostní zranitelnosti prosím hlaste podle [`SECURITY.md`](SECURITY.md) (ne veřejně).
