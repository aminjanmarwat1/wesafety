# Stage 1.3.14 — Production Configuration, Security Verification and Final QA: Production Readiness Report

- **Date:** 22 December 2026
- **Final status:** **NOT READY FOR PRODUCTION** (§10, §14)
- **Scope:** configuration audit, security verification, issue register, full regression, deployment and recovery
  plan. Nothing was deployed. No production system, database, credential or DNS record was accessed or changed.
  Public enquiry intake, live email and the Moodle integration stay off.
- **Companion documents:** `PRODUCTION_DEPLOYMENT_CHECKLIST.md`, `PRODUCTION_ROLLBACK_PLAN.md` (same folder).

---

## 1. Summary

**Decision: NOT READY FOR PRODUCTION.** The TST Platform code (PHP API and React frontend) is in good shape for its
tested scope: every API and security suite matches its baseline, and the one open data-isolation finding (S1) is now fixed and tested. Production
readiness, however, depends on things that do not exist yet or cannot be verified from this workspace:

1. **No production environment has been defined or verified.** The hosting topology (which host and domain serve
   the API, the React frontend, the website and WeSafety) is undecided (D4). There are no production web-server
   rules, and the WeSafety application gate exists only in the local Node gateway, which has no production
   equivalent.
2. **Unresolved outside changes.** Migration 029 was edited after it was applied, migration 031 has no rollback,
   and the KPI module gained write actions outside its approved read-only design. Six KPI checks fail because of
   that change. These need an owner decision before anything is released.
3. **No production secrets or configuration exist:** database accounts, four encryption keys, the first Super Admin,
   origins, `TRUSTED_PROXY`.
4. **Business prerequisites are open:** an empty production course catalogue (no course codes or prices may be
   invented), the learner entry point (platform sign-up is open by default while `tst.edu.vn` is authoritative), and
   PKR-only orders for Vietnam.
5. **Untested on the production stack.** All tests ran on PHP 8.2.12 with MariaDB 10.4.32 (binary logging off).
   The deployment guide requires MariaDB 10.6+ or MySQL 8, and the 20 triggers have not been created under binary
   logging or shared-hosting privileges.
6. **WeSafety workspace not verified.** 45 of the WeSafety app's own 109 runnable tests fail. They were run for the
   first time in this stage and need triage: stale tests or real defects (I-24).

Intake, email and the Moodle integration are **not** go-live blockers: they stay off and each has its own activation
gate (checklist §11).

**Changes made this stage** (backup first, §3): the S1 fix (Sales Agents refused on the two unscoped LMS views), the
two missing scheduled jobs added to the scheduler templates (enquiry retention deliberately left commented out), and
two undocumented configuration keys added to `.env.example`. A new isolation test proves the S1 gap before the fix
(27 passed, 3 failed) and its closure after (30 / 0).

**Regression (§7):** no new failure from this stage. Every API, security, unit and type check matches its baseline,
and every earlier browser suite passes its full baseline. Six browser suites first timed out on page loads and then
passed unchanged; the delay came from slow external Google Fonts requests on this machine's network. The only failures
are pre-existing: KPI 2 + 4 (outside KPI change, I-03), website self-checks 4 (stale, I-04), and 45 of the WeSafety
app's own tests, which no stage had run before (I-24).

---

## 2. Preflight (mandatory since Stage 1.3.12)

| Check | Result |
|---|---|
| Git status | No git repository in this workspace (unchanged). Release packaging therefore has no version control here (issue I-21). |
| Files changed since the last stage | mtime scan from 22 Dec 16:00 UTC: only the Stage 1.3.13 report files, then this stage's own files and test outputs. **No outside change during this stage.** |
| Stage 1.3.13 audited-file manifest (37 files) | 34 unchanged; the 3 differences are this stage's own edits (`LmsController.php`, `deploy/README.md`, `.env.example`), made after the backup. |
| Protected outside files | Migration 029 `a96615898f58…`, migration 031 `cfb8443ae6fe…`, `tst-kpi-module.js` `b3ffa23c41f7…`, `wesafety-platform-integrated.js` `4aacd723f761…`: same hashes as at the 1.3.12 and 1.3.13 preflights. Not modified. |
| KPI module vs approved 1.3.6 baseline | Still differs as recorded in 1.3.12 (write actions on Employees and Affiliates). Not modified. |
| Migration integrity | Latest migration 032. The 1.3.12 fresh-install vs upgrade comparison still applies (no migration changed since). **Not blocked.** |

---

## 3. Changes made in this stage

Backup created and verified **before** any change: `backups/phase-1.3.14-production-readiness-2026-12-22/files/`
with `MANIFEST.sha256` (5 files; paths relative to `files/`; every copy matched its original at backup time).

| File | Change | Why | Before → after (sha256, first 16) |
|---|---|---|---|
| `apps/platform/api/app/Controllers/LmsController.php` | `enrollments()` and `log()` call a new `denySalesAgent()`: a Sales Agent gets **403** "The LMS hand-off views are for staff only." Staff, Admin and Super Admin are unchanged. Same pattern as `EnrollmentController::denySalesAgent`. | **Security fix S1** (§5.1) | `01a851ad81a1052d` → `29ad88944124f9a7` |
| `apps/platform/api/deploy/crontab.txt` | Added `schedule-notifications.php --limit=50` every 5 min; added `purge-enquiries.php` daily 04:00 **commented out**, with the reason | The quiet-hours / digest producer and the retention job were missing from the scheduler (issue I-08) | `a7ed362e955ab57c` → `9b254ef797ae739a` |
| `apps/platform/api/deploy/register-windows-tasks.ps1` | Same two jobs (retention commented out). Parsed with the PowerShell parser: 0 errors, 9 jobs | Same | `da90dc5c74edd328` → `897c9a888c3a4047` |
| `apps/platform/api/deploy/README.md` | §2 jobs table: two rows and a note on enabling retention only after approval | Same | `454ca75c94a52579` → `1f80d9c44dea31bb` |
| `apps/platform/api/.env.example` | Documented `STAFF_PORTAL_ENABLED` and `SUPER_ADMIN_COMMON_SIGNIN` (commented out, with their effect) | Read by `config/app.php` but undocumented; documentation now covers 97 of 99 keys (the other two are test-only) | `3051dc0b8426e8fb` → `d3a32afe7a4d17c7` |

New test file: `scripts/test-sales-isolation-phase1314.cjs` (refuses to run against anything but a local throwaway
test stack and a `tst_*` database; plants and removes its own marked rows). Evidence:
`docs/architecture/phase-1-3-14-isolation-results-before-fix.json` and `phase-1-3-14-isolation-results.json`.

Security-related change documentation: the S1 change narrows access only (no permission granted, no response
structure changed, no frontend change). Sales Agents keep `enrollments.view` for their scoped pages
(`/api/enrollments`, `/api/sales/enrollments`). No Sales Agent screen calls the two LMS views: their only caller is
`LmsIntegrationPage` in the Admin and Super Admin portals, which agents could not use anyway (it also needs
`courses.view`). Because Stage 1.3.13 asked to preserve Sales Agent permissions, this change is listed for explicit
owner approval (gate G9). Rollback: `PRODUCTION_ROLLBACK_PLAN.md` §7.

---

## 4. Production configuration audit

Secret values were not read or printed. The local `apps/platform/api/.env` was checked for key presence only; it is
a development file (not production) and no production `.env` exists in the workspace.

| Area | What exists (evidence) | Gap | Action / owner |
|---|---|---|---|
| **PHP configuration** | Guide §1 `php.ini` table (`display_errors=Off`, `expose_php=Off`, limits, opcache). `bootstrap.php` sets `display_errors=0` at runtime. Tested on PHP 8.2.12 with all six required extensions | Production PHP not inspected (no access). Local CLI shows development values (`expose_php=On`) | Verify on staging (G3) — Hosting operator |
| **MySQL / MariaDB** | Guide: MariaDB 10.6+ / MySQL 8, `utf8mb4`. `migrate.php` creates the app account with SELECT/INSERT/UPDATE/DELETE only | Tests ran on **MariaDB 10.4.32**, binary logging off. 20 triggers (migrations 009–012) need the `TRIGGER` privilege and may need `log_bin_trust_function_creators` under binary logging. On shared hosting the app account usually cannot be restricted (and `migrate.php` then skips the grant step), so the app would run with full rights on its database | Run the migrations on the production engine and host on staging; record least-privilege as achieved or an accepted risk (I-15) — Engineering lead |
| **Hostinger / document root** | Guide: document root = `api/public`; `api/.htaccess` routes to `public/index.php` if the API must sit inside a web root. `.htaccess` deny files exist for `api/`, `api/storage`, `docs/`, `scripts/`, `backups/`, `audit/`, WeSafety folders | **Not verifiable from here** (no hosting access; nothing was accessed). No root `.htaccess`, no website `dist/.htaccess`, no LiteSpeed / nginx / proxy config. `apps/wesafety/public/.htaccess` is marked "local/test protection only". The WeSafety application gate lives only in `apps/website/local-server.cjs` (Node) | Write and test production rules (G4); decide topology (G1) — Engineering lead + Hosting operator |
| **Environment variables and secrets** | 99 keys read by the code; 97 documented in `.env.example` (2 test-only). Encryption keys are separate per purpose. `.env` denied by `.htaccess`; `chmod 640` documented | No production values exist. Local `.env` connects as MariaDB `root` with an empty password (Stage 1.1 P11-12, local only) | Generate all secrets fresh for production; never reuse development values (I-09) — Engineering lead |
| **Trusted proxy** | `TRUSTED_PROXY` accepts IPs / CIDRs (IPv4 and IPv6); `X-Forwarded-For` is used only from a trusted peer, right-most untrusted address | Value depends on D4: Cloudflare's published ranges if proxied through Cloudflare, otherwise the host's proxy addresses, otherwise empty. Unverified on the real host | Confirm after D4 and check sign-in attempts show real client IPs (checklist §10) — Hosting operator |
| **HTTPS, cookies, sessions, CSRF** | `COOKIE_SECURE` default true and **forced in production**; HttpOnly session cookie; `SameSite=Lax`; CSRF double-submit on every write (security suites); idle 2 h / 8 h lifetime; lockout 5 per account / 20 per IP per 15 min | HTTPS certificate and redirect not verifiable here. HSTS not configured anywhere | Add HSTS at the host for API and frontend (checklist §8.1) |
| **Cloudflare Turnstile** | Server-side verification, fail-closed, hostname and action checks; test URL override ignored outside testing/local (verified in `TurnstileVerifier::verifyUrl`) | No real keys; never exercised against real Cloudflare (no internet in tests) | Intake activation stage only (stays off) — Owner + Engineering lead |
| **CSP and allowed origins** | API: `default-src 'none'`, `nosniff`, `X-Frame-Options: DENY`, `no-referrer`, `no-store`. `FRONTEND_ORIGINS` / `ENQUIRY_ALLOWED_ORIGINS` exact-match lists (never `*`) | **No CSP or HSTS for the React frontend, the website or WeSafety.** The frontend and the WeSafety shell load fonts from `fonts.googleapis.com` / `fonts.gstatic.com` (a CSP must allow them, or self-host the fonts; also a privacy consideration). Website canonical / `og:url` still point at a preview domain | Define CSP per component (I-13) — Engineering lead |
| **Email queue and scheduled jobs** | Outbox with atomic claims, bounded retries, retention; delivery off until Super Admin enables SMTP. Templates for 9 jobs (after this stage's change) | Before this stage the notification producer and enquiry retention were missing from both scheduler templates (**fixed**; retention left off pending approval). `flock` availability on the host unknown | Install per checklist §8.2; verify cadence on staging (I-08) — Hosting operator |
| **Backup and recovery** | `backup-db.sh` / `.ps1` (`--single-transaction`, routines, triggers; uploads tarball), restore-into-scratch procedure, `reconcile-all.php`; forward-only migrations with restore-based rollback; rollback scripts for 028, 029, 030, 032 | No off-server destination defined; never run against a production-sized database; per-migration scripts conflict with guide §4 (they delete `schema_migrations` rows); 031 has no rollback | Define off-server storage and a monthly restore test; rollback precedence set in `PRODUCTION_ROLLBACK_PLAN.md` — Engineering lead |
| **Public API exposure and error handling** | Unhandled errors return a generic message with `server_error:{id}`; detail only in `storage/logs/php-error.log` (security suite: no stack traces, SQL errors or paths in responses). CLI scripts answer 404 over HTTP. Public endpoints: `/api/health`, auth, password reset, public sign-ups (gated by switches), `/api/public/enquiries*` (503 while off) | `LEARNER_REGISTRATION_OPEN` defaults to **true** and `SUPER_ADMIN_COMMON_SIGNIN` to **true** | Set both deliberately in production (G8; recommend `SUPER_ADMIN_COMMON_SIGNIN=false`) — Owner |

---

## 5. Security verification

| Control | Status | Evidence (this stage, actual runs) |
|---|---|---|
| Authentication and authorization across all portals | Pass | auth131 114/0, auth132 76/0, auth133 74/0, auth134 102/0, portal135 65/0, security 124/0, security-phase1 255/0 (4 known local warnings) |
| Multi-role and application access restrictions | Pass | auth132 76/0 (multi-role), auth133 74/0 and migration133 13/0 (application access), portal135 (WeSafety application gate via the local gateway); browser suites 1.3.1–1.3.5 all at baseline on the unchanged re-run |
| Central permission enforcement | Pass | auth134 102/0 (deny when missing, no frontend trust). Route review of `routes/api.php`: 366 routes; the only 13 without an `auth` guard are public by design (health, sign-in ×2, learner sign-up, password policy, forgot / reset password, public settings, affiliate sign-up, referral track / lookup, public enquiries ×2) |
| Super Admin protection | Pass | auth131 / auth134 (staff never inherit Super Admin, Super Admin-only routes return 403 to others, including `/api/lms/settings` in the isolation suite) |
| **Sales Agent data isolation (incl. S1)** | **Pass after fix** | Isolation suite 27 / 3 before the fix (the 3 = S1), **30 / 0 after** (§5.1); kpi136 also refuses agents on 14 staff KPI endpoints (41 calls) and keeps their commission stats scoped to themselves |
| Public enquiry spam protection | Pass (tested locally; intake off) | enquiries138 128/0, webforms1310 166/0, enquiryadmin139 105/0: Turnstile against a local fake built to Cloudflare's contract; honeypot, consent, per-IP / per-email / global caps, duplicate window |
| Rate limiting and trusted proxy handling | Pass (locally) | Sign-in lockout and per-IP limits (auth suites, security-phase1); `TRUSTED_PROXY` handling (enquiry suites). Real proxy unverified (I-07) |
| File access and path traversal | Pass | Code review: avatar / course images accept only `^[a-f0-9]{32}\.(jpg\|png\|webp)$` within fixed folders; support attachments only `ATT-<id>` with ownership / inbox check and stored-name regex; attachments sent with `Content-Disposition: attachment` and a sandbox CSP. security-phase1 §6 probes (`../../.env` as attachment id, material id, avatar and course-image name) all return 404 with no content; uploaded file names are stored under random names. Local Apache still serves `/start-dev.cjs`, `/package.json`, `/apps/website/local-server.cjs` (deployment must exclude them) |
| Sensitive data exposure and audit logging | Pass | Suites assert no password hash, token hash, session token or internal error in any response (auth134, kpi136, security-phase1); enquiry emails carry no visitor personal data (1.3.11 suite); Super Admin LMS settings never return the key (isolation suite). Audit logging: 29 audit-trail assertions pass across auth132 (3), auth133 (2), auth134 (5: permission grants / revokes with actor, target and change), security-phase1 (8), enquiries138 (2), enquiryadmin139 (5) and course1312 (4) |
| Database credentials and password rotation | **Open (owner action)** | No production credentials exist yet, so production starts with fresh ones. The Stage 1.1 precautionary rotation list (§9 of that report) is still not performed for the local environment; local MariaDB `root` has no password. Not rotated, per this brief |

### 5.1 S1: Sales Agents could list every learner's LMS hand-off records

- **Finding (Stage 1.3.13 §7.3):** `GET /api/lms/enrollments` and `GET /api/lms/log` were guarded only by
  `can:enrollments.view`, which Sales Agents hold by default, and their queries are not scoped to the agent's
  customers.
- **Proved before the fix** (KPI test stack, demo data, two planted hand-off rows marked "S1 probe"): a Sales Agent
  received **200** on `/api/lms/enrollments?status=all`, `/api/lms/enrollments` and `/api/lms/log`, and the responses
  contained another agent's customer's enrollment code and the planted log rows. Result: 27 passed, 3 failed
  (`phase-1-3-14-isolation-results-before-fix.json`).
- **Fix:** Sales Agents are refused with 403 on those two views (§3).
- **After the fix:** 30 / 0. Agent gets 403 with nothing leaked; agent still 403 on overview, courses, mappings,
  settings, sync and retry (no row changed); agent's `/api/enrollments` and `/api/orders` list only their own three
  records, another agent's enrollment or order is 404; `/api/students`, `/api/enquiries`, `/api/team`,
  `/api/sales-agents` 403; the agent's own `/api/sales/enrollments` still 200. Admin, Support and Super Admin still
  see both views with the planted rows; Finance and Marketing 403. All planted rows removed.
- Harness note: the first pre-fix run also failed two scoping checks because `mysql.exe` on Windows ends lines with
  `\r\n`, so the expected-code set kept a trailing `\r`. The API had returned exactly the agent's own records. The
  harness split was fixed; no check was relaxed.

---

## 6. Outstanding issue register

Severity describes impact: **Critical** (exploitable or data-losing now), **High** (serious risk or a missing core
prerequisite), **Medium**, **Low**. Whether an item blocks production is assessed separately in the last column: a
Medium item can still block go-live when the release cannot proceed without it. No item is Critical. Owners are roles
(checklist §1).

| ID | Issue | Severity | Owner | Required action | Blocks production |
|---|---|---|---|---|---|
| I-01 | **Moodle integration blockers (Stage 1.3.13 B1–B8):** no confirmed Moodle web-service access, no staging Moodle, no course / role IDs, account rules undecided, PKR-only enrolments, privacy terms for data sharing, learner sign-up decision, NEBOSH registration path | High for the integration; not for go-live | Owner, Moodle administrator | Resolve B1–B4 before an adapter stage; keep the integration off | **No** (integration stays off) — B5 and B7 tracked separately as I-16, I-17 |
| I-02 | **Unknown workspace changes:** migration 029 edited after being applied; migration 031 added without a rollback; `tst-kpi-module.js` write actions (Employees, Affiliates); Central Dashboard menu item | High | Owner + Engineering lead | Identify the author; approve or revert; never edit an applied migration again; add a 031 rollback or accept restore-only; update the KPI suites if approved | **Yes** |
| I-03 | **Six KPI regression failures** (API 2, browser 4), all caused by I-02's KPI change: the module now writes to `/api/team` and the Employees page has create / edit / suspend / reset / delete controls, against the approved read-only design | Medium (follows I-02) | Owner | Clears when I-02 is decided: suites updated to the approved scope, or the module restored | **Yes** (until I-02 is decided) |
| I-04 | **Four website self-check failures** (`verify`, `verify-seo`, `verify-i18n`, `verify-registration`): stale expectations predating Stage 1.3.10, identical output each stage | Low | Engineering lead | Update the four scripts to the current site, with owner review of the SEO / i18n expectations | No |
| I-05 | **Production course catalogue empty** (production seed creates none; no codes or prices may be invented); website courses stay "not linked" | High | Owner | Supply real course codes, titles and prices; load after the first deployment; then link website courses | **Yes** (sales and enrolment cannot work without it) |
| I-06 | **Turnstile and privacy notice not ready:** no real keys; privacy notice is a draft; retention periods unapproved | Medium | Owner + Privacy / legal | Approve the notice and its version; obtain keys; then the intake activation stage | No for go-live (intake off); **Yes** for intake |
| I-07 | **Hostinger proxy and web-server configuration not defined or verified:** document root, `.htaccess` honouring, `TRUSTED_PROXY`, website origin, `/api/public/enquiries*` routing, WeSafety gate | High | Hosting operator + Engineering lead | Decide topology (D4), write the rules, verify on staging (checklist G1, G3, G4) | **Yes** |
| I-08 | **Scheduled email quiet-hours and retention jobs:** were missing from the scheduler templates (fixed this stage); retention commented out pending approval; cadence and `flock` unverified on the host | Medium | Hosting operator + Owner | Install per checklist §8.2; dry-run both; enable retention after approval | No (producer is in the templates; retention off is safe) |
| I-09 | **Missing production credentials and configuration:** DB accounts, `MFA_` / `LMS_` / `MAIL_ENCRYPTION_KEY`, `ENQUIRY_HASH_KEY`, Super Admin seed, origins, `TRUSTED_PROXY`, business-rule values | High | Engineering lead + Owner | Generate and store per checklist §5 | **Yes** |
| I-10 | **LMS test-suite limitations:** the legacy suites `apilms.mjs` / `stlms-db.mjs` need `fake-lms/router.php`, which does not exist anywhere; the legacy audit runner refuses to start while port 3306 is in use (the user's MariaDB) and targets `tst_partner_platform_test`; no adapter exists for TST LMS / Moodle, so no live connector test is possible | Medium | Engineering lead | Restore or rewrite the fake LMS; run the legacy audit suites on a machine with a free port 3306 or adapt the runner; build connector tests with the adapter stage | No (LMS off); coverage today: unit `lms-http`, `lms-provider-environment`, `lms-reconcile`, the course-mapping suites and the isolation suite |
| I-11 | **S1** (Sales Agents saw all LMS hand-off rows) | Medium (latent while LMS empty) | Engineering lead | **Fixed this stage**; owner approval of the access change (G9) | No once approved |
| I-12 | **Production topology undecided (D4)**, including the separate WeSafety vinext / Cloudflare app and the website's preview canonical domain | High | Owner + Hosting operator | Decide hosts and domains for every component | **Yes** |
| I-13 | **No CSP / HSTS for frontend, website and WeSafety;** external Google Fonts | Medium | Engineering lead | Define and test CSP per component; HSTS on every host; consider self-hosting fonts | **Yes** (part of G4) |
| I-14 | `migrate.php` has no checksums (an edited migration goes unnoticed where it already ran) | Medium | Engineering lead | Add checksums in a later stage; meanwhile, never edit applied migrations | No |
| I-15 | Tests not run on the production engine (MariaDB 10.4.32 here vs 10.6+ / MySQL 8 required); triggers untested under binary logging and shared-hosting privileges; least-privilege app account may be impossible on shared hosting | High | Engineering lead + Hosting operator | Full migration + smoke run on staging with the production engine and host | **Yes** |
| I-16 | Orders and payments are PKR-only; Vietnam (VND / USD) registrations cannot become paid enrolments (1.3.13 B5) | Medium | Owner | Decide staff activation for Vietnam or a multi-currency stage | No for Pakistan go-live; **Yes** for Vietnam sales |
| I-17 | Platform learner sign-up open by default (`LEARNER_REGISTRATION_OPEN=true`) while `tst.edu.vn` is authoritative (duplicate learner accounts, 1.3.13 D1–D3) | Medium | Owner | Decide and set the switch (G8) | **Yes** until decided (default creates duplicates) |
| I-18 | Super Admin may sign in from the shared `/login` by default (`SUPER_ADMIN_COMMON_SIGNIN=true`) | Low | Owner | Recommend `false` in production | No |
| I-19 | Browser suites are sensitive to slow page loads: fixed timeouts / waits (1.3.3 1.5 s hydration wait; 30 s network-idle waits that include external fonts) | Low | Engineering lead | Make waits condition-based; stop depending on external fonts in tests | No |
| I-20 | Stage 1.1 precautionary credential rotation not done; local MariaDB `root` and `pma` without passwords; local `.env` uses `root` | Medium (local environment) | Owner | Perform the Stage 1.1 §9 list when convenient; never copy local credentials to production | No (production uses fresh credentials) |
| I-21 | No version control in this workspace (`apps/platform` syncs with Lovable elsewhere); release artefacts have no tag or reproducible source here | Medium | Engineering lead | Build releases from a controlled repository with a tag per release | **Yes** (a rollback needs a known previous release) |
| I-22 | `apps/wesafety/public/customer-plans/` holds a third-party company's document inside a public folder | Medium | Owner | Review before any upload; exclude from deployment unless approved | No if excluded (checklist §3) |
| I-23 | Local Apache serves `/start-dev.cjs`, `/package.json`, `/apps/website/local-server.cjs` (security-phase1 warnings, unchanged since Stage 1.1) | Low (local) | Engineering lead | Never upload them (checklist §3, §9.3) | No if excluded |
| I-24 | **WeSafety app tests: 45 of 109 fail** (first run in any stage). The tests date from 1 Nov, the shell `public/index.html` from 12 Nov. It is unknown whether they are stale tests or real regressions in the culture / HSE workspace modules | Medium | Engineering lead (WeSafety) | Triage each failure: update stale tests or fix the defect; add the suite to the stage regressions | **Yes** for releasing the WeSafety workspace, until triaged |

---

## 7. Full regression testing (actual runs, 22 December 2026)

All runs used throwaway databases on the local MariaDB (`tst_auth_p1314`, `tst_kpi_p1314`, `tst_enq_p1314`,
`tst_web_p1314`, `tst_ntf_p1314`, `tst_crs_p1314`) and my own servers on separate ports (gateway 3171, PHP
8171 / 8173 / 8174, Vite 5171, a temporary Apache on 127.0.0.1:8181, and each suite's own ports). Never the user's
servers, `tst_partner_platform` or `tst_partner_platform_test`. No real email was sent: mail delivery stayed off
except inside the 1.3.11 suite, which points it at its own fake SMTP server on 127.0.0.1 with `.invalid` / test
addresses. Evidence: `docs/architecture/phase-1-3-14-regression-*.json`.

| Suite | Baseline | This stage (actual) | Classification |
|---|---|---|---|
| **Sales Agent isolation (new, `test-sales-isolation-phase1314.cjs`)** | — | 27 / 3 before the fix; **30 / 0** after; 30 / 0 again in the regression run | New suite, passes |
| KPI API (1.3.6) | 47 / 2 | 47 / 2, same two checks | **Pre-existing** (I-03) |
| KPI browser (1.3.6) | 70 / 4 | Run 1: 63 / 5 (page-load timeout at the first affiliate / agent sign-in on a fresh Vite). Re-run unchanged: **70 / 4**, same four checks | **Pre-existing** (I-03); run-1 timeout environmental |
| Portal integration API (1.3.5) | 65 | 65 / 0 | Pass |
| Portal integration browser (1.3.5) | 19 | Run 1: 6 / 1 (timeout). Re-run: **19 / 0** | Pass |
| Auth and permissions (1.3.4) | 102 | 102 / 0 | Pass |
| Permissions browser (1.3.4) | 27 | Run 1: 0 / 1 (timeout). Re-run: **27 / 0** | Pass |
| Auth and application access (1.3.3) | 74 | 74 / 0 | Pass |
| Application access browser (1.3.3) | 14 (timing-sensitive, W7) | Run 1: 0 / 1 (timeout). Re-run: **14 / 0** | Pass |
| Application access migration (1.3.3) | 13 | 13 / 0 | Pass |
| Multi-role auth (1.3.2) | 76 | 76 / 0 | Pass |
| Team roles browser (1.3.2) | 9 | Run 1: 0 / 1 (timeout). Re-run: **9 / 0** | Pass |
| Portal routing auth (1.3.1, incl. the no-staff API) | 114 | 114 / 0 | Pass |
| Admin portal browser (1.3.1) | 35 | Run 1: stopped by a timeout. Re-run: **35 / 0** | Pass |
| Security (integration) | 124 | 124 / 0 | Pass |
| Security phase 1 (with the temporary Apache) | 255, 4 warnings | 255 / 0, the same 4 warnings | Pass; warnings pre-existing (local HTTP cookie; I-23) |
| Unit tests (`node --test`, incl. PHP tests and LMS `lms-http`, `lms-provider-environment`, `lms-reconcile`) | 85 | 85 / 85 | Pass |
| TypeScript (`tsc --noEmit`) | OK | OK | Pass |
| Enquiry admin API (1.3.9) | 105 | 105 / 0 | Pass |
| Enquiry admin browser (1.3.9) | 62 | Run 1: 1 / 1 (timeout). Re-run: **62 / 0** | Pass |
| Enquiry foundation (1.3.8) | 128 | 128 / 0 | Pass |
| Website forms (1.3.10) | 166 | Run 1: 1 / 1 (harness: my missing PHP log folder). Re-run: **166 / 0** | Pass |
| Enquiry notifications (1.3.11) | 111 + 1 observation | Run 1: 3 / 2 (same harness error). Re-run: **111 / 0**, the same observation (an SMTP 450 at RCPT is classed as permanent; existing behaviour) | Pass |
| Course mapping API (1.3.12) | 95 | 95 / 0 | Pass |
| Course mapping browser (1.3.12) | 24 | 24 / 0 | Pass |
| Website self-checks (`apps/website/verify*`, 14) | 10 pass, 4 fail | 10 / 4; the 4 outputs are byte-identical to 1.3.12 | **Pre-existing** (I-04) |
| WeSafety app tests (`apps/wesafety/tests`, 110 files; first run in any stage) | none | **64 pass, 45 fail, 1 skipped** (`build-tst-example.cjs`, which rewrites a project file). The 512 WeSafety files were hash-identical before and after | **Pre-existing**: no WeSafety file changed in this stage; the tests date from 1 Nov and the shell `public/index.html` from 12 Nov (I-24) |
| Legacy audit suites (`apps/platform/audit/suites`, 46 files, incl. `apilms`) | — | **Not run**: the runner refuses while port 3306 is in use (the user's MariaDB, not stopped) and targets `tst_partner_platform_test`; `fake-lms/router.php` is missing | Limitation (I-10) |
| LMS live connector | — | **Not possible**: no TST LMS / Moodle adapter, no controlled Moodle | Limitation (I-01, I-10) |

**New failures introduced by this stage: none.**

Notes on the runs:

- **Browser timeouts (run 1).** Every local request answered within 1.5 s. The external Google Fonts requests
  (`fonts.googleapis.com`, `fonts.gstatic.com`) took 2.6–6 s in measured loads, and full page loads sometimes took
  21–42 s to reach "network idle". The suites wait at most 30 s. All six re-runs, unchanged, passed their full
  baselines. Free memory was about 1.7 GB of 15.6 GB, with other applications open.
- **Abandoned diagnostic.** I briefly tried re-running with a Playwright shim that blocked the font hosts, without
  editing any test. The shim's request routing slowed every page (portal browser 8 / 1, permissions browser 0 / 1), so
  I stopped it. Its results are **not** used as evidence. The files `phase-1-3-14-regression-browser135-nofonts.json`
  and `…-browser134-nofonts.json` are kept for transparency.
- **Harness fixes (no check changed).** I created the missing PHP log folder for the 1.3.10 and 1.3.11 suites. The new
  isolation suite now splits `mysql.exe` output on `\r\n`. The WeSafety tests ran with a preload that only redirects their hard-coded
  `/tmp/…` artefact writes into the scratchpad. `build-tst-example.cjs` was skipped because it rewrites
  `apps/wesafety/lib/tst-example-data.mjs`.
- **Evidence:** `docs/architecture/phase-1-3-14-regression-*.json` (with `-run1`, `-run2` and `-rerun` variants),
  `phase-1-3-14-isolation-results*.json`. The earlier stages' result files and backup exports that the suites
  overwrite were restored byte-identical (345 docs files, 7 exports).

---

## 8. Deployment and recovery plan

Full procedures: **`PRODUCTION_DEPLOYMENT_CHECKLIST.md`** and **`PRODUCTION_ROLLBACK_PLAN.md`**. In brief:

| Brief item | Where |
|---|---|
| Exact deployment sequence (15 steps, owner per step) | Checklist §7 |
| Database migration order (001–032; triggers in 009–012; 029 and 031 flagged) | Checklist §7.1 |
| Pre-deployment backup (first deployment vs later deployments; verified restore required) | Checklist §6 |
| Rollback (switches first; first-deployment, code-only, with-migration, configuration; per-migration scripts only with written approval; Stage 1.3.14 file rollback) | Rollback plan §3–§7 |
| Smoke tests and post-deployment verification | Checklist §9, §10 |
| Required environment variables (99 keys, names only, secret ones marked) | Checklist §5 |
| Required cron / scheduled jobs (9, retention off) | Checklist §8.2 |
| Responsible owners | Checklist §1 and every step |
| Go / no-go gates | Checklist §2 (G1–G10) |

No deployment or migration was executed against production.

---

## 9. Corrections to the Stage 1.3.13 report

1. **Legacy LMS suites (`apilms.mjs`, `stlms-db.mjs`):** the 1.3.13 report said they could not run because the seeder
   no longer creates their demo accounts. That is wrong: `DatabaseSeeder::demoAccounts` still creates them in
   local / testing. The real reasons are that the suites need `fake-lms/router.php`, which does not exist anywhere in
   the workspace or nearby folders, and that their runner needs a free port 3306 (I-10).
2. **S1:** reported as open and unchanged in 1.3.13; fixed in this stage (§5.1), pending owner approval (G9).

---

## 10. Final production-readiness decision

| Area | Status | Evidence | Remaining issue | Production blocker |
|---|---|---|---|---|
| Application code: API, auth, permissions | Ready | All API / security suites at baseline (§7) | — | No |
| Sales Agent isolation (S1) | Ready (pending approval) | Isolation 27/3 → 30/0 (§5.1) | Owner approval of the access change (G9) | No |
| Frontend (React) build | Ready | `tsc` OK; all 8 earlier browser suites at baseline (unchanged re-run) | Timing-sensitive browser waits (I-19) | No |
| KPI dashboard module | Not ready | KPI 47/2 and 70/4 | Outside change undecided (I-02, I-03) | **Yes** |
| Migrations and schema | Not ready | Fresh vs upgrade identical (1.3.12); 032 latest | 029 edited, 031 no rollback (I-02); not run on the production engine (I-15) | **Yes** |
| Hosting, web server, proxy | Not ready | No production config in the workspace | Topology, rules, WeSafety gate, `TRUSTED_PROXY` (I-07, I-12) | **Yes** |
| Security headers (CSP / HSTS) for frontends | Not ready | API headers present; none for frontend / website / WeSafety | I-13 | **Yes** |
| Production secrets and configuration | Not ready | `.env.example` complete (97/99, 2 test-only) | No production values (I-09) | **Yes** |
| Course catalogue | Not ready | Production seed creates none | Real catalogue needed (I-05) | **Yes** |
| Learner registration alignment | Not ready | `LEARNER_REGISTRATION_OPEN` defaults to true | Owner decision (I-17) | **Yes** |
| Release management | Not ready | No git in workspace | Controlled, tagged releases (I-21) | **Yes** |
| WeSafety workspace (culture / HSE modules) | Not ready | Own tests 64 pass / 45 fail (first run) | Triage (I-24); hosting gate (I-07) | **Yes** |
| Scheduled jobs | Ready with conditions | Templates complete (9 jobs) | Host cadence / `flock`; retention approval (I-08) | No |
| Backup and recovery | Ready with conditions | Scripts, restore procedure, rollback plan | Off-server storage, restore test on staging | No |
| Website enquiry intake | Off (by design) | Enquiry suites 128/0, 166/0, 105/0, 62/0; intake answers 503 while off | Turnstile, privacy notice, proxy (I-06, I-07) | No (stays off) |
| Live email | Off (by design) | Mail off on a new database; 1.3.11 suite 111/0 (fake local SMTP only) | SMTP, staging mailbox test | No (stays off) |
| Moodle / LMS integration | Blocked (off) | 1.3.13 B1–B8 | No access, no adapter (I-01, I-10) | No (stays off) |
| Website self-checks | Ready with conditions | 10 / 14 pass | 4 stale scripts (I-04) | No |

**Final status: NOT READY FOR PRODUCTION.** Nine areas carry a production blocker. No defect was found in the tested
platform code (the one finding, S1, is fixed). The blockers are missing environment, configuration, business data and
decisions, the unresolved outside changes, and the untriaged WeSafety test failures.

---

## 11. Backup location

- **Stage 1.3.14 pre-change backup:** `backups/phase-1.3.14-production-readiness-2026-12-22/files/` with
  `MANIFEST.sha256` (5 files; verify from `files/` with `sha256sum -c ../MANIFEST.sha256`). Re-verified at the end
  of the stage: 5 / 5 OK. A `README.md` in the folder describes it.
- **Regression exports** written by the earlier suites during this stage: `…/regression-exports/` in the same
  folder; the earlier stages' own exports were restored byte-identical (7 files).

---

## 12. Restrictions compliance

| Restriction | Kept |
|---|---|
| Do not deploy | Yes: nothing deployed; no hosting account accessed |
| Do not enable public enquiry intake | Yes: `PUBLIC_ENQUIRIES_ENABLED` unchanged (off) in the project; enabled only inside throwaway test processes by the earlier suites |
| Do not enable live emails | Yes: no real email sent; delivery was enabled only inside the 1.3.11 suite's throwaway database, towards its fake SMTP server on 127.0.0.1 |
| Do not activate Moodle integration | Yes: no adapter, no settings change |
| Do not rotate production credentials | Yes: none rotated, none created |
| Do not modify production databases | Yes: only my own `tst_*_p1314` databases, dropped at the end |
| Do not delete or overwrite unknown changes | Yes: migrations 029 / 031, KPI module and menu untouched (hashes in §2) |
| Do not hide or weaken failing tests | Yes: no suite or assertion changed; failures reported as they ran; diagnostic runs are labelled and listed separately |
| Do not claim production readiness without evidence | Yes: NOT READY |
| Backup before code changes | Yes: §3 / §11 |

---

## 13. Clean-up record

| Item | Result |
|---|---|
| Test stacks | KPI stack (PHP 8171, Vite 5171, gateway 3171) and development stack (PHP 8171 / 8173, Vite 5171, gateway 3171) stopped by their recorded process IDs |
| Temporary Apache | Stopped (127.0.0.1:8181, scratchpad configuration). The user's Apache (PIDs 26976 / 24436) was not touched |
| Suites' own servers | Stopped by the suites. No listener is left on any Stage 1.3.14 test port, and no test node, PHP or headless Edge process remains |
| Databases | Dropped `tst_auth_p1314`, `tst_kpi_p1314`, `tst_enq_p1314`, `tst_web_p1314`, `tst_ntf_p1314`, `tst_crs_p1314`, and users `tst_p1314`, `tst_k1314`, `tst_p1314e`, `tst_w1314`, `tst_p1314n` (both hosts). `tst_partner_platform` and `tst_partner_platform_test` were not touched. The user's MariaDB (PID 13024) keeps running |
| Secrets and fixtures | Deleted the scratchpad secrets file, the fixture account file and the migration logs |
| Evidence restore | 345 docs files and 7 earlier backup exports were restored byte-identical. The restore step also moved this stage's two new deliverables (its name filter only protects `phase-1-3-14` files); I moved them back unchanged |
| WeSafety tests | 512 WeSafety files hash-identical before and after. QA artefacts written to the scratchpad, not to `C:\tmp` |
| API error log | Only the entries the suites produce on purpose: the 1.3.3 migration's 42S02, and the 1.3.8 / 1.3.11 failure-path tests (Turnstile errors, missing configuration, caps, fake local SMTP refusals with masked test addresses). No real email was sent |
| Backup | Re-verified 5 / 5 |
| Protected outside files | Hashes unchanged (§2) |

---

## 14. Final status

**NOT READY FOR PRODUCTION.**

- **Done:** configuration audit (§4); security verification (§5) with S1 fixed and proven; issue register of 24
  items (§6); full regression (§7); deployment checklist and rollback plan; corrections to Stage 1.3.13.
- **Blocking production:** I-02 / I-03 (outside changes, KPI), I-05 (catalogue), I-07 / I-12 / I-13 (topology,
  web server, headers), I-09 (secrets), I-15 (production engine and host untested), I-17 (learner sign-up decision),
  I-21 (release management), I-24 (WeSafety test failures to triage).
- **Off by design and gated separately:** website intake, live email, Moodle integration, enquiry retention.
- **Owner approval needed for:** the S1 access change and the other Stage 1.3.14 file changes (G9), and every
  blocker decision above. No deployment or activation will be started without explicit written approval.
