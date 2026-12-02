# 🚆 Tabule – odjezdy a příjezdy vlaků

[![CI](https://github.com/matyaskiss1258/tabule/actions/workflows/ci.yml/badge.svg)](https://github.com/matyaskiss1258/tabule/actions/workflows/ci.yml)
[![Nejnovější vydání](https://img.shields.io/github/v/release/matyaskiss1258/tabule?label=vyd%C3%A1n%C3%AD)](https://github.com/matyaskiss1258/tabule/releases/latest)

**Živá aplikace:** https://tabule-two.vercel.app/ · **Vydání:** [github.com/matyaskiss1258/tabule/releases](https://github.com/matyaskiss1258/tabule/releases)

Webová aplikace simulující informační tabule Správy železnic v reálném čase. Umožňuje zobrazit aktuální odjezdy a příjezdy vlaků pro libovolnou železniční stanici v České republice v autentickém modro-zeleném vizuálu — bez ovládacího pultu, bez přihlašování a bez databáze.

Umí i **živý zvuk stanice** (např. Praha hlavní nádraží nebo Ústí nad Orlicí) a rozdělení na **menu na monitoru počítače a panel na druhé obrazovce**.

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
- 🖥️ [Dva monitory: menu a panel](#️-dva-monitory-menu-a-panel)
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
- 🚦 [Vydání](#-vydání)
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

Otevřete `http://localhost:3000`, zvolte odjezdy/příjezdy, napište začátek názvu stanice a potvrďte. Pro běh stačí **Node.js 18+** a žádné závislosti – `npm install` není potřeba.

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
* **Kiosk režim:** Probuzená obrazovka, skrytý kurzor, žádné vyskakovací okno při startu a tep pro monitoring. Když kiosk 10 minut nedostane čerstvá data, sám se reloadne.
* **Dvě obrazovky (menu + panel):** menu zůstane na monitoru počítače a tabule běží v samostatném okně na rozšířené obrazovce. Panel se ovládá z menu bez reloadu, nová stanice se v něm plynule rozsvítí, po zavření menu zčerná a po jeho otevření se s ním zase spáruje. Viz [Dva monitory](#️-dva-monitory-menu-a-panel).
* **Živé audio stanice:** ke stanici jde připojit odkaz na YouTube stream a tabule ho přehraje jen jako zvuk – video zůstává mimo obraz. Zvuk se spouští sám při otevření tabule stanice, plynule zesílí na uloženou hlasitost a když stream spadne, tabule ho zkusí sama obnovit. Hlasitost jde měnit v menu i **přímo na tabuli** a stav vysílání je vidět v menu. Viz [Živé audio stanice](#-živé-audio-stanice).
* **Všechno jde z klávesnice:** `S`, `↑` `↓`, `Enter`, `Esc`, `F` a nastavení v menu ovladatelné `Tab`em a mezerníkem.

---

## 💡 Jak to funguje jednoduše

Tahle kapitola je pro toho, kdo nikdy nic neprogramoval. Nejsou v ní zkratky ani příkazy – jen lidsky, co se děje mezi otevřením adresy a rozsvícenou tabulí. Odborná verze následuje hned po ní a nic se v ní nemění.

### Tři postavy, které spolu mluví

Představte si tabuli jako výlohu, do které někdo pořád dopisuje nové spoje. Jsou na to potřeba tři:

| Kdo | Lidsky | V projektu |
| --- | --- | --- |
| **Prohlížeč** | To, co vidíte na obrazovce – Chrome, Edge, Firefox, Safari. Umí kreslit, obnovovat a pamatovat si věci, ale nesmí si sám číst cizí weby. | složka `public/` (HTML, CSS, JS) |
| **Náš server** | Prostředník neboli poslík. Malý program, který běží na internetu (nebo na vašem počítači) a smí stahovat cizí stránky. | `server.mjs` (na Vercelu i lokálně) |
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

Prohlížeč je opatrný a drží si stažené soubory, aby byl rychlý. Když se tedy v projektu změní vzhled, musí se změnit i **číslo verze v odkazu** (`styles.css?v=26`). Prohlížeč vidí jiné číslo, takže si soubor stáhne znovu. Bez toho byste mohli mít na obrazovce měsíc starou verzi a divit se, proč se nic neprojevilo. Číslo verze je vidět i v menu v „Stav a nastavení“.

### Co z toho plyne pro vás

| Co chcete | Co udělat | Kapitola |
| --- | --- | --- |
| Jen se dívat na svoji stanici | Otevřít adresu tabule, vybrat stanici, nechat běžet | [🖥️ Ovládání](#️-ovládání) |
| Tabule na zdi nebo na tabletu | Přidat na plochu a zapnout kiosk režim | [📺 Kiosk režim](#-kiosk-režim) |
| Rovnou na jednu stanici | Napsat ji do adresy (`?key=3444`) | [🔗 Adresa tabule](#-adresa-tabule-parametry-v-url) |
| Spustit si to na svém počítači | Nainstalovat Node.js a spustit `npm start` | [🛠️ Spuštění lokálně](#️-spuštění-lokálně) |
| Změnit barvy nebo texty | Upravit tři soubory ve složce `public/` | [📁 Struktura projektu](#-struktura-projektu) |
| Menu na PC a tabule na druhé obrazovce | V „Stav a nastavení“ otevřít panel | [🖥️ Dva monitory](#️-dva-monitory-menu-a-panel) |
| Dát to na internet | Nasadit na Vercel (produkce) nebo Freebuff Sites (náhled) | [🚀 Nasazení](#-nasazení) |

Nic z toho nepotřebuje účet, přihlášení ani databázi. Aplikace si v prohlížeči pamatuje jen hlasitost zvuku a vypínač animací – ne stanici.

---

## 🏗️ Jak to funguje

Prohlížeč nikdy nevolá web Správy železnic přímo. Stahuje a parsuje ho server, který prohlížeči posílá jen hotový JSON. Díky tomu funguje tabule i tam, kde by přímé volání zablokovalo CORS, a zdroj dat se zbytečně nezatěžuje.

```
┌──────────────────┐   1× za vteřinu     ┌───────────────────┐   max 1× za 950 ms   ┌──────────────────────────┐
│  prohlížeč       │ ──────────────────► │  server (Vercel)  │ ───────────────────► │  provoz.spravazeleznic.cz │
│  public/app.js   │ ◄────────────────── │  /api/board       │ ◄─────────────────── │  tabule stanice (HTML)   │
└──────────────────┘   hotový JSON        └───────────────────┘      HTML stránky    └──────────────────────────┘
        │                                          │
        │ service worker: poslední data v cache    │ board-parser.js: HTML → řádky tabule
        ▼                                          ▼
   offline zobrazení                          cache v paměti instance
```

Tři vrstvy:

1. **`public/` – frontend.** Statické HTML, CSS a JS bez frameworku. `app.js` se ptá na `/api/board`, vykresluje řádky, řeší blikání, fullscreen, wake lock a service worker.
2. **`board-parser.js` – parser.** Z HTML tabule SŽ vytáhne název stanice a řádky spojů. Je to samostatný modul, takže ho používá server i testy a testy ověřují přesně ten kód, který běží v provozu.
3. **`server.mjs` – API.** Stahuje stránku stanice, cachuje ji (max jeden dotaz na stanici a režim za ~vteřinu) a vrací JSON. Když stahování selže, vrátí poslední známý stav označený `stale: true`.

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
| `←` `→` | v prvním kroku výběr odjezdů/příjezdů; `Enter` potvrdí |
| `↑` `↓` | ve druhém kroku pohyb v nabídce stanic; `Enter` potvrdí |
| `Esc` | zavře výběr bez změny (z kteréhokoli kroku) |
| `F` | celá obrazovka zapnout/vypnout |
| `M` | přepne odjezdy ↔ příjezdy jednou klávesou |
| `R` | obnoví stránku, když menu hlásí novější verzi |
| `V` | hlasitost vysílání (jen u stanice, která hraje) |
| `+` `−` | hlasitost o 5 % nahoru / dolů |
| `Tab` | pohyb po prvcích menu, `mezerník` přepíná vypínač v „Stav a nastavení“ |

Po vybrání stanice se tabule rovnou zkusí přepnout do celé obrazovky (prohlížeč to může odmítnout, pokud nebyl klik nebo stisk klávesy). Volbu stanice ani režimu si tabule nepamatuje – po zavření se otevře znovu výběr stanice a pro kiosk se stanice předává v adrese. Výjimkou jsou **oblíbené a nedávné stanice**, které se ukládají jen tehdy, když si to v „Stav a nastavení“ sami zapnete. Z výběru stanice vede tlačítko **Zpět na režim** zpátky k volbě odjezdů a příjezdů.

Menu se při startu neotevírá, pokud jde o kiosk s přednastavenou stanicí (`?key=…&kiosk=1`).

V režimu dvou monitorů menu zůstává na obrazovce počítače a tabuli zobrazuje panel – `Esc` proto menu nezavírá (jinak by nešlo vybrat jinou stanici). Zpět k jedné obrazovce vede tlačítko **Zpět na jednu obrazovku** v „Stav a nastavení“.

---

## ⚙️ Nastavení a stav

Dole v hlavním menu je drobný odkaz **Stav a nastavení**. Nic nepřekáží, dokud ho nerozbalíte — pak ukáže:

| Údaj | Význam |
| --- | --- |
| **Verze** | číslo vydání (release), které sedí s tagem na GitHubu; build `?v=…` je zvlášť kvůli cache |
| **Poslední data** | čas, kdy naposledy přišla čerstvá data ze SŽ, a jak jsou stará („právě teď“, „před 45 s“, „před 3 min“); dokud nic nedorazí, „zatím žádná“ |
| **Online / Offline** | zelená tečka = online, oranžová = offline; když data vrátí service worker z paměti, ukáže se „Offline · data z paměti“ |

Stav se obnovuje každou vteřinu, dokud je panel otevřený, a hned při přepnutí sítě.

Pod stavem je vypínač **Animace posunu řádků**. Zapnutý (výchozí) znamená plynulý FLIP posun, když vlak z tabule zmizí nebo přibude. Na slabším počítači nebo v prohlížeči, kde je posun trhaný, ho vypněte — tabule pak řádky jen přeskládá. Volba se pamatuje v prohlížeči (`cdTabule.anim.v1`).

Dokud si v menu nic nevyberete, řídí se posun **systémovým nastavením „omezit pohyb“** (`prefers-reduced-motion`). Kdo ho má v počítači nebo telefonu zapnuté, dostane tabuli bez animací rovnou a nemusí nic hledat.

### Diagnostika

Pod štítky stavu je ještě několik řádků, které se hodí, když se tabule chová divně:

| Údaj | Význam |
| --- | --- |
| **Odezva serveru** | jak dlouho trvalo poslední načtení dat |
| **Hodiny** | jestli se hodiny zařízení rozcházejí se serverem a o kolik se tabule srovnala |
| **Zdroj dat** | co vrátila kontrola `/api/health` – počet spojů a doba odezvy, nebo chyba |
| **Offline kopie** | jestli je aktivní service worker, který drží poslední data pro výpadek sítě |
| **Řádků** | kolik spojů má tabule právě v paměti |

### Oblíbené a nedávné stanice

Vypínač **Oblíbené a nedávné stanice** je výchozně vypnutý – dokud ho nezapnete, tabule si o vybraných stanicích nic nepamatuje. Po zapnutí:

- hvězdička v nabídce stanici přidá mezi oblíbené (a zase odebere),
- naposledy zobrazené stanice se nabídnou nahoře v seznamu,
- seznam se ukládá jen v tomto prohlížeči (`cdTabule.stations.v1`), nikam se neposílá.

### Střídání stanic

Když máte aspoň dvě oblíbené stanice, jde zapnout **Střídat oblíbené stanice** a zvolit, po jak dlouhé době se má tabule přepnout na další (30 s, minuta, 5 minut). Hodí se na kiosk, který má střídat víc nádraží; volba je jen v menu a kdykoli se dá vypnout.

### Noční ztlumení

Vypínač **V noci ztlumit tabuli** ztmaví tabuli v čase, který si sami nastavíte (výchozí 22:00–06:00). Okno může přesahovat půlnoc i být přes den. Čas se počítá podle serveru, ne podle hodin zařízení, takže ztlumení začne správně i na kiosku s rozbitým časem. Volba i časy se pamatují (`cdTabule.settings.v2`).

### Nová verze

Tabule se každých 5 minut ptá na `version.json`. Když je na serveru novější vydání, objeví se v patičce „Nová verze … – stiskněte R“ a v „Stav a nastavení“ tlačítko **Obnovit na novou verzi**. Kiosk, který má stanici v adrese (`?key=…&kiosk=1`), se po nasazení obnoví sám po 30 vteřinách – jinak by na zdi mohl běžet starý build celé dny.

### Otevřít na telefonu

QR kód v „Stav a nastavení“ vede na právě zobrazenou tabuli. Obrázek kreslí veřejná služba `api.qrserver.com`, proto se načítá až po rozbalení nastavení; bez internetu se prostě neukáže a adresa je pod ním jako odkaz.

---

Vypínač **Oblíbené a nedávné stanice** je výchozně vypnutý – dokud ho nezapnete, tabule si o vybraných stanicích nic nepamatuje. Po zapnutí:\n\n- hvězdička v nabídce stanici přidá mezi oblíbené (a zase odebere),\n- naposledy zobrazené stanice se nabídnou nahoře v seznamu,\n- seznam se ukládá jen v tomto prohlížeči (`cdTabule.stations.v1`), nikam se neposílá.\n\n### Střídání stanic\n\nKdyž máte aspoň dvě oblíbené stanice, jde zapnout **Střídat oblíbené stanice** a zvolit, po jak dlouhé době se má tabule přepnout na další (30 s, minuta, 5 minut). Hodí se na kiosk, který má střídat víc nádraží; volba je jen v menu a kdykoli se dá vypnout.\n\n### Noční ztlumení\n\nVypínač **V noci ztlumit tabuli** ztmaví tabuli v čase, který si sami nastavíte (výchozí 22:00–06:00). Okno může přesahovat půlnoc i být přes den. Čas se počítá podle serveru, ne podle hodin zařízení, takže ztlumení začne správně i na kiosku s rozbitým časem. Volba i časy se pamatují (`cdTabule.settings.v2`).\n\n### Nová verze\n\nTabule se každých 5 minut ptá na `version.json`. Když je na serveru novější vydání, objeví se v patičce „Nová verze … – stiskněte R“ a v „Stav a nastavení“ tlačítko **Obnovit na novou verzi**. Kiosk, který má stanici v adrese (`?key=…&kiosk=1`), se po nasazení obnoví sám po 30 vteřinách – jinak by mohl na zdi běžet starý build celé dny.\n\n### Otevřít na telefonu\n\nQR kód v „Stav a nastavení“ vede na právě zobrazenou tabuli. Obrázek kreslí veřejná služba `api.qrserver.com`, proto se načítá až po rozbalení nastavení; bez internetu se prostě neukáže a adresa je pod ním jako odkaz.\n\n---

## 🔗 Adresa tabule (parametry v URL)

Chování lze přednastavit v adrese – hodí se to pro zástupce na ploše, do kiosku nebo do plánovače úloh.

| Parametr | Význam | Příklad |
| --- | --- | --- |
| `key` | klíč stanice (jen číslice) | `?key=3444` (Praha hl.n.) |
| `mode` | `dep` odjezdy, `arr` příjezdy | `?key=3444&mode=arr` |
| `kiosk` | `1` = kiosk režim (nezobrazovat výběr při startu, hlásit se serveru) | `?key=3444&mode=dep&kiosk=1` |
| `panel` | `1` = tohle okno je panel na druhé obrazovce (bez menu, černá, když není co zobrazit) | `?panel=1&key=3444&mode=dep` |

Příklady:

```
https://<vaše tabule>/?key=3444                # Praha hl.n., odjezdy
https://<vaše tabule>/?key=3444&mode=arr       # Praha hl.n., příjezdy
https://<vaše tabule>/?key=3541&kiosk=1        # Přeštice, kiosk
```

Parametry v adrese jsou jediná cesta, jak stanici otevřít rovnou; neplatný klíč (nečíselný) se ignoruje a otevře se výběr stanice. Stanice ani režim se v prohlížeči neukládají – po zavření se příště znovu vybírá.

Příklady klíčů: Praha hl.n. `3444`, Brno hl.n. `455`, Ostrava hl.n. `3145`, Plzeň hl.n. `3341`, Pardubice hl.n. `3223`, České Budějovice `626`, Přeštice `3541`. Celý seznam vrací `/api/stations`.

---

## 📺 Kiosk režim

V kiosk režimu (`kiosk=1`) se navíc:

- drží obrazovka probuzená (Screen Wake Lock, obnovuje se po přepnutí okna zpátky na tabuli),
- po třech vteřinách nečinnosti zmizí kurzor myši (pohyb myši, dotyk nebo klávesa ho vrátí; ve výběru stanice zůstává),
- výpadek dat přečká bez restartu a sám se vzpamatuje, jakmile data zase tečou; když čerstvá data nepřijdou **10 minut**, stránka se sama reloadne (nejvýš jednou za 10 minut),
- zvuk se sám obnoví, když stream spadne (viz [Živé audio stanice](#-živé-audio-stanice)),
- tabule se hlásí serveru (tep), takže `/api/health` ukáže, že zařízení opravdu běží – včetně stavu zvuku.

Automatické spuštění prohlížeče po zapnutí zařízení je věc operačního systému, ne stránky:

- **Android / tablet:** aplikace pro kiosk (např. režim pevného zařízení) s adresou tabule.
- **Windows:** plánovač úloh při přihlášení, nebo shell místo `explorer.exe` s prohlížečem v kiosk režimu (`--kiosk`).
- **Raspberry Pi / Linux:** prohlížeč v kiosk režimu přes `systemd` nebo autostart v session.

Probuzení obrazovky i service worker vyžadují **HTTPS** (nebo `localhost`); na obyčejném `http://` je prohlížeč nepovolí a tabule poběží bez nich.

Hotové spouštěcí soubory jsou ve složce [`kiosk/`](kiosk/): `start-windows.bat` pro Windows a `tabule-kiosk.service` pro Linux/Raspberry Pi. Oba už obsahují `--autoplay-policy=no-user-gesture-required`, takže zvuk hraje hned po startu.

---

## 🖥️ Dva monitory: menu a panel

Když má počítač rozšířenou obrazovku, jde tabuli rozdělit na dvě okna: **menu na monitoru PC** a **panel (samotnou tabuli) na druhé obrazovce**. Na jednom monitoru se nic nemění – všechno funguje jako dřív.

Jak to zapnout:

1. Otevřete tabuli na počítači a stiskněte `S` (menu).
2. V „Stav a nastavení“ klikněte na **Otevřít panel**.
3. Nové okno přetáhněte na druhou obrazovku a stiskněte `F11` (celá obrazovka). Menu nechte na monitoru PC.

Co to dělá:

- **Menu zůstává na monitoru PC** a tabule se v něm nikdy nezobrazuje. Okno, ze kterého panel otevřete, se tím přepne do režimu menu – a zůstane jím i po obnovení stránky.
- **Panel zobrazuje vybranou stanici**, i když je menu otevřené. Černý je jen dokud žádnou stanici nevyberete.
- **Výběr stanice v menu** panel přepne bez obnovování stránky; tabule nejdřív **ztmavne a pak se rozsvítí**. Po výběru menu ukáže, co právě na panelu běží, a tlačítkem **Změnit tabuli** se vrátíte k volbě režimu.
- **Vysílání na panel lze zastavit** tlačítkem **Zastavit vysílání na panel** (panel zčerná a ztichne). Když se druhá obrazovka sekne, pomůže **Obnovit připojení**.
- **Zvuk hraje jen v panelu.** Menu na PC zůstává tiché, aby se zvuk nezdvojoval; v menu je u hlasitosti napsané, že zvuk patří panelu. Menu zvuk nikdy nespustí dřív, než se panel ozve – pozná ho podle značky v úložišti a teprve pak přepne režim.
- **Hlasitost platí hned v obou oknech.** Jezdce v menu i na tabuli ukazují stejnou hodnotu, takže změna v menu je v panelu slyšet okamžitě a změna na panelu se propíše zpět do menu.
- **Stav panelu** je v menu vidět jako štítek (`běží` / `zavřený`) a štítek obrazovky (`jedna obrazovka` / `menu + panel`).
- **Menu v režimu panelu nestahuje data ze SŽ** – tabuli zobrazuje panel, menu jen vybírá stanici (stahuje si pouze seznam stanic pro našeptávač).
- **Když panel chybí** (zavřel se, prohlížeč blokoval okno), menu to napíše a dá tlačítko **Otevřít panel**; u otevřeného panelu je naopak **Zavřít panel**.
- **Zavření menu panel zhasne:** do tří vteřin zčerná a ztichne, ale stanici si pamatuje. Když menu znovu otevřete, samo se s běžícím panelem spáruje (i když jste ho mezitím obnovili) a panel na té samé stanici zase naskočí.
- **Zpět na jednu obrazovku** je tlačítko v „Stav a nastavení“: zavře panel, zapomene režim menu a vrátí tabuli do tohoto okna.

Omezení, která je dobré vědět:

- Obě okna spolu mluví jen ve **stejném prohlížeči a stejném profilu**. Dva profily (nebo Chrome a Edge) o sobě nevědí.
- Prohlížeč může první okno panelu zablokovat – povolte vyskakovací okna pro adresu tabule.
- **Černá není zhasnutá obrazovka.** Displej fyzicky vypnout umí jen operační systém, web ne.
- Panel pozná jen to, že je otevřený; na kterém monitoru je, se dozví až startovací skript (připravujeme ve druhém kroku).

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

Odkazy jsou v `public/audio.json` – ne v kódu. Klíč je klíč stanice, hodnota odkaz na stream:

```json
{
  "3444": { "stream": "https://www.youtube.com/watch?v=tmlE1ct0cYk", "label": "Praha hlavní nádraží" },
  "4485": { "stream": "https://www.youtube.com/watch?v=gRdT0HnAd4I", "label": "Ústí nad Orlicí" }
}
```

| Stanice | Klíč | Vysílání |
| --- | --- | --- |
| Praha hlavní nádraží | `3444` | [SlowTV – nádraží Praha hl.n.](https://www.youtube.com/watch?v=tmlE1ct0cYk) |
| Ústí nad Orlicí | `4485` | [SlowTV – Ústí nad Orlicí](https://www.youtube.com/watch?v=gRdT0HnAd4I) |

### Přidání další stanice

1. Najděte klíč stanice v `/api/stations` (nebo v `stations.json`) – třeba `4480` je „Ústí nad Orlicí město“, `4485` je „Ústí nad Orlicí“.
2. Přidejte do `public/audio.json` položku `"<klíč>": { "stream": "<odkaz>", "label": "<název>" }`.
3. Spusťte `npm run check` – ověří, že klíč existuje a odkaz je YouTube video.
4. Volitelně `npm run check:audio:online` – ověří u YouTube, že video existuje a jde vložit.
5. Nasaďte (push na `main`). **Verzi frontendu zvedat nemusíte** – odkazy jsou data, ne kód.

### Jak se zvuk chová

- Funguje odkaz `youtube.com/watch?v=…`, `youtu.be/…`, `youtube.com/live/…` i samotné ID videa.
- Zvuk se spouští **sám při otevření tabule stanice** – u odjezdové i příjezdové tabule. Na tabuli ani v menu není žádné tlačítko pro jeho zapínání; u stanic bez odkazu se nehraje nic.
- Vysílání se vybírá **podle otevřené tabule**: přechod na jinou stanici staré vysílání zastaví a spustí její. Když má stanice jiné vysílání pro odjezdy a příjezdy, stačí místo `stream` použít klíče `dep` a `arr`.
- Zvuk nezačne rázem: při vstupu na tabuli **plynule zesílí z ticha** na nastavenou hlasitost (zhruba 2,5 vteřiny), takže kiosk nepráskne do ticha.
- **Hlasitost** se nastavuje v menu i **přímo na tabuli** – u stanice s vysíláním je v patičce jezdec `−` / `+` s procenty (klávesa `V` na něj skočí, `+` a `−` mění po 5 %). Jezdce mají krok 1 %, takže se zvuk mění plynule a za běhu, bez obnovení stránky. Nastavení platí pro každou stanici se streamem a tabule si ji pamatuje v prohlížeči; nula znamená ticho. V režimu dvou obrazovek se hodnota sdílí mezi menu a panelem.
- **Když stream přestane hrát** (spadlý přenos, zaseknuté načítání, konec vysílání), tabule se ho pokusí **sama obnovit**: kontroluje stav každých 10 vteřin, dělá tři pokusy v řadě a po nich dá minutu klidu a zkusí to znovu. Stav je vidět v menu – „Vysílání běží“, „Vysílání se obnovuje (pokus 2/3)“, nebo chyba s důvodem.
- Když zvuk zablokuje prohlížeč, tabule ho zkusí spustit znovu při prvním kliknutí nebo stisku klávesy.
- Stream musí být veřejný a mít povolené vkládání (embed).

### Když zvuk nejde

| Co menu u hlasitosti říká | Co to znamená | Co udělat |
| --- | --- | --- |
| „Vysílání běží“ | stream se přehrává | – |
| „Vysílání se spouští…“ / „obnovuje (pokus 2/3)“ | přehrávač se rozjíždí | chvíli počkat; po minutě se objeví chyba |
| „Prohlížeč mohl zablokovat zvuk…“ | autoplay politika | kliknout kamkoli na tabuli, nebo kiosk spustit s `--autoplay-policy=no-user-gesture-required` |
| „YouTube nedovolil přehrání…“ | stream zakázal vkládání | vybrat jiný stream |
| „Stream už není dostupný.“ / „Odkaz na stream není platný.“ | video skončilo nebo je v odkazu překlep | opravit `public/audio.json` |
| „Odkazy na vysílání se nenačetly…“ | `audio.json` se nestáhl | zkontrolovat připojení a obnovit stránku |
| „Tato stanice živé vysílání nemá“ | stanice v `audio.json` není | přidat ji, pokud zvuk mít má |

Ticho na kiosku je vidět i zvenku: kiosk posílá v tepu stav zvuku (`playing`, `starting`, `retrying`, `failed`, `blocked`, `off`) a `monitor.mjs` ho vypíše jako `· zvuk hraje` nebo `· zvuk chyba (zkontrolujte zvuk na kiosku)`.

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
| `tabule-shell-v26` | HTML, CSS, JS, ikony, manifest | při instalaci předcachuje, při požadavku nejdřív síť (nová verze se projeví), z cache jen při výpadku |
| `tabule-data-v26` | poslední odpovědi `/api/board` a `/api/stations` | nejdřív síť, při chybě poslední data + hlavička `X-Tabule-Offline: 1` |

Podle hlavičky `X-Tabule-Offline` tabule pozná, že data nejsou čerstvá, a napíše to do patičky i do „Stav a nastavení“. Při aktivaci nové verze se staré cache smažou.

**Proč jsou soubory verzované (`styles.css?v=26`):** první verze service workeru držela staré `app.js` a `styles.css` a změny se v prohlížeči neprojevovaly. Proto se při každé změně zvedá číslo verze v `index.html` i v `sw.js` — prohlížeč si tak vynutí nový soubor a stará cache se zahodí.

---

## 🔌 API

Všechno vrací JSON s `Cache-Control: no-store`. CORS hlavičky nejsou potřeba – tabule i API mají stejnou adresu.

| Cesta | Odpověď |
| --- | --- |
| `GET /api/board?key=3444&mode=dep` | `{ key, station, rows: [...], fetchedAt, stale, drift }` |
| `GET /api/stations` | mapa klíč → název stanice (2 689 položek) |
| `GET /api/health` | stav tabule, `200` když data tečou, `503` když ne |

`GET /version.json` není API, ale statický soubor s aktuálním vydáním (`{ "release": "1.3.1", "build": "v30" }`). Podle něj tabule pozná, že na serveru běží novější build, a nabídne obnovení.

### `/api/board`

| Parametr | Povinný | Význam |
| --- | --- | --- |
| `key` | ano | klíč stanice, jen číslice; jinak `400` |
| `mode` | ne | `dep` (výchozí) nebo `arr` |
| `kiosk` | ne | `1`/`true`/`yes` = zaznamenat tep kiosku pro `/api/health` |
| `audio` | ne | stav zvuku kiosku (`playing`, `starting`, `retrying`, `failed`, `blocked`, `off`); posílá se jen s `kiosk=1` a objeví se v `/api/health` |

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
  "stale": false,
  "drift": false
}
```

Pole řádku: `time`, `expected`, `train`, `carrier`, `line`, `platform`, `note` a podle režimu `dest` + `via` (odjezdy) nebo `origin` (příjezdy). Prázdný řádek s výlukou má jen `note`.

Když se stahování nepodaří a existuje předchozí odpověď, vrátí se stejná data s `stale: true` a `error`; když není co vrátit, přijde `502` s chybou.

`drift: true` znamená, že stránka ze SŽ dorazila, ale parser v ní nenašel mřížku ani název stanice – web SŽ nejspíš změnil vzhled. Rozdíl je důležitý: prázdná tabule je platný stav (v noci žádné spoje), kdežto drift znamená, že data nejdou přečíst a parser se musí upravit. Tabule to napíše do patičky i do menu a `/api/health` vrátí `503`.

### `/api/health`

Nedělá jen „žiju“ – jednou za 30 vteřin opravdu zkusí stáhnout tabuli Prahy hlavního nádraží a podle výsledku vrátí stav:

```json
{
  "ok": true,
  "stations": 2689,
  "source": { "ok": true, "ms": 210, "station": "Praha hlavní nádraží", "rows": 24 },
  "kiosk": { "at": 1732700000000, "key": "3444", "mode": "dep", "audio": "playing", "ageSec": 4, "agent": "..." }
}
```

| Pole | Význam |
| --- | --- |
| `ok` | `true` = data ze SŽ opravdu tečou (jinak `503`) |
| `stations` | počet stanic v seznamu |
| `source.ok`, `source.ms` | výsledek a doba poslední kontroly |
| `source.station`, `source.rows` | co se podařilo stáhnout |
| `source.empty` | zdroj vrátil 0 spojů – může to být noc, ale i změna vzhledu |
| `source.drift` | parser v odpovědi nenašel mřížku SŽ; tehdy je `ok: false` |
| `source.error` | chyba, když kontrola selhala |
| `kiosk` | poslední tep kiosku, nebo `null` |
| `kiosk.audio` | stav zvuku na kiosku (`playing`, `starting`, `retrying`, `failed`, `blocked`, `off`) – podle něj poznáte ticho, které by jinak nikdo neviděl |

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

Když se ozve kiosk, přibude v řádku i stav zvuku (`· zvuk hraje`, `· zvuk obnovuje se`, `· zvuk chyba`). U `chyba` a `blokováno prohlížečem` hlídač doplní `(zkontrolujte zvuk na kiosku)` – to je jediná část tabule, kterou z logu jinak nepoznáte.

---

## ✅ Testy

```bash
npm test
```

Testy běží nad uloženými stránkami z reálného webu SŽ (`tests/fixtures/praha-dep.html`, `praha-arr.html`, `prestice-dep.html`) a nad několika ručně sestavenými případy, které v živých datech nejsou vždy – výluka pod vlakem, výluka před prvním vlakem, neplatný čas, málo buněk, entity, dlouhá pomlčka. Ověřují se názvy stanic, pořadí sloupců u odjezdů a příjezdů, zpoždění i to, že v datech nezůstane kus HTML.

Kromě parseru se testuje i společné API (`tests/api.test.mjs`, `api-core.js`): čtení stanice a spojů, cache 950 ms, vrácení posledních dat při výpadku, rozpoznání změny vzhledu stránky, tep kiosku a `/api/health`. Testy tak hlídají i to, co dělá server a Cloudflare Worker, ne jen samotný parser.

Každý push na `main` (a každý pull request) navíc projde **GitHub Actions** (`.github/workflows/ci.yml`): syntaxe frontendu, kontrola verzí a testy. Když se rozbije parser nebo se rozejde `?v=` s `VERSION`, pozná to CI, ne až prázdná tabule na zdi. Lokálně totéž spustí `npm run check && npm test`.

Součástí `npm run check` je i kontrola `public/audio.json` (`scripts/check-audio.mjs`): každý klíč musí existovat ve `stations.json` a každý odkaz musí být YouTube video. Ověření přímo u YouTube (`npm run check:audio:online`) je samostatné – datacentra YouTube občas omezuje, takže nepatří do každého běhu CI. Ověřuje se ale **jednou týdně** pracovním postupem `.github/workflows/audio-online.yml` (a jde spustit ručně), aby odkazy na streamy tiše neumíraly.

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
│   ├── ci.yml              syntaxe frontendu, kontrola verzí, testy parseru
│   └── audio-online.yml    týdenní kontrola odkazů na živé vysílání u YouTube
├── api-core.js             společné jádro API pro Node i Worker (board, health, tep kiosku)
├── board-parser.js         parser HTML tabule SŽ – používá ho server i testy
├── stations-data.js        seznam stanic jako ES modul (pro server)
├── stations.json           stejný seznam jako JSON (server a kontrola klíčů)
├── server.mjs              server: /api/* + statické soubory (Node, bez závislostí)
├── worker.js               stejné API pro Cloudflare Workers (Freebuff Sites)
├── deploy.json             manifest pro Freebuff Sites (Worker + public/)
├── wrangler.toml           konfigurace pro lokální běh Workeru (wrangler dev)
├── kiosk/                  hotové spuštění na kiosku (Windows .bat, Linux .service)
├── monitor.mjs             hlídač /api/health
├── scripts/                pomocné skripty pro vývoj
│   ├── check-version.mjs   hlídá souhlas ?v= v index.html a VERSION v sw.js
│   └── check-audio.mjs     hlídá klíče stanic a odkazy v audio.json
├── package.json            skripty start/check/test/monitor
├── package-lock.json       uzamčené verze (projekt nemá runtime závislosti)
├── .gitignore              ignoruje node_modules a náhledy z vývoje
├── public/                 samotná tabule (jediná veřejná část)
│   ├── index.html          kostra tabule + hlavní menu
│   ├── app.js              logika: polling, vykreslení, blikání, klávesy, nastavení
│   ├── audio.json          odkazy na živé vysílání stanic (klíč → stream)
│   ├── styles.css          vzhled odjezdů (modrá) a příjezdů (zelená)
│   ├── sw.js               service worker – offline cache
│   ├── version.json        aktuální vydání a build (pro upozornění na novou verzi)
│   ├── manifest.webmanifest PWA manifest (ikona na plochu, celoobrazovkový režim)
│   ├── favicon.svg         vektorová ikona (prohlížeče)
│   ├── favicon-32.png      32px ikona pro kartu prohlížeče
│   └── favicon-180.png     180px ikona pro přidání na plochu (iOS)
├── tests/                  testy
│   ├── parse.test.mjs      testy parseru nad reálnými i ručně sestavenými vzorky
│   ├── api.test.mjs        testy společného API (cache, výpadek, drift, health)
│   └── fixtures/           uložené stránky ze SŽ
│       ├── praha-dep.html  Praha hl.n., odjezdy
│       ├── praha-arr.html  Praha hl.n., příjezdy
│       └── prestice-dep.html Přeštice, odjezdy
└── docs/                   snímky obrazovky pro tuto dokumentaci
    ├── tabule.png          náhled odjezdové tabule
    └── menu.png            náhled hlavního menu
```

Do prohlížeče se dostane jen obsah `public/`; zbytek jsou serverové soubory, testy a dokumentace.

---

## 🛠️ Spuštění lokálně

Potřebujete Node.js 18 nebo novější.

```bash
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
6. **(Nepovinné) instalace závislostí.** Projekt žádné závislosti nemá, takže `npm install` můžete přeskočit a jít rovnou na další krok.
7. **Spusťte tabuli.** `npm start` a počkejte na řádek s adresou. Do prohlížeče napište `http://localhost:3000`.
8. **Ukončete ji.** V terminálu `Ctrl+C`. Zavřením okna terminálu se server také zastaví – to je správně.

Když se něco nepovede, nejčastější hlášky znamenají tohle:

| Hláška | Co to je | Řešení |
| --- | --- | --- |
| `node: command not found` / `'node' is not recognized` | Node.js není nainstalovaný nebo se po instalaci neobnovil terminál | zavřít a otevřít terminál znovu, případně restartovat |
| `EADDRINUSE` | port 3000 už někdo používá | `PORT=8080 npm start` a otevřít `http://localhost:8080` |
| `Cannot find module` | příkaz se spustil v jiné složce | krok 5, `cd` do složky s projektem |
| `npm ERR!` při `install` | projekt žádné závislosti nemá, instalace není potřeba | `npm install` přeskočte a spusťte `npm start` |

Když tabule běží na vašem počítači, vidíte ji jen vy. Aby ji viděli ostatní, musí se nasadit – viz [🚀 Nasazení](#-nasazení).

---

## 🚀 Nasazení

Produkce běží na **Vercelu** – repozitář je k němu připojený, takže každý push do `main` spustí nové nasazení a za chvíli je změna na https://tabule-two.vercel.app/.

Pro náhled a sdílení je připravený i **Freebuff Sites** (Cloudflare Workers). Manifest `deploy.json` popisuje Worker `worker.js`, který obsluhuje `/api/*` stejnou logikou jako `server.mjs` a zbytek servíruje ze složky `public/`; náhled běží na https://tabule-yxdoxc-preview.freebuff.site.

Ať jde o Vercel nebo Sites, zdroj dat i chování jsou stejné, liší se jen hostitel:

* **Frontend** servíruje Vercel ze složky `public/`; Worker na Sites servíruje stejné soubory přes `env.ASSETS`.
* **API** (`/api/board`, `/api/stations`, `/api/health`) má dvě implementace se stejnou logikou: `server.mjs` (Node, lokálně a na Vercelu) a `worker.js` (Workers, Freebuff Sites).
* **Vlastní server** je jen pro vývoj nebo provoz mimo hosting: `node server.mjs` za HTTPS reverzní proxy (Caddy, nginx). HTTPS je potřeba kvůli service workeru a wake locku.

Aplikace nepotřebuje žádné klíče, tajemství ani databázi.

---

## 🔄 Údržba a aktualizace

Když se mění frontend (`app.js`, `styles.css`, `index.html`, ikony), je potřeba zvednout verzi, jinak si prohlížeč může držet starý soubor:

1. v `public/index.html` změnit `styles.css?v=N` a `app.js?v=N`,
2. v `public/sw.js` změnit `const VERSION = 'vN'` a stejné odkazy v `SHELL`,
3. spustit `npm run check` (syntaxe + soulad verzí), pak `npm test`,
4. commitnout a pushnout na `main`; Vercel nasadí sám a v menu zkontrolujte nové číslo verze (čte se z odkazu na `app.js`).

Zvláštní případ je `public/audio.json`: jsou to data, ne kód, takže změna odkazu **verzi nepotřebuje** – projeví se hned po nasazení.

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
| Zvuk na kiosku nejde, tabule ale svítí | Autoplay politika prohlížeče, ztlumená karta, nebo stream skončil | Podívejte se do „Stav a nastavení“ – řekne, zda vysílání běží, obnovuje se, nebo je blokované. Kiosk spouštějte s `--autoplay-policy=no-user-gesture-required` (viz `kiosk/`). |
| Zvuk po přidání stanice nehraje | Klíč v `audio.json` nesedí na stanici, nebo odkaz není veřejné video s povoleným vkládáním | `npm run check`, případně `npm run check:audio:online`; správný klíč najdete v `/api/stations`. |
| Kiosk se sám obnovuje | 10 minut nepřišla čerstvá data (nebo je zařízení offline) a kiosk se snaží připojit znovu | Zkontrolujte síť a `/api/health`; reload je záměrný, ne chyba. |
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
Nic. Vercel v tomto rozsahu stačí zdarma a zdroj dat je veřejný. Nejsou potřeba žádné klíče ani platby.

**Ukládá aplikace moje data?**
Ne. Nemá přihlašování, databázi ani cookies pro sledování. V prohlížeči si pamatuje hlasitost zvuku, vypínač animací posunu a v rámci jedné relace to, že okno slouží jako menu; stanici ani režim ne. Panel si drží jen to, co právě zobrazuje, dokud je otevřený.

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
| **závislost** | Cizí knihovna, kterou projekt používá. | žádná – stačí čistý Node.js |
| **klient / server** | Ten, kdo se ptá (prohlížeč) / ten, kdo odpovídá (náš program). | `app.js` ↔ `/api/board` |
| **HTML** | Kostra stránky – co kde je. | `public/index.html` |
| **CSS** | Vzhled – barvy, písmo, rozměry. | `public/styles.css` |
| **JavaScript** | Chování – co se má stát po kliknutí nebo po vteřině. | `public/app.js` |
| **JSON** | Data zapsaná jako text, čitelná pro lidi i programy. | odpověď `/api/board` |
| **API** | Výdejní okénko serveru: pošlete dotaz, dostanete data. | `/api/*` |
| **endpoint** | Konkrétní adresa v API. | `/api/board`, `/api/health` |
| **HTTP stavový kód** | Číslo, kterým server řekne, jak to dopadlo. `200` = dobře, `400` = špatný dotaz, `502`/`503` = zdroj zlobí. | odpovědi API |
| **cache** | Paměť na poslední odpovědi, aby se nic nestahovalo dvakrát. | 950 ms v serveru, `tabule-data-v26` v prohlížeči |
| **service worker** | Pomocník uložený v prohlížeči, který drží aplikaci a data i bez internetu. | `public/sw.js` |
| **PWA** | Web, který se chová jako aplikace – ikona na ploše, celá obrazovka. | `manifest.webmanifest` |
| **HTTPS** | Adresa se zámkem. Bez ní prohlížeč nepovolí offline režim ani probuzení obrazovky. | nasazení |
| **CORS** | Pravidlo prohlížeče: stránka nesmí číst data z cizí adresy. Proto existuje náš server. | důvod `server.mjs` |
| **deploy / nasazení** | Nahrání projektu na internet, aby běžel pořád. | push na `main` → Vercel |
| **lokálně** | Na vašem počítači, dostupné jen vám. | `http://localhost:3000` |
| **cloud** | Cizí počítač, který běží nonstop a odpovídá komukoli. | Vercel |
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
- Cache v paměti instance serveru se po restartu vyprázdní; první dotaz po restartu tedy jde vždy na SŽ.
- Menu a panel se najdou jen ve stejném prohlížeči a profilu; okno panelu může prohlížeč zablokovat jako vyskakovací. Černá na panelu není fyzicky zhasnutý displej – to umí jen operační systém.
- Aplikace je jednostránková a bez přihlašování – kdokoli s adresou vidí stejnou tabuli.
- Živé vysílání je závislé na YouTube: když stream skončí nebo zakáže vkládání, tabule mlčí a důvod ukáže jen v menu (u kiosku i v `/api/health`).
- Kiosk se po 10 minutách bez čerstvých dat sám reloadne; při výpadku sítě tím jen zkouší připojení znovu.
- Seznam stanic je statický soubor; nová zastávka se objeví až po aktualizaci `stations.json` a `stations-data.js`.

---

## 📡 Data a atribuce

Data pocházejí z veřejných tabulí **Správy železnic** – [provoz.spravazeleznic.cz/tabule](https://provoz.spravazeleznic.cz/tabule/), a odkaz na zdroj je proto v hlavním menu, hned vedle přehledu kláves. Projekt je neoficiální, není spojený se Správou železnic ani Českými drahami a data mohou být nepřesná nebo zpožděná; rozhodující je vždy tabule na nádraží.

Server stahuje stránku stanice nejvýš jednou za vteřinu (`CACHE_MS = 950`) a health kontrola jednou za 30 vteřin. Zdroj dat nemá být zatěžován víc, než je nutné.

---

## 🚦 Vydání

- **v1.3.1** – aktuální vydání: doladění hlavního menu – hvězdička oblíbené stanice je vycentrovaná v celém řádku, sjednocené zarovnání nastavení (časy, select, karty), nastavení se po rozbalení posune na začátek a posouvá se kolečkem i mimo seznam a šipky v něm už nepřeskakují na výběr režimu.
- **v1.3.0** – rozpoznání změny vzhledu stránky SŽ (místo tiché prázdné tabule), oprava offline cache pro kiosk, upozornění na novější verzi a samoobnovení kiosku, pozastavení dotazů při skrytém okně, oblíbené a nedávné stanice (opt-in), střídání oblíbených stanic, přepnutí odjezdy/příjezdy klávesou `M`, čas z serveru místo hodin zařízení, diagnostika ve „Stav a nastavení“, noční ztlumení s vlastním časem, přístupnější tabulka pro čtečky, společné API jádro pro Node i Worker s testy, týdenní kontrola streamů a QR kód s adresou tabule.
- **v1.2.0** – přechod mezi tabulemi fade-out/fade-in, zastavení vysílání na panel, po výběru stanice zobrazení aktuální tabule v menu, výběr režimu šipkami doleva/doprava, měkčí zelená u příjezdů, barevné logo Instagramu při najetí myší, zjednodušené nastavení, verze release v menu, zdroj dat ve stavu.

Vydání jsou na [GitHub Releases](https://github.com/matyaskiss1258/tabule/releases) a každé má vlastní tag (`v1.0.0`, `v1.1.0`, …). Tag označuje commit, který je zrovna na `main`, takže vydání vždy odpovídá tomu, co běží na https://tabule-two.vercel.app/.

Číslo `?v=` v `index.html` je něco jiného než číslo vydání: `?v=` je verze frontendu kvůli cache prohlížeče a zvedá se při každé změně souborů, zatímco vydání shrnuje, co se od minule změnilo pro lidi.

---

## 👤 Autor

* **Matyáš Kiss** – [Instagram (@secrett.matyas)](https://www.instagram.com/secrett.matyas)

---

## 📄 Licence a komunita

Kód je uvolněn pod licencí **MIT** – viz soubor [`LICENSE`](LICENSE). Příspěvky jsou vítány: viz [`CONTRIBUTING.md`](CONTRIBUTING.md). Problémy s chováním řeší [`CODE_OF_CONDUCT.md`](CODE_OF_CONDUCT.md), bezpečnostní zranitelnosti prosím hlaste podle [`SECURITY.md`](SECURITY.md) (ne veřejně).
