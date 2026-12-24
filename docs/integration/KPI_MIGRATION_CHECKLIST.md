# KPI Migration Checklist — TST KPI → WeSafety Super Admin sidebar

**Status of the migration: Stage 2 (partial). Stages 3–5 are NOT done.**
Nothing in the old TST admin has been deleted, deprecated or redirected.

## 0. The key finding of the audit

The brief describes a TST KPI application with scorecards, KPI categories, KPI configuration, employee targets,
department/team/monthly evaluations, scoring rules, completion tracking and audit adherence.
**None of that exists in the TST codebase.** Evidence:

* `apps/platform/api/database/migrations/*.sql` define 59 tables. The only performance-related one is `sales_targets`.
  There is no table for KPI definitions, categories, scorecards, evaluations, employee assignments or scoring.
* The PHP API has no KPI, scorecard or evaluation controller or route (`routes/api.php`).
* The React admin (`apps/platform/src/routes/admin._shell.*`) has no such screens.

What TST calls "KPI" is **business performance analytics**: dashboard KPI cards, analytics, five reports with exports,
sales-agent performance and monthly revenue targets, affiliate performance, the staff directory and an activity log.
Per the brief ("if a feature does not exist, do not create a fake page"), **no scorecard/evaluation/category/settings
pages were created**, and the sidebar contains only items backed by real data. If employee-evaluation KPIs are wanted,
that is a *new product feature* needing its own design, tables and endpoints, not a migration.

The previous "KPI view" in the bridge (revenue PKR 4,820,000, 34 affiliates, "482 learners") was fabricated static HTML and was removed.
The live database currently holds **no business data** (zero orders and revenue), so the new pages truthfully show zeros.

## 1. Sidebar: TST KPI MANAGEMENT

Rail app **TST KPI Management** (`#/kpi`, listed on the Apps page under "TST Platform") opens a module with a collapsible
**TST KPI MANAGEMENT** section (state remembered per browser). Same theme tokens as WeSafety, active-state highlighting, keyboard accessible, collapses on narrow screens.

| Group | Item | Route |
|---|---|---|
| Performance | KPI Overview | `#/kpi` |
| Performance | Business Analytics | `#/kpi/analytics` |
| Performance | KPI Reports & Exports | `#/kpi/reports` |
| Sales & partners | Sales Team Performance | `#/kpi/sales-team` |
| Sales & partners | Sales Agents & Targets | `#/kpi/sales-agents` |
| Sales & partners | Affiliate Performance | `#/kpi/affiliates` |
| People | Employees & Teams | `#/kpi/employees` (old `#/team` redirects here) |
| Audit | Activity Log | `#/kpi/activity` |

## 2. Feature inventory and mapping

Source = what exists in the TST app today. "Live-verified" = loaded in a real browser against the real API (first build, before the 13:15 revert).
"Render-verified" = exercised in a browser with synthetic payloads (see `TEST_RESULTS.md`). Neither status has been re-checked since the revert.

| TST feature (old location) | API (unchanged) | New WeSafety location | Status |
|---|---|---|---|
| Admin dashboard KPI cards, pending tasks (`/dashboard`, `admin/dashboard`) | `GET /api/analytics/dashboard` | KPI Overview | Migrated. Live + render verified. *Not migrated:* recent-orders/enrolments/activity feeds, quick-actions page, today's summary. |
| Analytics: headline metrics, period + comparison, filters (course/affiliate/agent/channel), 7 sections | `GET /api/analytics`, `/options`, `/overview` | Business Analytics (all 7 sections) and KPI Overview | Migrated. Live + render verified. Custom date range supported. *Not migrated:* `/api/analytics/timeseries` drill-down (metric × granularity). |
| Reports: sales, affiliates, commissions, payouts, loyalty; filters; KPIs, trend, breakdowns | `GET /api/reports/{type}`, `/options` | KPI Reports & Exports | Migrated. Live + render verified. |
| Report tables: sort, pagination | `GET /api/reports/{type}/tables/{table}` | KPI Reports & Exports | Migrated. Render verified (sort/page/re-query). |
| Report export CSV / XLSX / PDF (whole report and per table) | `GET …/export`, `…/tables/{t}/export` | KPI Reports & Exports | Migrated. **CSV download live-verified; XLSX and PDF wired identically but not exercised.** |
| Recent exports log | `GET /api/reports/exports` | KPI Reports & Exports | Migrated (shows empty list today; column names are best-guess, unverified with data). |
| Finance reconciliation report | `GET /api/reports/reconciliation` | — | **Not migrated** (Super-Admin only in API). |
| Sales team performance: totals vs previous, 12-month target vs revenue, pipeline, leaderboard, top courses | `GET /api/sales-agents/team` | Sales Team Performance | Migrated. Live + render verified. |
| Sales agents list: search/status/region/period/sort/pagination | `GET /api/sales-agents` | Sales Agents & Targets | Migrated (sort fixed to revenue desc; no column sorting UI). |
| **Edit monthly revenue target** (the only editable KPI data) | `POST /api/sales-agents/{id}/target` | Sales Agents & Targets | Migrated. **Write verified live** (save → re-read → restore), CSRF-protected, recorded in activity log. |
| Edit commission rate, add/edit agent, status, assign leads | `…/rate`, `POST/PUT /api/sales-agents…` | — | **Not migrated** (not KPI; remain in the TST admin). |
| Sales agent detail page, commissions page | `GET /api/sales-agents/{id}`, `/commissions` | — | **Not migrated.** |
| Affiliate performance: totals vs previous, series chart, leaderboard, by-course | `GET /api/affiliates/performance` | Affiliate Performance | Migrated. Live + render verified. *Not migrated:* per-link table, recent referrals list. |
| Staff directory: search, role/department/status filters, pagination, summary | `GET /api/team`, `/departments`, `/roles` | Employees & Teams | Migrated **read-only**. Live verified. |
| Create / edit / (de)activate / delete / restore staff, reset password | `POST/PUT/DELETE /api/team…` | — | **Not migrated.** Stays in TST admin. |
| Roles & permissions editor | `/api/roles…` | — | **Not migrated.** (`#/users-management` is a static reference table.) |
| Activity / audit log: search, range, type filter, pagination | `GET /api/activity` | Activity Log | Migrated. Live verified. |
| Notifications, platform settings, programme settings, help | `/api/notifications`, `/api/settings…` | — | **Not migrated** (not KPI). |
| Student / course / order / enrolment / payout / loyalty / wallet management | various | — | **Not migrated** (operations, not KPI). Remain in the React admin. |

### Requested in the brief but not present in TST (no page created)

KPI categories · KPI configuration · KPI targets (per employee/department) · employee performance scorecards ·
department performance · monthly evaluations · performance history · completion/audit-adherence tracking · KPI settings.

## 3. Old → new routes

| Old (React admin / earlier bridge) | New |
|---|---|
| `/dashboard` (React Super Admin dashboard) | `/dashboard` is now the WeSafety shell (gated). Other React Super Admin pages (`/analytics`, `/reports`, `/orders`, …) are untouched. |
| `/analytics` | `/dashboard#/kpi/analytics` |
| `/reports` | `/dashboard#/kpi/reports` |
| `/sales-agents`, `/sales-agents/performance` | `/dashboard#/kpi/sales-agents`, `#/kpi/sales-team` |
| `/affiliates/performance` | `/dashboard#/kpi/affiliates` |
| `/users-roles`, team list | `/dashboard#/kpi/employees` (read-only) |
| `/audit-logs`, `/dashboard/activity` | `/dashboard#/kpi/activity` |
| Earlier bridge `#/kpi` (fabricated), `#/team` | `#/kpi` (live), `#/team` → `#/kpi/employees` |

No automatic redirects from the old React URLs were added (Stage 4 not started).

## 4. Backend / database changes

**None.** No endpoint, table, migration or calculation was added or changed; every call reuses an existing endpoint.
The server-side gate lives in the Node proxy, not in PHP. (Configuration only: `FRONTEND_ORIGINS` must include the `:3000` origins.)

## 5. Stage status

| Stage | Status |
|---|---|
| 1 Feature inventory | **Done** (this file). |
| 2 Native integration | **Partial** — 8 pages above; the "Not migrated" rows remain. |
| 3 Feature parity | **Not done.** Parity was not established; most data screens could only be checked with empty or synthetic data. Calculations are server-side and untouched, so they are unchanged by construction, but that has not been compared screen-by-screen with the old UI. |
| 4 Super Admin cutover | **Partly:** Super Admin sign-in lands in WeSafety (`/dashboard`). Old KPI links and URLs were not removed or redirected. |
| 5 Deprecation | **Not started, deliberately.** The React admin also hosts non-KPI modules (orders, students, courses, payouts, loyalty, …) that this work does not replace. |

## 6. Pending / needs your decision

1. Is an employee-evaluation KPI system wanted? (new feature, not a migration)
2. Migrate the remaining rows above (staff create/edit, reconciliation, agent detail, timeseries drill-down, referral lists).
3. Should TST Admin / Manager / Employee roles get KPI pages inside the shell (needs a permission→menu mapping)?
4. Real KPI data: with an empty database, parity and the exports can only be judged structurally.
