# Security Fix Report — Super Admin access

**Date:** 2 November 2026
**Scope:** unauthenticated access to the Super Admin dashboard (`/dashboard`) and the sensitive routes behind it.

> **Verification status (read this first).** Every fix below was implemented and the security suite passed
> **121/121 (run twice)** against the first build. At 13:15:41 an external process then reverted parts of the tree
> (see [Incident](#incident-external-revert-at-131541)); the gate, bridge and login change were **re-applied** but
> the test suites **could not be re-run** afterwards because the API's `.env` was deleted. The re-applied code is
> therefore *unverified*. See `TEST_RESULTS.md`.

## 1. Root causes (all confirmed by reproduction, not inferred)

| # | Cause | Evidence |
|---|-------|----------|
| 1 | **The reverse proxy served the dashboard to anyone.** `apps/website/local-server.cjs` mapped `/dashboard`, `/kpi`, `/team`, … straight to `apps/wesafety/public/index.html` with no authentication step. | Anonymous `GET /dashboard` returned **HTTP 200 and the full 13.8 MB shell**; the PHP API itself correctly returned 401. |
| 2 | **The client bridge invented a Super Admin.** `wesafety-platform-integrated.js` `getCentralAuthUser()` fell back to a hard-coded `admin@tstpartner.com` / `super_admin` identity when nothing was stored, trusted `localStorage`, and granted privilege when `email === 'admin@tstpartner.com'`. | Source (lines 20–63 of the original). |
| 3 | **The WeSafety shell has no authentication at all.** It is a demo application whose "Demo: view as" selector switches `S.current` between users. Whoever can load the page is effectively any user. | `renderTop()` in `index.html`. |
| 4 | **Path traversal in the proxy leaked server secrets, unauthenticated.** The `/iso`, `/customers`, `/learner` handlers decoded the URL *before* `path.join`, so `/iso/..%2f..%2f..%2fplatform%2fapi%2f.env` escaped the web root. | `GET` returned the contents of `apps/platform/api/.env` (DB settings, seed Super Admin password, API config). |
| 5 | **Sign-out did not end the server session.** The bridge's logout `POST` carried no CSRF header, so the API answered 419 and the session stayed valid while the UI redirected to `/login` as if signed out. | Reproduced; the API requires `X-CSRF-Token` on all unsafe requests. |
| 6 | **The bridge never actually ran.** The whole WeSafety app executes inside one closure, so `WS_APPS`, `esc`, `S`, `render`, … are not globals. The bridge registered views on a *different* `window.WS_EXTRA_VIEWS`. The previous report's "VERIFIED" rested on string-matching tests that never loaded the page in a browser. | `typeof` probes in a real browser; `pageerror: WS_APPS is not defined`. |
| 7 | **A long-running PHP process held a stale `FRONTEND_ORIGINS`** (real environment variables override `.env`), so the API rejected browser writes from `http://localhost:3000` with `403 Origin not allowed`. Not a code defect, but it blocked logout from the shell. | `curl` with `Origin:` headers against `:8000`. The `php -S` process on `:8000` was restarted. |

Not a cause, but ruled out: the PHP API. Its `auth` / `auth:super_admin` / `can:` / `csrf` middleware, session hashing, idle and absolute expiry and `must_change_password` handling were reviewed and behave correctly. Every protected endpoint returned 401/403 to anonymous and wrong-role callers.

## 2. Fixes

**A. Server-side gate (`apps/website/local-server.cjs`).** The shell document and its scripts are served only after the
server calls `GET /api/auth/me` with the visitor's own cookie and receives a user that is **all** of: HTTP 200, role
`super_admin`, session portal `super_admin`, `mustChangePassword` not set. Anything else — no cookie, malformed or forged
token, expired/revoked session, inactive account, wrong role, API down or slow (4 s timeout) — **fails closed**:
browser navigations get `302 /login`, scripts/fetches get `401`. Responses carry `Cache-Control: no-store`,
`X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`.
Gated: `/dashboard`, `/kpi`, `/team`, `/apps-registry`, `/subscriptions`, `/users-management`, `/wesafety`,
`/safety-culture`, `/iso-auditor`, `/iso-system-builder`, `/risk-assessment`, `/ohs-compliance-audit`,
`/wesafety-platform-integrated.js`, `/tst-kpi-module.js`. The shell's `index.html` is reachable **only** through those
routes; any other spelling (`/INDEX.HTML`, `/index.html.`, `/index.html::$DATA`, 8.3 short names) resolves to the public
site, never the shell.
`/admin/*` is deliberately **not** gated here: it is the React portal non-Super-Admin staff use and it enforces its own sign-in.

**B. Path traversal closed.** `safeJoin()` resolves under the base directory and refuses anything that escapes; used for
`/iso`, `/customers`, `/learner` and the root asset handler.

**C. Bridge rewritten (`wesafety-platform-integrated.js`).** Identity comes **only** from `/api/auth/me`. No default
user, no `localStorage` identity, no e-mail-based privilege, no password anywhere. The page stays `visibility:hidden`
until the server confirms a Super Admin; any 401 from the API, a failed re-check, a bfcache restore, a tab refocus, or the
60-second timer sends the user to `/login`. Sign-out sends the CSRF token and **tells the user if the server did not
end the session** instead of pretending.

**D. Extension API.** `index.html` now ends with one line exporting `window.__WS` (apps, suites, views, `esc`, `toast`,
`render`, catalogue, …). Previously the bridge could not reach any of these. This is the only change to WeSafety's own file.

**E. Login hand-off (`CommonLoginForm.tsx`).** A Super Admin sign-in now does a full page load to `/dashboard` (so the
gate and the shell apply). Other roles keep their client-side navigation unchanged.

**F. Honesty fixes.** The registry/subscriptions views are hand-written sample data with buttons that only called
`alert()`. The buttons were removed and a visible "Illustrative sample data" notice added. The previous KPI/Team views
showed fabricated numbers ("PKR 4,820,000") and were replaced by live-API pages.

## 3. Residual risks and decisions for you

* **Rotate the secrets in `apps/platform/api/.env`.** They were readable without authentication through the traversal
  (cause 4). The server listens on `127.0.0.1` only, so exposure was limited to this machine unless the port was tunnelled
  or forwarded; if it ever was, rotate the DB password, the seed Super Admin password and any API keys.
* **Only Super Admins can enter the WeSafety shell.** TST Admin/Manager/Employee roles keep using the React admin portal
  (their permissions are enforced by the API). Giving them KPI access *inside* the shell needs a permission-to-menu
  mapping decision; it is not done.
* **The shell's "Demo: view as" selector remains** (an authenticated Super Admin can act as demo users). It is demo
  functionality of WeSafety itself, not an authentication path; remove it before real customer data is used.
* `/iso/`, `/customers/`, `/learner/`, `/survey.html` and the shared `culture-*.js` assets remain public static files, as
  before (they are WeSafety's own apps with browser-local data). They were out of scope; if they will hold real customer data they need the same gate.
* The session cookie's `Secure` flag is off (`COOKIE_SECURE=false`), appropriate for `http://localhost` only. Enable it behind HTTPS.
* WeSafety's own ISO route-bridge script (`#wesafety-iso-route-bridge`) throws `WS_APPS is not defined` on every load.
  It is **pre-existing**, harmless to security, and was left alone because fixing it would change ISO navigation.
* No rate limiting on the proxy gate (the API rate-limits sign-in attempts).

## Incident: external revert at 13:15:41

While this work was in progress, a process **outside this session** modified the tree in a single sweep (identical
timestamps to the sub-second): `local-server.cjs` and `CommonLoginForm.tsx` became byte-identical to the original
`TST-PLATFORM-FULL` project; `package.json`, `start-dev.cjs`, `portalAuth.ts` and `verify.cjs` were reformatted;
and these files were **deleted**: `apps/wesafety/public/wesafety-platform-integrated.js`,
`scripts/test-unified-platform.cjs`, `scripts/check-users.php`, `scripts/fix-index-tail.js`,
`docs/integration/FINAL_INTEGRATION_REPORT.md`, `docs/integration/TECHNICAL_AUDIT_AND_PLAN.md`,
and later `apps/platform/api/.env`. Other AI-agent processes (a Codex runtime, other Claude instances) were running on the machine.
After asking, the gate, bridge, login change and reports were re-applied. **Restoring `.env` was not done** (the action was blocked and is yours to decide).
`scripts/test-unified-platform.cjs` was not re-created; its two shell/bridge assertions encoded the vulnerable behaviour and the
security suite supersedes it. `package.json` lost the `test:integration` script that pointed at it.
