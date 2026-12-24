# Technical Audit and Plan

*Re-created 2 Nov 2026. The previous version of this file was deleted by an external process (see `SECURITY_FIX_REPORT.md`, "Incident"). This version records the audit as performed in this session.*

## 1. Architecture as found

| Piece | Where | Role |
|---|---|---|
| Unified entry point | `apps/website/local-server.cjs` (Node, `127.0.0.1:3000`) | Static public site; reverse proxy to PHP (`/api/*` → `:8000`) and Vite (`:5173`); serves the WeSafety shell and sub-apps |
| Public website | `apps/website/dist` | Marketing site, `Login` → `/login` |
| TST platform | `apps/platform` — React 19 + TanStack Router (Vite), **PHP 8 REST API** (`api/`), MySQL `tst_partner_platform` (59 tables, 42 migrations) | Portals: Super Admin, Admin, Sales Agent, Affiliate, Learner; all business logic and authorization |
| WeSafety | `apps/wesafety/public` — a single 13.8 MB `index.html` whose whole app runs in one closure, plus `iso/`, `customers/`, `learner/`, `survey.html`, `culture-*.js` | OHSE/ISO/culture suites; local browser storage; demo role selector, **no authentication of its own** |
| Integration | `wesafety-platform-integrated.js`, `tst-kpi-module.js` | Super Admin identity bridge and native KPI module |

Authentication/authorization (PHP, verified by reading and by test): opaque 256-bit session token in an HttpOnly cookie (only its SHA-256 stored), separate CSRF token on every unsafe request, `portal` column distinguishes the Super Admin login from other logins, idle and absolute expiry, `must_change_password` lockdown, MFA policy, per-permission `can:` checks, `auth:super_admin` (role **and** portal) for admin-only areas, login throttling, origin allow-list (`FRONTEND_ORIGINS`).

## 2. Findings

See `SECURITY_FIX_REPORT.md` for the seven confirmed security findings (unauthenticated shell, fabricated Super Admin, no shell authentication, `.env` disclosure by path traversal, ineffective sign-out, never-running bridge, stale API origin config).

KPI audit: `KPI_MIGRATION_CHECKLIST.md` — **TST has no employee-evaluation KPI system**; "KPI" is business analytics, reports, sales targets and partner performance.

Other observations:
* The earlier integration was reported "COMPLETED & VERIFIED" but its test only matched strings in HTML/JS; the shell's closure meant none of the integration code could run. Browser-level tests are now part of the suite.
* The earlier integration mapped `/admin` to the shell, which would have hidden the React admin portal used by non-Super-Admin staff. Not carried forward.
* `scripts/check-users.php` (deleted) silently un-deleted and re-activated several accounts when run. Not re-created.
* The React Super Admin dashboard at `/dashboard` is shadowed by the shell for Super Admins; other React Super Admin routes still work.

## 3. Plan and status

| # | Step | Status |
|---|------|--------|
| 1 | Reproduce and root-cause the unauthenticated dashboard | Done |
| 2 | Server-side gate, fail-closed, role + portal + session checks | Implemented; verified in Run A (121/121), **re-applied after revert, not re-verified** |
| 3 | Close path traversal; secure bridge; working logout; login hand-off | Same status as 2 |
| 4 | Audit KPI features; checklist | Done |
| 5 | KPI sidebar + 8 native pages on live API | Implemented; browser verified in Run A, **not re-verified** |
| 6 | Migrate the remaining rows of the checklist | Pending (see checklist §6) |
| 7 | Feature-parity verification against the old UI | **Not done** (needs business data) |
| 8 | Cutover / deprecation of the old KPI screens | **Not started** by design |
| 9 | Restore `apps/platform/api/.env`, re-run all suites, add `test:*` scripts back to `package.json` | **Blocked / needs you** |
| 10 | Decide: TST Admin/Manager/Employee access inside the shell; employee-evaluation KPI feature; gate for `/iso`, `/customers`, `/learner`; rotate secrets | Open decisions |
