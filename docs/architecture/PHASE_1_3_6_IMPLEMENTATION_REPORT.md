# Stage 1.3.6 — WeSafety Central Dashboard KPI Migration: Implementation Report

| | |
|---|---|
| Stage | 1.3.6 WeSafety Central Dashboard KPI Migration |
| Date | 2026-12-20 |
| Environment | Local, isolated test stack only. Two throwaway MariaDB databases: `tst_auth_p136` for the regression suites and `tst_kpi_p136` for the KPI tests, which hold business data. Also the PHP built-in server, Vite, the Node gateway (`apps/website/local-server.cjs`), and a temporary Apache on 127.0.0.1:8181 started from a copy of the XAMPP configuration. Nothing deployed. No production database, configuration or credential touched. |
| Final status | **PASS WITH WARNINGS** (section 11) |

## 1. Summary

The Super Admin now does all KPI work inside the WeSafety Central Dashboard:

- They sign in through the common `/login` page and land on the WeSafety Central Dashboard (`/dashboard`, WeSafety's own landing page "Apps & Services"). This was already the case before this stage; it was verified, not changed.
- WeSafety's own navigation rail carries the app **TST KPI Management**. Its sidebar lists the eight required modules, in the brief's order.
- Every module reads live data from the existing PHP API, under the existing server-side permissions.

The audit found **no missing endpoint and no critical blocker**. It did find that several KPI pages were incomplete or differed from the former TST KPI pages. This stage closed those gaps **with the same endpoints and the same calculations**:

- **Overview** now shows the content of the Super Admin's former TST dashboard.
- **Reports** gained the report centre.
- **Sales team** no longer shows four "% change" figures that TST never had.
- **Sales agents** gained commission earned and the commission summary.
- **Affiliates**: the conversion-rate label was corrected, and the Leads, Conversions and funnel figures were added.
- **Employees** gained the Pending count.
- **Activity log** gained TST's log categories, record and status columns, and the full CSV export.

Tests: two new suites were written for this stage and run against real data.

- The **API suite** passed 49 / 49.
- The **browser suite** (Microsoft Edge) passed 74 / 74. It compares every figure on every KPI page with the API's live answer in the same session.
- All earlier stages' suites were re-run: 13 suites, **927 checks, all passed**, plus 80 / 80 unit tests and a clean TypeScript check. The Phase 1.1 security suite ran with its Apache section; its 4 warnings are the same as in Stage 1.3.5.

The old React KPI pages are **kept and still work**. Retiring them needs functional parity to be accepted and a separate approval (section 6).

## 2. Scope and restrictions honoured

| Restriction | How it was honoured |
|---|---|
| Super Admin lands on the WeSafety Central Dashboard | Verified by the API suite and in the browser through the real `/login` form (section 8). No change was needed. |
| TST staff keep their React portal | Admin, Support, Finance, Marketing, Affiliate and Sales Agent accounts land on their React portals and are refused the WeSafety shell and the KPI module (API and browser suites). |
| Preserve KPI calculations, business logic, data, permissions; no new metrics | **No PHP file was changed.** The module only displays fields the API already returns, formatted as the React pages format them. Four figures the module had invented (a "% change" of a target, attainment, leads and conversion) were **removed** (section 4.4). The funnel's "share of the step before" is a ratio of two displayed API counts. |
| Preserve non-KPI modules | Only the KPI module and four links in the bridge script changed. No WeSafety module outside KPI was edited. |
| Employees read-only | No create, edit, deactivate or reset control. The browser suite records every request while the page is used: no write request is sent. |
| Centralised authentication, application access, server-side permissions | Unchanged. The shell is served only to a verified Super Admin; every endpoint keeps its permission (section 3.2), re-tested per role. |
| No bypass of PHP API security, no hard-coded demo data | All data comes from `fetch` calls to the existing API with the session cookie; the only write sends the CSRF token. The API suite scans the module for demo figures and sample-data markers; none found. When a source fails, the page says "Could not load" and shows **no** figure in its place. |
| Audit first; report missing dependencies before changes | Section 3. No endpoint was missing; nothing was mocked. |
| Do not retire the old dashboard | All old React KPI routes and route files are kept and tested (section 6). |
| No employee-KPI feature | None was created. |
| Back up changed files before editing | `backups/phase-1.3.6-kpi-migration-2026-12-20/` (section 10). |
| No production deployment | None. Everything ran on loopback ports against throwaway databases. |

## 3. Audit (verified before changes)

### 3.1 Landing and navigation

- `homeOf('superAdmin')` is `/dashboard`. The React `/dashboard` and `/admin` routes, and the Admin shell's denied-access redirect, hand a Super Admin to the WeSafety shell with a full page load.
- The gateway serves the shell only to a verified Super Admin: role `super_admin`, portal `super_admin`, no pending password change, and access to the `wesafety` application. Everyone else gets `302 /login` (page) or `401` (API).
- With no hash, the shell opens its own landing page, **Apps & Services (`#/apps`)**. This is set by existing shell code (`index.html` line 24818). Note: my first audit note assumed `#/home` (from `defaultRoute`, line 1313); the browser suite showed the real landing is `#/apps`, and the links were aligned with it (section 4.9).
- WeSafety's navigation is an icon rail (default apps, pinned apps, the current app, Apps). The bridge registers the suite `tst` and the rail app `kpi` ("TST KPI Management", pinned).
- The KPI app has an in-page collapsible sidebar "TST KPI MANAGEMENT". The earlier KPI brief asked for that structure, so it was kept (warning W4).
- **Defect found:** the header brand "TST + WeSafety Central Platform" and the breadcrumbs "WeSafety Central Platform" pointed at `#/dashboard`. Inside WeSafety, that route is the **ISO dashboard**, not the central landing.

### 3.2 Backend and API dependencies

All endpoints the KPI module calls exist in `apps/platform/api/routes/api.php`. Each one is protected on the server:

| Endpoint | Protection | Used by |
|---|---|---|
| `GET /api/analytics`, `/api/analytics/options`, `/api/analytics/overview` | `auth` + `can:reports.view` | Overview, Analytics |
| `GET /api/analytics/dashboard` | `auth` (staff dashboard; role-scoped) | Overview (operational snapshot) |
| `GET /api/payouts/stats` | `can:payouts.view` | Overview |
| `GET /api/commissions/stats` | `can:commissions.view` (a Sales Agent holds it by design, scoped to their own commissions) | Overview |
| `GET /api/wallets/stats` | `can:wallets.view` | Overview |
| `GET /api/reports/options`, `/overview`, `/exports`, `/{type}`, `/{type}/export`, `/tables/...` | `auth`, staff report scopes per type | Reports |
| `GET /api/sales-agents`, `/api/sales-agents/team`, `/api/sales-agents/commissions` | `can:sales_agents.view` | Sales team, Sales agents |
| `POST /api/sales-agents/{id}/target` | `can:sales_agents.edit` + CSRF | Sales agents (the only write) |
| `GET /api/affiliates/performance` | `can:affiliates.view` | Affiliates |
| `GET /api/team`, `GET /api/roles` | `auth:super_admin` + `can:team.view` / `can:roles.view` | Employees |
| `GET /api/departments`, `GET /api/activity` | `auth` (activity scoped per role) | Employees, Activity |

- **Exports are real.** `ReportExportService` produces CSV, XLSX (Spreadsheet) and PDF (SimplePdf). Each export is logged, and `recent()` returns it with `simulated: false`.
- `/api/reports/reconciliation` and `/api/analytics/timeseries` are not used by any React screen, so they are not parity gaps.

### 3.3 Parity with the former TST KPI pages

| Required module | Former TST page (React) | Gap found in the WeSafety module |
|---|---|---|
| Overview | Super Admin `/dashboard` (Overview tab) | Showed the Admin portal's dashboard instead. Missing: platform overview cards, 12-month revenue, channel mix, recent orders, recent activity, top affiliates, top courses, commission by month, recent transactions, and the 30-day sales CSV. |
| Analytics | `/analytics` | None in the seven sections. React's "overview" section repeats the Overview headline. |
| Reports and exports | `/reports` | Report centre (headline and secondary figure per report) missing. |
| Sales team performance | `/sales-agents` (Team) | Showed a "% change" for Target, Attainment, Leads and Conversion, which TST does not show. A change of a percentage is a new metric. Pipeline expected value missing. |
| Sales agents and targets | `/sales-agents` (Roster, Commission) | Per-agent commission earned and the commission summary (earned, pending validation, available, reversed) missing. |
| Affiliate performance | `/affiliates` (Performance) | The "Conversion rate" hint said "Visitors to paid orders", but the API computes conversions ÷ sign-ups × 100. It also showed a "% change" of that rate, where React shows "was X%". Leads, Conversions and the funnel were missing. |
| Employees (read-only) | `/users-roles` → `/admin/team` | Pending count missing. |
| Activity log | `/audit-logs` | Missing: categories (All, Admin actions, Financial logs), Record and Status columns, and "Export all (CSV)". Two cards were mislabelled: "Important" is in fact financial and security events, and "Failed" counts failed **or flagged** events. |

### 3.4 Missing dependencies and blockers

- **Critical:** none. No endpoint, permission or data source was missing, so no workaround and no mock data were needed.
- **Non-critical:** Chart.js is loaded at runtime from a public CDN (`cdnjs.cloudflare.com`, `index.html` line 10). This is pre-existing and affects every WeSafety chart. The CDN was unreachable from the test machine (warning W2, section 4.10).

## 4. Changes implemented

Two files changed: `apps/wesafety/public/tst-kpi-module.js` (598 → 751 lines) and four links in `apps/wesafety/public/wesafety-platform-integrated.js`. No PHP, React, database or gateway change.

Shared helpers were added to the module:

- `soft(promise)` lets a secondary source fail on its own, as each card did on the former TST dashboard.
- `softError()` shows "Could not load: … No figure is shown in its place."
- `panel()` builds a titled table panel.

### 4.1 Overview

The page now opens with **Platform overview · last 30 days, as on the former TST dashboard**, built from `/api/analytics/overview`, `/api/payouts/stats`, `/api/commissions/stats` and `/api/wallets/stats`.

- **Cards:**
  - Net revenue and Total orders, each with the server's percentage change and "vs previous 30 days" (or "Last 30 days" when there is no comparison).
  - Active affiliates, with the server's count of approvals this month.
  - Pending payouts (open amount), with the number awaiting review.
- **Tables:** revenue for the last 12 months (net revenue, commission, orders), revenue by channel, recent orders, recent activity, affiliate performance, top courses, commission earned by month, and the five newest transactions.
- **Button:** "Export sales CSV (30 days)", using the same export endpoint and parameters as the React button.
- The existing headline, snapshot and sales-target sections remain below.

Quick actions (create order, process payout, approve commission) are operations and stay in TST.

### 4.2 Reports and exports

- Added the **Report centre**, from `/api/reports/overview`. Each report has a row with its headline and secondary figure, and an "Open report" button. The button accepts only known report types.
- CSV, Excel and PDF exports and the recent-exports list were already present and use the real export service.

### 4.3 Analytics

No change. All seven sections already matched React.

### 4.4 Sales team performance

- Removed the "% change" from Target, Target attainment, Leads and Conversion. TST shows a change only for Revenue, Sales and Commission. A change of a percentage would be a new metric.
- Clarified two hints: Target is "Combined target for the period"; Conversion is "Leads that became customers".
- Added a short note.
- Added a **Pipeline by stage** table: leads and expected value per stage, from the same response.

### 4.5 Sales agents and targets

- Added a **Commission earned** column, from the existing per-agent field.
- Added the **Sales commission** summary, from `/api/sales-agents/commissions`:
  - cards: Earned (all agents) with this month's figure, Pending validation with the validation period in days, Available in wallets, Reversed by refunds;
  - tables: "Commission by agent" and "Latest sales commissions".
- Added a note: attainment and commission are for the selected period; the target column is this month's target.
- The Save button now carries the agent id in a `data-agent` attribute, and `kpiSaveTarget` finds the input with `CSS.escape`. Before, the id was placed inside an inline script string.

### 4.6 Affiliate performance

- **Cards:** Clicks, Leads ("Referrals recorded"), Sign-ups ("Referred student sign-ups"), Conversions ("Referrals converted"), Conversion rate, Revenue, Orders and Commission earned.
- The Conversion rate hint now reads **"Conversions ÷ sign-ups · was X%"**, matching the API's definition and the React page, with no "% change" of a percentage.
- Added a **Conversion funnel** table: Clicks → Leads → Student sign-ups → Paid conversions, each step as a share of the step before.
- Added a per-period breakdown of the revenue and commission series. It is collapsed by default.

### 4.7 Employees (read-only)

- Added the **Pending** card.
- Still no write control and no write call.

### 4.8 Activity log

- Added the **Log** filter, with TST's categories: All, Admin actions (`staff`) and Financial logs (`financial`). It is passed to `/api/activity` as `category`.
- Added the **Record** and **Status** columns.
- Relabelled two cards to what the API counts:
  - "Financial & security" (payments, payouts, sign-ins, roles);
  - "Failed or flagged" (failures, rejections, mismatches).
- Added **Export all (CSV)**, which works like the React export:
  - pages through `/api/activity` (100 rows a page, up to 50 pages);
  - columns: Log ID, Actor, Role, Action, Description, Target, IP, Time (PKT), Status;
  - UTF-8 BOM; file names `audit-log`, `admin-actions-log` and `financial-log`;
  - a message says when only the newest entries were exported.
  - **Security addition:** a cell that starts with `=`, `+`, `-`, `@`, tab or carriage return gets a leading `'`, so a spreadsheet does not run it as a formula. The React export lacks this guard (pre-existing).

### 4.9 Links to the central landing

The header brand "TST + WeSafety Central Platform", the KPI breadcrumb and the three breadcrumbs in the bridge's reference views pointed at `#/dashboard`, which is WeSafety's ISO dashboard. They now point at **`#/apps`**, the landing page the Super Admin sees after sign-in.

### 4.10 Chart fallback

- Before: when Chart.js has not loaded, the module left an empty chart frame.
- Now: the frame reads "This chart could not load. Check your connection.", as WeSafety's own pages do (`index.html` line 1413).
- No figure is invented. The cards and tables are unaffected.

### 4.11 Not changed

- The PHP API, the database and migrations.
- The React portal and the gateway.
- The permission catalogue and application access.
- Every WeSafety module outside KPI.
- The old React KPI pages.

## 5. Module status (the eight required modules)

| # | Module | WeSafety route | Data source (existing endpoints) | Status |
|---|---|---|---|---|
| 1 | Overview | `#/kpi` | analytics/overview, payouts/stats, commissions/stats, wallets/stats, analytics, analytics/dashboard, sales-agents/team | Migrated; screen = API verified |
| 2 | Analytics | `#/kpi/analytics` | analytics, analytics/options | Migrated (unchanged); screen = API verified for Revenue and Orders sections |
| 3 | Reports and exports | `#/kpi/reports` | reports/options, overview, {type}, exports, {type}/export, tables | Migrated; CSV, XLSX and PDF downloads verified |
| 4 | Sales Team Performance | `#/kpi/sales-team` | sales-agents/team | Migrated; invented figures removed |
| 5 | Sales Agents and Targets | `#/kpi/sales-agents` | sales-agents, sales-agents/commissions, sales-agents/{id}/target | Migrated; target write verified (CSRF, permission, restore) |
| 6 | Affiliate Performance | `#/kpi/affiliates` | affiliates/performance | Migrated; label corrected |
| 7 | Employees (read-only) | `#/kpi/employees` (old `#/team` redirects) | team, departments, roles | Migrated, read-only verified |
| 8 | Activity Log | `#/kpi/activity` | activity | Migrated; categories and export verified |

## 6. What stays in the TST React portal

These are operations, editing tools or detail screens, not KPI views. They remain in React, reachable from the header's **TST Operations** link:

- Quick actions on the former dashboard (create order, process payout, approve commission).
- Staff create, edit, deactivate and reset (Employees must stay read-only).
- Roles editor and application access.
- Sales agent create, edit, status, lead assignment and the agent detail page.
- Affiliate per-link table and recent referrals. The React Super Admin affiliate page does not show them either.

**Old dashboard retirement:** not done. These remain and are tested:

- the old React KPI routes `/analytics`, `/reports`, `/sales-agents`, `/affiliates`, `/audit-logs`, `/admin/team`, and the `/admin/...` equivalents;
- their seven route files.

The Super Admin's old React `/dashboard` route already hands over to WeSafety, as set up before this stage, so its parity was shown field by field (section 8.5). Retirement needs this report's parity to be accepted and a separate approval.

## 7. Design rules (`apps/wesafety/docs/WESAFETY-DESIGN-RULES.md`)

The rules were applied to the new content: tables with clear headings, the shell's tokens, details collapsed by default and no new charts. This report does not claim the whole KPI module conforms. Divergences recorded, not redesigned in this stage:

- The module uses the shell's `--primary` token (fallback `#1D4E89`), not the rules' navy `#163A5F`. This is pre-existing.
- Two pages show charts in pairs (Revenue + Orders, Revenue vs target + Pipeline). This is pre-existing.
- The in-page "TST KPI MANAGEMENT" sidebar differs from WeSafety's native sub-tab pattern (`wsModNav`). It was kept because the earlier KPI brief asked for it (W4).

## 8. Tests executed and results

All counts below are from runs actually executed on 2026-12-20 against the local stack.

**Test data.** The KPI database `tst_kpi_p136` was filled by the application's existing test-data seeder (`APP_ENV=testing`), with the Stage 1.3.x role fixtures added. Sales were then created **through the API**: 8 leads, of which 3 were converted to paid orders with verified payments, plus three monthly targets. So every KPI page had non-zero figures to compare. None of this data exists in the module.

### 8.1 New suites

| Suite | Result | Evidence |
|---|---|---|
| `scripts/test-kpi-migration.cjs` (API, gateway and code) | First run: 41 passed, **5 failed**. Final run: **49 / 49** | `docs/architecture/phase-1-3-6-test-results.json` |
| `scripts/test-kpi-migration-browser.cjs` (Microsoft Edge, real `/login` form) | First run: 70 passed, **1 failed**. Final run: **74 / 74** | `docs/architecture/phase-1-3-6-browser-results.json`, screenshots in `docs/architecture/phase-1-3-6-screenshots/` |
| `scripts/test-kpi-browser.cjs` (the older KPI browser test, unchanged) | 43 passed, **2 failed**, then stopped early (details below) | `docs/architecture/phase-1-3-6-legacy-kpi-browser.json` |

Both final runs are against the final module, after the chart fallback (section 4.10). The browser suite gained two checks after its first passing run: the chart check and the Back-button check.

**The older KPI browser test** ran against the KPI stack with the fixture Super Admin passed through the environment, so it did not read `.env`. Its two failures are **stale expectations**, not regressions. Both texts are already in the pre-change bridge kept in the backup:

- It expects the header badge in capitals ("GLOBAL SUPER ADMIN"). The header shows "Global Super Admin".
- It clicks "Sign Out" in strict mode. The header has two such controls (user menu and header button), so the click is ambiguous and the test stops there.

The checks it could not reach (UI sign-out, the session ending on the server, the Back button) are covered by the new browser suite, section G. The older test was not edited. Its own evidence files were snapshotted and restored byte-identical.

**The five first-run API failures were test expectations, not product defects:**

1. A Sales Agent's `/api/commissions/stats` returned 200. This is by design: the result is scoped to the agent's own commissions. The test now checks the scoping: the agent's month sum is 0 while the platform total is above 0.
2. A missing CSRF token returns **419**, not 403.
3. The write scan counted the definition of the module's own `post()` helper.
4. The demo-data scan matched the word "mocked" in a comment.
5. `/users-roles` answers `307` to `/admin/team`, an existing redirect.

All five were corrected in the test, never by weakening a check.

**The browser first-run failure was a real defect:** the landing is `#/apps`, not `#/home`. It led to the link fix in section 4.9.

**What the browser suite verifies:**

- **Landing:** sign-in through the form ends on `/dashboard`, in the WeSafety shell (not React), on WeSafety's landing page. The rail carries TST KPI Management.
- **Navigation:** rail → KPI; the sidebar lists the eight modules in order. Each page opens with its title, is marked as the current page, and loads live data without an error. Breadcrumb → `#/apps`, which lists TST KPI Management. The old `#/team` link redirects.
- **Data accuracy:** on each of the eight pages, the cards and table rows equal the API's response fetched in the same session and formatted the same way. That is 40 checks in total, including:
  - Overview: all 12 months and every table;
  - Sales agents: the per-agent rows;
  - Activity: the category filter.
- **Exports:**
  - CSV, XLSX and PDF are downloaded and checked by type (zip header for XLSX, `%PDF` for PDF); the recent-exports list shows them.
  - The activity CSV has TST's exact header and one line per entry.
- **Target write:** a target is saved through the UI, re-read from the API, then restored.
- **Employees read-only:** no edit controls, and no write request while the page is used.
- **Cross-check with the old React pages:** team size on `/admin/team` and total events on `/audit-logs` match the WeSafety pages and the API.
- **Charts:** drawn when Chart.js loads, otherwise each frame says it could not load. In this environment Chart.js could not load (CDN unreachable), so the fallback path was verified.
- **Layout and keyboard:** at 390 px the sidebar stacks above the content. The sidebar folds and unfolds with Enter, and links open with Enter.
- **Other roles:** Admin, Affiliate and Sales Agent land on their React portals; `/dashboard#/kpi` does not open the shell for them, and the module file is refused.
- **Sign-out:** from the WeSafety header it ends the session on the server (`/api/auth/me` → 401). The Back button afterwards does not reveal the dashboard or KPI data.
- **Page errors:** none during the run. The known pre-existing `WS_APPS is not defined` error did not occur in the final run.

**What the API suite verifies:**

- **Landing:** the shell is served to the Super Admin only. Anonymous visitors get `302 /login` (page) or `401` (API); seven other roles are refused.
- **Permissions:** 24 KPI endpoints answer 200 to the Super Admin. 14 staff endpoints answer 403 to Affiliate, Sales Agent and Learner. Team, Roles and Reconciliation answer 403 to every staff role.
- **The target write:** without CSRF → 419; as Affiliate → 403; as Super Admin it is saved, re-read and restored.
- **Module code:**
  - the only write is the target `POST`;
  - nothing writes to team or roles;
  - each of the 20 API paths matches a real route;
  - no demo figures.
- **Exports:** CSV, XLSX and PDF with attachment names; every export is logged with `simulated=false`.
- **Response contract:** every field the module reads is present. Also checked: the overview has 12 months, and the conversion-rate definition.
- **Old React routes:** 10 return 200, and the 7 route files are still present.
- **Clean-up:** a leak check at the end.

### 8.2 Regression suites (earlier stages, re-run unchanged)

These ran on the regression stack: gateway :3146, database `tst_auth_p136`, the no-staff API on :8147 for Stage 1.3.1, and the temporary Apache on :8181. Login attempts were cleared between suites.

| Suite | Result | Evidence (`docs/architecture/`) |
|---|---|---|
| Stage 1.3.5 API (portal integration, with the Apache section) | 65 / 65 | `phase-1-3-6-regression-portal135.json` |
| Stage 1.3.5 browser | 19 / 19 | `phase-1-3-6-regression-browser135.json` |
| Stage 1.3.4 API (permissions) | 102 / 102 | `phase-1-3-6-regression-auth134.json` |
| Stage 1.3.4 browser | 27 / 27 | `phase-1-3-6-regression-browser134.json` |
| Stage 1.3.3 API (application access) | 74 / 74 | `phase-1-3-6-regression-auth133.json` |
| Stage 1.3.3 browser | 14 / 14 | `phase-1-3-6-regression-browser133.json` |
| Stage 1.3.3 migration lifecycle | 13 / 13 | `phase-1-3-6-regression-migration133.json` |
| Stage 1.3.2 API (multi-role) | 76 / 76 | `phase-1-3-6-regression-auth132.json` |
| Stage 1.3.2 team-roles browser | 9 / 9 | `phase-1-3-6-regression-browser132.json` |
| Stage 1.3.1 API (portal routing, with the no-staff API) | 114 / 114, 0 skipped | `phase-1-3-6-regression-auth131.json` |
| Stage 1.3.1 admin-portal browser | 35 / 35 | `phase-1-3-6-regression-browser131.json` |
| `test-security.cjs` | 124 / 124 | `phase-1-3-6-regression-security.json` |
| `test-security-phase1.cjs`, with the Apache section | **255 / 255**, 0 skipped, 4 warnings | `phase-1-3-6-regression-security-phase1.json` |
| Unit tests (`node --test tests/*.test.cjs`) | 80 / 80 | console |
| TypeScript (`tsc --noEmit`) | pass | console |

The 4 security warnings are the same as in Stage 1.3.5 and are pre-existing:

- the session cookie has no `Secure` flag on local HTTP (production forces it);
- the temporary Apache serves `/start-dev.cjs`, `/apps/website/local-server.cjs` and `/package.json` from the repository root.

**Ordering note:** the regressions ran before the chart fallback (section 4.10). That edit changes only `chart()` in the KPI module. The two earlier suites that touch the module (`test-portal-integration.cjs`, `test-security.cjs`) check only that the file is refused to non-Super-Admins, not its content. The 1.3.6 suites were re-run after the edit.

**Evidence:** 70 earlier evidence files were snapshotted before the regressions and restored afterwards, verified **byte-identical** by SHA-256. They still show their original results.

### 8.3 Static checks

| Check | Result |
|---|---|
| `node --check` on both changed files and both new test scripts | Pass |
| ESLint, recommended JavaScript rules, browser globals: a one-off run with the platform's installed ESLint and a temporary config. WeSafety's own lint setup is not installed, and the platform lint covers only `.ts`/`.tsx`. | Same 26 findings **before and after** the change (unused destructured shell globals; `Chart` and `isPlatformSuperAdmin`, which the shell and bridge define). **No new finding.** |
| Apache deny rules (`apps/wesafety/public/.htaccess`, from Stage 1.3.5) for the changed files | `tst-kpi-module.js`, `wesafety-platform-integrated.js` and `index.html` → **403** through the temporary Apache on 8181 |

### 8.4 Coverage of the brief's testing list

| Brief item | Where |
|---|---|
| Navigation | Browser A, B and E |
| Data accuracy | Browser C1–C8 and D; API response contract |
| Permissions and access restrictions | API landing and permissions sections; browser F |
| Exports | Browser C3 and C8; API exports |
| Security, API, browser, regression | Sections 8.1–8.3 and 9 |

### 8.5 Verification limits

- The Super Admin's old React `/dashboard` can no longer be displayed to a Super Admin (it hands over to WeSafety). Its parity rests on the endpoint and field mapping (section 3.3) and on screen-equals-API checks. Two figures were compared with old React pages that can still be opened (`/admin/team`, `/audit-logs`).
- **Charts were not seen drawn**, because the Chart.js CDN was unreachable from the test machine. The chart datasets come from the same responses whose values were verified in the cards and tables.
- One small business dataset was used: a few hundred records, three sales orders and one active agent's sales. Pagination was checked at the sizes the pages use, not under load.
- The browser checks ran in Microsoft Edge (Chromium) only.

## 9. Security notes

| Item | Finding |
|---|---|
| Authentication and access | Unchanged. The shell and module are served only to a verified Super Admin, re-tested by role. |
| Authorisation | Every KPI endpoint keeps its server-side permission; no frontend value is trusted. |
| Writes | One: the monthly target, `can:sales_agents.edit` + CSRF. Both enforced by the API (tested). |
| Output encoding | All API text is HTML-escaped before display. Report types from the URL are whitelisted. Agent ids are no longer put inside inline script strings. |
| CSV export | The activity export adds a formula-injection guard. |
| Secrets | No secret, password or session id in the module, the tests' output or this report. |
| Side effect (pre-existing) | `GET /api/sales-agents/commissions` releases commissions whose validation period has ended (`releaseDue`). The Sales agents page now calls it, exactly as the React commission tab does. Opening either page can release due commissions (W5). |

## 10. Backup and rollback

- Backup: `backups/phase-1.3.6-kpi-migration-2026-12-20/`, with `MANIFEST.sha256` (checked OK). It contains the two changed files as they were before editing:
  - `apps/wesafety/public/tst-kpi-module.js` — `3573f7ba3635…`
  - `apps/wesafety/public/wesafety-platform-integrated.js` — `361373a14912…`
- **Rollback:**
  1. Copy the two files back over `apps/wesafety/public/`.
  2. Optionally delete the two new test scripts and the `phase-1-3-6-*` evidence.

  No database, configuration or server change has to be undone.

## 11. Remaining blockers and warnings

| # | Type | Item |
|---|---|---|
| — | Blocker | None. |
| W1 | Warning | The old React KPI pages still exist alongside the WeSafety module (by design until approval). Two places show the same figures. Retirement is a separate decision. |
| W2 | Warning | Chart.js is loaded from a public CDN at runtime (pre-existing, whole shell). Offline or blocked, every WeSafety chart is missing; the KPI module now says so. Recommend self-hosting the library in a later stage. Charts were not visually verified here. |
| W3 | Warning | Design-rule divergences (section 7): the `--primary` colour and the paired charts are pre-existing. |
| W4 | Owner decision | The KPI app keeps its in-page "TST KPI MANAGEMENT" sidebar (requested earlier), unlike WeSafety's native sub-tabs. Keep it, or move to sub-tabs in a later stage. |
| W5 | Warning | Pre-existing side effect of `GET /api/sales-agents/commissions` (section 9). Recommend moving the release to a scheduled job or a `POST`. |
| W6 | Note | Pre-existing, unchanged: the React audit-log CSV lacks the formula guard; the bridge's sample reference views list real company names; the `customer-plans` folder holds a named third-party company's HSE plan (decision pending). |

## 12. Files changed (SHA-256, first 12 hex characters)

| File | Change | Before | After |
|---|---|---|---|
| `apps/wesafety/public/tst-kpi-module.js` | Modified (598 → 751 lines) | `3573f7ba3635` | `4a755f23ab61` |
| `apps/wesafety/public/wesafety-platform-integrated.js` | Modified (4 links) | `361373a14912` | `f8f6a3a2b27a` |
| `scripts/test-kpi-migration.cjs` | New | — | `cb0592b3f2c2` |
| `scripts/test-kpi-migration-browser.cjs` | New | — | `d83ef49e2dd2` |
| `docs/architecture/PHASE_1_3_6_IMPLEMENTATION_REPORT.md` | New | — | (this file) |
| `docs/architecture/phase-1-3-6-test-results.json`, `phase-1-3-6-browser-results.json`, `phase-1-3-6-legacy-kpi-browser.json`, the 13 `phase-1-3-6-regression-*.json` files, and `phase-1-3-6-screenshots/` (10 PNG files) | New (evidence) | — | — |

The earlier stages' evidence files were snapshotted before the regressions and restored afterwards: 70 files, plus the older KPI test's files, all byte-identical.

## 13. Final status

**PASS WITH WARNINGS.**

- The eight KPI modules run inside the WeSafety Central Dashboard on live data, under the existing authentication, application access and server-side permissions.
- The Super Admin lands there; staff keep their React portals.
- All new and regression tests passed.
- The warnings (section 11) are non-blocking. Retiring the old dashboard awaits separate approval.

The stage stops here.
