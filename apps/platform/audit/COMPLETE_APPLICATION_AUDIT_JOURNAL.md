# Complete application audit

Date: 10 October 2026 (Asia/Karachi). This report includes an initial findings register and the current verification addendum below. The addendum supersedes pending-test and approval statements in the preliminary material. The database-backed and authenticated end-to-end portions remain incomplete; source inspection is not runtime certification.

## A. Executive summary and audit boundary

Branch `main`, HEAD `654725a5df9393cfcef7e4c37a3efdddaf2fb781`. All existing dirty-tree work is preserved. The initial file/status/hash manifest is [application-start-state.json](application-start-state.json); source inventories are [routes](application-routes.json), [controls](application-controls.json), [API/schema](application-api.json), and [counts](application-inventory-summary.json).

Initial automated inventory: **170 route declarations**, **147 distinct normalized public paths** (includes layouts, aliases and redirects), **731 frontend source modules**, **2,667 interactive JSX declarations**, **314 centralized API call sites**, **330 backend method/path registrations**, **123 app PHP files**, **22 migrations**, and **59 historical CREATE TABLE names**, plus runner-created migration bookkeeping. Historic table declarations include retired tables and are not a live schema count. These numbers measure inspected source declarations, not successful runtime workflows. Shared controls/dynamic rows mean they cannot be used as a percentage of working UI.

The five primary dashboards use backend APIs. No audit evidence establishes their business KPI datasets are fabricated. Source connection, HTTP success, page rendering, and database readback are separate claims. Database-backed tests are authorized only for the disposable `tst_partner_platform_test` on localhost; the working database must never be connected to. No real LMS or email provider test is authorized or available.

**Initial release decision: Blocked.** The LMS is not authoritative for catalog, progress, completion or certificates; no real vendor adapter/documentation is available. Payment/order state transitions have source-confirmed race windows. Production provider/configuration/scheduler verification is absent. The definitive decision, estimates and results will follow execution of the approved tests and small justified repair batches.

## B. Feature inventory

Every route declaration has a source-import, reachable-API and control-index entry in `application-routes.json`; every recognized control declaration has a file/line/component/handler/navigation entry in `application-controls.json`. Endpoint-to-controller/middleware and service SQL identifiers are in `application-api.json`. Reachable API lists are dependency supersets, not proof that a particular control invokes all those endpoints. Layout authentication and shared navigation are reviewed separately. Unsupported/disconnected controls remain features to complete, even when honestly disabled.

Human-reviewed module/page mappings and evidence are in:

- [Admin/Super Admin source audit](ADMIN_SUPER_ADMIN_SOURCE_AUDIT.md).
- [Affiliate/Sales/Learner/LMS source audit](PARTNER_LEARNER_SOURCE_AUDIT.md).
- [Backend API, middleware and financial source audit](BACKEND_API_SOURCE_AUDIT.md).

Persistence and browser results will be reconciled against the executed suite matrix. No initial source-only `PARTIAL` entry is promoted to end-to-end PASS merely because a handler exists.

## C. Initial defect register, ranked before corrections

| ID | Severity | Source/function | Reproduction; expected versus actual; root cause; required regression |
| --- | --- | --- | --- |
| APP-01 | High | `OrderService::changePayment` and order lifecycle methods | Submit competing confirm/fail/cancel calls after both read pending state. Expected one transaction-valid transition; actual unconditional payment write can overwrite a committed transition. Lock fresh order/payment rows, revalidate and use conditional updates. Test stale interleavings and test-DB readback. Details BE-01/02. |
| APP-02 | High | `CourseService`, `LearnerPortalService`, `EnrollmentService`, learner course/certificate UIs | Open catalog/progress/certificates or edit/complete an enrollment with no vendor connection. Expected LMS-authoritative information; actual local catalog/progress/completion/certificate fields. These are local DB data, not automatically fake values. Provider docs/credentials and authority transition are blockers; do not invent an adapter. |
| APP-03 | Medium | `MailSettingsService::view`, `MailSettingsPanel`, `MailOutbox::list` | Failed stats query produces zeros; ambiguous skipped rows lack review count/filter/identifier. Expected unavailable statistics and a usable investigation path with no resend. Add failure-state and review-only filtering/identifier regressions. |
| APP-04 | Medium | `Header::NotificationMenu`, admin `NotificationBell` | Fail unread-summary API. Expected error/retry; actual zero/unread-empty copy says caught up. Add render/browser error regressions. |
| APP-05 | Medium | Admin `PersonalSettings::ProfileSection`, `ProgrammeSettings` | Fail profile/programme API. Expected recoverable error; actual perpetual skeleton or zero defaults. Add loading/error/success-zero regressions. |
| APP-06 | Medium | Admin `NotificationSettings`, `NotificationService` preference validation | Fresh admin turns all optional emails off. Disabled digest selector shows off while stored/default daily remains; server rejects all-email-off. Normalize unsupported digest policy without implementing digests; regression save with all email channels off. Quiet-hours/escalations/sound preferences have no observed implementation consumer. |
| APP-07 | Medium | `useQuickActionPrefs::seed`, `AdminQuickActionsPage` | Fresh browser shows invented historical Create Order/Add Student use timestamps. Expected empty usage history; actual synthetic activity presented as personal history. Remove fabricated usage; test empty history and actual usage recording. Defaults for favorites are ordinary UI configuration. |
| APP-08 | Medium | Super Admin wallet/referral/redemption KPIs and wallet detail ledger | Fail corresponding stats/transactions API. Expected unavailable state; actual zero counters or no-transactions result. Add independent error-state regressions, preserving successful zeros. |
| APP-09 | Medium | NotificationCenter and Super Admin notification mutation handlers | Force mark/delete/read-all request failure. Expected user error; actual rejected promise without catch/toast. Add focused failed-action regression. |
| APP-10 | Medium | `SalesService::batches`, customer/enrollment controls | Open upcoming batch selector. Expected real scheduled availability; actual eight generated Mondays and fixed 09:00 copy. Treat synthetic schedule as incomplete, not real availability; vendor/scheduling contract required. |
| APP-11 | Medium | `useSalesTerms`, customer picker | Fail metadata/customer API. Expected error/disabled submission; actual default rates/terms or endless skeleton. Guard unverified metadata and test retries. |
| APP-12 | Medium | Learner payments/latest-100 selector and KPI | Account has more than 100 payments. Expected lifetime totals/full search; actual first 100 only while KPI says Total Spent. Implement server-backed pagination/totals or qualify the visible range; regression beyond 100 records. |
| APP-13 | Low | `Header::UserMenu`, header search, sales course sort, email preference copy | My profile has no action; header record-search copy only searches navigation; popular sort is alphabetical; member email descriptions imply coupling contrary to independent channel policy. Fix destinations/copy/unsupported choice and test. |
| APP-14 | Low | `LmsIntegrationService::learnerAccess` | Failed/unmapped/unknown access promises support is notified, with no corresponding notification route. Expected explicit unconfirmed access and contact instruction; actual misleading automatic-notification claim. Fix copy/error states; test failure states. |
| APP-15 | Medium | Deployment docs/mail UI retention and retry copy | Docs recommend deleting migration history and promise no duplicate sends; UI claims contents/links never kept and retry goes out in a minute. Expected forward-only history and qualified retention/queue semantics. Correct demonstrated claims; no applied migration edits. |

The detailed source subreports supply exact line locations and independent observations. Unreproduced races remain source-confirmed defects, not falsely claimed live concurrency reproduction. Corrections will be logged by ID below; large provider-dependent changes remain backlog.

## D. Dummy-content classification

Classes: **A** production mock/static business data; **B** development/test-only isolated data; **C** successful genuine empty state; **D** failure concealed by empty/zero/loading defaults; **E** uncertain/unverified provenance.

- **A:** before this repair batch, fabricated admin recent-use history and a date-generated sales batch timetable were source-confirmed. Current announcements/campaigns are unavailable screens; learner Browse Courses had a coming-soon handler, not a confirmed live catalog array. Older reports' array findings are historical unless a current production consumer is established. Disabled prototypes remain incomplete even when honestly labeled.
- **B:** production-guarded `MockLmsProvider`, loopback SMTP/LMS fixtures, source seed definitions used only in disposable test setup, development-only preview switches where the production guard is verified. This does not classify the working database's existing records as fake.
- **C:** empty successful orders/payments/wallet ledgers from the earlier read-only snapshot, and successful zero API results. No new connection to the working database or record reclassification is performed.
- **D:** failed notification summaries, mail stats, remaining KPI/ledger/profile/terms fallbacks listed above. An API-backed source can still conceal a request failure.
- **E:** local catalog/enrollment data provenance, unknown historical records, API totals/persistence not yet individually tested, true tenant isolation. Local learning fields violate LMS authority regardless of whether their records are legitimate.

## E. Tests and execution evidence

Pending approved isolated execution. Commands, targets, actual counts, failures/skips, readback evidence, browser coverage and provider omissions will be appended. The initial inventory executes no API, bootstrap, migration, seeder or database query.

## F. Prioritized remaining work

Initial order: financial state-transition races; honest API-failure and dead-control repairs; mock/timetable/catalog removal or unavailable labeling; LMS vendor contract/adapter/authority transition; approved integration test rerun; real SMTP/provider and scheduler gates; repository lint/type debt and release-policy sign-off. Dependencies, acceptance criteria and estimates will be refined from results.

## G. Release decision

**Blocked: critical architecture/verification gaps remain.** No claim of production readiness. Current permission to reset the disposable database has been requested but has not been received in this session. A comment in an existing runner is not current approval.

## Current verification addendum — 10 October 2026

### A. Final scope, counts and completion method

The session began with read-only `git status --short`, `git branch --show-current`, and `git rev-parse HEAD`, followed by the four requested historical reports, detailed source subreports, and current source checks. Branch and HEAD remain as above. Extensive tracked and untracked work already existed, including this preliminary report and test harnesses. Nothing was committed, pushed, stashed, reset, cleaned, or deleted. Existing behavior changes are attributed to the inherited working tree rather than claimed as new work in this session. `application-start-state.json` is the preserved earlier inventory manifest, not a newly captured byte-for-byte session backup.

The refreshed source inventory has **170 route declarations / 147 distinct public paths, 731 frontend modules, 2,668 interactive JSX declarations, 314 frontend API call sites, 330 backend registrations, 29 controllers, 123 application PHP files, 22 migrations, and 59 historical table names**. Counts include layouts and redirects. No live schema/table count is established. All 2,668 controls are source-indexed; they are **not all individually clicked or tested**. Browser coverage is **14 public/unauthenticated route paths and 8 distinct application controls exercised in 20 scenarios**, not 147 authorized pages. Final Git state remains main at the original HEAD, with 71 modified tracked files and 78 untracked files; two additional tracked components were changed in this session.

There is no defensible business-feature completion percentage without database readback and role-authorized workflow tests. The following reproducible estimate measures **source API wiring coverage**, calculated as routes with at least one transitively reachable centralized API call divided by all route declarations in the role group. Layouts lower the percentage; shared API imports can raise it. This is neither functionality nor release completion. Verified end-to-end business-workflow completion remains **unmeasured**, with a 0% proven lower bound in this session for every business module; this does not mean the implementation is 0% complete.

| Portal/module grouping | Source declarations | With reachable API | Source wiring estimate | Verified business completion |
| --- | ---: | ---: | ---: | --- |
| Admin/Manager | 64 | 58 | 90.6% | Unknown; persistence/authorized workflows BLOCKED |
| Affiliate | 17 | 14 | 82.4% | Unknown; persistence/authorized workflows BLOCKED |
| Public/Authentication | 5 | 4 | 80.0% | UI smoke only; live login/reset/session behavior BLOCKED |
| Sales Agent | 18 | 17 | 94.4% | Unknown; persistence/authorized workflows BLOCKED |
| Learner | 16 | 15 | 93.8% | Unknown; LMS authority additionally BLOCKED |
| Super Admin | 50 | 25 | 50.0% | Unknown; many declarations are layouts |

At feature-family level, authentication/team, students, commercial catalog, orders/payments, affiliates/referrals, commissions, wallets/payouts, loyalty, reports/exports, notifications/support and settings have real controller/service/SQL implementations and are **PARTIAL**, pending database and role verification. LMS catalog/enrollment/progress/certificates and real mail/provider delivery are **BLOCKED**. Announcements, affiliate campaign management, affiliate materials and other `FeatureUnavailable` screens are **BLOCKED/incomplete**, even when honestly labeled. No business family earns end-to-end PASS from this session. Isolated regression behaviors earn PASS only within their declared scope. The five dashboard KPI datasets are not established as fabricated.

### B. Evidence and persistence mapping

The per-route feature inventory is `application-routes.json`; the 2,668 declaration-level control entries are in `application-controls.json`. Every entry explicitly records source inspection and lack of individual execution. The detailed portal reports linked in section B provide route/components, role group, endpoint/service/table mappings, defects and control observations. `application-api.json` records endpoint/controller/middleware, centralized frontend call sites, source SQL identifiers and migrations. These form the reviewable inventory; do not interpret dependency supersets as exact handler call graphs.

For the newly corrected sales enrollment detail: `EnrollmentDrawer` → `useSalesEnrollment` → `src/api/sales.ts` centralized HTTP client → GET `/api/sales/enrollments/{id}` (`api/routes/api.php:340`) → authentication and `enrollments.view` permission → `SalesController::enrollment` → `SalesOrderService::enrollment` → agent-scoped enrollment/order/student queries → hook state → detail and shared progress component. Database readback is **BLOCKED/NOT RUN**. The UI regression executes actual components with isolated hook data, not PDO.

Backend source review establishes prepared value binding, role gates, CSRF and partner ownership checks in key services. It does not prove multi-tenant isolation: no separate `tenant_id` tenancy model was identified. Clarify whether this is a single-platform deployment or requires organization isolation before accepting tenant requirements. Some financial GETs invoke release/reconciliation operations; consequently no working-app API request is considered a harmless read by default.

### C. Current defect disposition and repair batches

| ID | Current disposition | Evidence and remaining acceptance |
| --- | --- | --- |
| APP-01 | PARTIAL: repair already present | Current OrderService uses transaction-local order/payment locks and conditional pending transitions. Isolated transition regression passes. Real concurrent PDO transactions, ledger consistency and persisted readback remain BLOCKED. |
| APP-02 | BLOCKED / High | Local CourseService and SalesService::courses still provide catalog; LearnerPortalService returns local progress/completion/certificate fields; SalesOrderService derives stages, day counters and completion views locally. LmsProviders has no custom adapter and LmsProvider has no learning/progress/certificate operations. Require documented provider contract and explicit confirmation before declaring learning results. |
| APP-03–09 | PARTIAL: existing repairs validated in isolation | Mail statistics/review identifiers, notification error handling, settings retry states, optional-email opt-out, real recent-use history and independent KPI failures have passing isolated regressions. Database persistence and all rendered role controls remain unverified. |
| APP-10–11 | PARTIAL | Existing customer batch picker labels generated dates as options rather than confirmed LMS availability; customer/pricing error guards pass. SalesService::batches still synthesizes eight Mondays, and other scheduling/status consumers remain to be audited against the vendor. No authoritative scheduling service exists. |
| APP-12 | PARTIAL mitigation | Existing learner payment UI qualifies capped totals/search to displayed records; passing >100-record fixture regression. Full-history server paging and lifetime aggregates remain coding work. |
| APP-13–14 | PARTIAL | Existing profile destination, independent-channel copy, unsupported sort removal, unavailable catalog actions and unconfirmed LMS access copy pass relevant isolated checks. Full navigation/provider verification remains. |
| APP-15 | PARTIAL | Existing documentation corrections preserve forward-only migration history and describe mail ambiguity. Real deployment/retention/worker validation remains BLOCKED. |
| APP-16 | Medium; PARTIAL, focused repair in this session | Sales enrollment detail showed hardcoded `Starts 09:00`, `Issued` for any completed stage, and the shared progress component rendered local percentages/day estimates as learning progress. Open completed/active sale enrollment with no LMS confirmation: expected unavailable provider metrics; actual invented/unverified claims. Removed fixed time and certificate claim from detail; replaced shared bar/day counters with explicit unavailable progress, preserving payment status. New component regression passes. Backend activity/milestone text, other views and provider authority remain APP-02 work. |
| APP-17 | Medium; OPEN | `tsc --noEmit -p .` fails with 11 diagnostics: ActivityTimeline possibly undefined access; navigation exact-optional children; five format indexing errors; dashboard ReactNode shape; two notification PageHeader breadcrumbs props; Vite environment index access. Expected clean type check; actual exit 1. Prior STAGING_GATE records the same count; this session freshly compares ESLint only, so no new full HEAD TypeScript differential is claimed. Acceptance: safe fixes plus focused affected-component tests and clean tsc. |

Repair batch 1: display only verified learning information in sales enrollment summary and shared progress component; one new executable component-render regression. No API contract, financial rule, SQL schema, enrollment state, permission, or provider configuration changed.

Repair batch 2: formatting only in the eight files identified by the fresh HEAD ESLint comparison. No logic changes. Preserve the existing dirty-tree fixes. Full isolated suite rerun after both batches passes.

### D. Current dummy-content register

| Class | Exact source/function | Production effect and disposition |
| --- | --- | --- |
| A | `SalesService::batches` | Eight generated Monday options, not real LMS availability. Existing primary customer picker disclaimer reduces misrepresentation; authoritative schedule remains incomplete. Do not delete records. |
| A | `EnrollmentDrawer::Body` (former fixed 09:00 and Issued copy); `EnrollmentProgress` | Removed unverified summary time/certificate and locally derived percentage/day display in this session. Other local learning views remain a provider-authority defect. |
| A, historically repaired | `useQuickActionPrefs::seed` | Previously fabricated personal-use timestamps. Current `recent: []` and actual subsequent-use recording pass isolated test. Favorites are legitimate static UI defaults. |
| D, partially repaired | Header/Admin notification summaries, settings/profile, wallet/referral/redemption KPI consumers, MailSettingsService statistics, sales customer/metadata forms | Current isolated regressions distinguish query failure from successful empty/zero results. This does not prove every screen/API fallback is covered. See detailed source registers for locations. |
| B | `LmsProviders::testsAllowed`, `MockLmsProvider`, tests/smtp-fixture.php, LMS fixtures, `adminSearch::previewScenario` | Mock provider excluded only when APP_ENV is production; preview scenarios gated by import.meta.env.DEV. Guard depends on deployment environment correctness. Fixtures used in isolated tests are not real provider verification. |
| B/E | `DatabaseSeeder` and existing database-records.json | Seed definitions exist; isolated production-seeder preflight passes. Existing working records are not inspected or labeled dummy in this session. Historical data snapshots are not current evidence. |
| C | successful-zero fixtures in dashboard/payment/KPI tests | Correct empty-state handling, not dummy records. No live empty database result is asserted. |
| E / architecture violation | LearnerPortalService::course/certificates, SalesOrderService::enrollmentRows/activity | Local catalog/completion/certificate values may be legitimate business records, but cannot establish LMS-authoritative learning. Do not present them as provider-confirmed or purge them. |

### E. Actual test results and environment

Environment: Windows/PowerShell, Node 22.14.0, repository-installed dependencies, `C:\xampp\php\php.exe`, headless Edge via the existing external `playwright-core` package. No package install, credentials inspection, working database connection, migration, seeder, financial job, mail worker, scheduler installer, real email or LMS request was performed.

| Exact command/check | Result | Verification scope |
| --- | --- | --- |
| `npm test` | **43 passed, 0 failed, 0 skipped** on final repair code | Node suites include actual component render/handler tests with isolated hooks, in-memory PHP service doubles and loopback SMTP/LMS fixtures. Not real DB/browser/provider execution. |
| `node --test tests/partner-learner-regressions.test.cjs` | **8 passed, 0 failed** | Focused final enrollment summary/progress regression and existing partner/learner behavior. |
| `C:\xampp\php\php.exe tests/production-seeder.test.php` | **3 PASS groups** | Isolated production credential preflight, owner/reference-only writes and mail encryption/tamper/key separation. Database class is fake; no seeding. |
| `node node_modules/typescript/bin/tsc --noEmit -p .` | **FAIL: 11 diagnostics**, exit 1 | Source type validation; see APP-17. |
| `node audit/compare-head-lint.cjs` | HEAD **497 errors + 17 warnings**; final working tree **495 errors + 17 warnings**; **0 new**, 512 matched, 2 removed | Fresh actual HEAD `git show` source, same installed ESLint/config. Whole repository lint still FAILS. JSON evidence: application-eslint-head/current/comparison.json. |
| `npm run build` | **PASS**, exit 0 | Final build evidence in application-build.log. Build success proves neither type correctness nor runtime workflows. |
| `rg --files api tests -g '*.php'`, then `C:\xampp\php\php.exe -l <each file>` | **152 files, 0 failures** | Syntax only; app/bootstrap never executes. |
| `node audit/application-inventory.cjs` | PASS, refreshed source counts above | AST route/control/API/schema inventory, no application/database execution. |
| `node audit/browser-readonly.cjs` with `AUDIT_PLAYWRIGHT` pointing to the existing harness package | **20 passed, 0 failed**, exit 0; browser-readonly-results.json | Nine public route direct/refresh scenarios; five unauthenticated dashboard guards; empty login, show/hide password, remember-me, recovery dialog, learner registration/back-forward and injected login rejection. Separate frontend port 2028; proxy points to unusable localhost port 9; actual API paths intercepted with synthetic 401. No PHP server starts. |
| Authenticated role, API integration, database write/readback, real concurrency, reconciliation and full export content | **BLOCKED / NOT RUN**, not suite skips | Requires current reset approval, verified disposable DB target and guarded harness review. Existing runner approval comment is not sufficient. |
| Real LMS, SMTP, mailbox, scheduler and staging verification | **BLOCKED / NOT RUN** | Requires documented vendor APIs, nonproduction tenant/test learners, designated staging server, approved SMTP credentials and recipient. |

Browser harness correction: initial broad `**/api/**` interception incorrectly matched `/src/api/*.ts`, disabling hydration (9 render checks passed, 6 interaction/guard checks failed). Those findings are **harness defects**, retained in browser-readonly-harness-failure.json and excluded from application defect counts. A second run clicked SSR markup before hydration (14 passed, one failed); retained in browser-readonly-before-hydration-wait.json. The final run waits for hydration/network settling before form interactions and intercepts only pathnames beginning `/api/`; login validation displays the actual React error message after a real click. All final console errors are the 11 deliberately injected HTTP 401 failures; no unexpected page exception is recorded. Native browser tool initialization was also blocked by the Windows sandbox helper; headless Playwright was the available alternative. The browser was closed and the audit-only Vite server was stopped after tests.

### F. Prioritized remaining work and estimates

These are planning ranges in engineer days for one engineer familiar with this project, not promises or validated percentage-complete estimates. Provider waiting time is excluded. New requirements discovered by database/role tests may increase the estimate.

| Priority / dependency | Remaining work | Acceptance criteria | Estimate |
| --- | --- | --- | --- |
| P0 / current explicit approval and guard review | Run disposable database/API and authenticated browser suites; review every runner target/default and reset path before execution | Only tst_partner_platform_test at 127.0.0.1:3306; exact reset log; persisted readback; no working-server ports; failure exits trustworthy; current role/ownership tests pass | 2–4 days plus approval |
| P0 / DB tests | Financial concurrent transition, duplicate commission/payout/ledger and refund/cancellation verification | Concurrent requests cannot overwrite committed state or duplicate money; reconciliation agrees with underlying ledgers | 2–5 days |
| P0 / LMS documentation and sandbox | Implement documented adapter and authoritative catalog/enrollment/learning retrieval; reject unconfirmed enrollment; remove all local authoritative learning claims | Only vendor catalog/availability is sellable; vendor confirms enrollments; ambiguous operations never blindly resend; progress/certificates are vendor-sourced or explicitly unavailable | 6–12 days after contract review |
| P0 / architecture decision | Resolve tenant model versus owner scoping | Written single-platform boundary or tested organization scope at API/SQL layer; no cross-owner access | 1–2 days to define/test; separate estimate if a new tenancy model is needed |
| P1 / approved staging, SMTP and recipient | Mail worker, retry/unknown investigation, reset token and preference end-to-end validation | Single-use/expiry/session revocation; safe failure/retention; no automatic resend after ambiguous delivery; approved mailbox observes delivery | 2–4 days plus infrastructure |
| P1 / isolated role test stack | Complete every inventory control: CRUD/filters/pagination/back-forward/errors/direct URLs, role restrictions and export file contents | Per-control PASS/FAIL/BLOCKED evidence, persistence reload/readback, source totals/timezone agreement | 4–8 days |
| P1 / repository checks | Fix 11 type diagnostics and remaining lint debt with focused coverage | Clean tsc; lint debt eliminated or a documented release exception with no new findings | 2–4 days |
| P2 / scope decision | Full learner payment history/totals; unsupported digest/scheduling/preferences; unavailable announcements/campaign/materials modules | Real endpoint/persistence/role tests, or clearly disabled and explicitly excluded from agreed release scope | 1–3 days for known small gaps; larger missing modules need separate scoping |

Known coding/verification estimate excluding new tenancy and large unavailable modules: **20–42 engineer days**, plus provider/infrastructure/approval waiting time. Avoid adding source wiring percentages to infer a global completion percentage. Next concrete action is current disposable-reset approval, then reviewed target/guard preflight and staged API/readback/role tests; obtain LMS and staging/mail prerequisites in parallel.

### G. Final release decision

**Blocked: architecture and verification gates remain.** Source/API presence and isolated tests provide useful evidence; full database-connected application acceptance has not been established. No production readiness or staging verification is claimed. Preserve existing business data and migration history; do not enable an undocumented adapter or run real money/mail operations to fill these gaps.

### H. Approved disposable database continuation — in progress

The user explicitly approved the guarded disposable reset in this conversation on 10 October 2026. This supersedes the approval-pending statements above; it does not authorize connecting to the working database or enabling real providers. The runner requires a vacant port 3306, creates a fresh temporary MariaDB data directory, verifies the sole listener PID/address and `@@datadir`/port, then runs the exact-name reset guard for `tst_partner_platform_test`. No working MariaDB data directory is opened. Each suite receives a separately proven fresh migration/seed reset.

Current evidence is recorded in `database-backed-results.json` and raw logs under `database-backed-evidence`; testing is still in progress and incomplete suites are not counted as passed. Initial `apitest`, `apistudents`, and `apicourses` completed with **348 assertions passed, zero failed**. The enrollment suite stopped at an obsolete fixture inserting `orders.status='paid'`; migration 006 requires `confirmed` and a separate payment status. This is a test fixture failure, not proof of an application enrollment defect. Its original output is preserved; the corrected workspace fixture will be rerun.

Harness repairs made during this continuation: quote temporary data-directory paths containing spaces; use an explicit disposable-only password so Windows does not remove empty environment overrides and fall back to application configuration; capture native stderr independently so expected invalid-SQL test cases do not abort PowerShell before the real exit code can be recorded. Four pure runner regressions passed for stderr, nonzero exit, logged failure with exit zero, and refused reset. These harness checks use no database and are excluded from application assertion totals. Initial startup/credential attempts and their cleanup are retained as harness evidence. Real LMS/mail-provider acceptance, production/staging acceptance, and exhaustive execution of all inventory controls remain unverified.

### I. Focused confirmed UI/type repair during approved testing

APP-18 (Medium): Dashboard → Quick Actions → search for an unmatched term. Expected a usable clear-search button; actual `EmptyState.action` was a plain `{label,onClick}` object, which is not a React child and can throw while rendering. Replaced it with a real Button that clears the search state. A new regression renders the actual QuickActionsPanel and EmptyState with isolated hooks, then invokes the captured button handler. It passes; this is component/handler verification, not browser or database verification.

APP-17 is now repaired for the known 11 TypeScript diagnostics: safe initials indexing, explicit fallback group lookup, omission of undefined optional navigation children, removal of ignored notification-header breadcrumb props, the APP-18 action element, and bracket access for the Vite environment key. Financial rules, API contracts, permissions, migrations and provider settings are unchanged. `node node_modules/typescript/bin/tsc --noEmit -p .` now exits 0 (`application-tsc-final.log`). `npm test` now passes **45 tests, zero failures, zero skipped** (`application-unit-final.log`), including actual unmatched-search rendering/click and initials edge cases. This supersedes the earlier 43-test and 11-diagnostic status; production build and ESLint comparison are being refreshed.

The application/frontend repair batch occurred while API suites were running, before authenticated browser suites. API/service/schema code was unchanged by this batch. No test passes are attributed to modified code that the suite did not exercise.

### J. Completed primary database/browser batch and failure triage

The primary 52-suite matrix is preserved in `database-backed-primary-results.json`: **41 PASS, 8 FAIL, 3 OBSERVATIONAL**, no suites left unrun. Counted suite summaries total **3,424 passing assertions and 10 failed assertions**; early terminated suites lack complete counts and are not silently treated as zero failures. Each executed suite's exact test-schema reset is proven by its reset log. The wrapper stopped its API, Vite, headless browsers and disposable MariaDB after the batch. The original eight failure outputs and reset logs are preserved under `database-backed-initial-failures` before any rerun replaces current logs.

Failures under investigation: retired order-status fixture (`apienrollments`); unsupported quiet-hours expectation (`apinotifications`); stale setting-up expectations for failed/unconfirmed provider answers (`apilms`, `stlms-db`); obsolete email-delivery copy (`stsettings-db`); cold navigation/login timeouts (`stauth`, `stcourses-db`); expired creation-toast buttons and downstream skipped order steps (`storders-db`). These are not eight established application defects. Source and screenshots support several harness mismatches; corrected expectations preserve unavailable LMS state with no start URL/button, disabled unsupported delivery features, real UI interactions, and persisted financial readback. Results will be reconciled only after the guarded reruns finish.

`stportals` printed Super Admin 21/21, Admin 20/20, Affiliate 13/13, Sales Agent 15/15 and Learner 12/12 page visits with no errors. This is 81 rendered portal visits in an observational script, not proof that all controls or role-restricted writes work. Independently counted browser suites provide real CRUD, filters, persisted settings, permissions, exports, local fake-provider behavior and mobile-layout evidence within their executed scope. Mock LMS/SMTP success is not vendor/mailbox acceptance.

Final frontend checks after the focused batch: **production build PASS**, **TypeScript PASS**, **45 isolated regressions PASS**, `git diff --check` PASS. Fresh HEAD ESLint comparison: committed baseline 497 errors/17 warnings; current tree 495 errors/17 warnings, 512 matched findings, two removed, **zero new findings** (`application-eslint-comparison.json`). Audit fixture formatting was subsequently corrected and focused fixture lint passes. Final source inventory now has **2,669 controls** after the real clear-search Button was added; other headline counts remain unchanged.
