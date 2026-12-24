# TST Partner Platform — project completion and pending work

Date: 10 October 2026, 20:20 (Asia/Karachi). Audit only: no application code was changed for this
report.

**Repository state.** Branch `main`, HEAD `654725a`. The working tree has 75 tracked files modified
and 113 untracked files. Nothing was committed, pushed, reset, stashed, cleaned or deleted.

**Not done during this audit:**

- no connection to the working database or the running test database;
- no migration, seeder, reset, mail worker, financial job or scheduler installer;
- no email or LMS request;
- no secrets read.

**Evidence base, in order of strength:**

1. Fresh results produced for this report:
   - `npm test`;
   - TypeScript;
   - PHP lint;
   - an ESLint comparison against HEAD, run from a scratch copy so the existing evidence files were
     not overwritten.
2. A database-backed API run, made today by another session against the isolated test database
   `tst_partner_platform_test`, on a temporary MariaDB data directory with the reset guard. It was
   **still in progress** when this report was written; results are read from `audit/out/*.out`.
   No `api/` file changed after that run started (19:15), so its results validate the current
   backend.
3. Browser end-to-end suites from 9 October. **37 of 732 frontend files changed after that run**
   (listed in §9), so browser evidence for those modules is stale.
4. Source inspection, including spot checks of every defect disposition in the other reports
   (§5–§7). Earlier reports were treated as leads, not facts.

## 1. Executive summary

- **Code implementation: ~71%** (weighted).
- **Verified end to end: ~34%** (weighted).
- **External integrations verified: 0 of 3.**
- **Not ready for staging sign-off or production.**
- The backend is substantially built. 19 API/database suites have finished against the current
  backend: **1,971 assertions passed and 3 failed**, and all 3 failures are outdated test
  expectations (§9). One more suite stopped on an invalid test fixture. Financial cores (orders,
  payments, commissions, wallets, payouts, loyalty, sales) are API-verified, as is the internal LMS
  sync against a fake LMS.
- What is missing falls into four groups:
  1. **External dependencies:** the real LMS (no API documentation), real SMTP, scheduler, staging
     server.
  2. **Re-verification** of 37 recently edited screens.
  3. **A small set of open defects.**
  4. **Advertised-but-unbuilt features:** announcements, campaigns, marketing materials, 2FA,
     digests.
- The single largest gap: the **LMS is not the source of courses, progress or certificates.**
  Courses are a local catalogue, and learner progress and certificates come from local fields.
  This is blocked on vendor documentation.

## 2. How the percentages are calculated

**Feature inventory.** There are 128 required features in 21 modules, listed in §4. “Required” means:
the platform's evident scope plus your written requirements (LMS authority, SMTP, staging). Features
the UI explicitly advertises as “not available yet” are **included** as not implemented. Pure
navigation layouts and redirects are not counted.

**Statuses:**

| Status | Meaning |
| --- | --- |
| C | Complete: API/database suite passed on current code **and** a browser suite passed with no later change to that module's screens. |
| U | Unverified: implemented and connected, but the current version lacks one of those two proofs. |
| P | Partial: works, but important behaviour is missing or wrong. |
| M | Mocked/static data presented as real. |
| X | Broken: fails its intended operation. |
| B | Blocked by an external dependency. |
| N | Not implemented. |

**Measures:**

- **Verified completion** = C ÷ total.
- **Code implementation** = (C + U + ½P) ÷ total.

These are separate measures and are not combined.

**Module weights** reflect business criticality; they are a judgement, so the overall figures are
**provisional**:

| Weight | Modules |
| --- | --- |
| 10 each | orders/payments, LMS |
| 8 | wallets/payouts |
| 7 | authentication |
| 6 each | enrollments, commissions, affiliates, sales |
| 5 each | courses, learner portal |
| 4 each | students, reports, mail, deployment |
| 3 each | team, loyalty, notifications |
| 2 each | support, settings |
| 1 each | Super Admin dashboard, Admin dashboard |

**Totals.** Unweighted: 42 C, 47 U, 6 P, 1 M, 0 X, 22 B, 10 N (128). That gives a verified
completion of **32.8%** and code implementation of **71.9%**. Weighted: **≈34% verified** and
**≈71% implemented**.

| Measurement | Result |
| --- | --- |
| 1. Code implementation | **≈71%** weighted (72% unweighted) |
| 2. Functional verification (end to end, current code) | **≈34%** weighted (33% unweighted). The backend alone is far higher: 17 of 21 modules have a passing API/database suite today |
| 3. External integrations verified | **0 of 3**: real LMS (no adapter, no documentation), real SMTP delivery, scheduler/worker. The SMTP and scheduler *code* exists; the LMS adapter does not |
| 4. Staging readiness | **5 of 20** staging-gate items pass (build, tests, PHP lint, ESLint no-regression, TypeScript clean). The other 15 need staging resources or approvals (`STAGING_GATE.md`) |
| 5. Production readiness | **Not ready.** None of the production blockers in §11 is cleared |

## 3. Module progress

| # | Module | Weight | Features | C | U | P | M | B | N | Verified | Implemented | Confidence |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| M1 | Authentication, sessions, security | 7 | 10 | 4 | 4 | 0 | 0 | 1 | 1 | 40% | 80% | High (apitest 115/0) |
| M2 | Team, roles, permissions | 3 | 5 | 4 | 1 | 0 | 0 | 0 | 0 | 80% | 100% | High |
| M3 | Super Admin dashboard and quick actions | 1 | 3 | 0 | 1 | 1 | 0 | 0 | 1 | 0% | 50% | Medium |
| M4 | Admin/Manager dashboard and activity | 1 | 3 | 0 | 3 | 0 | 0 | 0 | 0 | 0% | 100% | Medium |
| M5 | Students | 4 | 5 | 4 | 1 | 0 | 0 | 0 | 0 | 80% | 100% | High (apistudents 113/0) |
| M6 | Courses (catalogue) | 5 | 6 | 2 | 1 | 0 | 0 | 3 | 0 | 33% | 50% | High |
| M7 | Enrollments | 6 | 5 | 1 | 1 | 1 | 0 | 1 | 1 | 20% | 50% | Medium (API suite aborted on a fixture) |
| M8 | External LMS | 10 | 10 | 0 | 5 | 0 | 0 | 5 | 0 | 0% | 50% | High that it is blocked |
| M9 | Orders, payments, transactions | 10 | 8 | 5 | 2 | 0 | 0 | 0 | 1 | 63% | 88% | High (apiorders 138/0, apitransactions 132/0) |
| M10 | Affiliates and referrals | 6 | 7 | 0 | 4 | 0 | 0 | 0 | 3 | 0% | 57% | Medium (apiaffiliates 165/0; browser had 2 timeouts) |
| M11 | Commissions | 6 | 5 | 4 | 0 | 0 | 0 | 1 | 0 | 80% | 80% | High (apicommissions 122/0) |
| M12 | Wallets, payouts, reconciliation | 8 | 7 | 2 | 3 | 0 | 0 | 1 | 1 | 29% | 71% | High (apiwallet 142/0, apipayouts 105/0) |
| M13 | Sales agents | 6 | 9 | 4 | 3 | 1 | 1 | 0 | 0 | 44% | 83% | High (apisales 131/0) |
| M14 | Loyalty and rewards | 3 | 6 | 3 | 2 | 0 | 0 | 1 | 0 | 50% | 83% | High (apiloyalty 106/0) |
| M15 | Reports, analytics, exports | 4 | 5 | 2 | 2 | 1 | 0 | 0 | 0 | 40% | 90% | Medium (file contents unchecked) |
| M16 | Notifications | 3 | 5 | 1 | 2 | 0 | 0 | 1 | 1 | 20% | 60% | Medium |
| M17 | Support and help | 2 | 3 | 1 | 2 | 0 | 0 | 0 | 0 | 33% | 100% | Medium (apihelp not yet run today) |
| M18 | Learner portal | 5 | 8 | 2 | 2 | 1 | 0 | 3 | 0 | 25% | 56% | High (apilearnerportal 91/0) |
| M19 | Email and SMTP | 4 | 6 | 0 | 4 | 0 | 0 | 2 | 0 | 0% | 67% | Medium (apimail pending; 21 unit scenarios pass) |
| M20 | Settings (account and platform) | 2 | 4 | 0 | 3 | 0 | 0 | 0 | 1 | 0% | 75% | Medium (apisettings 94/0) |
| M21 | Deployment and operations | 4 | 8 | 3 | 1 | 1 | 0 | 3 | 0 | 38% | 56% | High |
| | **Total** | **100** | **128** | **42** | **47** | **6** | **1** | **22** | **10** | **≈34% weighted** | **≈71% weighted** | Provisional |

## 4. Feature inventory

Evidence key: **API** = API/database suite on current code today (assertions passed/failed);
**BR** = browser suite on 9 Oct; **UI changed** = module screen edited after that run.

**M1 — Authentication**
- C:
  - sign-in and sign-out per portal (API apitest 115/0; BR stauth);
  - session lifetime, idle timeout, remember-me, revocation (apitest);
  - forced and self password change with policy (apitest; BR stpassword 55/0);
  - portal and role route guards (BR stauth).
- U:
  - sign-in throttling and sign-up caps (apisecurity not yet run today);
  - CSRF and origin enforcement (same);
  - public learner and affiliate registration (stregister / apiplatform not run today);
  - forgot/reset password: 21 unit scenarios pass; apimail not yet run today; stmail-db last passed
    the reset flow on 9 Oct.
- B: real reset-email delivery (SMTP).
- N: two-factor authentication (advertised, disabled).

**M2 — Team.**
- C: team CRUD and status; roles and permission grants; administrator password reset; departments.
- U: organisation or tenant isolation. There is no tenancy model; the requirement needs a decision.

**M3 — Super Admin dashboard.**
- U: KPIs and charts (API apianalytics 55/0; UI changed).
- P: quick-action favourites and recent use are kept only in component state and lost on reload
  (ADM-14).
- N: announcements.

**M4 — Admin dashboard.**
- U: KPIs (API apianalytics; no current browser run); activity feed (API apiactivity 27/0; BR
  stactivity 17/0; `ActivityTimeline` edited); quick-actions page (fabricated history removed;
  unit-tested only).

**M5 — Students.**
- C: list, search, filters and paging; create, edit, profile, status, archive; groups; CSV import
  (API apistudents 113/0; BR ststudents 47/0).
- U: export file contents.

**M6 — Courses.**
- C: local commercial course CRUD, status and duplicate; categories and instructors (API apicourses
  120/0).
- U: course images (the browser image check failed on 9 Oct and was not reproduced since).
- B:
  - import courses from the LMS as the source of truth;
  - LMS title, description and availability shown as authoritative;
  - preventing the sale of courses not linked to the LMS, or unavailable there.

**M7 — Enrollments.**
- C: activation when an order is paid (API apiorders).
- U: staff lifecycle — create, edit, activate, suspend, complete, cancel. The API suite stopped on an
  invalid fixture, and the browser run had 1 timeout.
- P: staff-set progress and completion are still shown as learning results (not LMS-sourced).
- B: progress and completion from the LMS.
- N: study-nudge sending (draft only).

**M8 — External LMS.**
- U:
  - provider settings and encrypted key;
  - internal course mapping;
  - learner-to-LMS-account mapping including conflicts;
  - paid-only enrollment sync with explicit confirmation;
  - ambiguous/unknown handling with confirmed retry.

  All of these have 18 unit scenarios and 6 HTTP tests. apilms against the fake LMS passed 94 and
  failed 2; both failures expect the old “setting up” learner wording replaced by P09. Section 9b
  (confirmation only, no duplicates, the 409 verification gate, the logged confirmation) passed.
  They stay U because the LMS screens changed after the last browser run.
- B:
  - the real TST LMS adapter;
  - live catalogue fetch with paging;
  - progress, completion and certificates;
  - reconciling existing enrollments against the LMS;
  - real-LMS staging verification.

**M9 — Orders and payments.**
- C:
  - order CRUD, items and pricing;
  - payment confirm, fail and cancel (fresh row locks and conditional updates are present);
  - refunds;
  - enrollment from a paid item;
  - transactions list and detail (API apiorders 138/0, apitransactions 132/0; BR storders 64/0,
    sttransactions 27/0).
- U: export file contents; real concurrent transitions (repaired in source, never run concurrently
  on a real database).
- N: an idempotency key for refunds.

**M10 — Affiliates and referrals.**
- U: application approve/reject/suspend; links and click tracking; referral attribution and review;
  affiliate portal dashboard and performance. The API suite apiaffiliates passed 165/0; apireferrals
  was not yet run today; the browser had 2 timeouts; the Super Admin referrals screen changed.
- N: marketing materials; campaigns; two-tier and learner referral rewards.

**M11 — Commissions.**
- C: calculation from orders and rules; rules CRUD and preview; approve, reverse and adjust; release
  after the validation period (API apicommissions 122/0; BR stcommissions 36/0).
- B: scheduled release job installed.

**M12 — Wallets and payouts.**
- C: partner wallet and payout portals; reconciliation (CLI and API).
- U: Super Admin wallet balances and ledger, adjustments and holds, payout lifecycle (APIs pass;
  Super Admin wallet and payout screens edited today).
- B: scheduled reconciliation and backup jobs.
- N: automatic payouts and tax.

**M13 — Sales agents.**
- C: leads pipeline, conversion and follow-ups; commissions, wallet and payouts; performance and
  targets; staff management of agents (API apisales 131/0; BR stsales 37/0).
- U: customers and enroll, order creation, settings (all edited today).
- P: sales enrollments view shows a suspended seat as “in progress” (P10).
- M: “batch” start dates are generated Mondays (`SalesService::batches`), now labelled as proposed
  dates.

**M14 — Loyalty.**
- C: earning rules and automatic earning; reward catalogue; learner redemption (API apiloyalty
  106/0; BR stloyalty 50/0).
- U: Super Admin member points and redemption screens (edited today).
- B: scheduled expiry job.

**M15 — Reports and analytics.**
- C: analytics; reconciliation report (API apianalytics 55/0, apireports 126/0).
- U: reports overview (edited); CSV/XLSX/PDF export contents (generated by the API; contents not
  validated).
- P: audit-log export (ADM-15, §6).

**M16 — Notifications.**
- C: event-driven in-app notifications (API apinotifications 95 pass).
- U: notification centre and bell (edited today); preferences (1 failing assertion is an outdated
  test, §9).
- N: quiet hours, sound, escalations, digests (honestly disabled).
- B: follow-up reminder job installation.

**M17 — Support.**
- C: help content.
- U: requests, threads and attachments; staff inbox (apihelp not yet run today; BR sthelp 28/0).

**M18 — Learner portal.**
- C: dashboard and orders (API apilearnerportal 91/0; BR stlearnerportal 36/0).
- U: my courses and launch gating; profile and settings (both edited).
- P: payment history is capped at the latest 100, now labelled as such (P11).
- B: LMS certificates; LMS progress; course catalogue (browse disabled pending LMS).

**M19 — Email.**
- U:
  - SMTP settings, encryption and connection test;
  - outbox queue, retries and retention;
  - transactional templates and events;
  - delivery-unknown review UI (filter and Message-ID added).

  These have 21 unit scenarios and 4 loopback SMTP tests; apimail was not yet run today; the panel
  was edited.
- B: real-provider delivery; mail worker scheduled.

**M20 — Settings.**
- U: account preferences per portal (API apisettings 94/0; UIs edited); editable platform settings
  (apiplatform not yet run today); programme reference values (edited).
- N: unsupported controls (SMS, locale, maintenance mode, …).

**M21 — Deployment.**
- C: forward-only migrations with the `--fresh` guard (28 guard checks); production seeder
  preflight; read-only readiness check.
- U: backup and restore rehearsal.
- P: lint debt (495 legacy ESLint errors; TypeScript now clean).
- B: schedulers installed (none registered on this machine); staging environment; new empty
  production database.

## 5. Mock and static content (confirmed in current code)

| Severity | Location | Finding | Status |
| --- | --- | --- | --- |
| Medium | `api/app/Services/SalesService.php:216` `batches()` | Eight generated Monday dates offered as start options; no real schedule exists | Open. Now labelled “proposed commercial start dates”; LMS schedule BLOCKED |
| High (authority) | `LearnerPortalService::certificates():189`, `ENROLLMENT_COLUMNS:28` (`e.progress`, `certificate_code`) | Learner progress, completion and certificates come from local staff-set fields | Open; BLOCKED on LMS documentation. These are real records, not fake ones, but are not LMS-authoritative |
| Low | Development-only `MockLmsProvider`, `?mock=` previews | Guarded by `APP_ENV != production` / `import.meta.env.DEV` | Correctly isolated; relies on a correct production `APP_ENV` |

Fixed and verified in source: `useQuickActionPrefs` no longer seeds fabricated recent-use history;
the batch picker no longer claims “09:00”; Browse Courses is disabled with a “Course catalog
unavailable” explanation. No fabricated financial KPI or table dataset was found.

## 6. Broken or misleading controls, routes and forms (confirmed in current code)

| ID | Severity | File / function | Reproduce | Expected vs actual |
| --- | --- | --- | --- | --- |
| ADM-15 | Low | `src/routes/_shell.audit-logs.index.tsx:66` (`toLocaleString` without a timezone), `:79` header “Time (PKT)”, `:142` Export of the loaded `logs` only | Open Audit Logs from a browser outside Pakistan, search with more than 25 results, click Export | Times are labelled PKT but formatted in the browser's zone; only the current page is exported without saying so |
| P10 | Medium | `SalesOrderService::enrollmentRows()` (no `suspended` mapping) | Suspend an active seat started in the past; open the sales agent's Enrollments | Shown as “in progress” instead of suspended |
| ADM-14 | Low | `_shell.dashboard.index.tsx` quick actions | Favourite an action, reload | Favourites and last-use reset; no persistence and no notice |
| P11 | Medium (mitigated) | `useStudentPayments` page size 100 | Learner with more than 100 payments | Totals and filters cover the latest 100 only (now labelled); full server-side paging and totals missing |
| — | Info | `FeatureUnavailable` routes: `_shell.announcements.index.tsx`, `admin._shell.announcements.index.tsx`, `admin._shell.affiliates.materials.tsx`, `affiliate._shell.campaigns.index.tsx` | Open the page | Honest unavailable screens; the features are not built |

Verified fixed in current source (from earlier reports):

- SA header “My profile” item removed;
- refresh toasts that claimed success removed;
- recent-exports error state added;
- mail “Needs delivery review” filter plus Message-ID display;
- unsupported notification controls disabled with notes;
- payment/order transitions lock and re-check state.

No confirmed broken route was found. A browser pass over all 147 public paths has not been done.

## 7. Database and API disconnections

- **No frontend module uses mock data instead of its API.** All 84 page entry points in the
  Admin/Super Admin inventory, and the partner and learner portals, call the centralized API
  layer (source inventory in `application-routes.json`).
- **GET requests with side effects.** `CommissionService::releaseDue()` runs from 24 call sites
  (lists, wallets, transactions). Opening financial pages can credit wallets. This is intended
  “lazy release” behaviour, but it means no financial page is a safe read. Test only on disposable
  databases.
- **Concealed failures remaining (minor):** recorded as fixed in isolated tests for the bells,
  settings, KPIs, ledger, exports and sales forms. Remaining P06 consumers of
  `useSalesPreferences` defaults were not re-audited screen by screen.
- **The LMS integration is not switched on anywhere.** The working database has no LMS rows.
  Migration 022 (needed before it is) is **not applied to the working database**.

## 8. External LMS gaps (blocked on vendor documentation and a non-production tenant)

| Requirement | State |
| --- | --- |
| Courses fetched from the LMS API | **No.** Only the internal `listCourses` interface plus a test-only mock. No TST LMS adapter |
| TST courses mapped to LMS course ids | Yes, internally (`lms_course_map`); verified with the mock only |
| Learners mapped to LMS accounts, conflicts handled | Yes, internally; 18 unit scenarios |
| Enrollment sent only after payment authorization | Yes; pending orders never sync |
| Success requires explicit LMS confirmation | Yes (`active`/`enrolled` only) |
| Failed and ambiguous sync handled safely | Yes: `failed` / `unknown`, no automatic resend, confirmed retry |
| Progress and certificates from the LMS | **No.** The interface has no such operations; local fields are used |

Work blocked by this dependency:

| Item | Estimate |
| --- | --- |
| Adapter from documentation, with contract tests | 4–8 days |
| Course import and LMS-authoritative catalogue display | 3–5 days |
| Preventing sale/activation of unmapped or unavailable courses (changes order behaviour; needs order regression tests) | 2–3 days |
| Progress, completion and certificates from the LMS, and retiring local learning claims | 3–6 days, depending on what the API offers |
| Reconciling existing enrollments | 1–2 days |
| Staging verification with test learners | 2–4 days |
| **Total** | **≈15–28 days after documentation and sandbox access arrive** |

## 9. Tests: coverage, results and staleness

| Layer | Command / source | Result (current) |
| --- | --- | --- |
| Unit/service (Node + PHP harnesses) | `npm test` | **45/45 pass** (this report). Covers mail, LMS reconcile/HTTP, reset guard, order transitions, partner/learner and admin UI regressions, dashboards |
| PHP syntax | `php -l` on `api/` and `tests/` | **153 files, 0 failures** |
| TypeScript | `tsc --noEmit -p .` | **0 errors** (the 11 legacy errors were fixed by another session today) |
| ESLint vs HEAD | Scratch copy of `audit/compare-head-lint.cjs` | HEAD 497 errors / 17 warnings; working tree **495 / 17**; **0 new**, 512 unchanged, 2 removed. Legacy debt remains |
| Build | `npm run build` | Not rerun for this report. Last recorded pass: `audit/application-build-final.log` (another session) |
| API + database (isolated test DB, guarded reset) | Other session's run, `audit/out` | Passed: apitest 115, apistudents 113, apicourses 120, apiorders 138, apiaffiliates 165, apicommissions 122, apiwallet 142, apipayouts 105, apiloyalty 106, apisales 131, apireports 126, apianalytics 55, apiactivity 27, apitransactions 132, apilearnerportal 91, apisettings 94 (**1,782 passed, 0 failed**). **apinotifications 95/1**: the failure is an outdated expectation; quiet hours are now forced off (`NotificationService.php:877`). **apilms 94/2**: both failures expect the old “setting up” learner note replaced by P09 (failed sync now reports “unavailable — contact support”). Together: **1,971 passed, 3 failed — all 3 outdated expectations**. **apienrollments aborted**: the fixture inserts `orders.status='paid'`, which the schema rejects; a test defect. **Not yet run when written:** apireferrals, apihelp, apisecurity, apiplatform, apimail |
| Browser end to end | 9 Oct run | 25 suites with results (most 0 failures; one LMS check stopped by a fixture). **Stale** for modules whose screens changed (§4). Not rerun on current code |
| External provider | — | **None.** No real LMS, SMTP, inbox or bounce verification |
| Scheduler / deployment | — | **None.** No tasks registered; no staging server |

**Frontend files changed after the last browser run (37):**

- **LMS and mail:** `api/lms.ts`, `api/mail.ts`, `hooks/useLms.ts`, `hooks/useMail.ts`, the LMS admin
  page, meta file and sync card, `MailSettingsPanel`.
- **Notifications:** bell, centre and drawer.
- **Admin settings and reports:** `ReportsOverview`, `NotificationSettings`, `PersonalSettings`,
  `ProgrammeSettings`.
- **Member settings:** affiliate, sales and learner settings pages.
- **Sales agent:** `CustomerActions`, `EnrollmentDrawer`, `EnrollmentProgress`,
  `CreateOrderDrawer`, `useSalesPreferences`.
- **Learner:** `MyCoursesPage`, `StudentPaymentsPage`.
- **Shared:** `ActivityTimeline`, `Header`, `navigation.ts`, `useQuickActionPrefs`, `format.ts`.
- **Super Admin routes:** dashboard, loyalty points, loyalty redemptions, notifications, payouts,
  referrals, wallets.

## 10. Security and data-integrity issues

1. **No multi-tenant model.** Isolation is staff permissions plus owner scoping only. A decision is
   needed on whether organisation isolation is a requirement.
2. **Financial GETs mutate.** See §7. Every authenticated test must use a disposable database.
3. **Concurrency of order and payment transitions is unverified on a real database.** The source
   repair (row locks plus conditional updates) is present; a real concurrent test is outstanding.
4. **Refunds have no idempotency key.** A retried partial refund relies on locked re-checks only.
5. **`migrate.php --fresh` is guarded** (exact test database name plus confirmation). The guard is
   tested and in place.
6. **The mock LMS and dev previews depend on a correct production `APP_ENV`.** Covered by the
   readiness check.
7. **Secrets:** the mail and LMS keys are encrypted and separate. Neither is configured in any
   verified environment.

## 11. Production blockers

1. LMS vendor API documentation and a non-production tenant; then the adapter and the authority
   transition (§8).
2. A staging server with a new empty database, `MAIL_ENCRYPTION_KEY`, an https `APP_FRONTEND_URL`,
   an approved SMTP account and test mailbox, and scheduler installation (`STAGING_GATE.md`
   G1–G14).
3. A complete database-backed and browser re-run on current code. This includes the 6 API suites
   not yet run, the stale tests fixed, and browser suites for the 37 changed files.
4. A real-database concurrency test of order and payment transitions.
5. Migration 022 applied in every environment before the LMS is enabled.
6. A release-policy decision on 495 legacy ESLint errors.
7. A scope decision on advertised-unavailable features: announcements, campaigns, materials, 2FA,
   digests, maintenance mode.
8. A tenancy decision.

## 12. Prioritized roadmap

| ID | Task | Module | Priority | Depends on | Acceptance | Effort | External block? | Tests |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| T01 | Finish the guarded API run; fix stale tests (apinotifications quiet hours, apilms “setting up” wording ×2, apienrollments fixture, stpayouts / stmail copy) | All | P0 | Reset approval (exists in the other session) | All 22 API suites pass on current code | 1–2 d | No | API/database |
| T02 | Browser re-run for the 37 changed files and the remaining run-all suites | All UI | P0 | T01 | All browser suites pass; failures triaged | 1–2 d | No | Browser |
| T03 | Real concurrent order/payment transition and refund-retry test | M9 | P0 | T01 | One valid transition; no double refund or ledger drift; reconciliation clean | 2–3 d | No | DB concurrency |
| T04 | Fix P10 (suspended seat mapping) and ADM-15 (audit export zone and scope) | M13, M15 | P1 | — | Correct status; export labelled and complete or scope stated | 1 d | No | Unit + browser |
| T05 | Learner payments: server-side paging, filters and lifetime totals (P11) | M18 | P1 | — | Totals correct beyond 100 rows | 1–2 d | No | API + browser |
| T06 | Persist SA quick-action preferences or state the session scope (ADM-14) | M3 | P2 | — | Reload keeps favourites, or a visible notice | 0.5 d | No | Unit |
| T07 | Staging environment: new database, keys, https URL, readiness check green | M21 | P0 | Infrastructure | `mail-readiness.php` shows no FAIL lines | 2–3 d | **Yes** (server) | Readiness |
| T08 | SMTP staging verification: connection, acceptance, inbox, bounce; reset and invitation flows | M19, M1 | P0 | T07 + approved SMTP and mailbox | Gate G6–G9 pass | 1–2 d | **Yes** | Manual + apimail |
| T09 | Install one scheduler; log rotation; backup and restore rehearsal | M21 | P0 | T07 | G10–G12 pass | 1–2 d | **Yes** | Manual |
| T10 | LMS adapter from documentation, plus contract tests | M8 | P0 | LMS docs + sandbox | Only documented operations; sandbox contract tests pass | 4–8 d | **Yes** | Contract + apilms |
| T11 | Course import, LMS-authoritative display, sale guard for unmapped or unavailable courses | M6, M8, M9 | P0 | T10 + product sign-off | Only LMS-available courses sellable; order regressions pass | 5–8 d | **Yes** | API + browser |
| T12 | Progress, completion and certificates from the LMS; retire local learning claims | M7, M18 | P1 | T10 (API capability) | Learner views show LMS data or “unavailable” | 3–6 d | **Yes** | API + browser |
| T13 | Apply migration 022 everywhere before enabling; enable on staging | M8 | P0 | T07, T10 | `unknown` status supported | 0.5 d | Partly | Readiness |
| T14 | Real-LMS staging verification with test learners | M8 | P0 | T10–T13 | LMS checklist S1–S14 pass | 2–4 d | **Yes** | Manual |
| T15 | Legacy lint debt cleanup, or a recorded release exception | M21 | P2 | — | ESLint clean or exception signed | 2–4 d | No | Lint |
| T16 | Scope decisions, then build or remove: announcements (3–5 d), campaigns (3–5 d), materials (2–4 d), 2FA (3–5 d), digests and quiet hours (2–4 d), maintenance mode (1–2 d), refund idempotency (1 d) | Various | P2 | Product decision | Built with tests, or removed from the advertised scope | 15–26 d if all are built | No | Full stack |
| T17 | Tenancy decision; if required, organisation model | M2 | P1 | Decision | Written boundary, or tested organisation scoping | 1–2 d (decision) / separate estimate | No | API |
| T18 | Production cutover: new DB init, owner, monitoring, go-live checks | M21 | P0 | All P0 | Production checklist signed | 2–3 d | **Yes** | Manual |

## 13. Remaining effort

Planning ranges for one engineer familiar with the code. **Waiting time for vendors, infrastructure
and approvals is excluded.** The LMS figures are uncertain until the documentation is seen.

| Estimate | Tasks | Effort |
| --- | --- | --- |
| **A. Minimum safe staging candidate**, with the LMS integration *off* and SMTP on | T01–T05, T07–T09 | **≈10–17 engineer-days** |
| **B. Finish all identified functionality** | A + T06, T10–T13, T15, T17 decision; T16 counted separately | **≈30–50 days** without T16; **≈45–75 days** if every advertised-unavailable feature is built |
| **C. Staging verification and production deployment** | T08, T09, T14, T18, plus a full regression on staging | **≈8–14 days** after B's code work. LMS staging (T14) can only start once the vendor provides a sandbox |

Dependencies:

- The LMS chain (T10 → T11/T12/T13 → T14) cannot start without documentation.
- Staging (T07) gates T08, T09, T13 and T18.
- T01 gates every verification claim.

## 14. Recommended next action

1. **Let the in-progress guarded API run finish.** Then fix the two stale tests (quiet-hours
   expectation, enrollment fixture) and complete T01–T02. This alone moves most modules from U to C
   and is the cheapest large gain in verified completion.
2. **In parallel, request** the TST LMS API documentation and sandbox, and a staging server with an
   approved SMTP account and test mailbox. These are the long-lead external blockers.
3. **Decide the product questions:** LMS course authority and the sale guard, advertised-unavailable
   features, tenancy. These drive estimate B.
