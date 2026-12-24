# Dummy-data removal report

12 October 2026, PKT (Claude). Audit first, then targeted changes. No commit, push, reset, stash or clean.

## Release state

**Not production-ready.**

- Removing dummy data does not change the release state in `RELEASE_DECISION.md`.
- External LMS, SMTP and staging dependencies are still unresolved.

## 1. Sources found, by feature

### Frontend application flows (`src/`)

| Source | Finding | Classification |
| --- | --- | --- |
| `?mock=empty\|error` (`lib/adminSearch.ts` `previewScenario`, list hooks) | Previews only the empty and error states. Never supplies data. Requires `import.meta.env.DEV`. | Development-only. Kept. |
| `src/data/quickActions.ts` | Action definitions (UI config); `INITIAL_RECENT_ACTIVITY` is empty. | Configuration. Kept. |
| `src/data/students.ts` | Types only. | Kept. |
| Name strings ("Ayesha", "Hamza Sheikh") | Input `placeholder=` examples only. | Not data. Kept. |
| `components/admin/students/sampleCsv.ts` | The import template's example file, offered as a template. | Labelled template. Kept. |
| Enums, reason lists, page sizes, navigation, help content | Static vocabulary. | Configuration. Kept. |
| `src/api/team.ts` `DEPARTMENTS` | Mirrors the system reference rows that every environment seeds, production included. | Reference data. Kept. |
| `src/api/salesAgents.ts` `REGIONS` fallback | Same eight-city list as the server's canonical options (`SalesAgentService::options`). | Configuration vocabulary. Kept, documented. |
| `src/lib/intakes.ts` and `api/app/Helpers/Intakes.php` | Hardcoded course intake months (Jul 2026 to Jan 2027); the server uses it to validate courses and enrollments. Not fabricated records, but schedule configuration with no table or LMS source. | **Open product decision.** Move to a managed table or the LMS schedule contract. The fixed "open from 2026-10" cutoff will go stale. |
| **Learner progress** (learner enrollments table) | Showed the staff-recorded `enrollments.progress` as the learner's progress. | **Removed** (LMS authority). |
| **Learner "Learning Hours"** (profile) | Course hours multiplied by staff-recorded progress. | **Removed.** |
| **Learner certificates outside the Certificates page** | Shown in four places: the dashboard KPI, profile count and "Certificate issued" activity, the enrollment drawer and the course page; all claimed issuance from local `certificate_code`. The Certificates page itself already returned 503 "unavailable". | **Removed.** Now shows "Issued through the LMS — not confirmed here yet". |
| **Learner activity "Progress updated · X%"** | A staff progress edit was shown to the learner as learning progress. | **Removed** from the learner feed, in SQL so totals stay correct. |
| **Sales-agent progress** (order drawer, customer profile) | Staff-recorded percentage shown as learning progress. | **Removed.** Shows "Learning progress unavailable · LMS progress not verified". |
| **Sales-agent start dates** | Labelled "Batch booked", "Batch on …", "In class now", or shown unlabelled in the enroll dialog, as if confirmed. | Relabelled "Proposed start …", "Start proposed", "LMS schedule not verified". The generated Monday options were already "Proposed". |
| **Admin and Super Admin progress** (Super Admin enrollments, course and student profiles, detail page, edit dialog, CSV) | Staff-entered percentage presented as "Progress", "Average progress", "Near completion". | Kept as a staff tool, relabelled everywhere "Staff-recorded progress … (not LMS)". |
| **Super Admin reminder drafts** | Quoted "you are X% through", "a few modules away from finishing". Sending was already disabled. | Reworded; no percentage or module claims. |
| **KPI cards: failed request shown as 0** | 211 `StatCard`/`AdminKpiCard` cards fell back to `?? 0` with no `error` prop. Where the page didn't replace them with an error state (for example Super Admin enrollments, orders, commissions, affiliates, sales agents and student groups), a failed request showed "0". | **Fixed.** 194 cards automatically and the other 12 flagged cards by hand now pass `error={query.error}` and show "Unavailable". The remaining 5 flagged cards are wallet KPIs, rendered only after the page's own error check. Guarded by `tests/kpi-error-states.test.cjs`, which fails on the old code. |
| Super Admin sales "All agents" totals | Summed client-side from the first 100 agents. | Wired to loading/error; notes "first N of M agents" when truncated. |

### Backend (`api/`)

| Source | Finding | Classification |
| --- | --- | --- |
| `LearnerPortalService`, `LearnerProfileService` | Served `progress`, certificate `code`/`status:"issued"`, a certificates KPI, `learningHours`, `certificateActivity`, and `progress_updated` events. | **Removed** from learner responses. |
| `SalesOrderService` | Served `progress`; milestones "Batch booked" and "Started". | `progress` removed. Milestones are now "Start proposed" and "Proposed start reached". |
| `SalesService::batches` | Generates the next 8 Mondays. | Allowed by the brief. Always labelled "Proposed". |
| `Lms\MockLmsProvider` | Test-only fake LMS. | Restricted to `APP_ENV` `testing`/`local` (`tests/lms-provider-environment.test.cjs`). |
| `AuthService` "dummy hash" | Timing-safe check for unknown emails. | Security control, not data. |
| Mock or fake success responses | None found. | — |

### Seeds and migrations

| Source | Finding | Change |
| --- | --- | --- |
| `api/database/seeds/DatabaseSeeder.php` | Demo accounts (default passwords), the sample team, 13 sample courses, 45 students, affiliates and links, referral traffic, commission rules, loyalty rewards, and the `Admin@123` Super Admin fallback. All of these ran for **any** `APP_ENV` other than `production`, staging included. | **Restricted** to `local` and `testing` (`DatabaseSeeder::demoAllowed()`). Any other environment, including staging, unknown or unset, gets reference data plus the owner account only, and must supply `SEED_SUPER_ADMIN_*`. Covered by `tests/production-seeder.test.cjs` (production, staging, prod and unset), which fails on the old rule. |
| Migrations 001–027 | Reference data only (roles, permissions, departments, loyalty launch rules). | Unchanged. Migration history preserved. |
| Test fixtures (`audit/suites`, drive suites, fake LMS and SMTP) | Isolated to the disposable test database and loopback ports. | Kept. Never reach application or production paths. |

## 2. Database records

| Database | What was done | Records deleted |
| --- | --- | --- |
| Working development database `tst_partner_platform` | **Not opened.** The server isn't running, and project rules forbid connecting to it or starting it unprompted. Per project notes it is a seeded development database: demo accounts from the seeder, plus the user's own manual test records (for example xyz@test.com, an amin@tst.edu.vn Admin, CSV-imported learners). Those must not be deleted without the user's review. | 0 |
| Production | Does not exist yet. Initialization is reference data plus the owner account only, now also enforced for staging. | 0 |
| Disposable test database | Rebuilt per suite by the guarded runner. | n/a |

**Read-only inventory when wanted.** The existing `api/database/audit-readonly.php` reports on any configured database:

- it uses a `READ ONLY` transaction and never runs the seeder;
- it reports per-table counts and status distributions;
- it lists record IDs classified as `system_default` or `suspected_demo` (exact seed email/code matches and their dependants), and `legitimate/unknown`;
- it exports no names, full emails, credentials or balances.

Run it as `php api/database/audit-readonly.php > audit/working-db-inventory.json` once the working MySQL server is running.

**Cleanup plan.** Delete only after that inventory and the user's per-record review.

- **Delete only:**
  - `suspected_demo` users and students whose email exactly matches a seeder definition;
  - their dependent rows (enrollments, orders, payments, commissions, wallet rows, loyalty, notifications), and only where nothing outside the demo set depends on them.
- **Preserve:**
  - every `legitimate/unknown` record;
  - the protected Super Admin;
  - all audit logs;
  - any financial row touching a non-demo party.
- **Procedure:** use a dump backup and the existing `workingdb.ps1` dry-run/compare flow. Never use `--fresh` or `TRUNCATE`.

## 3. Tests run (actual results)

| Check | Result | Evidence |
| --- | --- | --- |
| `npm test` (isolated) | **68 PASS / 0 fail**. Includes the new `kpi-error-states` and `production-seeder` tests; both fail on the pre-change code. | `claude-unit-final.log` |
| TypeScript / production build | PASS / PASS | `claude-types-final.log`, `claude-build-final.log` |
| PHP syntax | 182 files, 0 failures | `claude-php-lint.json` |
| ESLint against committed HEAD | **0 new findings.** Legacy 487 errors / 14 warnings remain (HEAD: 497 / 17). | `application-eslint-comparison.json` |
| Guarded batch 38 (new disposable MariaDB, verified data directory) | 41 suites: **39 PASS, 2 FAIL**. Both failures were test defects. `stenrollments`: my scripted edit dropped the filter click. `ststudents`: it asserted the old "Certificates" label. | `implementation-batch38-dummydata.log` |
| Batch 39 (corrected suites) | `stenrollments` 53/0, `ststudents` 47/0 | `implementation-batch39-dummydata.log` |
| Learner API (`apilearnerportal`) | 97/0, including 6 new checks that a local certificate number appears in no learner endpoint | batch 38 |
| Empty database (`stempty-db`, production-style seed) | 105/0: honest empty states across every portal | batch 38 |
| Populated database | All 36 browser suites and 5 affected API suites PASS: genuine records display, roles and ownership enforced, orders, payments, commissions, wallets and payouts intact | batches 38–39 |

Not verified by these tests:

- that each page's empty state is reachable on the empty database in every filter combination (`stempty-db` sweeps every route, not every combination);
- real LMS data (BLOCKED, no provider contract).

## 4. Remaining mock or test data, and why it is safe

- **Mock LMS provider:** offered only for `APP_ENV` `testing`/`local`.
- **Fake SMTP and fake LMS servers:** live in the test harness only and bind to loopback ports.
- **Seeder demo data:** only for `local` and `testing`.
- **`?mock=` previews:** development builds only, and they show only empty or error states.
- **Proposed sales start dates:** generated, and always labelled as proposals.

## 5. Unresolved dependencies

- **LMS:** documentation, a non-production tenant and credentials are needed before any course availability, schedule, progress, completion or certificate data can be shown.
- **Product decisions:**
  - intake schedule source (`Intakes.php`);
  - whether staff should keep recording a local progress percentage at all.
- **Working-database cleanup:** needs the read-only inventory and the user's review.
