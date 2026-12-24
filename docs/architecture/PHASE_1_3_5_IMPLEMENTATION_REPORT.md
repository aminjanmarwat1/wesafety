# Stage 1.3.5 — Portal Integration: Implementation Report

| | |
|---|---|
| Stage | 1.3.5 Portal Integration |
| Date | 2026-12-20 |
| Environment | Local, isolated test stack only: throwaway MariaDB database `tst_auth_p135`, PHP built-in server, Vite, the Node gateway (`apps/website/local-server.cjs`), and a temporary Apache on 127.0.0.1:8181 started from a copy of the XAMPP configuration. Nothing deployed. No production database, configuration or credential touched. |
| Final status | **PASS WITH WARNINGS** (section 11) |

## 1. Summary

The Admin portal (with its Support, Finance and Marketing roles), the Affiliate, Sales Agent and Learner portals, and the Super Admin all use **one** authentication contract. That contract is:

- one sign-in request, `POST /api/auth/login`;
- one HttpOnly session cookie, plus a readable CSRF cookie;
- `GET /api/auth/me` as the source of truth;
- `POST /api/auth/logout` with the CSRF token;
- application access and permissions decided by the API on every request.

The backend already behaved this way. This stage made the **portals** follow it reliably and closed gaps around direct file access.

Defects found and fixed. Each was reproduced on the unchanged code first and re-tested after:

| # | Defect (verified before any change) | Before | After |
|---|---|---|---|
| D1 | A portal opened in a **new tab** sent a signed-in user to `/login`. This happened when "remember me" was not ticked: the display copy lives in per-tab `sessionStorage`, and the guards never asked the API. | `/login` (Affiliate, Sales Agent, Admin) | Portal opens (all portals, Super Admin included) |
| D2 | A session that **expired or was revoked while a portal was open** was not noticed on focus: the 1.3.4 refresh swallowed the 401. | Stayed on `/affiliate/dashboard` | `/login` + "Your session has ended" |
| D3 | A named third-party company's **internal HSE plan** (`/customer-plans/*`, and the same data in `culture-plan-intake-model.js`) was **served to anyone**, through the gateway and directly by Apache. | 200 for anonymous visitors | Super Admin only through the gateway; refused by Apache |
| D4 | **Apache served the gated WeSafety files directly** (shell, bridge script, `/iso`, `/v42`, `/customers`, `/learner`, the folder listing), bypassing the gateway's checks (Phase 1.1 finding P11-10, WeSafety part). | 200 | 403 (local/test configuration) |
| D5 | **Sign-out was fire-and-forget**: the portal said "signed out" even if the server never ended the session. | No feedback | Awaited. If the server can't confirm, a warning shows and the CSRF cookie is removed, so the session isn't restored. |
| D6 | Found by the new browser test: a session restored in a new tab on **another portal's URL** crashed the Admin shell (`useAdminSettings` read an Affiliate's preferences), losing the "no access" message. The race existed before but was rarely hit. | Error boundary, toast lost | Own home + "You don't have access to that page." |

Results:
- New API/gateway suite: **65/65**, including 3 Apache checks.
- New browser test: **19/19**.
- Every earlier suite passes (section 8). The first Phase 1.1 run had one failure, caused by a gateway-to-PHP connection timeout in the test environment; the unchanged re-run passed 255/255.
- Clean type check, and clean lint on every changed file.

No backend (PHP) file changed, and there is no database change.

## 2. Scope and restrictions honoured

Done: brief items 1–10.

Not done, as instructed:
- no deployment;
- no change to the role or permission architecture (roles, permissions, resolution and middleware are untouched);
- Customer and ISO stay `not_ready` and are not granted;
- WeSafety's missing backend was **not** built;
- nothing from Stage 1.3.6.

Standing rules:
- No secret values were printed. The throwaway secrets file was deleted.
- API response structures are unchanged.
- Every modified file was backed up before editing (section 10).
- Existing security checks were not weakened. The Apache rules turn a Phase 1.1 warning into a pass, but no check was changed.

## 3. Audit (verified before changes)

### 3.1 Portals

| Area | Admin (+Support, Finance, Marketing) | Affiliate | Sales Agent | Learner (`/student`) | Super Admin |
|---|---|---|---|---|---|
| Sign-in | shared `/login` → `POST /api/auth/login {entry: common}` | same | same | same | same endpoint, private `/admin` page (`entry: admin`) or `/login` |
| Session | HttpOnly `tst_session` + readable `tst_csrf`, path `/`, SameSite Lax | same | same | same | same |
| Route guard | client guard on a display copy (`AdminShell`) | `AffiliateShell` | `SalesAgentShell` | `StudentShell` | `SuperAdminGate` (React pages); the WeSafety shell is gated by the gateway |
| Restore on load | `/me` only when the tab already had a copy (**D1**) | same | same | same | same |
| Live checks | 1.3.4: `/me` on focus and after 403 "forbidden"; **401 ignored (D2)** | none (no session events) | as Admin | none | none (skipped by design) |
| Sign-out | fire-and-forget (**D5**) | same | same | same | same |
| Menus/buttons by permission | yes (1.3.4) | n/a (role has no catalogue permissions; data is scoped by ownership) | yes (1.3.4) | n/a (same) | all |
| Application access | API: sign-in + every request; portal shows the no-access screen | same | same | same | protected (can't be revoked) |

### 3.2 Gateway and Apache

- The Node gateway already refused `/dashboard`, the WeSafety scripts, `/iso`, `/v42`, `/customers` and `/learner` without a session that passes `/api/auth/me` (1.3.1 and 1.3.3). It also blocks DNS rebinding, traversal, private dev paths and 8.3/stream spellings.
- **But** its step 4 served *any other* file in `apps/wesafety/public` without a check, including `customer-plans/` (**D3**).
- The repository sits under the XAMPP document root (`C:/xampp/htdocs`, `AllowOverride All`, `Options Indexes`). There was no `.htaccess` in `apps/wesafety/public`, so Apache served the shell, the gated scripts, the gated application folders and a directory listing (**D4**). Measured with the temporary Apache (rules removed): all 200.
- No production hosting or web-server configuration exists in the repository (section 6).

### 3.3 WeSafety (audited separately)

See section 7.

## 4. Changes implemented

### 4.1 Session restore from the API (D1): `lib/sessionRestore.ts` (new)

- `checkSession()` makes one `GET /api/auth/me`, shared by everything that asks at the same moment. The root sync and the portal guard mount together and send a single request. The answer is adopted as the local copy (`adoptSession`) before the promise resolves. A 401 is reported as `unauthorized`.
- `restoreSession()` is called by **all five guards** (Admin, Affiliate, Sales Agent, Learner, Super Admin) before they read the local copy:
  - With a local copy, or with no `tst_csrf` cookie, it returns at once, as before.
  - Otherwise it asks the API once. The guard then opens the right portal, or sends a visitor of another role to their own home with "You don't have access to that page.", or sends an anonymous visitor to `/login`.
- It first waits for any sign-out in progress, so a session being ended is never brought back.
- Why the CSRF cookie: the API sets it with the session and clears it on sign-out and on every refused session. It is a hint worth one request, never proof. A stale pair costs one `/me`, which returns 401, and the API clears both cookies.
- No authority moves to the browser: the copy only decides what to render, and the API checks every request.

### 4.2 Live session sync (D2): `components/auth/ApiSessionSync.tsx`

- The initial check now also runs in a tab **without** a local copy when the browser may hold a session. It is not run on public pages. It shares the guard's request.
- The 1.3.4 refresh (focus or visibility at most every 15 s; after a 403 "forbidden" at most every 5 s) now does four more things:
  1. **ends the session on 401**, because `/api/auth/*` 401s never reach the global listener;
  2. ends it if the account no longer opens a portal;
  3. goes to the new account's home if another account signed in in this browser;
  4. **shows the no-access screen** when application access was withdrawn, and keeps the user on `/change-password` when one is required.
- The Super Admin is still skipped by the refresh (1.3.4 design). Their pages call the API, and any 401 there ends the session.

### 4.3 Session-change events (consistency)

- `affiliateAuth`, `studentAuth` and `superAdminAuth` now raise the same `tst:session-changed` event as Admin and Sales Agent.
- `AffiliateShell` and `StudentShell` subscribe, so a refreshed copy updates them at once.

### 4.4 Sign-out (D5): `lib/apiSession.ts` (new)

- `endApiSession()` sends `POST /api/auth/logout` with an 8 s timeout. It resolves `true` when the server confirmed, or when the session was already gone (401). Otherwise it removes the readable `tst_csrf` cookie (host-only and parent-domain variants, for `COOKIE_DOMAIN`) and resolves `false`.
- Every portal `signOutX()` still clears the local copy at once, and now returns that promise. The call sites are:
  - Admin user menu and sidebar;
  - Affiliate, Sales Agent and Learner shells;
  - Super Admin header and sidebar;
  - the application no-access screen;
  - "Sign out" on the change-password page.

  Each one navigates as before and, if the result is `false`, shows "You're signed out on this device, but the server couldn't confirm it. The session ends on its own when it expires."
- The HttpOnly session cookie can't be removed from script. In that case the session ends server side on expiry or idle timeout (section 11, W4).

### 4.5 Admin shell fix found by testing (D6)

`AdminShell` called `useAdminSettings()` before its guard decided. When a restored session belonged to another portal, the account preferences of that account arrived without `general`, and `general.landingPage` threw inside the root error boundary. Fix:
- `useAdminSettings(enabled = true)` gained an `enabled` flag, and `AdminShell` passes `session !== null`, so it fetches the Admin's settings only for a confirmed Admin session;
- the start-page read uses optional chaining.

The 1.3.4 Admin suites still pass.

### 4.6 Gateway: `apps/website/local-server.cjs`

- `customer-plans` was added to the gated application folders, under the WeSafety application, which is the Super Admin only. It is matched by name in any case, with trailing dots and spaces stripped, and by real path (8.3 short names).
- `culture-plan-intake-model.js` was added to the gated scripts (Super Admin only, like the shell). It embeds the same plan data and is loaded by nothing.
- **Hidden files are never served** from the WeSafety folder (steps 3 and 4): a 404 and a `[security] hidden-file-refused` log line. Both the decoded request path and the real path are checked, so the new `.htaccess` files are not readable through the gateway.

### 4.7 Apache, local/test configuration (D4): new `.htaccess` files

- `apps/wesafety/public/.htaccess`:
  - `Options -Indexes` and `DirectoryIndex disabled`;
  - `Require all denied` for `index.html`, `wesafety-platform-integrated.js`, `tst-kpi-module.js` and `culture-plan-intake-model.js` (any case, trailing dot or space), and for every hidden file.
- `iso/`, `v42/`, `customers/`, `learner/` and `customer-plans/` each get `Require all denied`. These folders are served only through the gateway.
- The gateway reads files from disk, so it is unaffected. Ordinary public WeSafety assets stay public on both, as before (parity).
- Verified on a temporary Apache (copy of `httpd.conf`, `Listen 127.0.0.1:8181`, SSL and vhosts includes removed, own logs and PID file). The real XAMPP configuration was not modified.

### 4.8 Behaviour changes to note

- A new tab, a bookmark or a link opened in another window now opens the portal for a signed-in user, instead of asking them to sign in again.
- An expired or revoked session now ends the moment the tab regains focus (at most every 15 s), not at the next click.
- A sign-out that the server can't confirm now shows a warning toast.
- `/customer-plans/*` and `/culture-plan-intake-model.js` now need a Super Admin session.

## 5. Portal integration status

| Portal | Login | Logout | Restore (reload / new tab) | Route guard | Expired / revoked session | Application access (sign-in + every request) | Permissions |
|---|---|---|---|---|---|---|---|
| Admin (+Support, Finance, Marketing) | ✔ | ✔ awaited | ✔ / ✔ | ✔ | ✔ 401 → `/login` | ✔ | ✔ server; menus/pages/buttons (1.3.4) |
| Affiliate | ✔ | ✔ | ✔ / ✔ | ✔ | ✔ | ✔ | n/a (ownership-scoped API) |
| Sales Agent | ✔ | ✔ | ✔ / ✔ | ✔ | ✔ | ✔ | ✔ server; menus/pages/buttons (1.3.4) |
| Learner (`/student`) | ✔ | ✔ | ✔ / ✔ | ✔ | ✔ | ✔ | n/a (ownership-scoped API) |
| Super Admin | ✔ | ✔ | ✔ / ✔ | ✔ (+ gateway for the WeSafety shell) | ✔ (API calls) | protected | all |
| WeSafety shell | via Super Admin | bridge: awaited, CSRF | gateway checks `/me` on every load | gateway (Super Admin only) | bridge: any API 401 → `/login` | WeSafety (Super Admin only) | n/a |
| Customer, ISO | **disabled** (`not_ready`, can't be granted); static demos served only to the Super Admin for review | | | | | | |

## 6. Production web-server protection for `/dashboard`, `/iso`, `/v42`, `/customers`, `/learner`

**Status: BLOCKED. No hosting configuration exists in the repository** (no vhost, Nginx or IIS config, Dockerfile or deployment manifest; `INTEGRATION_STATUS.md` states "No deployment configuration"). It can't be implemented or verified until the hosting target is known.

What is protected now:
- **Node gateway** (dev and local): verified (section 8).
- **XAMPP Apache** (local and test, when the repository sits under the docroot): `.htaccess` rules, verified on a temporary Apache.

Requirements for production (recommendations, not implemented):
1. Serve `apps/wesafety/public` **only through an authenticating gateway**, i.e. the Node gateway or an equivalent that validates `GET /api/auth/me` server side. Never as a plain static root.
2. Make the web root a **build output folder**, not the repository. Source, `docs/`, `scripts/`, `backups/` and `apps/platform/api` must be unreachable.
3. If Apache or Nginx fronts the gateway: deny the gated files and folders directly (copy the rules from section 4.7) and **fail closed** when the gateway or API is down.
4. Hidden files, directory listings, NTFS stream and 8.3 spellings must be refused (Windows hosts).
5. `SESSION_SECURE_COOKIE=true` over HTTPS (the local warning in the Phase 1.1 suite).

## 7. WeSafety audit

| Item | Finding | Action |
|---|---|---|
| Access | The shell (`/dashboard` and the other WeSafety routes), bridge and KPI scripts are served by the gateway only to a session that `/me` confirms as Super Admin, opened through the Super Admin portal, with no pending password change, with the WeSafety application. | Unchanged; re-verified. |
| Session contract | The bridge uses the same API: `/api/auth/me`, sign-out with CSRF (awaited; it warns if not confirmed), and any API 401 → `/login`. | Already integrated; unchanged. |
| Missing backend | The shell calls `/api/culture/...` (24 references). **No such route exists** (404). Assessment data stays in the browser. | Documented; **not built** (brief item 7). |
| `/learner` folder | An older copy of the Super Admin shell, not the React Learner portal (`/student`). | Remains Super Admin only. Recommend removal later (W6). |
| Third-party data (D3) | `customer-plans/` (4 files) and `culture-plan-intake-model.js` contained a named company's internal plan. `index.html` inlines the same data, and is gated. No other file embeds it (searched). | Gated (gateway) and denied (Apache). Owner decision needed (W2). |
| Synthetic data | Root files (`assessment-records/`, `testpack-evidence/`, `fieldwork-examples/`, `data/` legal library) are synthetic or public reference and remain public on both servers. | Unchanged (W5). |

## 8. Tests executed and results

Everything below was run on 2026-12-20 against the isolated stack:
- gateway on :3139 → PHP on :8139 → MariaDB `tst_auth_p135`;
- a second API without the staff portal on :8140;
- Vite on :5139;
- the temporary Apache on :8181.

Login attempts were cleared between suites.

### 8.1 Before and after (same diagnostic, unchanged code vs final code)

| Probe | Before | After |
|---|---|---|
| New tab, Affiliate, not remembered | `/login` | `/affiliate/dashboard` |
| New tab, Sales Agent | `/login` | `/sales-agent/dashboard` |
| New tab, Support (Admin portal) | `/login` | `/admin/dashboard` |
| Session expired, then focus | stays on `/affiliate/dashboard` | `/login` |
| Anonymous `/customer-plans/hse-2026-source.json` (gateway) | 200 | 401 |
| Anonymous `/culture-plan-intake-model.js` (gateway) | 200 | 401 |
| Anonymous `.docx` plan (gateway) | 200 | 401 |
| Apache: shell `index.html`, bridge, intake model, plan JSON and `.docx`, `/iso/`, `/v42/index.html`, `/customers/`, `/learner/`, folder listing | 200 (all 10) | 403 (all) |

### 8.2 Suites

| Suite | Result | Evidence |
|---|---|---|
| **New: Stage 1.3.5 API and gateway** `scripts/test-portal-integration.cjs` (with `APACHE_BASE`) | **65 / 65**, 0 skipped (first run and final run on the final code) | `phase-1-3-5-test-results.json`, `phase-1-3-5-final-run-console.txt` |
| **New: Stage 1.3.5 browser** `scripts/test-portal-integration-browser.cjs` (Edge) | **19 / 19** (first run 14/15; the failure was the real defect D6, fixed) | `phase-1-3-5-browser-results.json` |
| Stage 1.3.4 API (permissions) | 102 / 102 | `phase-1-3-5-regression-auth134.json` |
| Stage 1.3.4 browser | 27 / 27 | `phase-1-3-5-regression-browser134.json` |
| Stage 1.3.3 API (application access) | 74 / 74 | `phase-1-3-5-regression-auth133.json` |
| Stage 1.3.3 browser | 14 / 14 | `phase-1-3-5-regression-browser133.json` |
| Stage 1.3.3 migration lifecycle | 13 / 13 | `phase-1-3-5-regression-migration133.json` |
| Stage 1.3.2 API (multi-role) | 76 / 76 | `phase-1-3-5-regression-auth132.json` |
| Stage 1.3.2 team-roles browser | 9 / 9 | `phase-1-3-5-regression-browser132.json` |
| Stage 1.3.1 API (portal routing, with the no-staff API) | 114 / 114, 0 skipped | `phase-1-3-5-regression-auth131.json` |
| Stage 1.3.1 admin-portal browser | 35 / 35 | `phase-1-3-5-regression-browser131.json` |
| `test-security.cjs` | 124 / 124 | `phase-1-3-5-regression-security.json` |
| `test-security-phase1.cjs`, **now with the Apache section** (255 checks; 236 without it) | Run 1: 254 / 255, **1 FAIL**, 4 warnings. Run 2: **255 / 255**, 4 warnings (see note) | `phase-1-3-5-regression-security-phase1-run1.json`, `phase-1-3-5-regression-security-phase1.json`, `…-run2-console.txt` |
| Unit tests (`node --test tests/*.test.cjs`) | 80 / 80 | console |
| TypeScript (`tsc --noEmit`) | pass | console |
| ESLint and Prettier, all 20 changed or new frontend files | pass, 0 problems | console |
| `node --check` on the gateway and the new scripts | pass | console |
| PHP | no PHP file changed | n/a |

**Note on the Phase 1.1 suite, run 1.** One check failed: `/api/commissions` with `dir=asc,(SELECT SLEEP(2))` returned **502** in 315 ms. The gateway's log shows the cause: `Proxy error to 127.0.0.1:8139/api/commissions?…: connect ETIMEDOUT`. The TCP connection from the gateway to PHP's single-threaded built-in development server timed out, so the request never reached PHP (nothing in PHP's log or error log). This stage changed neither PHP nor the gateway's `/api` forwarding. The suite was re-run unchanged and passed 255/255; it was the only proxy error in either run. Recorded as a test-environment transient, not a pass by omission: both runs are kept as evidence.

The 4 warnings in both runs:
- the known local-HTTP cookie without the Secure flag;
- three P11-10 remainders: Apache serves `start-dev.cjs`, `apps/website/local-server.cjs` and `package.json` (W1).

The WeSafety bridge-script probe in the same Apache section now **passes** ("not served"); before this stage it was a warning.

The earlier stages' result files were snapshotted before the regressions and restored afterwards (32 files, byte-identical), so they still show their original evidence. The PHP error log gained only the expected `42S02` entry written by the migration-lifecycle regression (as in 1.3.4).

### 8.3 Coverage of the brief's testing list

| Required | Covered by |
|---|---|
| Every active portal's authentication flow | API: "One sign-in and session contract", "Sign-out" (7 roles + Super Admin); browser: sign-in, reload, new tab, menu sign-out for Admin, Affiliate, Sales Agent, Learner; Super Admin restore |
| Direct URL access without login | API: "Gateway: direct URLs" (12 gated URLs × 2 request types, 14 spellings, portal shells); browser: 13 URLs → `/login`; stale cookie pair; Apache: 25 URLs + stream spelling |
| Users without application access | API: revoke for Support, Affiliate, Sales Agent, Learner (live 403, `/me` explains, sign-in 403, reset); gateway 403 for every non-Super-Admin role; browser: no-access screen while open |
| Permission-restricted pages and actions | API: grant and revoke `wallets.view` on a live session; forged permission headers ignored; 12 cross-portal or Super Admin-only refusals; self-escalation refused. Menus, pages and buttons: 1.3.4 browser (27/27) and API (102/102) suites |
| Logout, expired sessions, revoked access | API: sign-out without CSRF 419, with CSRF 200, cookies cleared, session revoked, reuse 401; expired, idle, revoked, suspended → 401; browser: expiry on focus, unconfirmed sign-out |
| Existing auth, security, API, browser, regression tests | section 8.2 |

## 9. Security findings

| ID | Severity | Finding | Status |
|---|---|---|---|
| S1 | **High** | Third-party customer plan (`customer-plans/*`, `culture-plan-intake-model.js`) publicly downloadable through the gateway and Apache. Exposure is local/dev only: nothing is deployed. | **Fixed** (gated or denied). Owner decision on keeping the data: W2 |
| S2 | **High** (if the repository is ever served by Apache) | Apache served the WeSafety shell, bridge, gated apps and directory listing directly, bypassing the gateway (P11-10, WeSafety part). | **Fixed for local/test**; production BLOCKED (section 6) |
| S3 | Medium | The tab stayed "signed in" after expiry or revocation until the next API call (D2). The API itself always refused. | **Fixed** |
| S4 | Medium | Sign-out never confirmed (D5). | **Fixed** (awaited; warning; CSRF cookie removed) |
| S5 | Low (usability) | New-tab bounce to `/login` (D1). | **Fixed** |
| S6 | Low | Admin shell fetched Admin settings before confirming the session (D6). | **Fixed** |
| S7 | Info | Hidden files under the WeSafety folder were served by the gateway's step 4 (none existed before this stage). | **Fixed** (404 + log) |
| S8 | Info | `/api/culture/*` (WeSafety backend) does not exist. | Documented, not built |

No API response in the new suite contained a session token, password hash, token hash or internal error text (checked on every API response body).

## 10. Backup and rollback

- Location: `backups/phase-1.3.5-portal-integration-2026-12-20/`, with `MANIFEST.sha256` listing 21 files, all verified OK. Of these, 19 changed; `lib/portalAuth.ts` and `routes/__root.tsx` were backed up but not changed. `ChangePasswordPage.tsx` and `hooks/useAdminSettings.ts` were added to the backup **before** they were edited.
- Rollback:
  1. Copy the 21 files back.
  2. Delete the 2 new modules (`lib/apiSession.ts`, `lib/sessionRestore.ts`) and the 6 new `.htaccess` files.
  3. Restart the gateway.

  No database step.
- Test environment cleaned up:
  - the gateway, Vite, both PHP servers and the temporary Apache were stopped (no test port left listening);
  - database `tst_auth_p135` and user `tst_p135` were dropped, and MariaDB was stopped;
  - fixture accounts were removed by each suite;
  - the throwaway secrets file, the temporary Apache configuration and logs, and the scratch console logs were deleted.

  The real XAMPP Apache configuration was never modified.

## 11. Remaining blockers and warnings

| ID | Type | Item |
|---|---|---|
| B1 | **Blocker (hosting)** | Production web-server protection can't be implemented or verified: no hosting configuration exists (section 6). |
| W1 | Warning | P11-10 remains for the **rest** of the repository: with the repository under the XAMPP docroot, Apache still serves other source files (for example `apps/website/local-server.cjs`, frontend sources). Phase 1.1 already denies `docs/`, `scripts/`, `backups/`, `apps/platform/audit/` and the API. A full fix is to move the repository out of the docroot or serve a build folder. |
| W2 | Warning (owner decision) | The third-party plan data is still in the repository and in `index.html` (which is gated). Decide whether it may stay: consent, anonymisation or removal. |
| W3 | Warning | `/login` doesn't redirect an already signed-in visitor to their portal. `/customer` and `/workspace` (redirect-only routes) use the local copy only. UX, not security. |
| W4 | Warning | If the server can't be reached at sign-out, the HttpOnly session stays valid until expiry or the idle timeout (120 min, not remembered). The user is warned and this browser won't restore it. |
| W5 | Warning | Synthetic WeSafety example files and the legal library remain public (unchanged). |
| W6 | Warning | `/learner` (WeSafety folder) is an old Super Admin shell copy; recommend removing it in a later stage. |
| W7 | Warning | The Super Admin's React pages are skipped by the focus refresh (1.3.4 design). Expiry is detected on their next API call. |
| W8 | Warning (carried) | The whole-`src` lint backlog in untouched files (1.3.4: 495 errors, 14 warnings) and the 30 permissions not enforced by code (1.3.4 W1) are unchanged. |
| W9 | Warning | The Node gateway is a development server; it needs production hardening (process manager, TLS termination, logging) before it is used in production. |

**Final status: PASS WITH WARNINGS.** All active portals are integrated with the central session, application-access and permission system, and every test passes. The production web-server protection is blocked by missing hosting configuration, and the warnings above remain.

## 12. Files changed (SHA-256, first 12 hex characters)

Modified (backup → now):

| File | Before | After |
|---|---|---|
| `apps/website/local-server.cjs` | eac0f081c3e3 | fd4b86a2c672 |
| `apps/platform/src/api/client.ts` | 827a4dd15b8a | 8094d402f1e4 |
| `apps/platform/src/lib/adminAuth.ts` | 8d0cdb715a8c | d6d42ba66878 |
| `apps/platform/src/lib/affiliateAuth.ts` | bcaca864bcff | 3532b9641024 |
| `apps/platform/src/lib/salesAgentAuth.ts` | 059d4aec6217 | bb33d00a3df8 |
| `apps/platform/src/lib/studentAuth.ts` | cd140ac55832 | 65dcd508f166 |
| `apps/platform/src/lib/superAdminAuth.ts` | 5df162d65e96 | 977321dbd990 |
| `apps/platform/src/hooks/useAdminSettings.ts` | 485dd19d77d9 | 8bd795f8dbb4 |
| `apps/platform/src/components/auth/ApiSessionSync.tsx` | bd863c1213c7 | c47c6fe5f63d |
| `apps/platform/src/components/auth/ApplicationAccessBoundary.tsx` | bcbd37a2de7f | 8ac44f06e946 |
| `apps/platform/src/components/auth/ChangePasswordPage.tsx` | a27a1c986931 | 2c110cd3ccab |
| `apps/platform/src/components/admin/AdminShell.tsx` | 6928337d97f9 | f10028223dc8 |
| `apps/platform/src/components/admin/sidebar/AdminSidebar.tsx` | 9e38c9b88608 | b422c793e5e7 |
| `apps/platform/src/components/sales-agent/SalesAgentShell.tsx` | 2d5d6755301f | 578946c3d6aa |
| `apps/platform/src/components/affiliate/AffiliateShell.tsx` | 02cd544bf19e | cc4d476ab150 |
| `apps/platform/src/components/student/StudentShell.tsx` | 18326c3f1476 | b8e52fbcfd05 |
| `apps/platform/src/components/layout/SuperAdminGate.tsx` | e120abec3375 | 10a80e1968f1 |
| `apps/platform/src/components/layout/Header.tsx` | 91f2581d4f96 | 0a697a7be82f |
| `apps/platform/src/components/layout/sidebar/SidebarProfile.tsx` | 256a97b18e54 | 4983540452f1 |

New:

| File | SHA-256 |
|---|---|
| `apps/platform/src/lib/apiSession.ts` | 3efb5802b212 |
| `apps/platform/src/lib/sessionRestore.ts` | 8e70cf49bc62 |
| `apps/wesafety/public/.htaccess` | 926dbbf36fc7 |
| `apps/wesafety/public/iso/.htaccess` | 85a8ffdae8dc |
| `apps/wesafety/public/v42/.htaccess` | c281593eb8f7 |
| `apps/wesafety/public/customers/.htaccess` | 64f07369c411 |
| `apps/wesafety/public/learner/.htaccess` | 84cb974b027b |
| `apps/wesafety/public/customer-plans/.htaccess` | 80313ccdd72d |
| `scripts/test-portal-integration.cjs` | 612ecb570d3f |
| `scripts/test-portal-integration-browser.cjs` | e87d4329f6b5 |

Evidence written (16 files in `docs/architecture/`):
- `phase-1-3-5-test-results.json`, `phase-1-3-5-browser-results.json` and `phase-1-3-5-final-run-console.txt`;
- the eleven `phase-1-3-5-regression-*.json` files;
- `phase-1-3-5-regression-security-phase1-run1.json` and `phase-1-3-5-regression-security-phase1-run2-console.txt`.

None contains a session token or the third-party company's name (checked).
