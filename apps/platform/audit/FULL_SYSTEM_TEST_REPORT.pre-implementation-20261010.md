# Full system test report

Date: 10 October 2026, 22:30 (Asia/Karachi). Branch `main`, HEAD `654725a`. The working tree
carries extensive uncommitted work; nothing was committed, pushed, reset, stashed or cleaned.

## Important: two agents are working in this tree at the same time

A Codex session (`codex.exe`) is active in the same working tree:

- Its first database-backed run (`audit/run-isolated-audit.ps1`) ran 19:23–22:12.
- From 22:14 it started a **second re-run** (suite overrides in `audit/suites/`; resets logged up to
  22:29). Its test servers were listening on 3306/8001/2027 at 22:30.
- At 22:26 it edited test files covering this session's fixes (`tests/admin-ui-regressions.test.cjs`,
  `tests/dashboard-regressions.test.cjs`, `tests/system-fixes-regressions.test.cjs`).

This session waited for the first run to finish before editing anything. It made its fixes between
22:15 and 22:20 — **during the start of the other agent's re-run**. Consequences:

- Any database or browser result from that re-run may reflect a mix of code versions.
- **This session did not launch any database-backed run** and did not stop any process it does not own.
- Work stopped here pending a decision on who owns the tree (§F).

## A. Executive summary

**Status: NOT READY FOR STAGING.** The application is broadly functional at API/database level, but:

- verification of the final code is incomplete;
- external integrations (LMS, SMTP, scheduler) are untested;
- concurrent edits make the latest evidence inconsistent.

**Discovered** (`application-inventory-summary.json`, refreshed by the other session today):

- 170 route declarations, of which 147 are distinct paths and 126 are page entry points; the rest
  are layouts and redirects;
- about 731 frontend modules and 2,668 interactive control declarations;
- 330 backend route registrations across 29 controllers;
- 22 migration files declaring 59 historical tables.

**Tested.** Not every control was clicked individually. Coverage comes from 22 API/database suites
and 27 browser suites (scenario-based):

- 49 suites completed in the first run on 10 Oct.
- That run's results cover the backend *before* this session's P10 change. The frontend
  results cover the code *before* this session's four fixes.

**Defects in this session:**

| Severity | Count | Items |
| --- | ---: | --- |
| Critical | 0 | — |
| High | 0 new | LMS authority gaps carried over, BLOCKED |
| Medium | 3 | all fixed: P10, P11, certificate claim |
| Low | 2 | both fixed: ADM-14, ADM-15 |
| Test defects | 6 | stale expectations and a bad fixture, all corrected |
| Unconfirmed | 2 | storders-db toast timing, stcourses-db timeout |

## B. Feature status matrix (module level)

Evidence: the first isolated run (temporary MariaDB data directory, guarded reset of
`tst_partner_platform_test`, completed 22:12). PASS means the suite passed on the code as it was during
that run.

| Module | API / database suite | Browser suite | Data source | Status |
| --- | --- | --- | --- | --- |
| Authentication, sessions, security | apitest 115/0, apisecurity 115/0 | stauth (descriptive, no errors), stpassword 55/0 | Real API/database | PASS |
| Password reset (code) | apimail 86/0 | stmail-db 51/0 | Real API/database, fake SMTP | PASS (mocked provider) |
| Team, roles, permissions | apitest | stteam (no errors) | Real | PASS |
| Students | apistudents 113/0 | ststudents 47/0 | Real | PASS |
| Courses (local commercial catalogue) | apicourses 120/0 | stcourses-db crashed (Playwright timeout at manager sign-in, after 38 checks passed) | Real local database | PARTIAL / UNVERIFIED |
| Course catalogue from the LMS | — | — | Not implemented | BLOCKED |
| Enrollments | apienrollments (corrected fixture being re-run by the other agent) | stenrollments 53/0 | Real | UNVERIFIED (API) / PASS (browser) |
| External LMS (internal sync, mocked provider) | apilms 94/2 (both stale wording, now corrected) | stlms-db 19/1 (stale wording, now corrected) | Fake LMS server | PASS (mocked) |
| External LMS (real) | — | — | No adapter or documentation | BLOCKED |
| Orders, payments | apiorders 138/0 | storders-db 50/4 (toast-click timeouts, §C T-07) | Real | PARTIAL |
| Transactions | apitransactions 132/0 | sttransactions-db 27/0 | Real | PASS |
| Affiliates, referrals | apiaffiliates 165/0, apireferrals 94/0 | staffiliates-db 60/0, streferrals-db 28/0 | Real | PASS |
| Commissions | apicommissions 122/0 | stcommissions-db 36/0 | Real | PASS |
| Wallets, payouts, reconciliation | apiwallet 142/0, apipayouts 105/0 | stwallet-db 61/0, stpayouts-db 73/0 | Real | PASS |
| Sales agents | apisales 131/0 | stsales-db 37/0 | Real (generated batch dates: MOCKED) | PASS; P10 fixed after the run |
| Loyalty | apiloyalty 106/0 | stloyalty-db 50/0 | Real | PASS |
| Reports, analytics, exports | apireports 126/0, apianalytics 55/0 | streports-db 29/0, stanalytics-db 25/0 | Real | PASS (export file contents spot-checked by the suites only) |
| Notifications | apinotifications 95/1 (stale expectation, corrected) | stnotifications-db 25/0 | Real | PASS |
| Activity / audit log | apiactivity 27/0 | stactivity-db 17/0 | Real | PASS; ADM-15 export fixed after the run |
| Support / help | apihelp 93/0 | sthelp-db 28/0 | Real | PASS |
| Learner portal | apilearnerportal 91/0 | stlearnerportal-db 36/0 | Real; progress and certificates local | PASS; LMS progress BLOCKED |
| Settings, platform | apisettings 94/0, apiplatform 83/0 | stsettings-db 38/2 (stale copy, corrected), stplatform-db 32/0 | Real | PASS |
| Empty-database honesty | — | stempty-db 105/0 | Real (production seed) | PASS |
| Role portals, registration | — | stportals, stregister (descriptive, no errors) | Real | PASS |
| Real SMTP, scheduler, staging | — | — | No resources | BLOCKED |

**Mock and static audit (code scan).**

- Empty handlers exist only on disabled “not available” controls (verified `disabled` on every one).
- The “coming soon” toast helper is unused.
- `src/data/students.ts` holds types only.
- `?mock=` previews are dev-only.
- Generated sales “batch” dates (`SalesService::batches`) are the one confirmed generated-data item;
  they are labelled as proposed dates.
- Learner progress and certificates come from local fields, not the LMS (BLOCKED).

## C. Defect register (this session)

| ID | Severity | Location | Reproduce → expected vs actual | Root cause | Fix | Regression |
| --- | --- | --- | --- | --- | --- | --- |
| P10 | Medium | `SalesOrderService::enrollmentRows()`; `src/api/sales.ts`; `customerMeta.ts`, `enrollmentMeta.ts` | Suspend a started seat → the agent sees “In progress” with a day counter. Expected: Suspended | Status was derived from dates; the commercial status was ignored | Suspended and cancelled map to their own status and stage; Suspended filter tab and KPI; active KPI no longer inflated | `tests/sales-enrollment-status.test.php` 7/7. **Fails on HEAD** (suspended → in_progress), passes now |
| P10b | Medium | `enrollmentMeta.ts` STAGE.completed hint | Completed seats said “Certificate issued” | LMS-authority claim without LMS data | Now “Commercial enrollment completed” | Unit check in `system-fixes-regressions` |
| ADM-15 | Low | `src/routes/_shell.audit-logs.index.tsx` | Browser outside Pakistan: times labelled PKT were local time; Export wrote only the visible 25 rows | No `timeZone`; export used the loaded page only | PKT formatting via `Asia/Karachi`; “Export all” reads every page of the current tab and search (100 per page, cap 5,000 rows, with a warning) | Unit: 19:30 UTC → 11 Oct 00:30 while running as New York; 3 pages → 250 rows; 60 pages → stops at 50 and warns |
| P11 | Medium | `useStudentPayments` (`src/hooks/useStudentPortal.ts`) | More than 100 payments → totals and filters cover the newest 100 only | Single page of 100 | Reads every page (100 each, up to 5,000 records); existing labels still apply beyond that | Unit: 250 records over 3 pages, all available |
| ADM-14 | Low | `_shell.dashboard.index.tsx` QuickActionsPanel; `useQuickActionPrefs.ts`; `QuickActionActivity.tsx` | Favourite an action, reload → favourites reset; “last used” frozen as “Just now”; log called “Live operations log” | React state only | Favourites and last use persisted per browser under a separate key (hook parameterized, Admin unchanged); relative times; the dialog log is labelled “This session only” (it names records, so it is not stored) | Unit: favourites and last use survive a reload; Admin key untouched |
| T-01 | Test | `apienrollments.mjs` | Fixture inserted `orders.status='paid'` (not in the enum) | Test fixture | `confirmed` plus `payment_status='paid'` | Re-run pending |
| T-02 | Test | `apinotifications.mjs` | Expected a quiet-hours 422; quiet hours are now unsupported and stored off | Outdated expectation | Asserts “stored as off” plus invalid time still 422 | Re-run pending |
| T-03/04 | Test | `apilms.mjs` sections 9 and 9b | Expected “setting up” for a failed sync; P09 shows an honest “unavailable” | Outdated expectation | Asserts unavailable, no link, no technical error | Re-run pending |
| T-05 | Test | `stlms-db.mjs` | Waited for “Setting up your course access” | Outdated expectation | Waits for “Online access isn't set up yet” plus the support note | Re-run pending |
| T-06 | Test | `stsettings-db.mjs` ×2 | Expected “No emails are sent yet” | Copy changed (P04) | Asserts the current honest copy | Re-run pending |
| T-07 | Unconfirmed | `storders-db.mjs` (SA and Admin “View” toast after creating an order) | Click timed out; the screenshot shows the order saved but the toast already gone | Probably toast lifetime vs the readback step under load; order UI unchanged since the 9 Oct pass | Not changed | Re-run needed |
| T-08 | Unconfirmed | `stcourses-db.mjs` | Playwright timeout at manager sign-in after 38 checks passed | Unknown (load?) | Not changed | Re-run needed |

The other agent also edited the overlapping suites in its own override folder (`audit/suites/`).
The drive copies corrected here and its overrides need to be reconciled.

## D. Test summary

| Layer | Command | Result |
| --- | --- | --- |
| Unit and service (DB-free; includes fake SMTP/LMS loopback) | `npm test` | **50/50 pass**, 0 skipped (22:30, final tree) |
| P10 PHP regression | `php tests/sales-enrollment-status.test.php` | 7/7 pass; 3 fail on HEAD (bug reproduced) |
| TypeScript | `node node_modules/typescript/bin/tsc --noEmit -p .` | **0 errors** |
| PHP lint | `php -l` over `api/` and `tests/` | **154 files, 0 failures** |
| Build | `npm run build` | **pass** (exit 0) |
| ESLint vs HEAD | Scratch copy of `audit/compare-head-lint.cjs` | HEAD 497 errors / 17 warnings → working tree **494 / 17**; **0 new**, 511 unchanged, 3 removed. Legacy debt remains |
| API/database (isolated temporary MariaDB, guarded reset) | Other session's `run-isolated-audit.ps1`, 19:23–22:12 | 21 suites: **2,343 passed, 3 failed** (all stale expectations, fixed). apienrollments aborted on the fixture (fixed) |
| Browser end to end (same run) | same | 27 suites: **24 clean**. Failures: storders-db 4 (T-07), stsettings-db 2 (T-06), stlms-db 1 (T-05); stcourses-db crash (T-08) |
| Real LMS / SMTP / scheduler / staging | — | **BLOCKED** (no documentation, credentials or servers) |

The **unit/build/lint numbers** are for the final tree. The **database and browser numbers** predate
this session's fixes and the test corrections: a re-run on the final code is still required.

## E. Remaining work

1. **Coordinate the two agents.** Only one should edit and test this tree. Then run one clean guarded
   database and browser pass on the final code; confirm T-07/T-08 and the corrected suites.
   About 0.5–1 day.
2. Real-database concurrency test of order and payment transitions (source fix present).
   2–3 days.
3. LMS: documentation and sandbox → adapter, catalogue import, sale guard, progress and certificates.
   About 15–28 days. **BLOCKED.**
4. Staging: server, new database, `MAIL_ENCRYPTION_KEY`, https URL, approved SMTP and mailbox,
   scheduler, backups (`STAGING_GATE.md`). 4–7 days plus infrastructure. **BLOCKED.**
5. Scope decisions: announcements, campaigns, materials, 2FA, digests, maintenance mode, tenancy.
6. Legacy ESLint debt (494 errors), or a release exception. 2–4 days.

The full backlog and estimates are in `audit/PROJECT_COMPLETION_AND_PENDING_WORK.md`, which is still
current apart from the five items fixed here.

## F. Release decision

**NOT READY FOR STAGING.** Two things are needed before controlled staging tests:

1. A single clean verification run on the final code.
2. Staging resources.

No production readiness is claimed.

**Decision needed from you.** Which agent owns this working tree from now on? The other session is
running database-backed tests and editing tests while this session's fixes landed. Until one of us
pauses, neither run's evidence can be trusted as a picture of a single code version.
