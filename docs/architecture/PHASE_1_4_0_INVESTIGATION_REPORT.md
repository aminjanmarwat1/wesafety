# Stage 1.4.0 — Outstanding Changes Investigation & Environment Preparation

**Date:** 22–23 December 2026 · **Readers:** platform owner and engineering lead (stage approvers)
**Final status:** see §9 · **Companion documents:** `PRODUCTION_HOSTING_ARCHITECTURE.md`, `RELEASE_AND_MIGRATION_POLICY.md`

## 0. Summary

* **Who made the outside changes of 21 December 2026 is now established from the local session logs**, and each was
  made at the owner's own request in a separate AI tool session, outside the staged process (no backup, review or record):
  * **Migrations 029 and 031** — a **Codex** session started with "run this project". It ran `migrate.php` against the
    shared local database `tst_partner_platform`, edited the already-applied migration 029 (twice), created 031, executed
    031 directly against the shared database, and then let `migrate.php` record it (06:12–06:27 UTC).
  * **KPI write features and the menu link** — a **Claude Code** session, after the request "admin can add affiliates or
    team and also can delete edit or suspend" (06:28–07:00 UTC). It briefly edited the sibling project's KPI module too and
    restored it.
* **The "lost" version of 029 that ran on the shared database is recovered** and proven by replaying the recorded patches:
  it differs from the current file only by `'SELECT 1'` instead of `'DO 0'` in five conditional statements (same schema
  effect; the `SELECT 1` form breaks fresh installs).
* **No shared database other than `tst_partner_platform` was affected**, and no production database exists.
  `tst_partner_platform_test` is untouched. On a clean (production) install, 029's compatibility block is a no-op and 031
  only adds three columns this project does not use and shortens three descriptions (tested).
* **KPI:** the six failing KPI checks all detect the outside change; none indicates a data or API regression. The server
  still enforces Super-Admin-only access and CSRF on every new write. The change conflicts with the approved read-only
  Stage 1.3.6 scope and has **no approval record**: owner decision required. Tests were not changed.
* **WeSafety:** the 45 failing tests fail **identically on the untouched v333 export** (hash-verified), so none is caused
  by this project's integration. No confirmed application defect was found; 6 are stale tests (3 with the root cause shown)
  and 39 remain unresolved (most look stale). Nothing was "fixed". The investigation surfaced real **WeSafety production
  risks**: data lives only in the browser; the separate WeSafety backend trusts spoofable identity headers; and
  user-uploaded PDFs and spreadsheets go through library versions with public advisories, loaded from a CDN without
  integrity hashes, inside a Super Admin session.
* **Hosting:** the platform frontend is a TanStack Start / nitro **server-rendered** app (Cloudflare preset). It cannot be
  served as plain files from PHP-only shared hosting as built. Topology options and decisions are in the hosting document.
* **Database:** MySQL 8 would reject migration `007` (`PERSISTENT` generated column); MariaDB 10.6+ has no blocker found by
  static review. No MySQL 8 or MariaDB 10.6+ engine is available locally, so compatibility is **unverified**.
* **No application code, test, migration or database outside throwaway `tst_*_p1400` databases was changed.**

---

## 1. Preflight and backup

| Check | Result |
|---|---|
| Version control | None: no `.git` anywhere (depth 4). Git 2.56 is installed |
| Protected files (unchanged since 1.3.14) | 029 `a96615898f58a01a`, 031 `cfb8443ae6fef74f`, KPI module `b3ffa23c41f7f533`, menu `4aacd723f761253d` |
| Files changed since the 1.3.14 report | none (mtime scan) |
| 1.3.14 backup | `MANIFEST.sha256` verified 5/5 |
| KPI module vs approved 1.3.6 baseline | differs (§3) |
| Database safety | established: production none/no access; shared databases read-only; tests only on `tst_*_p1400` |

**Backup (before any Stage 1.4.0 file was written):** `backups/phase-1.4.0-investigation-2026-12-23/`
* `files/` — 18 investigated files, byte-identical to the live files (18/18);
* `v333-reference/` — the five WeSafety files as exported in v333 (5/5 match `SOURCE_INVENTORY.json`), the approved 1.3.6
  KPI module and the approved 1.3.3 migration 029;
* `MANIFEST.sha256` — 25 files, verified; `evidence/` (own manifest, 6 files, verified) — authorship timeline, Codex patch
  texts, reconstructed 029 and 031; `README.md`.

---

## 2. Migrations 029 and 031

### 2.1 Versions

| Version | Lines | SHA-256 (16) | Created | Evidence |
|---|---|---|---|---|
| 029 approved (Stage 1.3.3) | 66 | `dd7beecab317466f` | 19 Dec 2026 (staged session) | 1.3.3 report; `v333-reference/` copy |
| 029 edit 1 — **as applied to `tst_partner_platform`** | 112 | `5ba24ebecfb08173` (LF) | 21 Dec 06:14:41 UTC (Codex) | reconstructed: `evidence/029_application_access.reconstructed-as-applied-2026-12-21T0614Z.sql` |
| 029 edit 2 — current | 112 | `a96615898f58a01a` | 21 Dec 06:26:43 UTC (Codex) | live file; replay of edit 1 + edit 2 on the approved file reproduces it exactly |
| 031 as created | 65 | — | 21 Dec 06:26:03 UTC (Codex) | `evidence/031_…reconstructed-as-created-2026-12-21T0626Z.sql` |
| 031 current | 65 | `cfb8443ae6fef74f` | 21 Dec 06:26:43 UTC (Codex) | live file; replay reproduces it exactly |

What edit 1 changed in 029: a 46-line block after the `applications` table definition for "an earlier WeSafety
application catalogue with app_key/scope columns". When that legacy shape is present it adds `slug`, `portal`, `base_path`,
widens `status` to `ENUM('active','inactive','not_ready')`, gives legacy rows `slug = CONCAT('legacy_', id)` and adds
`uq_applications_slug` (conditional `PREPARE`/`EXECUTE`). Edit 2 replaced the no-op `'SELECT 1'` with `'DO 0'` in the five
conditional statements of 029 and of 031: `SELECT 1` leaves an unread result set, which made fresh installs fail with
PDO error 2014 (the staged 1.3.11 session hit exactly that at 06:16 UTC on a throwaway database).

### 2.2 Timeline (UTC; PKT = UTC+5)

| Time | Actor | Action |
|---|---|---|
| 20 Dec 19:51 | Owner → Codex | "run this project" (working folder: this workspace) |
| 21 Dec 06:12:52 | Codex | `migrate.php` with this workspace's `.env` → `tst_partner_platform`; `028_user_roles` applied (11:12:53 PKT); 029 could not complete against the sibling's registry shape |
| 06:14:41 | Codex | edit 1 of the **already-applied** 029 |
| 06:14:44 | Codex | `migrate.php` → 029 and 030 applied (11:14:45 PKT) |
| 06:16–06:19 | staged 1.3.11 session | fresh throwaway install fails (PDO 2014); change detected; 029 read |
| 06:22–06:23 | Owner → Codex | "i cant access dashboard" / redirected away from the admin dashboard |
| 06:26:03 | Codex | creates 031 |
| 06:26:21 | Codex | runs 031 statement by statement **directly** against `tst_partner_platform` (outside `migrate.php`) |
| 06:26:43–46 | Codex | edit 2 of 029 and 031; `migrate.php` records 031 (11:26:47 PKT) |
| 06:27:00 | Codex | checks the Super Admin's application access; session ends 06:27:14 |

No other Claude Code or Codex session made tool calls between 05:30 and 06:29 UTC.

### 2.3 Database impact

| Database | Affected | State |
|---|---|---|
| `tst_partner_platform` (shared with TST-UNIFIED-PLATFORM) | **Yes** | 39 `schema_migrations` rows (sibling chain + this project's 028–031). `applications` is now a merged table (sibling columns `uuid`, `app_key`, `scope` + this project's `slug`, `portal`, `base_path`; `status` widened) with 17 rows: the sibling's 10 (as `legacy_1`…`legacy_10`, all active) and this project's 7 portals. `role_applications`, `user_applications` exist |
| `tst_partner_platform_test` | No | sibling chain only (35 rows, last 15 Nov); sibling-shaped `applications`, 10 rows |
| Throwaway `tst_*_p13xx` / `p1400` | Yes, by design | rebuilt per stage |
| Production | No | none exists; no access |

Effect on the sibling (read-only analysis of its code): it only reads `applications.status` (`!== 'active'` → denied); no
write of its own `'disabled'` value was found, so the widened enum is low runtime risk. Its registry now lists seven extra
rows. Its own migration-032 rollback would drop the merged table, and **this project's approved 029 rollback would drop the
sibling's rows** — neither may be run on this database (issue M-03). A sibling backup from before its registry exists
(`TST-UNIFIED-PLATFORM/storage/backups/tst_partner_platform-pre-registry-20261114-150009.sql`); any restore needs the sibling
owner.

### 2.4 Migration 031: purpose and missing rollback

Purpose: make this project's portal catalogue work on a database that already holds the sibling's registry (legacy
columns required by the sibling's rows). On a clean install (tested on `tst_rb_p1400`): adds `app_key`, `uuid`, `scope`,
unique keys on `app_key` and `uuid`; fills `uuid`/`app_key`; upserts the seven portals with values identical to 029's
except three shorter descriptions; the role defaults are identical to 029's. This project's PHP reads none of the added
columns (`ApplicationAccess` reads `id, slug, name, portal, base_path, status`). It uses `VALUES()` in
`ON DUPLICATE KEY UPDATE` (deprecated in MySQL 8.0.20+).

Rollback: none, plausibly because in the shared database the columns belong to the sibling. A **proposed** conditional
reversal was written and tested — `docs/architecture/proposals/031_integrated_portal_catalogue.reversal.PROPOSED.sql`
(not approved, not in `rollbacks/`, never run outside throwaway databases):

| Test (throwaway databases) | Result |
|---|---|
| Fresh install of all 32 migrations | 7 portals, no `legacy_` rows (029's compatibility block is a no-op) |
| Reversal | removes exactly 031's 3 columns and 2 keys, restores the 3 descriptions, removes the 031 row; role defaults unchanged |
| Reversal run twice | identical (idempotent) |
| `migrate.php` again | 031 re-applies; schema and data identical to the fresh install |
| Simulated shared database (`organization_entitlements` present) | refuses; nothing changed |

The production rule stays "restore the pre-migration backup" (deploy guide §4).

---

## 3. KPI module

### 3.1 Authorship and change

* Changed by Claude Code session `c2b82305` on 21 Dec 2026 at 06:32:29 UTC (file mtime 06:32:30) after the owner asked
  "here i want that admin can add affiliates or team and also can delete edit or suspend". That session's own copy of the
  file taken just before the change has hash `4a755f23ab614927` — **identical to the approved Stage 1.3.6 version**, so this
  is the only change since approval.
* The same session first edited the **sibling project's** KPI module (06:30:27–28), then restored it (06:32:01–09): both
  original strings are present again and both additions absent; only its mtime changed.
* At 06:59:47 it added one item to the Super Admin account menu in `wesafety-platform-integrated.js`: "Website settings"
  → `/settings`.

### 3.2 What changed (approved 751 lines → 961 lines; 221 lines added, 11 replaced)

* New helpers `put` / `del` beside `post`; all go through the existing `request()`, which sends `X-CSRF-Token` from the
  `tst_csrf` cookie on every non-GET request.
* Employees page: "+ Add team member"; per row Edit, Suspend/Activate, Reset password, Delete; the tile "Inactive" and the
  status `inactive` are shown as "Suspended".
* New ninth sidebar item "Affiliate Management" with add / edit / approve / reject / suspend / activate / deactivate.
* Writes: 1 before (monthly target) → 13 now.

| Call | Route guard (server) |
|---|---|
| `POST /api/team`, `PUT /api/team/{id}`, `DELETE /api/team/{id}`, `POST /api/team/{id}/activate|deactivate|reset-password` | `auth:super_admin` + `can:team.*` + `csrf` |
| `POST /api/affiliates`, `PUT /api/affiliates/{id}`, `POST /api/affiliates/{id}/approve|reject|suspend|activate|deactivate` | `auth` + `can:affiliates.*` + `csrf` |

* Who can reach it: the development gateway serves `tst-kpi-module.js` only to a verified Super Admin. Every endpoint
  already existed and is guarded; no server code changed. Passwords are typed by the admin into `new-password` fields, sent
  once, never displayed.
* The React portal already offers the same management (`_shell.admin.team.tsx`, the admin affiliate pages): this is a
  second user interface for existing capability.

### 3.3 The six failing checks (Stage 1.3.6 suites, unchanged)

| Suite | Check | Cause |
|---|---|---|
| kpi136 | "the module's only write is the monthly target" | 12 new write calls |
| kpi136 | "no write call anywhere near the Employees/roles endpoints" | same |
| kpibrowser136 | sidebar lists the eight required modules in order | ninth item "Affiliate Management" |
| kpibrowser136 | Team members / Active / Inactive / Pending = API | tile renamed "Suspended" (value still `byStatus.inactive`) |
| kpibrowser136 | directory rows = API (status column) | status cell shows `suspended` for `inactive` |
| kpibrowser136 | no create/edit/deactivate/delete/reset controls | the new controls |

All six correctly detect a departure from the approved scope; none shows wrong data. The tests were **not** changed.

### 3.4 Authorisation

The Stage 1.3.6 brief approved a read-only KPI migration ("the module's only write is the monthly target"). The new write
features were requested by the owner in a separate session, with no stage brief, backup, report or approval record. This
stage does not remove them and does not weaken the tests. **Owner decision (K-01):** (a) approve them as new scope — then a
dedicated stage updates the 1.3.6 tests to the approved behaviour and adds write-path tests (non-Super Admin → 403, missing
CSRF → 419/403, audit log entries); or (b) restore the approved module from
`backups/phase-1.4.0-investigation-2026-12-23/v333-reference/tst-kpi-module.approved-1.3.6.js`.

---

## 4. WeSafety test failures

### 4.1 Method

1. Verified every WeSafety file against the v333 export inventory: 495/500 identical; changed on 12 Nov 2026 (integration):
   `public/index.html`, `public/customers/index.html`, `public/iso/index.html`, `tests/application-routes.cjs`,
   `tests/working-project-check.cjs`.
2. Extracted those five files from the owner's export archive `TST-Complete.zip` (1 Nov 2026) and verified them against
   the inventory hashes (5/5).
3. Ran the whole suite twice in scratch copies — **current state** and **pristine v333** (500/500 files identical to the
   inventory) — with the 1.3.14 rules (one process per test, 120 s limit, `build-tst-example.cjs` skipped).
4. For every failure, extracted the failing assertion and searched all 186 WeSafety code and data files for the expected
   output; confirmed root causes with diagnostics in the scratch copies only.

### 4.2 Results

| Run | Pass | Fail | Skipped |
|---|---|---|---|
| Stage 1.3.14 (project folder) | 64 | 45 | 1 |
| Stage 1.4.0, current-state copy | 62 | 47 | 1 |
| Stage 1.4.0, pristine v333 copy | 62 | 47 | 1 |

* The failure sets of the current copy and the v333 copy are **identical**. The integration did not cause any failure.
* The two extra failures (`culture-fieldwork-workflow.cjs`, `culture-report-centre.cjs`) are time-outs in both copies on
  this machine today; run alone with a longer diagnostic limit they **pass** (115 s and 193 s). They passed in 1.3.14.
  Environment, not function.
* The export's own QA note (`apps/wesafety/EXPORT_QA.md`, 1 Nov) already listed two of the 45 as failing.
* `build-tst-example.cjs` (skipped because it rewrites a data file) also fails when run in a scratch copy
  (`assert(result.ready)`) and writes nothing, so skipping it changed no result.

The integration diff itself (10 hunks in `index.html`) only re-points the Customers links to `#/clients`, moves the ISO
links into an embedded iframe host, adds the `window.__WS` extension API and loads `/wesafety-platform-integrated.js`.

### 4.3 Classification of the 45

| Category | Count | Tests and evidence |
|---|---|---|
| Confirmed application defect | **0** | — |
| Stale or obsolete test — root cause shown | 3 | `tst-example-seed.mjs`: expects 403 for an outsider, gets 500 because the test's mock database lacks `.all()`; the code's own refusal is 403 (diagnostic). Listed failing at export. · `culture-hse-calendar.cjs`: the test's stub context lacks `hsWorkRows`, which `culture-hse-calendar.js` now calls. · `culture-method-upgrade.cjs`: expects the text "confirmed against current sources", which exists nowhere; the code now reports "Report cannot be issued: …" (the gate still blocks). Listed failing at export |
| Stale or obsolete test — expected output exists in no code file | 3 | `culture-compact-plan.cjs` ("KPI / ANNUAL TARGET"); `culture-hse-plan.cjs` ("Objectives & KPIs" — only a different-case variant exists); `culture-raci-ui.cjs` (expects the escaped "Team &amp; RACI"; code has the label unescaped) |
| Environment / configuration | 0 of the 45 | (2 additional time-outs, see §4.2) |
| Unresolved — test versus demo sample data | 9 | counts differ from the bundled demo data: `culture-improvement-charts` (71 ≠ 74), `culture-improvement-tidy` (5 ≠ 6), `culture-workspace` (0 ≠ 1), `culture-retire-phuquoc` (7 ≠ 6), `tst-complete-simulation` (1 ≠ 2), `culture-step3-example-view` ("18 programmes, 74 tasks"), `culture-visual-work` (status distribution), `culture-leadership-activity-list` ("50 of 50 activities"), `culture-leadership-sample-integrity` (sample record shape) |
| Unresolved — expected markup exists in the code but is not rendered in the test's state | 29 | `application-routes`, `culture-consulting-report`, `-governance-dimensions`, `-hoshin-colors`, `-hoshin-ux`, `-hoshin-xmatrix`, `-improvement-compact`, `-improvement-workflow`, `-leadership-calendar`, `-leadership-guided`, `-leadership-inline`, `-leadership-reference`, `-leadership-role`, `-leadership-routine-view`, `-leadership-ui`, `-leadership-weekboard`, `-performance`, `-pillar-workflow`, `-plan-intake`, `-plan-layout`, `-six-pillars-navigation`, `-kpi-catalog`, `-leadership-schedule`, `-lean-delivery`, `-objective-dashboard`, `-performance-scope`, `-plan-cycles`, `-single-board`, `-work-calendar` |
| Unresolved — client-side permission blocks the tested action | 1 | `working-project-check.cjs`: the app throws "Only the assigned project team can edit Scope & Planning." |

Why most look stale: the WeSafety code is layered — each improvement appends overrides (`govRender` is defined or
reassigned 13 times, `cxPhase` 32 times) — and the tests were written against different layers. The export note says the
latest improvements were stopped before code changes. Without the upstream Git history (commit `63c888ca…`), the direction
(tests older or newer than the code) cannot be proven, so these stay **unresolved**. Nothing was modified: none is a
confirmed defect within this project's approved scope.

### 4.4 Security, authentication and data-integrity risks found

| ID | Risk | Evidence |
|---|---|---|
| W-03 | WeSafety data exists **only in the browser** in the integrated platform: `/api/culture/*` returns 404 from the PHP API, so the shared workspace never connects; no server copy, no backup, no sharing; client-side permission checks are not a security boundary | live request through the 1.4.0 gateway; `wsCultureCloudApi` in `index.html` |
| W-04 | The separate WeSafety backend (vinext Worker, D1/R2) identifies users from `oai-authenticated-*` request headers injected by its original host. Deployed elsewhere without a trusted layer, any client can claim any identity | `apps/wesafety/app/chatgpt-auth.ts`, `lib/culture-access.mjs` |
| W-05 | `index.html` loads 7 libraries from cdnjs **without Subresource Integrity**, including pdf.js 3.11.174 and SheetJS xlsx 0.18.5, which have public advisories (CVE-2024-4367 script execution from a crafted PDF; xlsx prototype pollution / ReDoS). The app passes **user-uploaded** PDFs (`getDocument`, no `isEvalSupported: false`) and spreadsheets (`XLSX.read`) to them, in a page holding a Super Admin session | `index.html` script tags and calls (version-based finding; not exploited) |
| W-06 | `window.__WS` (added by the integration) exposes WeSafety state and functions globally | `index.html` integration hunk |

---

## 5. Production hosting architecture (summary)

Full proposal: `PRODUCTION_HOSTING_ARCHITECTURE.md`. Key points: no domain is decided (placeholders only); the frontend
needs a JavaScript runtime (options: Cloudflare Worker in front of one origin — recommended if Cloudflare proxies the
domain; static rebuild; split hosts; Node hosting); the API document root is `api/public`; the WeSafety gate must be
rebuilt in PHP before go-live; HSTS must not be extended over `tst.edu.vn` without the Moodle administrator; `TRUSTED_PROXY`
must list only measured proxies; MariaDB 10.6+ is the lower-risk engine. Everything about the real host is **unverified**.

## 6. Release and database management (summary)

Full policy: `RELEASE_AND_MIGRATION_POLICY.md`. Key points: a local-only Git setup (no remote, no push) with a root
`.gitignore` that keeps secrets, uploads, backups and the third-party customer plan out, and two first commits that make the
21 December changes a reviewable diff without touching the working tree; stage and release tags; a migration checksum
manifest; one rollback rule; restore-tested backups; and the MariaDB 10.4 → 10.6+/MySQL 8 findings.

Environment observations: `apps/platform/node_modules` is a junction (since 1 Nov) to another folder,
`C:\xampp\htdocs\TST-PLATFORM-FULL\apps\platform\node_modules`; the local `.env` targets the shared
`tst_partner_platform`; local MariaDB 10.4.32 is past its community support; `apps/platform/.gitignore` would leave the
rollback scripts out of Git.

---

## 7. Test verification

All suites ran on throwaway databases (`tst_*_p1400`) and the stage's own servers (development stack: gateway 3171 →
PHP 8171 / no-staff API 8173 / Vite 5171, temporary Apache 8181; own-server suites on their usual ports), never on the
shared databases. No test file was changed. Earlier stages' result files and backup exports that the suites overwrite
were snapshotted and restored afterwards: **384 evidence files and 7 backup exports byte-identical**. This stage's
outputs: `docs/architecture/phase-1-4-0-regression-*.json`; re-run exports in
`backups/phase-1.4.0-investigation-2026-12-23/regression-exports/`.

Baseline = Stage 1.3.14 result. "Pre-existing" = same failing checks as the baseline; "environment" = page-load
time-out on this machine with no product fault.

| Suite | Baseline (1.3.14) | Stage 1.4.0 (actual) | Classification |
|---|---|---|---|
| KPI API (1.3.6) | 47 / 2 | 47 / 2, same two checks | **Pre-existing** — detect the outside KPI change (K-01) |
| KPI browser (1.3.6) | 70 / 4 | Run 1: 0 / 1 (30 s time-out loading `/login`). Run 2 unchanged: **70 / 4**, same four checks | **Pre-existing** (K-01); run 1 environment |
| Sales Agent isolation (1.3.14) | 30 / 0 | 30 / 0 | Pass |
| Portal integration API (1.3.5) | 65 / 0 | 65 / 0 | Pass |
| Portal integration browser (1.3.5) | 19 / 0 | Run 1: 0 / 1 (time-out loading `/login`). Run 2: **19 / 0** | Pass; run 1 environment |
| Auth and permissions (1.3.4) | 102 / 0 | 102 / 0 | Pass |
| Permissions browser (1.3.4) | 27 / 0 | 27 / 0; run 2: 27 / 0 | Pass |
| Auth and application access (1.3.3) | 74 / 0 | 74 / 0 | Pass |
| Application access browser (1.3.3) | 14 / 0 (on re-run) | **13 / 1 in all three unchanged runs**: "signing in again shows the access-denied message and stays on the sign-in page" (URL `/login?`). A scratchpad diagnostic copy whose only change is the wait before that sign-in (1.5 s → 4 s): **14 / 0** | **Pre-existing test timing** (same check and symptom as Stage 1.3.12: the fixed 1.5 s wait ends before the sign-in page has hydrated, so the click submits the form natively). Not a product fault; issue T-01 |
| Application access migration (1.3.3) | 13 / 0 | 13 / 0 | Pass |
| Multi-role auth (1.3.2) | 76 / 0 | 76 / 0 | Pass |
| Team roles browser (1.3.2) | 9 / 0 | 9 / 0; run 2: 9 / 0 | Pass |
| Portal routing auth (1.3.1, incl. no-staff API) | 114 / 0 | 114 / 0 | Pass |
| Admin portal browser (1.3.1) | 35 / 0 | Run 1: **35 / 0**. Run 2: 34 / 1 — "agent: opening /admin/students sends it back to its own portal" (URL still `/admin/students` 800 ms after the page settled). Run 3: **35 / 0**. Diagnostic copy that waits for the redirect: 35 / 0, redirect already complete | **Intermittent test timing** (client-side redirect slower than the fixed 800 ms once). The server refusal is proven in this stage by auth131: "agent: Admin-portal module APIs refused (403)". Issue T-02 |
| Security (integration) | 124 / 0 | 124 / 0 | Pass |
| Security phase 1 (with the temporary Apache) | 255 / 0, 4 warnings | 255 / 0, the same 4 warnings | Pass; warnings pre-existing (local HTTP cookie) |
| Unit tests (`node --test`, apps/platform) | 85 / 85 | 85 / 85 | Pass |
| TypeScript (`tsc --noEmit`) | OK | OK | Pass |
| Enquiry admin API (1.3.9) | 105 / 0 | 105 / 0 | Pass |
| Enquiry admin browser (1.3.9) | 62 / 0 | Run 1: 61 / 1 — "no missing files (404) other than expected" (`/api/customers`, `/api/culture/workspace`). Run 2: **62 / 0** | Pass; run 1 the known timing-dependent WeSafety 404 (seen in 1.3.10) |
| Enquiry foundation (1.3.8) | 128 / 0 | 128 / 0 | Pass |
| Website forms (1.3.10) | 166 / 0 | 166 / 0 | Pass |
| Enquiry notifications (1.3.11) | 111 / 0 + 1 observation | 111 / 0, the same observation | Pass |
| Course mapping API (1.3.12) | 95 / 0 | 95 / 0 | Pass |
| Course mapping browser (1.3.12) | 24 / 0 | 24 / 0 | Pass |
| Website self-checks (`apps/website/verify*`, 14) | 10 pass / 4 fail | 10 / 4; all 14 outputs byte-identical to 1.3.14 | **Pre-existing** (stale scripts) |
| WeSafety app tests (110 files) | 64 / 45 / 1 skipped | 62 / 47 / 1 skipped in the current-state copy **and** in the pristine v333 copy; identical failure sets | 45 **pre-existing and upstream** (§4); 2 time-outs that pass alone with a longer limit (environment, W-02) |
| Migration 031 reversal proposal (new, throwaway databases) | — | fresh install, reversal, idempotent re-run, re-migrate, shared-database refusal: all as expected (§2.4) | Pass (proposal only) |
| Migration 029/031 reconstruction (new) | — | replaying the recorded Codex patches on the approved 029 reproduces the current 029 and 031 byte for byte | Proven |

**New failures caused by this stage: none.** Every failing check is either the known KPI change, the known stale
website and WeSafety tests, or a timing failure in a browser test that passed in full on re-run or with a longer
wait. Not run: the legacy audit suites in `apps/platform/audit/suites` (runner refuses while the owner's MariaDB uses
port 3306; `fake-lms/router.php` missing — unchanged since 1.3.14).

---

## 8. Issue register

Severity: **High** = blocks production use or risks data/security; **Medium** = must be resolved before go-live but has a
workaround; **Low** = improvement or record-keeping.

| ID | Issue | Severity | Evidence | Owner | Recommendation | Approval required |
|---|---|---|---|---|---|---|
| P-01 | Changes made in ad-hoc AI sessions bypass the staged process (no backup, review, record); a migration that had run was edited | High | §2, §3; `evidence/authorship-timeline.txt` | Owner | Route every change through a stage or at least Git + backup; adopt the release policy; tell AI tools the rules (proposed root `AGENTS.md` note) | Yes |
| M-01 | Migration 029 edited twice after it had run; the version applied to the shared database differs from the file | High | §2.1 | Owner + Engineering lead | Accept the current 029 as the version of record (no-op on clean installs; tested) and record the checksum history; or reject and restore the approved file — then the shared DB needs separate repair | Yes |
| M-02 | Migration 031 created and applied outside the process, once directly outside `migrate.php`; adds unused columns, shortens descriptions, deprecated `VALUES()` | Medium | §2.4 | Owner + Engineering lead | Keep as is (low impact) or replace by a reviewed forward migration; do not delete it | Yes |
| M-03 | Shared `tst_partner_platform` now holds a merged registry; this project's 029 rollback or the sibling's 032 rollback would destroy the other project's rows | High | §2.3 | Owner + sibling project owner | Never run either rollback there; agree a repair with the sibling owner (restore from the sibling's pre-registry backup, or keep the merge); give this project its own dev database (R3) | Yes |
| M-04 | 031 has no rollback | Medium | §2.4 | Engineering lead | Production rollback = restore backup; optionally adopt the tested proposal as a dev/staging tool | Yes |
| M-05 | Rollback rule conflict: deploy guide vs rollback scripts (`schema_migrations` row deletion) | Medium | policy §4.4 | Owner + Engineering lead | One rule: restore backup in production; scripts only for dev/staging | Yes (R4) |
| M-06 | `007` uses `PERSISTENT` generated column — MySQL 8 rejects it | High (if MySQL 8) | hosting §7 | Owner + Hosting operator | Choose MariaDB 10.6+; or approve a one-time documented exception (`STORED`) before the first production install | Yes (H4) |
| M-07 | `migrate.php` creates/grants users and flushes privileges; likely fails with a shared-hosting database user | Medium | hosting §7 | Engineering lead | Reviewed option to skip user management; least-privilege app user from the panel | Yes (H5) |
| M-08 | MySQL 8 / MariaDB 10.6+ compatibility, trigger creation with binary logging, JSON behaviour unverified (no engine locally) | Medium | hosting §7 | Engineering lead + Hosting operator | Full migration + API suites on the exact engine on staging (gate G3) | No (existing gate) |
| K-01 | KPI module write features (team and affiliate management, ninth sidebar item, "Suspended" label) added outside the approved read-only 1.3.6 scope; 6 tests fail by design | High (governance); Low (security: server guards intact) | §3 | Owner | Approve as new scope (then update tests in a dedicated stage, add write-path tests) or restore the approved module | Yes |
| K-02 | The new KPI management duplicates the React portal's team and affiliate management | Low | §3.2 | Owner | Prefer links to the portal pages over a second UI | With K-01 |
| K-03 | The same session edited and reverted the sibling's KPI module (content restored; mtime changed) | Low | §3.1 | Engineering lead | Inform the sibling owner | No |
| K-04 | "Website settings" menu link added outside the process | Low | §3.1 | Owner | Decide with K-01 | With K-01 |
| W-01 | 45 WeSafety test failures, all upstream (identical in v333): 0 defects, 6 stale, 39 unresolved | Medium | §4 | Owner + WeSafety vendor | Ask the vendor for the upstream history/tests of v333; then retire or repair tests in a dedicated stage; do not edit tests here | Yes (for any test change) |
| W-02 | Two WeSafety tests time out at 120 s on this machine today (pass with more time); the example-data generator test also fails | Low | §4.2 | Engineering lead | Record as environment; review the 120 s limit only with approval | No |
| W-03 | WeSafety data only in the browser in the integrated platform | High (before customer data) | §4.4 | Owner | Decision H3 before any customer data is entered | Yes |
| W-04 | WeSafety backend trusts injected identity headers | High (if deployed) | §4.4 | Engineering lead | Never deploy the vinext backend as is | Yes (H3) |
| W-05 | CDN libraries without SRI; pdf.js / xlsx versions with public advisories process user uploads in a Super Admin session | High | §4.4 | Engineering lead | Self-host current versions with SRI; `isEvalSupported: false`; browser-test uploads | Yes (H7) |
| W-06 | `window.__WS` exposes WeSafety state globally | Low | §4.4 | Engineering lead | Keep the surface minimal; review when the gate is built | No |
| W-07 | Third party's plan document in the deployable WeSafety folder | Medium | hosting §3 | Owner | Keep behind the gate or exclude from the package (H6) | Yes |
| H-01 | Frontend needs a JavaScript runtime (SSR, Cloudflare preset); not plain static files | High | hosting §1–§2 | Owner + Engineering lead | Decision H1 | Yes |
| H-02 | No production WeSafety gate (the Node gateway is development-only) | High | hosting §6.1 | Engineering lead | Build the PHP gate in a dedicated stage (H2) | Yes |
| H-03 | No version control | High | policy §1 | Owner | Approve the local-only Git setup (R6) and the Lovable decision (R1) | Yes |
| H-04 | `apps/platform/.gitignore` would exclude the rollback scripts; `node_modules` is a junction to another folder | Medium | policy §2.2 | Engineering lead | Fix the ignore rule when Git is set up; build releases from a clean install | With R6 |
| H-05 | Local `.env` targets the shared `tst_partner_platform` | Medium | §2.3 | Engineering lead | Own development database (R3) | Yes |
| H-06 | Domains (D4), Cloudflare proxying, Hostinger plan features unverified | High | hosting §10–§11 | Owner + Hosting operator | Decide D4; run the host verification list on staging | Yes |
| T-01 | 1.3.3 browser test waits a fixed 1.5 s for the sign-in page to hydrate; failed in all three unchanged runs today (passes with 4 s) | Low | §7 | Engineering lead | Replace the fixed wait with a wait for the hydrated form (not a weaker assertion) in a dedicated test-maintenance change | Yes (earlier stage's test) |
| T-02 | 1.3.1 browser test allows a fixed 800 ms for the client-side redirect of an affiliate/agent opening `/admin/students`; failed once in three runs | Low | §7 | Engineering lead | Wait for the redirect URL with a time limit instead of a fixed pause; same change as T-01 | Yes (earlier stage's test) |

Earlier issues I-01…I-24 (Stage 1.3.14) remain open unless stated; Stage 1.3.14 gate G9 (the S1 Sales Agent LMS fix)
still awaits approval.

---

## 9. Final status

**Stage 1.4.0: PASS WITH WARNINGS.**

The investigation is complete and evidence-based. All three deliverables were written. A verified backup was made before
anything else (`backups/phase-1.4.0-investigation-2026-12-23/`). The tests show no new failure. No restricted
action was taken. Warnings:

1. Nothing outside the scope was fixed or reverted. The outside changes to 029, 031, the KPI module and the menu need
   owner decisions (P-01, M-01, M-02, M-03, K-01).
2. No WeSafety defect was confirmed, and none was fixed. 39 of the 45 failures remain unresolved until the upstream
   history is available (W-01).
3. The production engine, the host and the domains are still **unverified** (M-08, H-06). The hosting document is a
   proposal.
4. Two earlier browser tests have fixed waits that fail on this machine. Both pass when given more time (T-01, T-02).

This status covers this investigation stage only. **The platform remains NOT READY FOR PRODUCTION** (Stage 1.3.14).
The new High issues add to that list: H-01 to H-03, W-03 to W-05, M-03 and M-06.

### Approvals requested

| # | Decision | Options |
|---|---|---|
| A1 | KPI module write features (K-01, K-02, K-04) | approve as new scope (then a stage to update tests and add write-path tests) / restore the approved 1.3.6 module |
| A2 | Migration 029 version of record (M-01) | accept current 029 + record checksum history / restore approved file (shared DB then needs separate repair) |
| A3 | Migration 031 (M-02, M-04) | keep as is / replace with a reviewed forward migration; adopt the reversal proposal for dev/staging or not |
| A4 | Shared `tst_partner_platform` (M-03, H-05) | agree repair with the sibling owner; give this project its own development database |
| A5 | Rollback rule (M-05 / R4) | restore-from-backup in production, scripts dev/staging only |
| A6 | Production engine (M-06 / H4) | MariaDB 10.6+ / MySQL 8 with a documented `007` exception |
| A7 | Hosting topology (H-01 / H1), WeSafety gate (H-02 / H2), WeSafety data (W-03 / H3), library hardening (W-05 / H7), customer-plans (W-07 / H6), migrate user management (M-07 / H5), domains (H-06 / D4) | see `PRODUCTION_HOSTING_ARCHITECTURE.md` §10 |
| A8 | Version control (H-03, H-04 / R1, R6) and remaining release decisions R2, R3, R5 | see `RELEASE_AND_MIGRATION_POLICY.md` §7 |
| A9 | WeSafety test triage with the vendor (W-01) | request upstream history / dedicated triage stage |
| A10 | Browser test timing fixes (T-01, T-02) | dedicated test-maintenance change / leave as is |
| — | Still open from 1.3.14 | gate G9 (Sales Agent LMS fix S1) |

---

## 10. Restrictions

| Restriction | Complied | How |
|---|---|---|
| No production deployment / database changes / credential rotation | Yes | no production access; only throwaway `tst_*_p1400` databases written |
| No public intake, live email, Moodle activation | Yes | settings untouched; no SMTP; no Moodle calls |
| Do not revert unknown changes | Yes | 029, 031, KPI module, menu, sibling files unchanged (hashes re-checked at the end) |
| Do not delete or overwrite existing backups | Yes | new folder only; earlier exports restored byte-identically after the suites |
| Do not weaken tests | Yes | no test changed; diagnostics ran on copies in the scratchpad |
| Do not rewrite, reverse, delete or reapply migrations without approval | Yes | the 031 reversal is a proposal, tested only on throwaway databases |
| Shared databases read-only | Yes | `tst_partner_platform`, `tst_partner_platform_test`: SELECT only |

## 11. Files created in Stage 1.4.0

* `docs/architecture/PHASE_1_4_0_INVESTIGATION_REPORT.md`, `PRODUCTION_HOSTING_ARCHITECTURE.md`,
  `RELEASE_AND_MIGRATION_POLICY.md`
* `docs/architecture/proposals/031_integrated_portal_catalogue.reversal.PROPOSED.sql` (proposal only)
* `docs/architecture/phase-1-4-0-regression-*.json` (test evidence)
* `backups/phase-1.4.0-investigation-2026-12-23/` (backup, references, evidence)

No application code, test, migration, configuration or `.env` file was changed. Closing checks (23 Dec, after all
runs):
* Modification-time scan of the workspace (excluding `node_modules`, `backups`): since the 1.3.14 report the only
  changed files are the Stage 1.4.0 documents and result files above, and the API runtime log
  `apps/platform/api/storage/logs/php-error.log` (appended by the test suites, as in earlier stages).
* Protected files unchanged: 029 `a96615898f58a01a`, 031 `cfb8443ae6fef74f`, KPI module `b3ffa23c41f7f533`, menu
  `4aacd723f761253d`. The 18 backed-up live files are still identical to their backup copies.
* Backups verified: Stage 1.4.0 main (25 files), `evidence/` (6), `regression-exports/` (17), and Stage 1.3.14.
* Shared databases unchanged (read-only check): `tst_partner_platform` 39 migrations / 17 applications, last
  21 Dec 11:26:47 PKT; `tst_partner_platform_test` 35 / 10, last 15 Nov.
* Cleanup: the eight throwaway `tst_*_p1400` databases and their seven users were dropped by name. The scratchpad
  secrets, fixtures and migration logs, and the two scratch WeSafety copies, were deleted. The test servers and the
  temporary Apache were stopped by their recorded IDs. The owner's MariaDB, Apache and development servers were not
  touched.
