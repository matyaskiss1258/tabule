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
- **Kontakt** – formulář a email

## Nastavení formulářů (Formspree)

Formuláře používají službu [Formspree](https://formspree.io) pro odesílání emailů bez backendu.

1. Vytvořte účet na [formspree.io](https://formspree.io)
2. Vytvořte nový formulář (New Form)
3. Zkopírujte ID formuláře (např. `xpwzabcd`)
4. V souboru `script.js` nahraďte `YOUR_FORMSPREE_ID` vaším ID:
   ```js
   const FORMSPREE_ENDPOINT = 'https://formspree.io/f/xpwzabcd';
   ```
5. Formuláře budou odesílat data na váš email bez přesměrování na emailovou schránku.

## Spuštění s backendem

Backend poskytuje funkční formuláře (registrace, kontakt) a admin panel.

```bash
# Instalace závislostí
cd presentation
npm install

# Spuštění (výchozí port 3000)
node server.mjs

# Nebo s proměnnými prostředí:
ADMIN_TOKEN=mujtajnytoken SMTP_PASS=mojeheslo node server.mjs
```

### Proměnné prostředí

| Proměnná | Výchozí | Popis |
| --- | --- | --- |
| `PORT` | 3000 | Port serveru |
| `ADMIN_TOKEN` | admin123 | Token pro přístup do admin panelu |
| `RESEND_API_KEY` | (prázdné) | Resend API key (doporučeno) |
| `EMAIL_FROM` | `Tabule <onboarding@resend.dev>` | Odesílatel e-mailů; po ověření domény nastavte např. `Tabule <noreply@vasedomena.cz>` |
| `SITE_URL` | `https://tabule-two.vercel.app/` | Základní URL prezentace pro odkazy a odhlášení z newsletteru |
| `KV_REST_API_URL` | (prázdné) | Vercel KV / Upstash REST URL (povinné na Vercelu) |
| `KV_REST_API_TOKEN` | (prázdné) | Vercel KV / Upstash REST token (povinné na Vercelu) |
| `SESSION_SECRET` | (odvozené z `ADMIN_TOKEN`) | Klíč pro podepisování přihlašovacích cookies (volitelné, v produkci doporučené) |
| `BOARD_URL` | `https://tabule-yxdoxc.freebuff.site` | URL samostatně nasazené tabule pro proxy `/tabule` a `/api/board|stations|health` |
| `BOARD_SECRET` | (prázdné) | Sdílené tajemství proti přímému přístupu na tabuli; musí být stejné v obou projektech |
| `WEB_URL` | (prázdné) | URL prezentace pro tlačítko „Zpět na web" v tabuli |
| `TABULE_URL` | (výchozí /tabule) | URL živé tabule pro odkazy a emaily |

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

### Emaily

Server podporuje dva způsoby odesílání emailů:

1. **Resend (doporučeno)** – server-side API, free tier 3000 emailů/měsíc.
   - Vytvořte účet na [resend.com](https://resend.com)
   - Vytvořte API key (Dashboard → API Keys → Create API Key)
   - Nastavte `RESEND_API_KEY=re_...` v `.env` nebo jako env proměnnou
   - Emaily se odesílají z `onboarding@resend.dev` (nebo vlastní doména)
   - Při registraci i kontaktu se odesílá email adminovi i uživateli

2. **SMTP (Outlook)** – fallback, vyžaduje app password.
   - Nastavte `SMTP_USER` a `SMTP_PASS` (app password z https://account.microsoft.com/security)
   - Server použije nodemailer (nutno nainstalovat: `npm install nodemailer`)

Pokud není nastaveno ani jedno, data se ukládají, ale emaily se neposílají (zobrazí se varování v konzoli).

**Poznámka:** Web3Forms nefunguje server-side (vyžaduje Pro plán). Proto byl přepnut na Resend, který podporuje server-side API volání.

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
   - `RESEND_API_KEY` – API key z resend.com (pro emaily; volitelné)
   - `NOTIFY_EMAIL` – email pro notifikace (výchozí: matyasekkiss@gmail.com)
   - `KV_REST_API_URL` a `KV_REST_API_TOKEN` – Vercel KV / Upstash Redis (pro registrace a zprávy; přihlášení funguje i bez nich)
   - `TABULE_URL` – URL živé tabule pro odkazy/emaily (výchozí: /tabule na stejné doméně)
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

Matyáš Kiss · matyas.kiss@outlook.cz · [GitHub](https://github.com/matyaskiss1258)

## Licence

MIT