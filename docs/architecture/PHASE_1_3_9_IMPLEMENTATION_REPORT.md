# Stage 1.3.9: Super Admin Enquiry Management Interface — Implementation Report

| | |
|---|---|
| Date | 2026-12-21 |
| Scope | A Super Admin page for the website enquiries stored by Stage 1.3.8: inbox, details, assignment to a sales agent (CRM lead), duplicate prevention, closing, spam and reopening. Built on the existing enquiry API. **No public form connected, public intake left off, no email sent.** |
| Environment | Local, throwaway test stacks only (MariaDB databases `tst_auth_p139`, `tst_kpi_p139`, `tst_enq_p139`; PHP built-in servers; Vite; the website's dev gateway; a temporary Apache on 8181). Nothing deployed; no production data or credentials touched. |
| Status | **PASS WITH WARNINGS** (see §9) |

## 1. Summary

1. **New page: Super Admin → Communication → Enquiries** (`/enquiries`). It follows the Super Admin dashboard design: the same page header, KPI strip, view tabs, table (cards on phones), side drawer, dialogs, badges and pagination as the Team page.
2. **Inbox:** contact name, email, phone, market, enquiry type, submission date and status. Search (name, email, phone in any format, organisation, enquiry number), filters (status, market, enquiry type), sorting on five columns, and pagination (10/25/50 rows). The **Active** tab (unassigned and assigned) is separate from the **Closed** tab (closed and spam); there is also **All**.
3. **Details drawer:** complete enquiry, consent status with its time and privacy-notice version, marketing consent, submission time, assignment status (agent, CRM lead and its CRM status, who assigned it and when), a history of everything that happened to the enquiry, and the contact's other enquiries.
4. **Assignment:** choose an eligible sales agent and confirm. The existing backend workflow creates **one** CRM lead (source `Website`) and shows its reference (`LD-…`). If the contact already has an open lead, the dialog offers only **"link to the existing lead"**: a second lead cannot be created. The API still enforces this itself, including when a lead appears while the dialog is open.
5. **Closing, spam, reopening:** each needs a confirmation. Closing and spam take an optional reason. Every action is written to the audit log and shows in the Audit Logs page as "Website enquiry assigned" or "Website enquiry status changed", identified by the enquiry number only.
6. **Super Admin only, enforced by the server.** The page uses the existing routes (`auth:super_admin` + `enquiries.*` permission, CSRF on writes). The browser's view of the user's role is never trusted. Every other role gets 403, visitors 401; tested for all seven other roles, the five endpoints and forged role headers.
7. **No schema change, no migration, no new permission, no new storage.** The API changes are additive: one new read-only endpoint listing the eligible agents, new optional list parameters, and a `history` field on the detail.
8. **Tests, all actually executed:** new API suite **105/105**, new browser suite **60/60** (final two runs; §7.2 lists every run, including seven earlier runs that failed or stopped on test-script problems), unit tests **81/81**, lint and TypeScript clean. Regression of every earlier suite: **1,259 checks pass on the final runs** (§7.4). One run of the Stage 1.3.5 portal browser suite failed on a pre-existing, timing-dependent bug in the Sales Agent layout, which this stage did not touch; it passed when re-run (S4, W9). One real defect was caught by an existing unit test during this stage and fixed: KPI cards could have shown a failed request as "0".

## 2. Requirements and where they are met

| Brief requirement | Implementation | Tested by |
|---|---|---|
| Inbox: all unassigned and assigned enquiries | Active tab (default) = `new` + `assigned`; All tab shows every status | API B; browser "Inbox" |
| Contact name, email, phone, market, enquiry type, submission date, status | Table columns (cards on phones); status badges: Unassigned (amber), Assigned (blue), Closed (grey), Spam (red) | API B; browser "Inbox", "Phone layout" |
| Search, filters, sorting, pagination | Search box (debounced; also enquiry numbers and phone digits); Status / Market / Enquiry type filters; sortable Contact, Market, Enquiry type, Submitted, Status; "Rows per page" 10/25/50 | API C, D; browser "Search, filters, sorting, pagination" |
| Complete enquiry information | Drawer sections: Assignment, Contact, Enquiry (type, market and currency, course, seats, preferred contact, language, details, message, source page), Consent and submission, History, Other enquiries from this contact | API E; browser "Details" |
| Consent status and submission timestamp | "Consent to be contacted: Given" with time and privacy-notice version; marketing consent with its own time; submission time with time zone | API E; browser "Details" |
| Enquiry history and assignment status | History: submitted, resubmitted, assigned / linked (lead, agent), closed / spam / reopened (with reason), each with who and when; anonymisation. Assignment panel: agent, lead and its CRM status, assigned by, when | API E, G, H, I; browser "Details", "Assignment" |
| Protect personal information | Server: Super Admin only (§5). Browser: search text kept out of the address bar; enquiry addressed by its random public id; enquiry data not kept in browser storage or cache after leaving the page; no `mailto:`/`tel:` links | API K; browser "Access denial", storage and address checks |
| Assign to an eligible Sales Agent | Agent list from the new `GET /api/enquiries/agents`: active, not deleted, role `sales_agent` (the rule `assign` enforces) | API F, G; browser "Assignment" |
| Convert to a CRM lead through the existing workflow | Unchanged Stage 1.3.8 `POST /api/enquiries/{id}/assign` (creates the `sales_leads` row and its lead-history entry in one transaction) | API G |
| Prevent duplicate lead creation | Dialog switches to "link to the existing lead" when the contact has an open lead; the API refuses (409 `existing_lead`) otherwise, and the dialog then switches to linking; parallel requests create one lead | API H (incl. two real parallel servers); browser "Duplicate prevention" |
| Assignment confirmation and CRM lead reference | Summary before confirming ("Creates one CRM lead (source: Website) for X and assigns it to Y … No email is sent."); success panel with the `LD-…` reference; toast | API G; browser "Assignment" |
| Close enquiries; closed and active shown separately | "Close enquiry" (drawer, row menu); Closed tab holds closed and spam | API I; browser "Closing, spam, reopening" |
| Confirmation before sensitive actions | Confirmation dialogs for close, spam and reopen; assignment has its own confirm step | browser "Closing, spam, reopening", "Assignment" |
| Record actions in the audit log | `enquiries.assigned` and `enquiries.status` (from, to, reason) in `user_activity_logs`, readable on the Audit Logs page | API J; browser "Audit log" |
| Existing Super Admin design; responsive | Shared components only (§6); table ≥ 768 px, cards and a sort menu below; drawer full width on phones | browser "Phone layout"; screenshots reviewed |
| Loading, empty, error, access-denied states | Skeletons; four empty states (no match, no active, no closed, none yet); error state with "Try again"; access-denied panel on 403 | browser "Inbox", "Error and access-denied states" |

## 3. Architecture

```
Super Admin browser                         PHP API (unchanged middleware)                    MariaDB
/enquiries (React, TanStack Router)
 ├─ EnquiriesPage ── useEnquiryList ───── GET  /api/enquiries            auth:super_admin + can:enquiries.view
 ├─ EnquiryDrawer ── useEnquiry ───────── GET  /api/enquiries/{uuid}     auth:super_admin + can:enquiries.view     website_enquiries
 ├─ AssignEnquiryDialog
 │    ├─ useEligibleAgents ───────────── GET  /api/enquiries/agents     auth:super_admin + can:enquiries.assign   users, sales_agent_profiles
 │    └─ assign ──────────────────────── POST /api/enquiries/{uuid}/assign  + CSRF   (existing: creates/links sales_leads)
 └─ EnquiryStatusDialog ── setStatus ─── POST /api/enquiries/{uuid}/status  + CSRF   (existing: closed / spam / new)
                                                         └─ ActivityLogger → user_activity_logs → Audit Logs page
```

- **Route:** `src/routes/_shell.enquiries.tsx` sits inside the existing Super Admin layout (`_shell.tsx`: `SuperAdminGate` + `AppShell`), like every other Super Admin page. The gate only decides what the browser shows; every request is authorised again by the API.
- **Address bar state:** tab, status, market, type, sort, direction, page, page size and the open enquiry's **random public id** are kept in the URL (whitelisted by `validateSearch`) so a view can be bookmarked. The **search text is not**, because it is often an email address or phone number.
- **Data:** TanStack Query hooks in `src/hooks/useEnquiries.ts`. Enquiry queries use `gcTime: 0`, so their data is dropped from memory as soon as the page or drawer closes. They do not retry 4xx answers, so a refusal shows at once. After an assignment or status change the inbox, counts and drawer refresh.
- **Navigation:** one item, "Enquiries", first in the Super Admin sidebar's Communication section (`src/config/navigation.ts`). Not added to the WeSafety Apps launcher, which lists workspaces rather than individual platform admin pages.

## 4. API changes (additive; existing response structures preserved)

| Endpoint | Change |
|---|---|
| `GET /api/enquiries` | New optional parameters: `group` (`active` = new + assigned, `closed` = closed + spam, `all`), `sort` (`created`, `name`, `status`, `market`, `type`), `dir` (`asc`, `desc`). Search also accepts an enquiry number (`ENQ-00042`, any case) and phone numbers typed in any format (compared with the stored digits). Unknown values → 422; sort columns come from a fixed list, never from input. New response fields: `sort` (the order applied) and `intake` (`enabled`, `configured`: booleans only, never setting names or values). Existing fields unchanged. |
| `GET /api/enquiries/agents` (**new**, read-only) | The sales agents an enquiry can be assigned to: `code`, `name`, `region`, `onLeave`, `openLeads`. Same eligibility rule as `assign` (active, not deleted, role `sales_agent`). No contact or payout data. Super Admin + `enquiries.assign`. Registered before `/api/enquiries/{id}`. |
| `GET /api/enquiries/{id}` | New `history` array (`kind`, `title`, `detail`, `actor`, `at`), built from the enquiry row and its own audit entries (matched by enquiry number). Existing fields unchanged. |
| `POST /api/enquiries/{id}/status` | The audit entry's metadata now includes the reason when one is given. Behaviour unchanged. |
| `POST /api/enquiries/{id}/assign` | **Unchanged.** Validation, eligibility, duplicate detection, row locking and lead creation are exactly as approved in Stage 1.3.8. |
| `GET /api/activity` (Audit Logs) | `enquiries` audit rows get readable titles ("Website enquiry assigned", "Website enquiry status changed"), sit under the sales category, and a status change's record shows the enquiry number only (never the contact's name or details) and links to `/enquiries`. Admin-portal roles still do not see the `enquiries` module (unchanged `MODULE_PERMISSION`). |

No database schema change, no migration, no new permission (a fresh migration still gives 30 migrations and 121 permissions, the same as Stage 1.3.8).

## 5. Security

| Requirement | How it is met | Evidence |
|---|---|---|
| Super Admin only | All five endpoints are behind `auth:super_admin` and an `enquiries.*` permission. These permissions have no portal scope (Stage 1.3.8), so no other role can hold them | API K: 401 for visitors; 403 for Admin, Support, Finance, Marketing, Sales agent, Affiliate and Learner on all five endpoints, with no enquiry data in the answers and the enquiry untouched |
| Use the existing PHP API and permission system | No new middleware, role or permission; the page calls the existing routes plus one read-only route on the same guard | §4; routes file diff (2 lines) |
| Never trust browser-supplied roles or permissions | The server reads the role from the session only. The React gate is a convenience; a forged role header changes nothing | API K "browser-supplied role or permission headers change nothing"; browser: Admin and Sales agent are sent back to their own portal, and no enquiry request returns 200 |
| No private enquiries in public endpoints | No public route added. The public intake stays off (`PUBLIC_ENQUIRIES_ENABLED` not set) and returns 503. The Phase 1.1 reviewed public-route list needed no change | API A; Phase 1.1 suite (§7.4) |
| Do not bypass assignment or CRM validation | `assign` unchanged. The agent list applies the same rule, but the server re-checks on every assignment (suspended or deleted agent → 422 even if picked) | API F, G, H |
| Writes need CSRF | Unchanged: missing token → 419, nothing changes | API G, I |
| No caching of personal data | Every API answer is `Cache-Control: no-store` (also 401/403). Enquiry queries are dropped from memory when the page closes; nothing is written to localStorage or sessionStorage | API E, K; browser storage check |
| Minimal exposure in URLs and logs | Search text never in the browser address; enquiry addressed by its random UUID; audit entries and the Audit Logs record name only the enquiry number | browser address checks; API J |

### 5.1 Security-related code changes (documented as required)

1. `routes/api.php`: new route `GET /api/enquiries/agents` with `$sa('enquiries.assign')` (Super Admin + permission). Placed before `/{id}`, so "agents" is never treated as an enquiry id.
2. `EnquiryService::list()`: new parameters validated against fixed lists (`GROUPS`, `SORTS`, `asc`/`desc`, existing market and type keys). `ORDER BY` is built only from those constants (`FIELD(...)` lists use keys filtered to `[a-z_]`). An injection attempt in `sort` gets 422 and the table is intact (API C). The `%` and `_` characters in search stay literal, as before.
3. `EnquiryService::agents()`: returns agent codes, names, regions, leave flag and open-lead counts only.
4. `EnquiryService::history()`: reads only `module = 'enquiries'` audit rows for that enquiry's number. It returns the actor's name, never IP addresses, user agents or metadata.
5. `ActivityService`: a status change's record label is `ENQ-…` only, built in SQL from the id; no contact fields are selected.

### 5.2 Findings

- **No new vulnerability found.** No regression in the earlier security suites (§7.4).
- **S1 (low, by design): search terms can reach server access logs.** The browser keeps the search text out of its address bar, but the API request (`GET /api/enquiries?q=…`) carries it in the query string, so a web-server access log may record an email or phone number a Super Admin typed. Changing this to a POST search would alter the API contract, so it was not done in this stage. Hosting access logs should be treated as personal data (warning W2).
- **S2 (low, pre-existing): the query cache is not cleared at sign-out.** The app does not clear TanStack Query's cache when someone signs out (all pages, not new). Enquiry data is protected anyway: its queries are removed from memory when the page closes (`gcTime: 0`), and the API refuses any non-Super Admin.
- **S3 (informational): close and spam reasons are free text.** They are stored on the enquiry and in the audit entry. The field asks staff not to include personal details, but this cannot be enforced; reasons are cut to 255 characters and cleaned by the existing code.
- **S4 (low, pre-existing, not security): the Sales Agent layout can crash for an affiliate.** An affiliate who opens a `/sales-agent/*` address can briefly hit a JavaScript error before being redirected, because affiliates have no display preferences (§7.4). Their own redirect and access control still work, and no data is exposed. This is a robustness bug in an existing file and was not changed in this stage.

## 6. Interface

- **Shared components only** (no new UI library or dependency): `PageContainer`/`PageHeader`, `AdminKpiCard`, `PageViewTabs`, `Table`, `ToneBadge`, `AdminPagination`, `Sheet`, `Dialog`, `AlertDialog`, `DropdownMenu`, `Select`, `EmptyState`, `ErrorState`, `Skeleton`, sonner toasts and lucide icons.
- **Responsive:** table from 768 px, cards with a "Sort by" menu below; the drawer is 512 px wide on desktop and full width on phones. Checked at 1440 × 900 and 390 × 844.
- **States:** skeletons while loading; empty states with "Clear filters"; an error panel with "Try again"; an access-denied panel on 403; a notice that the public intake is switched off; a notice if a refresh fails while older rows are shown; KPI cards show "Unavailable" rather than 0 when the request fails.
- **Accessibility:** labelled search, filters and table; `aria-sort` on sorted columns; agent and lead choices as a labelled `radiogroup`; errors in `role="alert"`; each row action names its enquiry ("Actions for ENQ-00042").
- **Screenshots** (desktop inbox, drawer, assign dialog, phone) were taken from the test stack and reviewed. They were kept outside the repository because they show (synthetic) contact data.
- `apps/wesafety/AGENTS.md`: no WeSafety module was changed, so the WeSafety design rules were not applicable.

## 7. Tests (actually executed)

### 7.1 API: `scripts/test-enquiry-admin-phase139.cjs` — **105/105** (two runs, both 105/105)

Synthetic enquiries are inserted straight into the test database by `scripts/enquiry-fixtures.php` (refuses to run unless `APP_ENV` is not production, the database name starts with `tst_` and the host is loopback); the public intake is never used. A second PHP server on the same database provides real parallel requests.

| Section | Checks | Covers |
|---|---|---|
| Setup | 3 | 30 enquiries; Super Admin, staff, agent, affiliate, learner accounts; agents on leave, suspended, deleted |
| A. Public intake stays off | 3 | `POST /api/public/enquiries` → 503; inbox reports it off (booleans only); nothing stored |
| B. Listing, counts, groups, pagination | 8 | Required columns; counts; Active vs Closed; pages don't overlap; page size capped at 100; no IP hash, fingerprint or submission id |
| C. Sorting | 9 | Five columns, both directions; unknown values → 422; injection attempt refused |
| D. Filters and search | 13 | Market, type, status; name, email, phone digits, organisation, enquiry number; literal `%`; combined |
| E. Viewing | 10 | Complete details; consent and timestamps; history; resubmissions; related enquiries; anonymised record; 404; `no-store` |
| F. Eligible agents | 5 | Active listed; on leave listed and flagged; suspended and deleted not; no other roles; no contact or payout data |
| G. Assignment and CRM lead | 14 | One lead through the existing workflow; reference = stored lead; lead history; audit entry; no email or notification; ineligible agent 422; CSRF 419 |
| H. Duplicate prevention | 13 | Already assigned 409; second lead refused (409 `existing_lead`); link works; lead created through the CRM endpoint first; two parallel assignments → one lead; close and assign at the same instant → one wins |
| I. Closing, spam, reopening | 11 | Reason stored; Active → Closed; history and audit; invalid transitions 422/409; assigned can't be closed here; anonymised can't be reopened; CSRF 419 |
| J. Audit log | 4 | Readable titles; record = enquiry number; no contact details; Admin portal doesn't see them |
| K. Unauthorised access | 11 | Anonymous 401 and seven roles 403 on all five endpoints; denied answers not cacheable; enquiry untouched; forged headers |
| Cleanup | 1 | Data exported, then removed (leads soft-deleted; their history is append-only) |

### 7.2 Browser: `scripts/test-enquiry-admin-browser.cjs` (Microsoft Edge, real UI through the gateway) — **60/60** on the final two runs

| Section | Checks |
|---|---|
| Inbox (sidebar item, skeleton, counts, intake notice, columns, first row, tab counts) | 6 |
| Search, filters, sorting, pagination (name and phone search, search kept out of the address, empty state, market and type filters, A–Z / Z–A with `aria-sort`, page size and next page, Closed tab, anonymised record) | 12 |
| Details (complete enquiry, consent, history and assignment status, address holds only the public id) | 4 |
| Assignment (agent list and disabled confirm, summary, lead reference = stored lead, one lead, toast, drawer and history updated, no further actions, counts) | 9 |
| Duplicate prevention (warning in the drawer, link-only dialog, linked to the same lead, lead created meanwhile → 409 → dialog switches to linking) | 4 |
| Closing, spam, reopening (confirmations, Cancel changes nothing, reason stored and in history, Closed tab, reopen) | 9 |
| Audit log page, browser storage | 3 |
| Error state and "Try again", access-denied state | 3 |
| Phone layout (cards, sort menu, full-width drawer) | 2 |
| Access denial (Admin and Sales agent redirected, no enquiry data or nav item; visitor sent to sign-in), no JavaScript errors, no unexpected 404, cleanup | 8 |

**Every run, reported honestly.** Seven runs failed or stopped on test-script problems before the suite was correct. None of them was a defect in the page:

| Run | Result | Cause and fix |
|---|---|---|
| 1, 2 | 1/3 and 1/2, then stopped | After sign-in the Super Admin lands on the WeSafety central dashboard (Stage 1.3.6), which has no platform sidebar. The suite now opens a platform page first |
| 3 | stopped after 8 passes | The suite's own network mock released a request twice |
| 4 | 31/33 | The agent list was counted before it had loaded; one enquiry was on page 2. The suite now waits for the list and finds an enquiry by its number |
| 5, 6 | 32/33 | Escape was pressed while the assign dialog was still closing, so it closed the dialog rather than the drawer. The suite now waits for the dialog to close |
| 7 | 58/60 | (a) The Sales agent's own CRM dashboard correctly shows the leads just assigned to them; the check now allows only their own leads and fails on any other enquiry contact. (b) A 404 for `/api/customers` comes from the WeSafety dashboard's `shared-customers.js`, which calls an endpoint the PHP API never had (recorded in the Phase 1.2 audit) |
| 8 | **60/60** | |
| 9 | **60/60** | Re-run after the KPI fix below |

### 7.3 Unit tests, lint, TypeScript

- **Unit tests (`node --test tests/*.test.cjs`): 80/81 at first, 81/81 after the fix.** The existing test "KPI cards with a zero fallback also show their query's error state" flagged the four new Enquiries KPI cards: had the list request failed while older data was on screen, they would have shown a figure that was not current. They now receive the request's error state and show "Unavailable", like every other KPI card. The test was not changed.
- ESLint on all new and changed frontend files: clean. TypeScript (`tsc --noEmit`): OK. PHP lint on the changed PHP files: OK.

### 7.4 Regression (earlier stages' suites, unchanged)

Run on throwaway stacks:
- **Development-mode** stack: database `tst_auth_p139`; gateway → PHP API with the public intake at its default, **off**; a second API with the staff portal disabled; Vite; a temporary Apache on 8181.
- **Testing-mode** demo-data database `tst_kpi_p139`, for the Stage 1.3.6 KPI suites, with sales recorded through the API as in 1.3.6.
- Separate database `tst_enq_p139` for the Stage 1.3.8 enquiry suite, which starts its own servers and fake siteverify.

Earlier evidence (255 files under `docs/`) was snapshotted first and restored byte-identical afterwards; no suite left extra files. This stage's copies are `docs/architecture/phase-1-3-9-regression-*.json`.

| Suite | Stage 1.3.9 result | Baseline (1.3.8) |
|---|---|---|
| `test-portal-integration.cjs` (1.3.5) | 65/65 | 65 |
| `test-portal-integration-browser.cjs` (1.3.5), **run 1** | **17/19: 2 FAIL** (below) | 19 |
| `test-portal-integration-browser.cjs`, **run 2** (unchanged, run alone) | **19/19** | 19 |
| `test-auth-phase134.cjs` (1.3.4, incl. permission catalogue ↔ code consistency) | 102/102 | 102 |
| `test-permissions-browser.cjs` (1.3.4) | 27/27 | 27 |
| `test-auth-phase133.cjs` (1.3.3) | 74/74 | 74 |
| `test-app-access-browser.cjs` (1.3.3) | 14/14 | 14 |
| `test-app-access-migration.cjs` (1.3.3, fresh migrations) | 13/13 | 13 |
| `test-auth-phase132.cjs` (1.3.2) | 76/76 | 76 |
| `test-team-roles-browser.cjs` (1.3.2) | 9/9 | 9 |
| `test-auth-phase131.cjs` (1.3.1) | 114/114 | 114 |
| `test-admin-portal-browser.cjs` (1.3.1) | 35/35 | 35 |
| `test-security.cjs` | 124/124 | 124 |
| `test-security-phase1.cjs` (Phase 1.1), **no change to its reviewed public-route list** | 255/255, 4 warnings | 255, the same 4 warnings |
| `test-kpi-migration.cjs` (1.3.6) | 49/49 | 49 |
| `test-kpi-migration-browser.cjs` (1.3.6) | 74/74 | 74 |
| `test-enquiries-phase138.cjs` (1.3.8, now a regression) | 128/128 | 128 |
| Unit tests (`node --test tests/*.test.cjs`) | 81/81 | 81 |
| TypeScript (`tsc --noEmit`) | OK | OK |

**Total: 1,259 regression checks passed on the final runs** (1,050 earlier-suite checks, the same as the Stage 1.3.8 baseline; 128 Stage 1.3.8 checks; 81 unit tests), plus the 165 new checks of this stage (105 API + 60 browser).

**About the run-1 failure (pre-existing, not caused by this stage).** In run 1 of the Stage 1.3.5 portal browser suite, an affiliate who opened `/sales-agent/dashboard` in a new tab hit a JavaScript error: `Cannot read properties of undefined (reading 'theme')` in `src/routes/sales-agent._shell.tsx`. That counted as two failed checks: the redirect check and "no JavaScript errors". Cause: the Sales Agent layout reads `data.display.theme` from the signed-in user's preferences, and affiliates have no display preferences (`AccountService`: `'affiliate' => []`). If the affiliate's preferences arrive before the redirect away from `/sales-agent/*`, the layout throws. Whether that happens depends on timing. During run 1 the KPI test database was being built on the same machine. Run 2, unchanged and run alone, passed 19/19, and the suite passed in Stages 1.3.6 and 1.3.8. The file was last changed on 2026-11-01 and is not touched by this stage. It was not fixed here, because the brief rules out unrelated UI changes. It is listed as finding S4 and warning W9. The run-1 result is kept as `phase-1-3-9-regression-browser135-run1.json`.

## 8. Files

### 8.1 Changed (backed up first; SHA-256, first 12 characters)

| File | Before → after | Change |
|---|---|---|
| `apps/platform/api/app/Services/Enquiries/EnquiryService.php` | `6aa4bac88427` → `5de579549d3c` | List parameters, `agents()`, `history()`, safe `orderBy()`, reason in status audit |
| `apps/platform/api/app/Controllers/EnquiryController.php` | `3c349f097726` → `0ec7f4abe546` | `agents()` action |
| `apps/platform/api/routes/api.php` | `528857cd2849` → `c8ad53118fb6` | One route (`GET /api/enquiries/agents`) |
| `apps/platform/api/app/Services/ActivityService.php` | `38faa7e9e43e` → `7cd24c9e7527` | Audit Logs titles, category, record label and link for `enquiries` |
| `apps/platform/src/config/navigation.ts` | `4214600fc171` → `b28741c3032e` | "Enquiries" item in Communication |
| `apps/platform/src/routeTree.gen.ts` | `6432dd11628b` → `a444172cfa9b` | Regenerated by the router plugin; only the new route added |

### 8.2 New

| File | SHA-256 (12) | Purpose |
|---|---|---|
| `apps/platform/src/routes/_shell.enquiries.tsx` | `08f0d768006a` | Route, page title, whitelisted URL state |
| `apps/platform/src/api/enquiries.ts` | `1395ee844c9a` | Typed API client |
| `apps/platform/src/hooks/useEnquiries.ts` | `25e4ef8e6d05` | Queries and mutations (no cache retention, no 4xx retries) |
| `apps/platform/src/components/super-admin/enquiries/EnquiriesPage.tsx` | `6cf43f7ca082` | Page: header, KPI strip, intake notice, tabs, states |
| `apps/platform/src/components/super-admin/enquiries/EnquiryInbox.tsx` | `8ce215f21bf6` | Search, filters, sortable table, phone cards, pagination |
| `apps/platform/src/components/super-admin/enquiries/EnquiryDrawer.tsx` | `d96b9b1d76e9` | Details, consent, assignment, history |
| `apps/platform/src/components/super-admin/enquiries/AssignEnquiryDialog.tsx` | `74a2b43cf27e` | Agent choice or link to the existing lead; confirmation |
| `apps/platform/src/components/super-admin/enquiries/EnquiryStatusDialog.tsx` | `585d4f9f8fa5` | Close, spam, reopen confirmations |
| `apps/platform/src/components/super-admin/enquiries/enquiryMeta.ts` | `3601f17ed248` | Labels, status tones, date formatting |
| `scripts/enquiry-fixtures.php` | `6a3080782f05` | Synthetic enquiries for test databases only (seed, export, teardown) |
| `scripts/test-enquiry-admin-phase139.cjs` | `eef159cf9049` | API suite |
| `scripts/test-enquiry-admin-browser.cjs` | `b2d2cd6efdc9` | Browser suite |
| `docs/architecture/phase-1-3-9-api-test-results.json`, `phase-1-3-9-browser-results.json`, `phase-1-3-9-regression-*.json` | | Evidence |

## 9. Warnings

| # | Warning | Why it matters / suggested next step |
|---|---|---|
| W1 | **The sales agent gets no notification on assignment.** The lead appears in their CRM list, with a "Website enquiry assigned to you" entry in its history, but no bell notification or email | The brief excludes email in this stage. An in-app notification could be added later (owner decision) |
| W2 | **Search terms can be written to server access logs** (S1) | Treat hosting access logs as personal data (retention, access) |
| W3 | **Agents on leave can receive enquiries** (flagged "On leave" in the dialog) | Matches the existing CRM rule (`SalesAgentService` refuses only inactive agents). Changing it would change CRM behaviour; owner decision |
| W4 | **No link from the enquiry to the lead page.** The Super Admin portal has no lead-detail page, so the `LD-…` reference is shown as text | Add a link if a Super Admin lead view is built |
| W5 | **Public intake still off; no form connected** | As required. Turnstile with real Cloudflare keys and production hosting (proxy, cron) remain untested (from Stage 1.3.8) |
| W6 | **The query cache is not cleared at sign-out** (S2, pre-existing, whole app) | Enquiry data is mitigated; a global clear on sign-out is recommended in a later stage |
| W7 | **`routeTree.gen.ts` was regenerated** by the router plugin | Generated file; the diff adds only the enquiries route. Lovable will regenerate it the same way |
| W8 | Pre-existing, not this stage: the WeSafety dashboard calls `/api/customers`, which returns 404 (Phase 1.2) | Already recorded; seen again in the browser suite |
| W9 | Pre-existing, not this stage: **timing-dependent crash in `sales-agent._shell.tsx`** for affiliates (S4); it failed one regression run, which passed when re-run alone | A one-line guard (`data?.display?.theme`) would fix it; schedule it with owner approval, since it is outside this stage's scope |

## 10. Backups

`backups/phase-1.3.9-enquiry-admin-2026-12-20/`

- `files/…`: pre-change copies of the six changed files, with `MANIFEST.sha256` (hashes in §8.1).
- `api-test-data-export.json`, `browser-test-data-export.json`: the synthetic test data created by the suites, exported before cleanup (test databases only).
- No database backup was needed: no schema or migration change, and no production database was touched.

To roll back: restore the six files from `files/` and delete the new files in §8.2.

## 11. Owner decisions for the next stage

1. Should assignment notify the agent in-app (W1)?
2. Should agents on leave stay eligible (W3)?
3. When should the public intake be switched on, and which website forms should connect to it (Stage 1.3.8 W-list: real Turnstile keys, hosting proxy and cron)?
4. Should a global query-cache clear on sign-out be scheduled (W6)?
5. May the one-line fix for the Sales Agent layout crash be applied (W9)?

## 12. Final status

**PASS WITH WARNINGS.** All required features are implemented on the existing API and permission system, with no schema change. The new suites pass (API 105/105, browser 60/60), as do the unit tests (81/81), lint, TypeScript and every regression suite on its final run (1,259 checks, §7.4). The warnings in §9 are design limits, pre-existing issues and owner decisions, not failures of this stage. Nothing was deployed, no email was sent, and the public intake remains off.
