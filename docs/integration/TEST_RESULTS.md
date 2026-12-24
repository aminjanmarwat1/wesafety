# Test Results

> **Update (14:50): all suites were re-run against the re-applied code and pass** — security 124/124, KPI browser 48/48, synthetic render 24/24, compatibility 39/39, role routing 19/19 (`scripts/test-role-routing.cjs`, see `FINAL_INTEGRATION_REPORT.md` §7). They ran with a *temporary* Super Admin because the real account's password was changed during the session. The sections below describe the earlier Run A and the revert and are kept for the record.

Everything here was executed against the **live local stack** (reverse proxy `:3000` → PHP API `:8000` → MySQL `tst_partner_platform`,
Vite `:5173`) — nothing mocked, except where labelled **synthetic**. Browser tests drive Microsoft Edge through `playwright-core`.

## Read this first: what is and is not verified

| | |
|---|---|
| **Run A — first build, 12:50–13:15** | All suites below were run against it. Results are real and listed here. |
| **13:15:41 — external revert** | A process outside this session restored `local-server.cjs` / `CommonLoginForm.tsx` to the original project and deleted the bridge, tests, reports (and later `apps/platform/api/.env`). See `SECURITY_FIX_REPORT.md`. |
| **Re-apply, 13:21–13:23** | Gate, bridge and login change were re-written from scratch (not byte-identical to Run A; the bridge was also restructured). **None of the suites could be re-run**: the API reports `Database unavailable` without its `.env`, and restoring it was blocked. |

**So the current on-disk code has only been syntax-checked and spot-checked (anonymous `/dashboard` → 302 `/login`,
fails closed with the API down). The numbers below describe Run A. Treat the security fix as *unverified until the suites are re-run.***
Re-run once `.env` is back: `TEST_SUPER_ADMIN_PASSWORD=<pw> node scripts/test-security.cjs`, then the three browser suites (below).

## Run A results

| Suite | Command | Result | Notes |
|---|---|---|---|
| Security (HTTP, 121 checks) | `node scripts/test-security.cjs` | **121 / 121 passed** (run twice, repeatable, fixtures cleaned up each time) | Details below |
| Original integration test (updated to the secured behaviour) | `node scripts/test-unified-platform.cjs` | **24 / 24 passed** | Script was later deleted by the external revert; superseded by the security suite |
| Browser: secured shell + native KPI module, live API | `node scripts/test-kpi-browser.cjs` | **48 / 48 passed** | Real login, 8 KPI pages, charts, CSV export, legacy route, sidebar collapse, a real target write, revocation, Sign Out, Back button |
| Browser: rendering with populated data | `node scripts/test-kpi-render-synthetic.cjs` | **24 / 24 passed** | **Synthetic payloads.** Proves rendering, paging, sorting, escaping — **not** server calculations |
| Compatibility smoke: every app the shell lists + sub-apps + public site | `node scripts/test-platform-compat.cjs` | **37 / 38 passed, 1 FAILED** | Failure: the KPI app was not listed on the shell's *Apps* page (it is driven by a separate catalogue). A fix (`window.__WS.catalogue` + registration in the bridge) was written but **never re-tested** |

### Security suite coverage (Run A, all passed)

Anonymous: `/dashboard`, `/kpi`, `/team`, `/apps-registry`, `/subscriptions`, `/users-management`, `/wesafety`,
`/safety-culture` and the index spellings (`/INDEX.HTML`, `/index.html.`, `/index.html::$DATA`) refused or redirected to `/login` with no shell content;
bridge script 401; deep link with query/hash; non-GET; 8 protected API endpoints 401; path traversal on `/iso`, `/customers`, `/learner` (`%2f` and `%5c`) does not expose `.env`.
Invalid: malformed, forged 64-hex, SQL-ish and empty tokens → shell and API denied. **Expired** and **revoked** Super Admin sessions → denied. **Deactivated account** with a live session row → denied.
Roles: student, affiliate, sales agent, staff admin, **and affiliate / staff-admin sessions whose row falsely claims the `super_admin` portal** → shell, bridge script and `/api/team`, `/api/settings/mail`, `/api/reports/reconciliation` all denied; student cannot read `/api/team`; affiliate/sales agent/student cannot read `/api/analytics/overview`; non-super-admin credentials rejected by `/api/auth/admin-login`.
Super Admin: real login; cookie HttpOnly; `/api/auth/me` role; shell routes 200 with `no-store`; bridge served; `/api/team`, `/api/analytics*`, `/api/reports/overview`, `/api/sales-agents` 200.
Logout: without CSRF → 419 and the session survives (so the client must send it); with CSRF → 200; afterwards the **same cookie** is dead for the shell, the bridge and the API.
Static: bridge has no default identity, no localStorage identity, no e-mail privilege, no password literal, calls `/api/auth/me`, sends `X-CSRF-Token`.

### Browser suite coverage (Run A, all passed)

Anonymous browser with a **forged** `localStorage` Super Admin planted → still ends on `/login`. Super Admin: stays on `/dashboard`, page revealed only after verification, badge shown, KPI app on the rail,
each of the 8 KPI pages renders its title, loads live data without an error and shows the sidebar with the right item active; overview charts drawn; `#/team` → `#/kpi/employees`;
sidebar collapses/expands; Reports type switch; **CSV export downloads**; **target saved through the UI, re-read from the API and restored**;
session revoked from elsewhere → open page sent to `/login` on its next API call; refresh/new tab with the revoked session blocked; **Sign Out revokes the server session**; Back button doesn't reveal the dashboard; no uncaught page errors (one pre-existing WeSafety error excluded, see below).

## Defects the tests found (and how they were handled)

1. Sign-out left the server session alive (missing CSRF header) → fixed in the bridge; verified in Run A.
2. Stale PHP process env made the API reject `:3000` origins → PHP `:8000` restarted; verified.
3. Original bridge never ran in a browser (app closure) → extension API `window.__WS`; verified in Run A.
4. KPI module served as HTML by the proxy (routing bug) → fixed; verified in Run A.
5. Sidebar header stretched by a global `aside{}` rule in WeSafety CSS → switched element; verified by screenshot + test.
6. Fixture teardown failed on a foreign-key (auto-created sales-agent profile) and left temp users → teardown now discovers and clears `RESTRICT` FKs; verified clean twice.
7. Apps page didn't list the KPI app → **fix written, not re-tested** (see compat row).

## Not tested / known gaps

* **Anything after the revert** (see top).
* Calculations: untouched PHP; the DB has **no business data**, so no number was compared with the old UI. Parity is **not** established.
* XLSX and PDF export, the Recent-exports table with rows, the Employees/Activity filters beyond load, MFA-enabled Super Admin login, `must_change_password` accounts, session idle-timeout (expiry tested via an `expires_at` in the past), HTTPS/`Secure` cookies.
* Existing modules were only **smoke-tested** (loads + renders + no script errors) — 25 apps visited. CultureSAFE, audits, findings/actions, customer workspaces, partner/learner portals were **not** functionally tested beyond that, and the React portals (`/student`, `/affiliate`, `/sales-agent`, `/admin`) were not exercised in a browser in this session.
* Pre-existing, unrelated: WeSafety's own `#wesafety-iso-route-bridge` script throws `WS_APPS is not defined` on every load. Excluded explicitly from the "no page errors" check and reported here.

## Side effects of testing on your data

* Temporary users/sessions (`@sec-test.invalid`) are created and removed on every run (verified none remain).
* The browser suite changes one sales agent's monthly target by +1000 and restores it; this leaves two entries in the activity log.
* Test logins add rows to `login_attempts`/activity logs.
