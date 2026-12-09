# Tabule – prezentace projektu

Samostatný web představující projekt **Tabule – odjezdy a příjezdy vlaků**.

## O projektu

Tabule je webová aplikace simulující informační tabule Správy železnic v reálném čase. Tento web ji představuje učitelům, studentům i veřejnosti.

## Spuštění

Stačí otevřít `index.html` v prohlížeči. Žádné závislosti, žádný build.

```bash
# Nebo lokální server:
npx serve .
# nebo
python3 -m http.server 8000
```

## Struktura

```
presentation/
├── index.html    # hlavní stránka
├── styles.css    # styling
├── script.js     # interaktivita
└── README.md     # tento soubor
```

## Sekce

- **Hero** – úvod s živou interaktivní tabulí (Praha hl.n.)
- **O projektu** – co to je, pro koho, čemu pomáhá
- **Jak to funguje** – zjednodušené vysvětlení
- **Historie vzniku** – od první myšlenky po současnost
- **Pro školy** – jak projekt vznikl, proč, na jaký způsob
- **Co se naučíte** – dovednosti, které projekt rozvíjí
- **Budoucnost** – plány a vize
- **FAQ** – 17 často kladených otázek
- **Poděkování** – učitelům, komunitě, SŽ
- **Kontakt** – formulář

## Spuštění s backendem

Backend poskytuje funkční formuláře (registrace, kontakt) a admin panel.

```bash
# Instalace závislostí
cd presentation
npm install

# Spuštění (výchozí port 3000)
node server.mjs

# Nebo s proměnnými prostředí:
ADMIN_TOKEN=mujtajnytoken node server.mjs
```

### Proměnné prostředí

| Proměnná | Výchozí | Popis |
| --- | --- | --- |
| `PORT` | 3000 | Port serveru |
| `ADMIN_TOKEN` | admin123 | Token pro přístup do admin panelu |
| `KV_REST_API_URL` | (prázdné) | Vercel KV / Upstash REST URL (povinné na Vercelu) |
| `KV_REST_API_TOKEN` | (prázdné) | Vercel KV / Upstash REST token (povinné na Vercelu) |
| `SESSION_SECRET` | (odvozené z `ADMIN_TOKEN`) | Klíč pro podepisování přihlašovacích cookies (volitelné, v produkci doporučené) |
| `BOARD_URL` | `https://tabule-yxdoxc.freebuff.site` | URL samostatně nasazené tabule pro proxy `/tabule` a `/api/board|stations|health` |
| `BOARD_SECRET` | (prázdné) | Sdílené tajemství proti přímému přístupu na tabuli; musí být stejné v obou projektech |
| `WEB_URL` | (prázdné) | URL prezentace pro tlačítko „Zpět na web" v tabuli |

Když `BOARD_URL` nebo `BOARD_SECRET` chybí, prezentace tabuli servíruje **přímo ze sebe** (stejné assety i API), takže náhled funguje i bez konfigurace druhého projektu.


### Admin panel

Admin panel je dostupný na `/admin.html`. Přihlaste se pomocí `ADMIN_TOKEN`.

Funkce admin panelu:
- Statistiky (počet registrací, zpráv, čekajících, nepřečtených)
- Grafy (registrace podle role, podle zdroje)
- Seznam registrací s možností změny statusu a mazání
- Seznam zpráv s možností označení jako přečtené a mazání

### Ukládání dat

Registrace a zprávy se ukládají do JSON souborů ve složce `data/`:
- `data/registrations.json` – registrace
- `data/contacts.json` – kontaktní zprávy

Přihlášení se ukládá do podepsané cookie, takže funguje i na Vercelu bez zapisovatelného úložiště (KV).

## Pořadí nasazení (důležité)

Tabule se na prezentaci zobrazuje přes proxy (`/tabule` a `/api/board|stations|health`).
Proto **nejdříve nasaďte samotnou tabuli** (root projekt, `public/` + `server.mjs`) na vlastní URL
a teprve poté prezentaci s nastaveným `BOARD_URL` odkazujícím na tuto URL.

Když `BOARD_URL` nebo `BOARD_SECRET` chybí, prezentace tabuli servíruje přímo ze sebe a nic dalšího nastavovat nemusíte. Proxy se použije jen tehdy, když jsou nastavené obě proměnné.

`/tabule` vyžaduje přihlášení (kromě `demo=1`, která je veřejná ukázka). Přeposílání na samostatně nasazenou tabuli (`BOARD_URL`) probíhá přes Node proxy v `server.mjs` (lokálně i v produkci), takže brána přihlášení funguje jednotně.

Tabule sama navíc obslouží jen požadavky s hlavičkou `X-Board-Secret`; přímá URL bez tajemství vrací 403 (selhání zavřeně, i když `BOARD_SECRET` chybí). Přihlášení proto nejde obejít přímým otevřením `BOARD_URL`.

## Nasazení na Vercel

1. Vytvořte účet na [vercel.com](https://vercel.com) (zdarma)
2. Nahrajte projekt na GitHub
3. **Nejdříve nasaďte tabuli** (root projekt) – buď na Freebuff Sites (root je již připravený: `deploy.json` + `worker.js`, produkce `https://tabule-yxdoxc.freebuff.site`), nebo na Vercel jako samostatný projekt (root `vercel.json` je připravený). Získáte URL tabule.
4. Prezentaci nasaďte ze stejného repozitáře: Vercel → **Add New Project** → vyberte repozitář → **Root Directory ponechte prázdné** (kořen repozitáře) → Framework Preset = *Other*. Kořenový `vercel.json` staví `presentation/server.mjs`.
5. V nastavení projektu (Settings → Environment Variables) prezentace přidejte:
   - `ADMIN_TOKEN` – `Kesynka1258` (nebo vlastní silný token)
   - `BOARD_URL` – URL tabule z kroku 3 (výchozí: `https://tabule-yxdoxc.freebuff.site`)
   - `BOARD_SECRET` – stejné tajemství jako u tabule (chrání tabuli proti přímému přístupu)
   - `SESSION_SECRET` – klíč pro podepisování přihlášení (volitelné; výchozí se odvodí z `ADMIN_TOKEN`)
   - `KV_REST_API_URL` a `KV_REST_API_TOKEN` – Vercel KV / Upstash Redis (pro registrace a zprávy; přihlášení funguje i bez nich)
7. Redeploy projektu (Deployments → ⋯ → Redeploy).
8. U tabule nastavte `BOARD_SECRET` (stejná hodnota) a `WEB_URL` = `https://tabule-two.vercel.app/`, ať tlačítko „Zpět na web" vede na prezentaci.

### Lokální vývoj

```bash
npm install
node server.mjs
```

### Perzistentní úložiště (Vercel KV / Upstash Redis)

Na Vercelu JSON soubory nepřežijí redeploy. Server podporuje Vercel KV (Upstash Redis) pro perzistentní ukládání.

**Nastavení:**
1. Vercel Dashboard → váš projekt → Storage → Create Database → KV
2. Vercel automaticky přidá env proměnné `KV_REST_API_URL` a `KV_REST_API_TOKEN`
3. Nebo vytvořte účet na [console.upstash.com](https://console.upstash.com) a získejte REST URL a token
4. Přidejte env proměnné:
   - `KV_REST_API_URL` = vaše Upstash REST URL
   - `KV_REST_API_TOKEN` = váš Upstash REST token

Pokud nejsou nastaveny, server používá lokální JSON soubory (vhodné pro vývoj).

**Alternativa:** [Upstash Redis](https://upstash.com) (zdarma tier, REST API)

## Autor

Matyáš Kiss · [GitHub](https://github.com/matyaskiss1258)

## Licence

MIT