# TST Platform — Production Hosting Architecture (proposal)

**Stage:** 1.4.0 · **Date:** 23 December 2026 · **Status:** PROPOSAL. Nothing here is deployed. No production host, domain,
Cloudflare account or production database was accessed. Every item states how far it is verified.

**Readers:** platform owner, engineering lead, hosting operator.

**Companion documents:** `PRODUCTION_DEPLOYMENT_CHECKLIST.md` (gates G1–G10, Stage 1.3.14),
`RELEASE_AND_MIGRATION_POLICY.md` (Stage 1.4.0), `PHASE_1_4_0_INVESTIGATION_REPORT.md` (evidence and issue register).

## Verification legend

| Mark | Meaning |
|---|---|
| **CODE** | Read in the source code of this workspace |
| **LOCAL** | Demonstrated by a test run on the local isolated stack (MariaDB 10.4.32, PHP 8.2.12) |
| **DOC** | Recorded in an earlier stage document or owner decision; not re-checked here |
| **UNVERIFIED** | Must be checked on the real host or account before go-live |
| **DECISION** | Needs an owner decision before it can be built or verified |

Domain names are **not decided** (decision D4, open since Stage 1.3.14). This document uses placeholders only:
`<website-host>`, `<platform-host>`, `<api-host>`. `tst.edu.vn` is named because it is the existing Moodle learner site.

---

## 1. What exists today

| Component | Location | What it is | Runtime it needs | Status |
|---|---|---|---|---|
| Platform API | `apps/platform/api` | PHP 8 REST API, sessions, CSRF, permissions, cron jobs | PHP 8.1+ (tested 8.2.12) with `pdo_mysql`, `mbstring`, `fileinfo`, `openssl`, `curl`, `bcmath`; MariaDB/MySQL; cron | CODE, LOCAL |
| Platform frontend (portals: login, admin, affiliate, sales agent, student, …) | `apps/platform` | React + **TanStack Start**, built by **nitro**. Has a server entry (`src/server.ts`, SSR error wrapper). The shared Lovable config builds with nitro's **Cloudflare** preset by default | A **JavaScript server runtime** (Cloudflare Workers by default, or Node.js). **Not** plain static files | CODE |
| Public website | `apps/website` | Static site generated into `apps/website/dist` by build scripts | Any static web server | CODE |
| WeSafety shell and apps | `apps/wesafety/public` (`index.html` 13.8 MB, `/iso`, `/customers`, `/learner`, `/v42`, `/customer-plans`) | Browser-only single-page apps. Data is kept in the browser (`localStorage`) | Static files **plus an access gate** (Super Admin for the shell, application access for the sub-apps) | CODE, LOCAL |
| WeSafety shared-workspace backend | `apps/wesafety/app/api/culture`, `apps/wesafety/lib/culture-*.mjs` | vinext / Cloudflare Worker with D1 and R2. Identity comes from request headers injected by the original hosting platform (`oai-authenticated-user-id`, `-email`, `-full-name`) | Cloudflare Workers + D1/R2 + a trusted identity provider | CODE. **Not part of the integrated platform** (see §6) |
| Development gateway | `apps/website/local-server.cjs` | Node server that joins everything on one local origin and enforces the WeSafety gates | Development only | CODE. **Must not be used in production** |
| Learner system | `tst.edu.vn` | Moodle | Existing, separate | DOC. Authoritative for learners; unchanged |

Facts that shape the design:

1. The development gateway serves **one origin**: `/api/*` → PHP; WeSafety shell routes and three scripts → only a verified
   Super Admin (checked by calling `/api/auth/me` with the visitor's cookies); `/iso`, `/customers`, `/learner`,
   `/customer-plans`, `/v42` → only users whose application access allows it; portal paths → the frontend; everything else →
   the website `dist`. (CODE)
2. Session and CSRF cookies are host-only by default, `SameSite=Lax`, and `Secure` is forced when `APP_ENV=production`.
   The frontend reads the CSRF cookie and sends it as `X-CSRF-Token`. (CODE, LOCAL)
3. Through the integrated gateway, `/api/culture/*` returns **404** from the PHP API (checked live in Stage 1.4.0). The
   WeSafety "shared workspace" therefore never connects, and WeSafety data stays in each browser. (LOCAL)
4. Hostinger is the named target host (DOC). Its plan, PHP version, database engine and version, `.htaccess` support,
   Node.js support, cron, trigger privileges and any front proxy are **UNVERIFIED**.
5. Cloudflare Turnstile is built into the enquiry intake (CODE). Whether Cloudflare will also proxy the domains is part of
   D4 (**DECISION**).

---

## 2. Topology options

The platform frontend needs a JavaScript runtime (§1). That is the deciding constraint, together with keeping session
cookies first-party.

### Option A — one public origin, Cloudflare Worker in front (recommended if Cloudflare proxies the domain)

```
Browser ── https://<platform-host> ──► Cloudflare (proxied DNS, TLS, cache rules)
                                          │
                                          ├─ /login, /admin, /affiliate, /sales-agent, /student, … ──► Worker: platform frontend (SSR)
                                          └─ everything else ─────────────────────────────────────────► origin: Hostinger (Apache/LiteSpeed)
                                                                                                          ├─ /api/*            → api/public/index.php
                                                                                                          ├─ WeSafety shell    → PHP gate (§6)
                                                                                                          ├─ /iso, /customers… → PHP gate (§6)
                                                                                                          └─ other paths       → website dist (static)
```

* Pros: one origin, so cookies stay host-only and first-party, CSRF works unchanged, and the WeSafety gate can read the
  session cookie. Uses the frontend's default build target.
* Cons: depends on Cloudflare proxying the domain; the Worker must forward cookies, `Origin` and the client IP header;
  `TRUSTED_PROXY` must list Cloudflare's ranges.
* Verification needed: Worker routing, cookie and header forwarding, cache bypass for dynamic paths (UNVERIFIED).

### Option B — everything on Hostinger, frontend rebuilt as static files

* TanStack Start offers SPA / prerender modes. Whether **this** app (SSR error wrapper in `src/server.ts`, Lovable
  config) works in such a mode is **UNVERIFIED**. It is an engineering change that needs its own stage, its own tests, and a
  check that Lovable publishing still works.
* Pros: one host, one origin, Apache only, no Worker.
* Cons: unknown effort; risk of diverging from Lovable's build.

### Option C — split hosts

`<website-host>` static, `<platform-host>` frontend on Workers or Node, `<api-host>` PHP on Hostinger.

* Needs `VITE_API_URL` at build time, `FRONTEND_ORIGINS` listing the frontend origin, CORS with credentials, and — because
  the frontend must read the CSRF cookie — `COOKIE_DOMAIN` set to a shared parent domain. The WeSafety gate must sit on a
  host that receives the session cookie.
* More moving parts and more ways to get cookies wrong. Not recommended unless A and B are both impossible.

### Option D — Node.js hosting for the frontend

Only if the Hostinger plan offers Node.js applications (**UNVERIFIED**) and nitro's Node preset works for this app
(**UNVERIFIED**). Then the same one-origin layout as Option A, with a reverse proxy instead of a Worker.

**Decision H1 (owner + engineering lead):** choose A, B, C or D. Recommendation: A if the domain's DNS will be on
Cloudflare; otherwise evaluate B (or D if the plan supports Node) in a separate stage before go-live.

---

## 3. Document roots and access restrictions

| Path | Rule | Basis |
|---|---|---|
| API | Virtual host / subdomain `DocumentRoot` = `apps/platform/api/public`. If the API must sit inside a web root, `api/.htaccess` routes everything to `public/index.php` and serves no other file | CODE (deploy guide §Web server) |
| `api/.env`, `api/storage`, `api/database`, `api/app`, `api/vendor` | Must never be reachable. With the document root at `api/public` they are outside it. `api/storage/.htaccess` denies all as a second line | CODE |
| `apps/platform` root, `apps/platform/audit`, `backups/`, `docs/`, `scripts/`, `node_modules/` | **Never** inside any web root. `backups/` holds code copies and test-data exports; `docs/` holds internal evidence; `audit/` holds the legacy audit harness | CODE |
| WeSafety files | Stored **outside** the web root and served only through the PHP gate (§6). The `.htaccess` files in `apps/wesafety/public` are marked "local/test protection only" | CODE |
| `apps/wesafety/public/customer-plans/` | Contains a third party's plan document. Keep it behind the gate, or leave it out of the production package (**DECISION H6**) | CODE |
| Website `dist` | Static; `404.html` exists. No server code | CODE |
| Directory listing | Off everywhere (`Options -Indexes`) | UNVERIFIED on host |

Required probes after deployment (must return 403 or 404, never content): `/.env`, `/api/.env`, `/api/storage/logs/`,
`/api/database/migrate.php`, `/api/app/`, `/backups/`, `/docs/`, `/apps/`, `/index.html` (WeSafety shell, anonymous),
`/tst-kpi-module.js` (anonymous), `/customer-plans/` (anonymous), `/iso/` (user without access). The list in
`PRODUCTION_DEPLOYMENT_CHECKLIST.md` §9.3 applies as well.

---

## 4. HTTPS, HSTS, CSP and other headers

| Component | Already sent by the application (CODE, LOCAL) | To add at host or proxy |
|---|---|---|
| API (`/api/*`) | `Content-Security-Policy: default-src 'none'`, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`, `Cache-Control: no-store`; no `X-Powered-By` | HSTS |
| Platform frontend | `X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy` (no framing rule, because the Lovable editor previews in an iframe) | HSTS; `frame-ancestors 'none'` (or `X-Frame-Options: DENY`); a CSP allowing the app's own scripts, the API origin, Google Fonts (or self-host the fonts), and `https://challenges.cloudflare.com` once the intake is enabled |
| Website | nothing | HSTS, framing protection, CSP; remove the preview canonical domain from the build once D4 is decided |
| WeSafety shell and apps | gate responses: `Cache-Control: no-store`, `X-Frame-Options: DENY` (dev gateway) | HSTS; a CSP. The shell is 13.8 MB of inline script and loads **7 libraries from cdnjs without Subresource Integrity** plus Google Fonts, so a strict CSP is not practical today. Interim: `script-src 'self' 'unsafe-inline' https://cdnjs.cloudflare.com`; target: self-host the libraries with SRI. The ISO app is shown in an iframe of the shell (`#/embed/iso-*`), so `/iso/` needs `frame-ancestors 'self'` instead of `DENY` |

HSTS rollout: start with `max-age=300`, confirm every host works over HTTPS, then raise to `31536000`. Add
`includeSubDomains` only for a parent domain whose every subdomain is HTTPS. **If the platform is placed under
`tst.edu.vn`, do not set `includeSubDomains` or `preload` on `tst.edu.vn` itself without the Moodle administrator's
agreement**, because it would bind the Moodle site and every other subdomain.

Cookies: keep host-only cookies (leave `COOKIE_DOMAIN` empty) in Options A, B and D. Never set `COOKIE_DOMAIN` to a
parent domain that also hosts Moodle or other sites: the session cookie would be sent to them.

Known library advisories in the WeSafety shell (public advisories, version-based; not exploited or tested here): pdf.js
3.11.174 (CVE-2024-4367, script execution from a crafted PDF; fixed in 4.2.67; mitigation `isEvalSupported: false`) and
SheetJS xlsx 0.18.5 (prototype pollution and ReDoS advisories, fixed in later releases). The shell passes **user-uploaded**
PDF and spreadsheet files to both libraries, in a page that holds a Super Admin session. See issue I-W5 in the report.

---

## 5. Trusted proxy and Cloudflare

`TRUSTED_PROXY` (CODE, LOCAL): IPs or CIDRs, IPv4 and IPv6. `X-Forwarded-For` is honoured only when the direct peer is
trusted, and the right-most untrusted address is taken as the client.

| Setting | Proposal | Status |
|---|---|---|
| `TRUSTED_PROXY` with Cloudflare | Cloudflare's published IPv4 and IPv6 ranges, plus any Hostinger front proxy actually seen as `REMOTE_ADDR` | UNVERIFIED (measure `REMOTE_ADDR` on the host) |
| `TRUSTED_PROXY` without a proxy | empty | — |
| Never | `0.0.0.0/0`, `::/0` or any range that includes clients | — |
| Check | First week: sign-in attempt records show real client IPs, not proxy IPs | checklist §post-go-live |

Cloudflare (only if D4 chooses it):

* DNS proxied for the platform host(s). SSL/TLS mode **Full (strict)** with a valid origin certificate. Always Use HTTPS.
  Minimum TLS 1.2. Set HSTS in **one** place (Cloudflare or origin), not both with different values.
* Cache rules: **bypass** for `/api/*`, the WeSafety shell routes and gated paths, `/login` and every portal route, and any
  response with `Set-Cookie`. Cache only fingerprinted static assets and the website's static pages.
* Rate limiting / WAF on `/api/auth/*` as a second layer (the application already has lockouts and per-IP limits).
* Turnstile: widget hostnames must list the production website host(s); `TURNSTILE_ALLOWED_HOSTNAMES` and
  `TURNSTILE_EXPECTED_ACTION` must match. The intake stays off (`PUBLIC_ENQUIRIES_ENABLED=false`) until its own approval.
* Option A Worker: forward `Cookie`, `Origin`, `Referer`, and the client IP; do not add or strip `Set-Cookie`; route
  only the portal paths to the Worker.
* `tst.edu.vn`: no Cloudflare change without the Moodle administrator.

---

## 6. WeSafety in production

### 6.1 Access gate (replaces the Node development gateway)

Proposal (not built; **DECISION H2** to build it in a later stage):

* A small PHP front controller in the web root, reached by rewrite rules for the WeSafety shell routes
  (`/dashboard`, `/wesafety`, `/kpi`, `/team`, `/apps-registry`, `/subscriptions`, `/users-management`, `/safety-culture`,
  `/iso-auditor`, `/iso-system-builder`, `/risk-assessment`, `/ohs-compliance-audit`), the three gated scripts
  (`wesafety-platform-integrated.js`, `tst-kpi-module.js`, `culture-plan-intake-model.js`) and the gated app folders
  (`/iso`, `/v42`, `/customers`, `/learner`, `/customer-plans`).
* It loads the API bootstrap and decides in-process, with the same rules as the dev gateway: shell and gated scripts only
  for a signed-in Super Admin whose session portal is `super_admin` and who does not have to change the password;
  sub-apps through `ApplicationAccess::resolve`. Everything fails closed.
* Files are read from a folder **outside** the web root, so they cannot be fetched around the gate. Path traversal and the
  Stage 1.3.5 hidden-path rules are reproduced.
* The existing gateway checks in the security suites (`test-portal-integration.cjs`, `test-security-phase1.cjs`) are
  pointed at the Apache gate to prove parity before go-live.

### 6.2 Data persistence boundary — important

In the integrated platform the WeSafety apps keep their data **only in the user's browser**. The shared-workspace API
they call (`/api/culture/*`) exists only in the separate vinext Worker, which:

* stores data in Cloudflare D1/R2 under a configured owner e-mail;
* takes the user's identity from `oai-authenticated-*` request headers that the original hosting platform injected.
  Deployed anywhere else without a trusted layer that strips and sets those headers, **any client could claim any
  identity**.

Consequences: no server copy or backup of WeSafety work, no sharing between users or devices, and data loss when a
browser's storage is cleared. Client-side permission checks in the WeSafety code (for example "Only the assigned project
team can edit Scope & Planning") are not a security boundary.

**DECISION H3:** before any customer data is entered in WeSafety in production, choose one: (a) declare WeSafety a
browser-only tool for go-live and say so to users; (b) build a TST-authenticated server store (for example port the
culture API to PHP and MariaDB/MySQL behind the existing session and permission checks); or (c) run the vinext Worker on
Cloudflare with its identity adapter replaced by one that trusts only TST sessions. Do **not** deploy the vinext Worker
with the current identity adapter.

---

## 7. Database: MariaDB 10.6+ or MySQL 8

Local engine: MariaDB **10.4.32** only. No MySQL 8 or MariaDB 10.6+ engine, Docker or WSL is available on this machine,
so everything below is a **static review**, not a test. The production engine and version are **UNVERIFIED**.

| Item | Finding | MariaDB 10.6+ | MySQL 8.0 / 8.4 |
|---|---|---|---|
| Generated column in `007_affiliates_referrals.sql` | `… AS (…) PERSISTENT` | Works | **Fails**: MySQL has no `PERSISTENT` keyword (it uses `STORED`) |
| `ON DUPLICATE KEY UPDATE col = VALUES(col)` in `031` | deprecated syntax | Works | Works with deprecation warnings (8.0.20+); verify on the exact version |
| 20 triggers (`009`–`012`) | `CREATE TRIGGER` | Needs `TRIGGER` privilege; with binary logging on, may need `log_bin_trust_function_creators` or `SUPER` | Same; binary logging is **on by default** in MySQL 8 |
| 58 `CHECK` constraints | none conflicts with a cascading foreign key (static scan) | Enforced | Enforced from 8.0.16 |
| Collation | all 70 tables and `CREATE DATABASE` use `utf8mb4_unicode_ci` | OK | OK (server default `utf8mb4_0900_ai_ci` is not used) |
| `JSON` columns (6 migrations) | MariaDB `JSON` is `LONGTEXT` with a validity check | OK | Native JSON: comparison and output formatting can differ; test |
| MariaDB-only DDL (`ADD COLUMN IF NOT EXISTS`, sequences, `RETURNING`, `DELIMITER`) | none | — | — |
| Reserved words new in MySQL 8 | none found in DDL; one false positive in a PHP string | — | — |
| `migrate.php` user management | runs `CREATE DATABASE IF NOT EXISTS`, and — when the app user differs from the migration user — `CREATE USER`, `ALTER USER`, `GRANT`, `FLUSH PRIVILEGES` | Shared-hosting database users normally lack these privileges | Same |

Consequences:

* **MySQL 8 is not supported as the code stands** (the `007` generated column). MariaDB 10.6+ is the lower-risk choice.
  If MySQL 8 is required, a reviewed change is needed (owner decision on how: see `RELEASE_AND_MIGRATION_POLICY.md` §4).
* On shared hosting, `migrate.php` will probably fail at user management unless the app user and the migration user are
  the same account, which gives the running app DDL rights. A reviewed option to skip user management, plus a separate
  least-privilege app user created in the hosting panel, is recommended (UNVERIFIED which privileges the panel allows).
* **Gate:** run the full migration, a seed-less install and the API test suites against the exact production engine and
  version (a staging database on the real host) before go-live (checklist G3).

---

## 8. Environment variables and secrets

* The API reads 99 keys; 97 are documented in `apps/platform/api/.env.example` (the other two are test-only). (CODE)
* `api/.env` sits outside the web root when the document root is `api/public`. Permissions owner-only (`600` or `640`).
* One key per purpose (`MFA_ENCRYPTION_KEY`, `MAIL_ENCRYPTION_KEY`, the LMS key, `ENQUIRY_HASH_KEY`). Generate them on the
  server or in a password manager. Never put them in Git, chat, tickets, screenshots or the frontend build.
* `VITE_*` variables are compiled into public JavaScript: never put a secret there.
* Back up the encryption keys **separately** from database backups. Without `MFA_ENCRYPTION_KEY` the stored MFA secrets
  cannot be read; without it a database restore locks staff out of MFA.
* Hostinger has no secret manager (UNVERIFIED): restrict hPanel/SSH access to named people with 2FA.
* The local development `.env` points at the database `tst_partner_platform`, which is **shared with the sibling project
  TST-UNIFIED-PLATFORM**. Production (and, recommended, local development) must use its own database and users.
* Production values to set are listed in `PRODUCTION_DEPLOYMENT_CHECKLIST.md` (env table). Credentials are **not** rotated
  or created in this stage.

---

## 9. Boundary with the existing `tst.edu.vn` Moodle site

* `tst.edu.vn` stays authoritative for learners. No learner migration, no change to learner login, no duplicate learner
  accounts (owner rules since Stage 1.3.13). The Moodle integration stays **off**; its blockers B1–B8 (Stage 1.3.13) are
  unchanged. The PHP `LmsIntegrationService` has no Moodle adapter yet. A server-only Moodle web-service client exists in
  `apps/website/server/moodle-client.mjs`; nothing at runtime uses it (only two verify scripts reference it).
* The platform must not: set cookies for a parent domain shared with Moodle; frame Moodle pages; share Moodle's database;
  change Moodle DNS, TLS or Cloudflare settings; or set HSTS `includeSubDomains` on a domain that covers Moodle without the
  Moodle administrator.
* Platform learner sign-up is open by default (`LEARNER_REGISTRATION_OPEN=true`) while `tst.edu.vn` is authoritative.
  That decision is still open (Stage 1.3.14 issue I-17).

---

## 10. Decisions needed

| ID | Decision | Owner | Blocks |
|---|---|---|---|
| D4 | Production domain names and whether Cloudflare proxies them | Owner + hosting operator | everything below |
| H1 | Frontend hosting option A / B / C / D (§2) | Owner + engineering lead | G1, G4 |
| H2 | Build the PHP WeSafety gate (§6.1) in a dedicated stage | Owner | G4 |
| H3 | WeSafety data persistence model (§6.2) | Owner | use of WeSafety with customer data |
| H4 | Database engine: MariaDB 10.6+ (recommended) or MySQL 8 (needs the `007` change) | Owner + hosting operator | G3 |
| H5 | How `migrate.php` runs on shared hosting (same account vs. skip user management) | Engineering lead | G3 |
| H6 | Whether `customer-plans` (a third party's document) ships at all | Owner | G4 |
| H7 | Self-host WeSafety's CDN libraries with SRI and upgrade pdf.js / xlsx | Owner + engineering lead | security sign-off |

## 11. Host verification list (to run on a staging copy of the real host)

1. PHP version and extensions (`php -v`, `php -m`); `expose_php=Off`; `date.timezone`.
2. Database engine and version (`SELECT VERSION()`); trigger creation by the migration user; binary logging setting.
3. `.htaccess` honoured: rewrite to `public/index.php`; deny rules (probes in §3).
4. Node.js application support on the plan (only for Option D).
5. Cron available every 5 minutes; the 9 jobs in `deploy/crontab.txt` run and log.
6. `REMOTE_ADDR` as seen by PHP behind any Hostinger or Cloudflare proxy (for `TRUSTED_PROXY`).
7. Outbound HTTPS to `challenges.cloudflare.com` (later intake activation) and the SMTP relay (later email activation).
8. Backup facilities offered by the host and how a restore is performed (do not rely on them alone; see the release policy).
