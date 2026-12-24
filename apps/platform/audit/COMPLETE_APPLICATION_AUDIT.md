# Complete application audit

Date: 10 October 2026, Asia/Karachi. Current consolidated evidence; original findings, execution notes and harness attempts are preserved in [the audit journal](COMPLETE_APPLICATION_AUDIT_JOURNAL.md). Source inspection, isolated tests, authenticated browser tests, PDO readback and real-provider acceptance are separate claims.

## A. Executive summary

**Release decision: Blocked.** The documented LMS authority transition, real staging/provider acceptance and tenancy boundary remain unresolved. Significant commercial workflows passed guarded database/API/browser tests; this does not establish production readiness or completion of every inventoried control.

Branch main; HEAD 654725a5df9393cfcef7e4c37a3efdddaf2fb781. Existing uncommitted work was preserved. No commit, push, history rewrite, working-database connection, production migration or real money/mail-provider action was performed. Starting state: [manifest](application-start-state.json).

| Inventory / evidence | Current result | Counting boundary |
| --- | --- | --- |
| Routes/pages inspected | 170 declarations, 147 distinct normalized paths | Includes layouts, aliases and redirects; not all are independent pages |
| Frontend modules / controls inventoried | 731 modules, 2669 interactive JSX declarations | Shared/dynamic controls are source declarations, not an exhaustive click count |
| Distinct controls actually counted | Eight public controls; authenticated controls exercised but not deduplicated into a unique-control total | Assertion counts and repeated shared controls cannot safely substitute for a unique click count |
| API / schema source reviewed | 330 method/path registrations, 314 central call sites; 123 app PHP files | Controller/middleware/service SQL mappings are source evidence |
| Migrations / tables | 22 migrations; 59 historical CREATE TABLE names | Guarded test migration/readback established the test schema; historical declarations are not production table counts |
| Database/API/authenticated browser matrix | **48 PASS, 4 OBSERVATIONAL** | Latest completed result per requested suite; original failures retained |
| Counted integration assertions | **3622 passed, 0 failed** | Excludes incomplete/uncounted observations and isolated unit assertions |
| Real independent-PDO race tests | **6 scenarios passed, 0 failed** | Confirm versus fail/payment cancel/order cancel, both launch orders; actual lock waiting and persisted readback |
| Isolated unit/component/service suite | **50 passed, zero failed, zero skipped** | Actual rendered components/handlers, isolated hooks/fake DB and loopback providers; not live vendor acceptance |
| Public/anonymous browser smoke | **20 checks passed, zero failed** across 14 route paths and eight distinct controls | Synthetic API 401 only; separate from authenticated suite totals |
| Build / TypeScript / PHP syntax | **PASS / PASS / PASS**; PHP 154 files, zero failures | Build is not runtime acceptance; PHP lint executes no app code |
| ESLint versus actual committed HEAD | HEAD 497 errors/17 warnings; current 494/17; 0 new findings | Repository lint still FAILS; 511 matched, 3 removed |

No evidence establishes the five dashboard KPI datasets as fabricated. They have real API/SQL implementations. A failed request concealed as zero is a separate defect from a genuine successful zero. No existing business record was labeled dummy and deleted.

Completion percentages below measure **source wiring only**: route declarations with a transitively reachable central API divided by declarations in that role group. Layout dependencies may inflate the ratio. Definitive business completion is **unmeasured**, because all 2669 controls and real providers were not individually accepted; do not reinterpret an unknown percentage as zero implementation.

| Portal | API-reachable / declarations | Source wiring estimate | Business acceptance |
| --- | ---: | ---: | --- |
| Admin/Manager | 58/64 | 90.6% | PARTIAL; executed CRUD/financial/settings suite evidence below |
| Affiliate | 14/17 | 82.4% | PARTIAL; owner-scoped partner/financial tests executed |
| Public/Authentication | 4/5 | 80.0% | PARTIAL; login/session/registration tests within recorded scope |
| Sales Agent | 17/18 | 94.4% | PARTIAL; sales API and browser workflow tests executed |
| Learner | 15/16 | 93.8% | PARTIAL commercially; authoritative learning BLOCKED |
| Super Admin | 25/50 | 50.0% | PARTIAL; many declarations are layouts; executed management suite evidence below |

## B. Feature inventory and persistence evidence

Every route's component, role, reachable endpoint set, source imports, control identifiers, data-source classification, persistence limitation and method are in [application-routes.json](application-routes.json). Every recognized button/form/link declaration has file/line/component/handler/navigation evidence in [application-controls.json](application-controls.json). Endpoint/controller/middleware, frontend call sites, source SQL identifiers and migrations are in [application-api.json](application-api.json). These dependency supersets are not exact handler call graphs or proof of individual execution.

Detailed page/module mappings and exact source observations: [Admin/Super Admin](ADMIN_SUPER_ADMIN_SOURCE_AUDIT.md), [Affiliate/Sales/Learner/LMS](PARTNER_LEARNER_SOURCE_AUDIT.md), [backend/API/security](BACKEND_API_SOURCE_AUDIT.md). Runtime evidence: [latest suite matrix](database-backed-results.json), [original matrix](database-backed-primary-results.json), [raw logs and readback assertions](database-backed-evidence), [original failure evidence](database-backed-initial-failures). Source inventory entries remain individually unverified unless a specific runtime assertion covers them.

| Feature family / roles | Representative endpoint → service / storage | Current acceptance boundary |
| --- | --- | --- |
| Auth/team/password, public + staff | /api/auth/*, /api/team/* → Auth/Team services; users, roles, permissions, sessions/reset tokens | apitest, apisecurity, stauth, stteam, stpassword, stregister; see individual result/method below |
| Students, Admin/Super Admin | /api/students/* → StudentService; students/users/activity | apistudents, ststudents; real create/update/status/ownership/readback within tested cases |
| Commercial courses/enrollments | /api/courses/*, /api/enrollments/* → CourseService/EnrollmentService; courses/categories/instructors/enrollments | apicourses, apienrollments, stcourses-db, stenrollments; local commerce persistence tested; does not prove LMS catalog/schedule/learning authority |
| Orders/payments/refunds | /api/orders/*, /api/payments/* → OrderService; orders/order_items/payments/activity | apiorders, storders-db; API/readback plus six PDO races; UI acceptance depends on current suite result |
| Affiliates/links/referrals | /api/affiliates/*, /api/affiliate-links/*, /api/referrals/* → partner/referral services; affiliates/links/referrals | apiaffiliates, apireferrals, staffiliates-db, streferrals-db; real partner scope and attribution within cases |
| Commissions/wallet/payouts | /api/commissions/*, /api/wallet/*, /api/payouts/* → financial services; commissions/wallet transactions/payout requests | apicommissions, apiwallet, apipayouts and matching browser suites; ledgers/persistence/permissions tested; real transfer provider excluded |
| Loyalty, staff + partners | /api/loyalty/* → loyalty/redemption services; points/rewards/redemptions | apiloyalty, stloyalty-db; concurrent fixture requests and persisted balances within tested cases |
| Sales/customer portal | /api/sales/* → SalesService/SalesOrderService; agent-owned students/orders/enrollments | apisales, stsales-db; scoped workflow readback; generated batches/local learning remain partial |
| Reports/analytics/transactions | /api/reports/*, /api/analytics/*, /api/transactions/* → reporting services and financial SQL | corresponding API/browser suites check filters, totals and exported rows; all inventory controls not certified |
| Notifications/activity/support/settings | corresponding central APIs → services; notifications/activity/settings/support requests | matching API/browser suites; error-state regressions; unsupported digest/quiet-hours/sound/escalation consumers remain disabled/incomplete |
| Learner commercial portal | /api/learner/* → LearnerPortalService; owner-scoped commerce/enrollment/payment records | apilearnerportal, stlearnerportal-db; payment visibility and local course views tested; full payment history/learning authority incomplete |
| LMS integration | /api/lms/* → LmsIntegrationService/providers; settings/map/learners/enrollments/events | apilms, stlms-db use loopback mock only. Custom vendor adapter, authoritative progress/certificates and true availability BLOCKED |
| Email/settings/outbox/reset delivery | /api/mail/* and test-only worker fixtures → MailOutbox/MailSettings services | apimail, stmail-db exercise local fake SMTP/TLS/outbox; real mailbox/worker/deployment acceptance BLOCKED |
| Announcements/campaigns/materials/unavailable screens | FeatureUnavailable and disabled placeholder actions | BLOCKED/incomplete; honest labels do not implement the missing feature |

Newly repaired sales-detail flow: EnrollmentDrawer → useSalesEnrollment → central sales API → GET /api/sales/enrollments/{id} → authenticated enrollments.view permission → SalesController → agent-scoped SalesOrderService queries → hook state/render. Actual component regressions verify unavailable progress and absence of fixed start/certificate claims; the sales suites provide only their documented persistence scope.

Role/permission/CSRF/owner tests are distinct from tenancy. No separate tenant_id organization model was identified. Written confirmation of a single-platform boundary or a tested organization-isolation design is still required. Some financial GETs reconcile/release state, so the working application's API was never used as a supposedly harmless read-only shortcut.

## C. Defect register and repair disposition

Findings were ranked before repair. The reproduction column records the original established issue and required acceptance; the final column states current disposition. Detailed reports/journal retain exact source lines and observations. Existing dirty-tree fixes are not claimed as newly authored in this session.

| ID | Severity | Source/function | Original reproduction; expected/actual; cause; regression requirement | Current disposition |
| --- | --- | --- | --- | --- |
| APP-01 | High | `OrderService::changePayment` and order lifecycle methods | Submit competing confirm/fail/cancel calls after both read pending state. Expected one transaction-valid transition; actual unconditional payment write can overwrite a committed transition. Lock fresh order/payment rows, revalidate and use conditional updates. Test stale interleavings and test-DB readback. Details BE-01/02. | Known transition repair already present; isolated regression, order API/readback and six real-PDO race scenarios PASS. Broader provider/financial acceptance remains separate. |
| APP-02 | High | `CourseService`, `LearnerPortalService`, `EnrollmentService`, learner course/certificate UIs | Open catalog/progress/certificates or edit/complete an enrollment with no vendor connection. Expected LMS-authoritative information; actual local catalog/progress/completion/certificate fields. These are local DB data, not automatically fake values. Provider docs/credentials and authority transition are blockers; do not invent an adapter. | High; BLOCKED. Local catalog/learning/completion/certificate authority remains. Documented vendor adapter and nonproduction tenant are absent. |
| APP-03 | Medium | `MailSettingsService::view`, `MailSettingsPanel`, `MailOutbox::list` | Failed stats query produces zeros; ambiguous skipped rows lack review count/filter/identifier. Expected unavailable statistics and a usable investigation path with no resend. Add failure-state and review-only filtering/identifier regressions. | Existing repair: statistics failures and review identifiers/filtering validated by isolated and local fake-mail tests. Real mailbox/worker deployment BLOCKED. |
| APP-04 | Medium | `Header::NotificationMenu`, admin `NotificationBell` | Fail unread-summary API. Expected error/retry; actual zero/unread-empty copy says caught up. Add render/browser error regressions. | Existing repair: both bells render error/retry rather than false empty; isolated regressions PASS. Inventory-wide fallback coverage remains PARTIAL. |
| APP-05 | Medium | Admin `PersonalSettings::ProfileSection`, `ProgrammeSettings` | Fail profile/programme API. Expected recoverable error; actual perpetual skeleton or zero defaults. Add loading/error/success-zero regressions. | Existing retry/error repairs: rendered regressions PASS; settings persistence covered within executed suites. |
| APP-06 | Medium | Admin `NotificationSettings`, `NotificationService` preference validation | Fresh admin turns all optional emails off. Disabled digest selector shows off while stored/default daily remains; server rejects all-email-off. Normalize unsupported digest policy without implementing digests; regression save with all email channels off. Quiet-hours/escalations/sound preferences have no observed implementation consumer. | Existing normalization repair: optional email opt-out and unsupported digest/quiet-hours disabling covered by isolated validation; see current API/browser rerun result. |
| APP-07 | Medium | `useQuickActionPrefs::seed`, `AdminQuickActionsPage` | Fresh browser shows invented historical Create Order/Add Student use timestamps. Expected empty usage history; actual synthetic activity presented as personal history. Remove fabricated usage; test empty history and actual usage recording. Defaults for favorites are ordinary UI configuration. | Existing repair: no fabricated recent-use history; actual-use hook regression PASS. Default favorites are legitimate UI configuration. |
| APP-08 | Medium | Super Admin wallet/referral/redemption KPIs and wallet detail ledger | Fail corresponding stats/transactions API. Expected unavailable state; actual zero counters or no-transactions result. Add independent error-state regressions, preserving successful zeros. | Existing mitigation: independent failed KPIs hide values and genuine zeros remain; isolated and financial suite coverage PASS within scope. Other consumers remain PARTIAL. |
| APP-09 | Medium | NotificationCenter and Super Admin notification mutation handlers | Force mark/delete/read-all request failure. Expected user error; actual rejected promise without catch/toast. Add focused failed-action regression. | Existing notification failure handling: rendered handler regression PASS; notification API/browser suite status below. |
| APP-10 | Medium | `SalesService::batches`, customer/enrollment controls | Open upcoming batch selector. Expected real scheduled availability; actual eight generated Mondays and fixed 09:00 copy. Treat synthetic schedule as incomplete, not real availability; vendor/scheduling contract required. | PARTIAL. Generated Monday options are labeled as choices; genuine LMS availability/scheduling remains BLOCKED. Fixed sales-detail 09:00 claim removed in APP-16. |
| APP-11 | Medium | `useSalesTerms`, customer picker | Fail metadata/customer API. Expected error/disabled submission; actual default rates/terms or endless skeleton. Guard unverified metadata and test retries. | Existing customer/metadata error guards and retries: isolated regressions PASS; sales API/browser persistence covered within suite scope. |
| APP-12 | Medium | Learner payments/latest-100 selector and KPI | Account has more than 100 payments. Expected lifetime totals/full search; actual first 100 only while KPI says Total Spent. Implement server-backed pagination/totals or qualify the visible range; regression beyond 100 records. | Latest preserved working-tree fix reads transaction pages up to 50 × 100 records, retaining total so a capped display is qualified. Three-page/250-record regression PASS; beyond-cap and real browser acceptance remain bounded by the stated test scope. |
| APP-13 | Low | `Header::UserMenu`, header search, sales course sort, email preference copy | My profile has no action; header record-search copy only searches navigation; popular sort is alphabetical; member email descriptions imply coupling contrary to independent channel policy. Fix destinations/copy/unsupported choice and test. | Existing destination/copy/unsupported-sort corrections: focused regressions PASS; individual inventory-wide navigation acceptance remains PARTIAL. |
| APP-14 | Low | `LmsIntegrationService::learnerAccess` | Failed/unmapped/unknown access promises support is notified, with no corresponding notification route. Expected explicit unconfirmed access and contact instruction; actual misleading automatic-notification claim. Fix copy/error states; test failure states. | Existing honest unavailable/unconfirmed access copy: source and isolated regressions PASS; see corrected mock-provider API/browser results. Real provider BLOCKED. |
| APP-15 | Medium | Deployment docs/mail UI retention and retry copy | Docs recommend deleting migration history and promise no duplicate sends; UI claims contents/links never kept and retry goes out in a minute. Expected forward-only history and qualified retention/queue semantics. Correct demonstrated claims; no applied migration edits. | Existing forward-only deployment/retention/retry documentation repair. Real deployment/scheduler/retention acceptance BLOCKED. |
| APP-16 | Medium | Sales EnrollmentDrawer::Body and shared EnrollmentProgress | Open a completed/active sales enrollment without provider confirmation. Expected unavailable provider metrics; actual hardcoded Starts 09:00, Issued and local percentage/day display. Remove unverified presentation; rendered component regression required. | Repaired summary/progress presentation in this session; actual rendered regression PASS. Backend activity/milestones and other local learning views remain APP-02 work. |
| APP-17 | Medium | ActivityTimeline, navigation, format, dashboard, notification routes, vite.config | Run tsc --noEmit: 11 diagnostics from unsafe indexing, exact optional children, invalid React child/action, ignored breadcrumb props and indexed env access. Expected clean types. | Repaired known diagnostics; TypeScript PASS, 50 regressions PASS and production build PASS. Remaining lint debt separate. |
| APP-18 | Medium | Dashboard QuickActionsPanel empty-search state | Dashboard → Quick Actions → unmatched search. Expected Clear search button; actual plain object passed as React child can throw. | Real Button now clears search state; regression renders actual panel/EmptyState and invokes button handler. PASS. |
| APP-19 | Medium | SalesOrderService enrollment grouping and sales metadata | Suspend/cancel a seat whose dates imply it started. Expected commercial state to remain suspended/cancelled; prior date classification could show in progress. | Latest working-tree repair preserved; seven actual PHP service checks and metadata regressions PASS. Local progress/day authority remains APP-02. |
| APP-20 | Low | Super Admin QuickActionsPanel/useQuickActionPrefs | Toggle a favorite and reload. Expected saved choice; prior local panel state reset. | Latest working-tree repair uses a separate Super Admin storage key; actual hook reload regression PASS. Browser persistence not independently counted. |
| APP-21 | Medium | Super Admin audit-log export/time formatting | More than one API page or browser outside Pakistan. Expected full filtered export and PKT times; prior first-page/browser-zone behavior incomplete. | Latest working-tree repair pages exports with a cap warning and formats PKT; isolated real-handler/time regression PASS. Large deployed export acceptance remains. |

Repair batches were small: (1) honest sales-summary learning labels, preserving payment props; (2) formatting identified by actual HEAD comparison; (3) confirmed Clear search/type repairs. No SQL schema, applied migration, financial rule, permission or undocumented provider contract changed. All newly corrected behaviors have focused regression or static-type acceptance appropriate to their scope.

Additional source/test changes appeared in the shared working tree during execution (APP-12/19/20/21). They were preserved and validated, not reverted or claimed as newly authored here. Isolated fixtures were adapted to load the real quick-action data and new hook contract; the current full suite has 50 tests. Database/API results are attributed only to the source/scenario actually exercised, not retroactively to later changes.

## D. Dummy-content and disconnected-control register

Classes: A production synthetic business claims; B isolated test/development fixtures; C genuine successful empty/zero; D failure concealed as empty/zero/loading; E uncertain or unverified authority. Exact source/control locations are additionally indexed in the linked source inventories/subreports.

| Class | Source/function | Production impact / current disposition |
| --- | --- | --- |
| A | SalesService::batches | Eight generated Monday options; disclaimer exists, real LMS availability absent. No records deleted. |
| A, repaired | useQuickActionPrefs::seed | Historical fabricated personal use replaced by empty history and real subsequent use; focused hook regression PASS. Default favorites are valid configuration. |
| A, repaired | EnrollmentDrawer::Body / EnrollmentProgress | Fixed 09:00, certificate Issued and local progress/day claims removed from these displays; remaining learning views stay APP-02. |
| D, partially repaired | Header::NotificationMenu, NotificationBell, notification mutation handlers | Failure is distinguishable from caught-up/zero/success in focused regressions; inventory-wide proof incomplete. |
| D, partially repaired | PersonalSettings::ProfileSection, ProgrammeSettings, independent wallet/referral/redemption KPI consumers, MailSettingsService::view, sales metadata/customer forms | Current focused tests prove retry/error and genuine zero behavior in named consumers; untested fallbacks remain source-review findings. |
| E | CourseService, LearnerPortalService, SalesOrderService local learning fields | Real local DB values are not automatically fake, but do not meet LMS authority for catalog/progress/completion/certificates. |
| Incomplete | FeatureUnavailable announcements/campaign/materials pages; unsupported catalog actions and preference consumers | Honestly unavailable or disabled does not equal implemented. Agree release scope or implement tested APIs/storage. |
| B | MockLmsProvider production guard; loopback LMS/SMTP/TLS fixtures; disposable seeders | Test-only, not accepted production provider data. No working-database records classified/deleted. |
| C | Successful empty/zero API/query responses | Legitimate state, retained and distinguished from query failure. |

## E. Test commands, results and safety evidence

The user explicitly approved the guarded disposable reset in this conversation. Only **tst_partner_platform_test at 127.0.0.1:3306** was dropped/recreated/migrated/seeded. Every run created a fresh temporary MariaDB data directory and refused an occupied/unknown port; listener PID/address plus @@datadir/port were verified before application SQL. The working C:/xampp/mysql/data directory was never opened. Per-suite reset logs positively name the target. Disposable fixture credentials/configuration lived in child-process environment; application .env files were not edited.

Proofs: [primary](primary-isolated-mariadb-proof.json), [remaining primary batch](remaining-isolated-mariadb-proof.json), [enrollment/race rerun](enrollment-rerun-isolated-mariadb-proof.json), [corrected browser/API rerun](corrected-rerun-isolated-mariadb-proof.json), and [final API-only follow-up](isolated-mariadb-proof.json). Data/log directories are retained as evidence. Application test servers used PHP :8001 and Vite :2027 with explicit proxy target :8001; working ports :8000/:2026 were refused. The API-only follow-up starts/stops its own PHP PID and no browser/Vite. Local mock SMTP/LMS ports are test fixtures; no real payment/mail/LMS provider acceptance is inferred.

Upload/browser tests also wrote fixture files and logs under api/storage. The retained [filesystem effects register](test-filesystem-effects.json) lists timestamps/paths/sizes without deleting or automatically reclassifying pre-existing storage. A shared SQL-data isolation guarantee does not imply filesystem storage was unchanged. Timestamp overlap alone is not proof of exclusive test ownership.

Final [server cleanup proof](test-server-cleanup-proof.json) verifies that no listeners remain on any of the ten test ports. The final API refresh passed 131 sales and 91 learner assertions and reran all six action-specific PDO race scenarios successfully. The latest main matrix replaces prior results per suite rather than double-counting repeated assertions; original failures remain in the original matrix/journal.

Exact command entry points and outputs:

- npm test → 50 pass, zero fail/skip; application-unit-final.log.
- node node_modules/typescript/bin/tsc --noEmit -p . → exit 0; application-tsc-final.log.
- npm run build → exit 0; application-build-final.log.
- C:/xampp/php/php.exe -l for all rg-listed api/tests PHP files → 154 files, zero syntax failures; application-php-lint-final.log. Production seeder isolated checks also passed three groups without a DB.
- node audit/compare-head-lint.cjs → actual HEAD source via git show, same installed config; no checkout or history change; application-eslint-comparison.json. Repository lint remains failing with 494 existing errors.
- git diff --check → PASS; no commit/push.
- AUDIT_PLAYWRIGHT pointing to the available external Playwright module, node audit/browser-readonly.cjs → 20 PASS; browser-readonly-results.json. Original hydration/interception harness failures are archived separately and excluded from application failures.
- powershell -NoProfile -ExecutionPolicy Bypass -File audit/run-isolated-audit.ps1 → first three API suites completed; continuation supplied the other 49 names. Primary complete matrix: 41 PASS, 8 FAIL, 3 OBSERVATIONAL, 3424 passing/10 failed counted assertions. Original failures remain visible.
- powershell -NoProfile -ExecutionPolicy Bypass -File audit/run-isolated-audit.ps1 -Suites apienrollments -ExtraChecks → corrected fixture 119/0 plus 6 independent-PDO races/0; database-backed-enrollment-rerun.log and order-concurrency-db-results.json.
- powershell -NoProfile -ExecutionPolicy Bypass -File audit/run-isolated-audit.ps1 -Suites apinotifications,apilms,stauth,stcourses-db,storders-db,stsettings-db,stlms-db → reviewed workspace fixture/timing reruns; database-backed-corrected-rerun.log.
- powershell -NoProfile -ExecutionPolicy Bypass -File audit/run-isolated-audit.ps1 -Suites apisales,apilearnerportal -NoVite -ExtraChecks → refreshed API readback for later working-tree fixes and action-specific PDO race assertions; database-backed-current-api-followup.log.
- powershell -NoProfile -ExecutionPolicy Bypass -File audit/test-guarded-batch.ps1 → four pure harness regressions PASS: stderr, nonzero exit, logged failure despite exit zero, refused reset. No database touched; excluded from app totals.

Harness corrections are documented, not hidden: quote temp paths with spaces; explicit disposable password avoids Windows removing empty overrides; capture expected native stderr without PowerShell abort; fixture order status confirmed/payment_status paid follows migration 006; unsupported preferences normalize off; unconfirmed LMS access stays unavailable with no URL/button; current email policy copy; pause toast expiry during DB checks; permit cold navigation compilation. No application behavior was changed solely to satisfy stale tests. Original failure evidence and latest results are both retained.

| Suite | Method | Latest result | Passed | Failed | Reset proof |
| --- | --- | --- | ---: | ---: | --- |
| apitest | API/database | PASS | 115 | 0 | Exact test-schema reset proven |
| apistudents | API/database | PASS | 113 | 0 | Exact test-schema reset proven |
| apicourses | API/database | PASS | 120 | 0 | Exact test-schema reset proven |
| apienrollments | API/database | PASS | 119 | 0 | Exact test-schema reset proven |
| apiorders | API/database | PASS | 138 | 0 | Exact test-schema reset proven |
| apiaffiliates | API/database | PASS | 165 | 0 | Exact test-schema reset proven |
| apicommissions | API/database | PASS | 122 | 0 | Exact test-schema reset proven |
| apiwallet | API/database | PASS | 142 | 0 | Exact test-schema reset proven |
| apipayouts | API/database | PASS | 105 | 0 | Exact test-schema reset proven |
| apiloyalty | API/database | PASS | 106 | 0 | Exact test-schema reset proven |
| apisales | API/database | PASS | 131 | 0 | Exact test-schema reset proven |
| apireports | API/database | PASS | 126 | 0 | Exact test-schema reset proven |
| apianalytics | API/database | PASS | 55 | 0 | Exact test-schema reset proven |
| apinotifications | API/database | PASS | 96 | 0 | Exact test-schema reset proven |
| apiactivity | API/database | PASS | 27 | 0 | Exact test-schema reset proven |
| apitransactions | API/database | PASS | 132 | 0 | Exact test-schema reset proven |
| apilearnerportal | API/database | PASS | 91 | 0 | Exact test-schema reset proven |
| apisettings | API/database | PASS | 94 | 0 | Exact test-schema reset proven |
| apilms | API/database | PASS | 96 | 0 | Exact test-schema reset proven |
| apireferrals | API/database | PASS | 94 | 0 | Exact test-schema reset proven |
| apihelp | API/database | PASS | 93 | 0 | Exact test-schema reset proven |
| apisecurity | API/database | PASS | 115 | 0 | Exact test-schema reset proven |
| apiplatform | API/database | PASS | 83 | 0 | Exact test-schema reset proven |
| apimail | API/database | PASS | 86 | 0 | Exact test-schema reset proven |
| stauth | authenticated browser/database | OBSERVATIONAL | Uncounted | Uncounted | Exact test-schema reset proven |
| stteam | authenticated browser/database | OBSERVATIONAL | Uncounted | Uncounted | Exact test-schema reset proven |
| stpassword | authenticated browser/database | PASS | 55 | 0 | Exact test-schema reset proven |
| ststudents | authenticated browser/database | PASS | 47 | 0 | Exact test-schema reset proven |
| stcourses-db | authenticated browser/database | PASS | 58 | 0 | Exact test-schema reset proven |
| stenrollments | authenticated browser/database | PASS | 53 | 0 | Exact test-schema reset proven |
| storders-db | authenticated browser/database | PASS | 64 | 0 | Exact test-schema reset proven |
| staffiliates-db | authenticated browser/database | PASS | 60 | 0 | Exact test-schema reset proven |
| stcommissions-db | authenticated browser/database | PASS | 36 | 0 | Exact test-schema reset proven |
| stwallet-db | authenticated browser/database | PASS | 61 | 0 | Exact test-schema reset proven |
| stpayouts-db | authenticated browser/database | PASS | 73 | 0 | Exact test-schema reset proven |
| stloyalty-db | authenticated browser/database | PASS | 50 | 0 | Exact test-schema reset proven |
| stsales-db | authenticated browser/database | PASS | 37 | 0 | Exact test-schema reset proven |
| streports-db | authenticated browser/database | PASS | 29 | 0 | Exact test-schema reset proven |
| stanalytics-db | authenticated browser/database | PASS | 25 | 0 | Exact test-schema reset proven |
| stnotifications-db | authenticated browser/database | PASS | 25 | 0 | Exact test-schema reset proven |
| stactivity-db | authenticated browser/database | PASS | 17 | 0 | Exact test-schema reset proven |
| sttransactions-db | authenticated browser/database | PASS | 27 | 0 | Exact test-schema reset proven |
| stlearnerportal-db | authenticated browser/database | PASS | 36 | 0 | Exact test-schema reset proven |
| stsettings-db | authenticated browser/database | PASS | 40 | 0 | Exact test-schema reset proven |
| stlms-db | authenticated browser/database | PASS | 21 | 0 | Exact test-schema reset proven |
| streferrals-db | authenticated browser/database | PASS | 28 | 0 | Exact test-schema reset proven |
| sthelp-db | authenticated browser/database | PASS | 28 | 0 | Exact test-schema reset proven |
| stplatform-db | authenticated browser/database | PASS | 32 | 0 | Exact test-schema reset proven |
| stempty-db | authenticated browser/database | PASS | 105 | 0 | Exact test-schema reset proven |
| stmail-db | authenticated browser/database | PASS | 51 | 0 | Exact test-schema reset proven |
| stportals | authenticated browser/database | OBSERVATIONAL | Uncounted | Uncounted | Exact test-schema reset proven |
| stregister | authenticated browser/database | OBSERVATIONAL | Uncounted | Uncounted | Exact test-schema reset proven |

Observational scripts do not provide a complete assertion total and are not promoted to full acceptance based on exit zero. stportals printed 81/81 portal visits (21 Super Admin, 20 Admin, 13 Affiliate, 15 Sales, 12 Learner) without page errors; this does not certify all controls. Each counted browser test exercised real UI with API/network and persisted readback within its source-defined scenario. Promise.all against a single PHP server is not assumed to prove true concurrent transactions; the six independent-PDO scenarios explicitly prove waiting workers. API/browser fixture tests do not prove vendor delivery or arbitrary organization isolation.

## F. Remaining work, dependencies and estimates

Planning ranges in engineer days for one engineer familiar with this project; provider waiting time, a new tenancy architecture and large missing modules are excluded. A global percent complete would be misleading.

| Priority / dependency | Work remaining | Acceptance | Estimate |
| --- | --- | --- | --- |
| P0 / vendor docs + nonproduction LMS tenant | Documented adapter; authoritative sellable catalog/schedule, enrollment confirmation, progress and certificates; eliminate remaining local authoritative claims | Vendor-sourced or explicitly unavailable; unknown outcomes investigated without blind resend; sandbox readback | 6–12 days after contract review |
| P0 / architecture decision | Define single-platform owner boundary versus organization tenancy | Written scope plus API/SQL cross-boundary tests; separate estimate for new tenancy | 1–2 days to define/test |
| P0 / current suite evidence | Verify financial/role boundary cases outside current scenarios, including deployed-worker concurrency | Reproducible failures fixed with focused regressions; ledger/readback reconciliation and no duplicate money | 1–4 days depending on demonstrated defects |
| P1 / approved staging + SMTP credentials + recipient | Worker/scheduler deployment, retention/ambiguous delivery investigation and mailbox reset-token/preference acceptance | Real approved recipient receives mail; expiry/single use/session revocation; no automatic resend after unknown delivery | 2–4 days plus infrastructure |
| P1 / full control matrix | Remaining individual controls, direct URLs, back/forward, filters/paging, exports, mobile/error states | Per-control executed evidence and persisted reload; source inventory is not substituted for testing | 3–6 days |
| P1 / lint debt | Existing 494 errors/17 warnings | Clean lint or explicit release exception; no new findings | 2–4 days |
| P2 / agreed release scope | Beyond-cap payment-history/aggregate acceptance, unsupported preference consumers, unavailable announcements/campaign/materials | Tested endpoint/storage/permissions or clearly excluded/disabled agreed scope | 1–3 days for known small gaps; large modules separately scoped |

Known remaining coding/verification estimate: **16–35 engineer days**, plus vendor/infrastructure waiting time, new tenancy and larger unavailable modules. Completed type/build and guarded execution reduce the earlier preliminary estimate; remaining exhaustive control coverage and real-provider work are not claimed complete.

## G. Release decision and exact next actions

**Blocked: architecture/provider authority and acceptance gates remain.** Next: resolve current failed reruns if any; obtain vendor API documentation/auth/idempotency contracts and a nonproduction tenant; confirm tenancy boundaries; provide a designated staging server, approved SMTP account and test recipient; complete remaining control-level and deployed-worker acceptance. Keep existing business data and forward-only migration history intact. Do not enable an undocumented adapter or claim production readiness from local mock-provider success.
