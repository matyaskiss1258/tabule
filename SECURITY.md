# Security Policy

## Supported versions

Only the latest state of the `main` branch and the production deployment at
https://tabule-two.vercel.app/ are supported. Older commits and releases are not
patched.

## Reporting a vulnerability

Please **do not** open a public issue for security problems.

Instead, use one of these channels:

1. GitHub's private vulnerability reporting:
   https://github.com/matyaskiss1258/tabule/security/advisories/new
2. Or contact the maintainer privately through their GitHub profile:
   https://github.com/matyaskiss1258

Please include:

* A description of the issue and its potential impact.
* Steps to reproduce (or a proof of concept).
* The affected URL/version, if known.

You can expect an acknowledgement within a few days and a fix or mitigation
plan as soon as practical. Once a fix is released, the vulnerability may be
disclosed publicly.

## Scope notes

* This is a read-only kiosk board: there is no user account, no database and
  no authentication. The main risks are client-side XSS, dependency issues
  and abuse of the proxy endpoints.
* Never put secrets (API keys, tokens) in issues, pull requests or commits.
* The proxy endpoints (`/api/board`, `/api/health`) forward requests to
  Správa železnic; please report any way to abuse them (SSRF, injection,
  excessive traffic).
