# Contributing

Thank you for your interest in improving **tabule**! Contributions of all
kinds are welcome: bug reports, documentation fixes, new features and tests.

## Getting started

1. Fork the repository and clone your fork.
2. There is nothing to install – the project has no dependencies (`node_modules`
   is not needed for running, checks or tests).
3. Run the board locally:

   ```bash
   npm start          # node server.mjs → http://localhost:3000
   ```

4. Run the checks before opening a pull request:

   ```bash
   npm run check      # syntax, version consistency, audio.json
   npm test           # parser tests (12 cases)
   ```

## Project layout

* `public/` – static frontend (`index.html`, `app.js`, `styles.css`, `sw.js`).
* `server.mjs` – server (serves `public/` + `/api/*`), used locally and as the API on Vercel.
* `worker.js` + `deploy.json` – the same API on Cloudflare Workers, deployed as the Freebuff Sites preview (`wrangler.toml` runs it locally).
* `board-parser.js` – shared parser for Správa železnic data (tested).
* `stations.json` / `stations-data.js` – station list (2 689 entries).
* `public/audio.json` – live stream URL per station key. It is data, not code, so changing it needs no `?v=` bump.
* `kiosk/` – ready-made kiosk launchers (Windows `.bat`, Linux `.service`).
* `scripts/` – helper scripts (`check-version.mjs`, `check-audio.mjs`).
* `.github/workflows/` – CI (runs on push/PR to `main`).

## Versioning convention

The frontend version is carried by the `?v=` query string in `index.html` and
by `VERSION`/`SHELL` in `public/sw.js`. They **must match** – `npm run check`
verifies this. When you change `public/app.js` or `public/styles.css`, bump
both in the same commit.

## Releases

Releases are published on GitHub from `main` with a semver tag (`v1.1.0`, …).
Before tagging, run `npm run check && npm test` and make sure the README and
`docs/` screenshots match the shipped behaviour. The tag must point at the
commit that Vercel deployed, so the release and the live site never differ.

## Pull requests

* Keep changes focused and small. One logical change per PR.
* Write clear commit messages in imperative mood (Czech or English is fine).
* Add or update tests when you change `board-parser.js`.
* Update `README.md` when you change user-visible behaviour.
* New screenshots belong in `docs/` (webp/png, reasonable size).
* Do not commit secrets, `.env` files or build artefacts.

## Code style

* Plain JavaScript (ES modules where the file already uses them).
* 2-space indentation, semicolons, single quotes where the file uses them.
* No new runtime dependencies without discussion.

## Reporting issues

Please include: browser/OS, the station and mode you used, the URL you opened,
and what you expected vs. what happened. Screenshots help a lot.
