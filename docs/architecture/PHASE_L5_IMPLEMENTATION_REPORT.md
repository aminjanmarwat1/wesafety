# Stage L5: Controlled Moodle enrolment execution

**Status: PASS WITH WARNINGS**: built and tested, against a fake Moodle only.

**Date:** 24 December 2026

**Scope:** TST Central LMS Integration, stage L5. It builds on L1 (foundation), L2 (connection and authentication), L3 (read-only reporting) and L4 (course catalogue, mapping, enrolment inspection and ownership). The L5 brief is taken as approval of L4. L4's decision D4 (the exact tab selector in the L1–L3 browser tests) was never answered. L5 keeps that change and the regressions ran with it (§14).

L5 adds a server-side workflow that enrols **one existing Moodle user** in **one mapped Moodle course** for **one eligible TST Platform enrolment**. Every request goes through four steps:
- **Prepare.** The Super Admin picks a platform enrolment and types the learner's existing Moodle user ID. Nothing is sent to Moodle.
- **Validate.** Every mandatory check in the brief runs. Moodle is only read, and only once every local check has passed.
- **Send.** Allowed only while a new server switch, `LMS_ENROLMENT_EXECUTION_ALLOWED`, is on. It is **off by default**. Sending runs the checks again, records the claim, sends one request and records the outcome. It is never retried.
- **Reconcile.** For an attempt without a reliable answer. It reads Moodle again and records what Moodle shows. It never writes.

The Super Admin has a new **LMS → Moodle enrolments** tab: the operations screen.

| Item | Status |
|---|---|
| Execution switch | `LMS_ENROLMENT_EXECUTION_ALLOWED` is a server setting (default `false`). No screen can change it. It was switched on only on throwaway test servers, against the fake Moodle. |
| Staging LMS | None available (X3), so every test used a loopback fake Moodle. No request went to tst.edu.vn or any real Moodle. |
| Capabilities | All five are still OFF. Course enrolment was switched on only inside the throwaway test database, for the tests, then switched off. Global LMS integration is still off by default. |
| Learner data | No real enrolment was made. No Moodle account was created. Nobody was unenrolled. No enrolment was reactivated or changed. No learner email is stored. |
| Payment and orders | Not connected. Nothing in L5 is called by payment, order processing, cron or learner registration. Orders are never refunded, cancelled or changed. |
| Production | Nothing was deployed. No production database was touched. No cron job was added. Migrations 029 and 031 are unchanged. |

---

## 1. Preflight

| Check | Result |
|---|---|
| Git status | There is no git repository (as in earlier stages). |
| Files changed since the L4 report | None, before L5 began. At the end, only the L5 files in §3 and the L5 evidence files have changed. |
| Migration 029 | `a96615898f58a01a`: unchanged before and after. |
| Migration 031 | `cfb8443ae6fef74f`: unchanged before and after. |
| KPI module `tst-kpi-module.js` | `b3ffa23c41f7f533`: unchanged before and after. |
| WeSafety menu `wesafety-platform-integrated.js` | `4aacd723f761253d`: unchanged before and after. |
| Migrations | 36 before, 37 after (adds 037). |
| Shared databases (read-only) | `tst_partner_platform`: 39 migrations, last applied 2026-12-21 11:26:47. `tst_partner_platform_test`: 35 migrations, last applied 2026-11-15 20:00:19. Unchanged at the end. |
| Database safety | Established. All tests used a throwaway database, `tst_l5_enrolment`, with its own user. Both were dropped afterwards. |

## 2. Moodle facts this stage relies on

These come from the Moodle 5.0 source (`MOODLE_500_STABLE`). None was confirmed against a real TST LMS.

- **`enrol_manual_enrol_users`**
  - It takes a list of enrolments: `roleid`, `userid` and `courseid`, plus optional `timestart`, `timeend` and `suspend`. On success it returns nothing (JSON `null`).
  - It runs in one database transaction, so any Moodle error rolls everything back. Moodle's error answer means nothing was applied.
  - It uses the course's first enabled **manual** enrolment method. With none, it refuses (`wsnoinstance`). The account needs `enrol/manual:enrol` and the right to assign the role (otherwise `wsusercannotassign`).
  - **If the user already has an enrolment through that method, it overwrites the enrolment's status and dates.** That is why L5 sends it only after a verified `NOT_FOUND`, never sends `timestart`, `timeend` or `suspend`, and never sends it twice.
- **`core_user_get_users_by_field`** (`field=id`)
  - It returns an empty list for a user ID that doesn't exist or that the account can't see.
  - The email address is included only if it is visible to the service account.
- **`core_enrol_get_course_enrolment_methods` does not list manual methods.** It returns only methods whose plugin gives enrolment information, and the manual plugin gives none.
  - So whether a course has an enabled manual method **can't be checked in advance**. L5 shows it as an information-only check. Moodle's own `wsnoinstance` refusal, with nothing applied, covers the case.
  - L2 and L4 list this function as needed for Course enrolment, but it can't show what L5 would need from it (§14).

## 3. Implemented files

### New files

| File | Purpose |
|---|---|
| `apps/platform/api/database/migrations/037_lms_moodle_enrolment_requests.sql` | Three new tables (§10). |
| `apps/platform/api/database/rollbacks/037_lms_moodle_enrolment_requests.rollback.sql` | Rollback for 037. |
| `apps/platform/api/app/Services/Lms/Moodle/MoodleEnrolmentChecks.php` | Pure logic: eligibility, Moodle account identity, the overall decision, explanations of Moodle refusals. |
| `apps/platform/api/app/Services/MoodleEnrolmentService.php` | The workflow: view, role setting, prepare, validate, send, reconcile (§4–§7). |
| `apps/platform/src/components/admin/lms/MoodleEnrolmentsTab.tsx` | The operations screen (§8). |
| `apps/platform/tests/moodle-enrolment.test.php` | 52 pure checks: eligibility, identity, the decision, refusal explanations, and the enrol request body (with a scripted transport). |
| `apps/platform/tests/moodle-enrolment.test.cjs` | 8 unit tests: runs the 52 checks, plus static checks (§11). |
| `scripts/test-moodle-enrolment-l5.cjs` | API suite against a fake Moodle (76 checks). |
| `scripts/test-moodle-enrolment-ui-l5.cjs` | Browser test: 28 checks with the switch off, 32 with it on. |

### Changed files

| File | Change |
|---|---|
| `app/Services/Lms/Moodle/MoodleClient.php` | New `enrolOne()`: the **only** way `enrol_manual_enrol_users` can be sent (§9). `call()` and its forbidden list are unchanged, so `call()` still refuses the enrol function and every account and unenrol function. One comment updated. |
| `app/Services/MoodleIntegrationService.php` | `clientFor()` can build a Course enrolment client that is allowed the enrol function (new optional argument, off by default). New `connectionTest()` summary for the checks. |
| `app/Services/MoodleCourseService.php` | L4's enrolment inspection and live course check are now callable by L5 (same behaviour; the L4 suites pass). New `readOne()` for the identity read, with the same gates and retry rules as L4's reads. |
| `app/Services/Lms/Moodle/MoodleCapabilities.php` | Course enrolment description: L4 reads, plus L5 enrolment only while the server switch is on. The capability test still never calls the enrol function. |
| `app/Controllers/MoodleController.php` | Six new actions. |
| `routes/api.php` | Six new routes, all Super Admin only (§9). |
| `config/app.php`, `.env.example` | `LMS_ENROLMENT_EXECUTION_ALLOWED` (default `false`) and `LMS_RECONCILE_DELAY_SECONDS` (default 120, range 0–3600). |
| `src/api/moodle.ts`, `src/hooks/useMoodle.ts` | L5 types, six API calls and their hooks. |
| `src/components/admin/lms/LmsIntegrationPage.tsx` | Adds the "Moodle enrolments" tab, shown on the Super Admin portal only. |
| `src/components/admin/lms/MoodleIntegrationTab.tsx` | The Course enrolment row says that nothing enrols unless the server's execution switch is on. |
| `src/components/admin/lms/MoodleCoursesTab.tsx` | The ownership sentence says that records come only from confirmed enrolments sent from the new tab. |

Not changed: `LmsOperationLedger.php`, `MoodleEnrolmentOwnership.php`, `lms-retention.php`, and every L1–L4 test script.

### Evidence

All in `docs/architecture/`:
- **L5 final runs:**
  - `phase-l5-moodle-enrolment-results.json` (API);
  - `phase-l5-moodle-enrolment-ui-results.json` (browser, switch off);
  - `phase-l5-moodle-enrolment-ui-exec-results.json` (browser, switch on, throwaway stack).
- **Earlier runs, kept:** `phase-l5-moodle-enrolment-results-run1.json`, `phase-l5-moodle-enrolment-ui-results-run1.json` and `phase-l5-moodle-enrolment-ui-exec-results-run1.json`.
- **Regressions:**
  - `phase-l5-regression-moodle-l1.json`, `-moodle-l2-run1.json`, `-moodle-l2-run2.json`, `-moodle-l2-run3.json`, `-moodle-l3.json` and `-moodle-l4.json`;
  - `-moodle-ui-l1.json`, `-moodle-ui-l2.json`, `-moodle-ui-l3.json` and `-moodle-ui-l4.json`;
  - `-isolation1314.json`, `-security-phase1.json` and `-security.json`.

## 4. Workflow and validation sequence

### Inputs

| Brief input | Where it comes from |
|---|---|
| TST Platform learner | The platform enrolment's learner. |
| Moodle user ID | Typed by the Super Admin. It must be an existing Moodle account: the platform never creates one. |
| Approved course mapping and Moodle course ID | The platform course's **active** L4 mapping. Without one, preparing is refused (422 `not_mapped`). |
| Paid or eligible order, or enrolment reference | The platform enrolment, and its order if it was bought. |
| Unique operation ID | `course_enrolment:moodle_enrol:<40 hex>`, computed from Moodle user, Moodle course, platform enrolment and order. It is the same key that L4's ledger and ownership table use. |

### Checks

Every check below must pass. A check that fails, can't run or is skipped **blocks**. `UNKNOWN` is never treated as `NOT_FOUND`.

| # | Check | Passes when |
|---|---|---|
| 1 | LMS integration | `LMS_INTEGRATION_ALLOWED` is on. |
| 2 | Course enrolment capability | Switched on, with its own capability test passed less than 24 hours ago (L2 rules). |
| 3 | Connection test | The general L2 connection test passed less than 24 hours ago. |
| 4 | Moodle functions | The token's last test included all four functions used: course lookup, participant list, user lookup and the enrol function. |
| 5 | Moodle role | The Super Admin has entered the role ID to assign (the Student role ID from the LMS administrator). It is never assumed. |
| 6 | Eligibility | The learner is active and has an email address. The enrolment is active. If bought: the order belongs to the learner, is confirmed or completed, and is fully paid. An enrolment from an order whose order line is missing is refused. A staff-added enrolment without an order passes, labelled "no order" (decision D6). Any change to the learner, enrolment or order since preparing also blocks. |
| 7 | Course mapping | Still active, and still to the request's Moodle course. |
| 8 | Duplicates | None of these exists: a platform ownership record for this Moodle user and course; another live request for the same Moodle user and course, or for the same platform enrolment; an earlier operation that succeeded or has no confirmed outcome. |
| 9 | Moodle course (live) | L4's live check: the course exists, is visible and has not ended. |
| 10 | Moodle account | The user exists and exactly that user was returned. The account is not deleted, not suspended (the field must be present), can log in and is confirmed. Its email address matches the platform learner's (compared in memory, never stored, logged or returned). |
| 11 | Existing Moodle enrolment | L4's full inspection gives a **verified `NOT_FOUND`**. `EXISTING` (active, suspended, expired, several records) and `UNKNOWN` all block. |
| – | Manual method; execution switch | Information only (§2). |

Moodle is read only once checks 1–8 have passed. Otherwise checks 9–11 are marked "not checked" and nothing is sent to Moodle.

### Sending

1. **Switch off:** sending is refused with 409 `execution_off`, before anything else. The refusal is recorded in the history and the log.
2. **State guards:**
   - already enrolled → `already_enrolled`;
   - uncertain or stalled → `reconcile_first`;
   - being sent → `in_progress`.
3. **Lock:** one server-wide database lock covers every validate, send and reconcile. If it is taken, the call gets 409 `enrolment_busy`.
4. **Re-validation:** every check runs again under the lock. If any fails, the request is saved as blocked and refused (409 `enrolment_blocked`). Nothing is sent.
5. **Claim:** one database transaction, committed **before** anything is sent:
   - the state becomes `submitting`;
   - the "live pair" (Moodle user:course, unique) is set;
   - the attempt is counted;
   - the ledger records a write operation;
   - the history records "submitted".

   If another request holds the pair, the claim fails (409 `duplicate`) and nothing is sent.
6. **One request:** `enrolOne()`, sent once.
7. **Outcome:**

| Moodle's answer | Result |
|---|---|
| Confirmation (`null`), then a read-back (full inspection) shows an active enrolment | `succeeded`, then ownership is recorded (§7). |
| Confirmation, but the read-back can't confirm an active enrolment | `uncertain`. Moodle's confirmation time is kept. |
| A Moodle refusal, such as `wsnoinstance` or `wsusercannotassign` | `failed`. Nothing was applied. The live pair is released, and the request may be validated and sent again. |
| No reliable answer after sending: timeout, HTTP 5xx, unreadable or unexpected answer | `uncertain`. Never retried. |

## 5. Idempotency and duplicate protection

| Layer | Protection |
|---|---|
| Operation ID | Deterministic. Preparing the same enrolment again returns the same request (200, not created). The database refuses a second row with the same operation ID (unique key). |
| Live pair | A unique key on "Moodle user:course" while a request is `submitting`, `uncertain`, `succeeded` or `reconciled_enrolled`. A second request for the same Moodle user and course can't be claimed, even from another platform enrolment. A CHECK constraint ties the pair to the state. |
| Ledger | L1's `lms_operations` row, under the same key, is claimed in the same transaction as the request. A key that succeeded, or that has no confirmed outcome, blocks. |
| Ownership | An L4 ownership record for the Moodle user and course blocks any new request. |
| State guards | A succeeded or reconciled request can't be sent or validated again. An uncertain or stalled one must be reconciled first. |
| Lock | Only one validate, send or reconcile runs at a time on the server. The lock is tied to the database connection, so it is released if PHP stops. |
| Re-validation | The full check runs again immediately before the write, under the lock. |

## 6. Uncertain outcomes and reconciliation

- **No blind retry.** An `uncertain` request can't be sent again; the call gets 409 `reconcile_first`. The screen shows no Send button for it, only Reconcile.
- **Stalled attempts.** If PHP stops after the claim but before recording the outcome, the request stays `submitting`. After 5 minutes it is shown as stalled. It is never sent again, only reconciled.
- **Wait before reconciling.** Reconciliation is allowed only after `LMS_TIMEOUT_SECONDS` plus `LMS_RECONCILE_DELAY_SECONDS` have passed since the attempt started (default 10 + 120 = 130 seconds). Earlier calls get 409 `too_soon`. This lets a late Moodle write show up first.
- **Reconciliation only reads.** It runs the full inspection again, then:

| Moodle shows | Result |
|---|---|
| An active enrolment, **and** Moodle had confirmed the request | `succeeded`, then ownership is recorded. |
| Any other enrolment | `reconciled_enrolled` ("Enrolled (origin unconfirmed)"). It is not recorded as created by the platform and is never changed (decision D5). |
| A verified `NOT_FOUND`, and Moodle had **not** confirmed | `failed` ("reconciled, not enrolled"). The attempt was not applied. It may be validated and sent again, as a new attempt. |
| `UNKNOWN`, or no enrolment although Moodle had confirmed | Stays `uncertain` ("inconclusive"). Never marked failed. The Super Admin checks with the LMS administrator. |

## 7. Ownership tracking

- Ownership is recorded only by `succeed()`, after Moodle's confirmation **and** a read-back showing an active enrolment, or after reconciliation finds the same.
  - The record goes through L4's `MoodleEnrolmentOwnership::record()`, with all of L4's own rules: a succeeded operation, matching user, course, learner, enrolment and order, and no duplicate.
  - The request links to the ownership record. The history shows "ownership recorded", or "ownership not recorded" with the reason.
- **No ownership** after a refusal, a timeout, an HTTP 5xx, an inconclusive read-back, `reconciled_enrolled` or `reconciled_not_enrolled`.
- An existing Moodle enrolment is never recorded as the platform's.

## 8. Super Admin operations screen

**LMS → Moodle enrolments** is visible on the Super Admin portal only. It has four parts:

- **Status banner:**
  - the execution switch, read from the server; the screen can't change it;
  - LMS traffic, the Course enrolment capability, the connection test's age and the role ID;
  - the rules: no account creation, no changes to existing enrolments, never retried.
- **Moodle role:** the role ID to assign, with who set it and when. Invalid values are refused under the field.
- **Prepare:**
  - choose an active platform enrolment of a mapped course (learner, course, Moodle course and order shown);
  - type the Moodle user ID;
  - preparing sends nothing.
- **Operations list:**
  - **Columns:** request, operation ID, learner and enrolment, order reference, course and mapping, Moodle user and course, state, attempts and timestamps.
  - **States:** "Pending validation", "Blocked" (with the reason), "Ready", "Sending", "Enrolled (confirmed)", "Failed (not applied)", "Uncertain: reconcile" (with the earliest reconcile time) and "Enrolled (origin unconfirmed)".
  - **Filter:** All, Needs reconciliation (uncertain and stalled), Pending validation, Blocked, Ready, Confirmed successful, Failed, Reconciled (enrolled).
  - **Actions:** Validate; Send to Moodle (disabled, with the reason, unless allowed; asks for confirmation, naming the request, the Moodle course and user, and the no-retry rule); Reconcile.
  - **Details:** every check with its result and message; the ownership record; the full audit history, with who and when.

Sales Agents and staff Admins have no tab, and the API refuses them (§9). No learner email, Moodle name or username, token or service-account detail appears on the page.

## 9. Security controls

- **Server-side only.** All Moodle traffic comes from PHP, through L2's transport, which is unchanged:
  - TLS certificates verified, redirects refused;
  - request and response size limits, timeouts.

  The browser test confirms the browser never contacts Moodle. A unit test confirms the screen contains no Moodle address or function name.
- **Super Admin only.** Six routes:

  | Route | Middleware |
  |---|---|
  | `GET /api/lms/moodle/enrolments` | `auth:super_admin` |
  | `PUT /api/lms/moodle/enrolments/settings` | `auth:super_admin`, `csrf` |
  | `POST /api/lms/moodle/enrolments` | `auth:super_admin`, `csrf` |
  | `POST /api/lms/moodle/enrolments/{id}/validate` | `auth:super_admin`, `csrf` |
  | `POST /api/lms/moodle/enrolments/{id}/execute` | `auth:super_admin`, `csrf` |
  | `POST /api/lms/moodle/enrolments/{id}/reconcile` | `auth:super_admin`, `csrf` |

  - Unauthenticated: 401. Staff Admin and Sales Agent: 403. Missing CSRF token: 419.
  - The Sales Agent stays refused from the LMS log (403). Existing Sales Agent permissions are unchanged.
- **Three gates before a write:**
  1. `LMS_INTEGRATION_ALLOWED`;
  2. the Course enrolment capability (OFF everywhere);
  3. `LMS_ENROLMENT_EXECUTION_ALLOWED`.

  Both switches are server environment settings, default off, with no API or screen to change them. `enrolOne()` itself refuses when the switch is off, as a second line of defence.
- **One write path.**
  - `call()` still refuses `enrol_manual_enrol_users` and every account and unenrol function.
  - `enrolOne()` sends exactly `roleid`, `userid` and `courseid`, and never `timestart`, `timeend` or `suspend`.
  - Unit tests confirm three things: `MoodleEnrolmentService` is the only caller of `enrolOne()` and of an enrol-capable client; ownership is recorded in one place only; the request body has no date or suspend fields.
- **No account changes, unenrolment or reactivation.** Suspended accounts and existing enrolments of any kind are blocked. The suites confirm that only read functions and the enrol function reached the fake Moodle.
- **Data minimisation:**
  - The Moodle account answer is discarded right after the identity check. Its email is compared in memory with `hash_equals`.
  - Logs name the request and the Moodle course, never the Moodle user.
  - No token, email address, Moodle name, username or Moodle debug information appears in any response, log or audit entry. The suites search for all of them.
- **Platform data untouched.** The suites confirm that orders, order lines, enrolments, learners, payments and KPI data are unchanged.
- **Audit.** Every step is written to the request's history and to `lms_sync_log`, and Super Admin actions to the activity log.

## 10. Migration and rollback

Migration `037_lms_moodle_enrolment_requests.sql` adds three tables and changes no existing table:

| Table | Purpose |
|---|---|
| `lms_moodle_enrolment_requests` | One row per enrolment request. It holds the operation ID (unique), learner, enrolment, order, platform course, mapping, Moodle user and course, state, live pair (unique), attempts, last checks (JSON), message and ownership link, plus who and when for prepared, validated, last attempt, Moodle's confirmation, completion and reconciliation. |
| `lms_moodle_enrolment_request_events` | Audit history (append-only by design). |
| `lms_moodle_enrolment_settings` | One row: the Moodle role ID, who set it and when. |

**Database guards:**
- CHECK constraints on the state list and the action list.
- Live states require the matching live pair; other states require none.
- Moodle user ID ≥ 1 and course ID ≥ 2, so the site front page is excluded.
- Valid JSON for the stored checks.
- One settings row, and a role ID of at least 1.

The API suite checks each guard directly.

**Foreign keys:**
- Learner, enrolment, order and course: RESTRICT.
- Mapping, ownership and users: SET NULL.
- Events: CASCADE from their request.

The only hard delete among those tables in the code is a course delete, which already requires the course to have no enrolments.

**Tests on the throwaway database:**
- fresh migrate with seed: 37 migrations;
- rollback: 36, with the three L5 tables gone and L4's ownership table and the L1–L4 tables kept;
- re-migrate: 37 again, with the settings row back.

**Rollback:**
- Run `database/rollbacks/037_lms_moodle_enrolment_requests.rollback.sql` by hand, after deploying the L4 code. Roll back 037 before 036.
- Reconcile any `uncertain` or `submitting` request first. Once real enrolments exist, export the table first.
- Moodle is not affected: ownership records and ledger rows are kept.
- In production, the policy remains to restore the database backup.

`lms-retention.php` is unchanged. It never deletes unfinished operations, and it doesn't touch the request tables.

## 11. Test results

| Suite | Result |
|---|---|
| PHP lint (all new and changed PHP files) | Clean. Re-run after the last change: clean. |
| TypeScript (`tsc --noEmit`) | Exit 0, re-run at the end. |
| ESLint (changed front-end files) | No rule errors other than formatting. The new tab: 0. One more prettier formatting note than before, on the new tab line in `LmsIntegrationPage.tsx`. It is kept on one line like the L4 tab line beside it, whose test expects that. The other files are back to their earlier counts. |
| Unit tests `node --test tests/*.test.cjs` | **117 passed, 0 failed**: 109 earlier and 8 new, including the 52 PHP checks. Re-run after the last change (a comment in `MoodleClient.php`): 117 passed. |
| Migration 037 / rollback / re-migrate | As in §10. |
| **L5 API suite** `test-moodle-enrolment-l5.cjs` | Run 1: 70 passed, 6 failed. Four were caused by one real defect, two by test patterns (§12). Runs 2 and 3 stopped during fixture set-up (a test teardown fault, §12). Run 4: **76 passed, 0 failed.** |
| **L5 browser test, switch off** | Run 1: 11 passed, 2 failed (test timing, §12). Run 2: 28 passed. Final run with the final script: **28 passed, 0 failed.** |
| **L5 browser test, switch on** (throwaway stack only) | Run 1: 31 passed, 1 failed (test timing, §12). Run 2: **32 passed, 0 failed.** |
| L1 API suite (regression) | **57 passed, 0 failed** |
| L2 API suite (regression) | Run 1: **6 passed, 4 failed**. It stopped at its first connection test (below). Runs 2 and 3, straight after: **51 passed, 0 failed** each. |
| L3 API suite (regression) | **64 passed, 0 failed** |
| L4 API suite (regression) | **102 passed, 0 failed** |
| L1 browser test (regression; LMS traffic not allowed) | **22 passed, 0 failed** |
| L2 browser test (regression) | **23 passed, 0 failed** |
| L3 browser test (regression) | **26 passed, 0 failed** |
| L4 browser test (regression) | **49 passed, 0 failed** |
| Sales Agent isolation (1.3.14) | **30 passed, 0 failed** |
| Security Phase 1 | **236 passed, 0 failed.** 1 expected warning: no Secure cookie flag over local HTTP. 1 skip: Apache. |
| Main security suite | **124 passed, 0 failed** |

The API, browser and regression suites ran on the final code. The only later edit was the comment in `MoodleClient.php`, after which PHP lint and the unit tests were re-run.

**The L2 regression failure.**
- In run 1, the first connection test failed at "reachable", and the suite stopped.
- The fake Moodle had received the request: the next check, on the request format, passed. So the answer did not come back within the suite's 2-second timeout.
- Two runs straight after passed completely, with no change to code or tests.
- I could not find the cause. Nothing in L5 changes the connection test. All three results are kept as evidence.

**Coverage of the §7 test list:**

| Required test | Where (API check numbers refer to the final results file) |
|---|---|
| Valid preparation | API 14–15 (201, pending, operation ID, order kept, nothing sent) and 33 (ready, "no order" label). Browser: prepare, Ready. |
| Missing Moodle user | API 23: blocked at identity; accounts never created. |
| Invalid course mapping | API 9–10: 422 `not_mapped`. A changed mapping blocks at check 7. |
| Unpaid or ineligible order | API 21 (unpaid) and 22 (refunded): blocked, Moodle not read. Browser: Blocked, with the reason. |
| Existing active, suspended and expired enrolments | API 27–29: all blocked. |
| Multiple records | API 30: blocked. |
| Unknown status | API 31 (participants not readable) and 32 (visibility not confirmed): `UNKNOWN` blocks, never `NOT_FOUND`. |
| Failed connection test | API 35 (failed) and 36 (older than 24 hours): blocked, nothing read. |
| Failed capability test | API 37 (token without the enrol function) and 38 (token can't read accounts): blocked. |
| Duplicate operation ID | API 16–17: the same request is returned, and the database refuses a second row. Browser: the same operation ID. |
| Duplicate successful enrolment | API 47 (409 `already_enrolled`, nothing sent) and 48 (another platform enrolment for the same Moodle user and course: blocked). |
| Moodle timeout after submission | API 51–52 (uncertain, never retried, `reconcile_first`, `too_soon`) and 57 (HTTP 5xx). Browser (switch on): "Uncertain: reconcile", no Send button. |
| Uncertain outcome reconciliation | API 54 (enrolled → origin unconfirmed), 55 (not applied → failed), 56 (sent again → succeeded, attempt 2), 58–60 (confirmed but read-back inconclusive → inconclusive → succeeded) and 61 (stalled attempt). Browser: reconciled from the screen. |
| Confirmed success and ownership | API 43–46: one request with three fields only, ownership recorded, full audit history. Browser: "Enrolled (confirmed)", ownership in the details. |
| No ownership after failure | API 49–50, 51, 57, 58 and 70 (ownership only for the three confirmed successes). |
| Sales Agent 403 | API 3–4. Browser: no tab; every route and the LMS log refused. |
| No account creation, unenrolment or modification | API 66–69: only reads and the enrol function reached Moodle; exactly 7 enrol requests, each for a verified `NOT_FOUND` user; existing Moodle enrolments untouched; platform tables unchanged. Browser: the same checks. Unit tests: forbidden list and request body. |
| Full L1–L4 regression | All pass (above; L2 run 1 as explained). |

Also tested:
- the execution switch off (API 41; browser);
- LMS traffic not allowed (40);
- the lock (42);
- re-checking when a blocked request is sent (62);
- the database guards (63);
- suspended, mismatched and hidden-email Moodle accounts (24–26);
- the role setting (19–20);
- log and response privacy (71–75).

## 12. Defects found and fixed during testing

1. **Reconciliation could start too early (real defect).** The reconcile delay was counted from the start of the attempt. The request's own timeout used up part of it, and all of it if the delay was shorter than the timeout. Reconciliation could then run while a late Moodle write was still possible.
   - Fix: the wait is now `LMS_TIMEOUT_SECONDS` plus `LMS_RECONCILE_DELAY_SECONDS`. The setting's description says so.
   - Found by API run 1, where it caused four failed checks: the request was reconciled before the "too soon" check and the checks after it.
2. **Test-code problems, not product defects:**
   - API run 1: the expected audit history was wrong.
   - API run 1: the "no Moodle user ID in logs" pattern matched digits inside operation hashes. It now matches whole words only.
   - API runs 2–3: the suite's teardown deleted fixtures in the wrong foreign-key order (ownership before ledger; order lines are not deleted with their order). It stopped while clearing the previous run's fixtures. The teardown order is fixed. Run 4 ended with no fixtures, requests, ownership, switched-on capability or role left.
   - Browser run 1, switch off: the test typed the next Moodle user ID before the form had reset after the previous prepare, so the reset cleared it. The test now waits for the reset. The form resets on purpose.
   - Browser run 1, switch on: the test read a row while the confirmation dialog was still closing. It now waits for the dialog to close.

## 13. Deliberate behaviour changes

1. **The Course enrolment capability can now be used to enrol**, but only through L5's workflow, only while both server switches are on and the capability is switched on, and only after every check passes. Its description and the L4 screens say so.
2. **`MoodleClient` has a second sending path**, `enrolOne()`. The forbidden list and `call()` are unchanged.
3. **L4's enrolment inspection and live course check are callable by other services.** Their behaviour is unchanged.
4. **New server settings:** `LMS_ENROLMENT_EXECUTION_ALLOWED` (default `false`) and `LMS_RECONCILE_DELAY_SECONDS` (default 120).

## 14. Warnings, decisions, and remaining staging and approval requirements

**Warnings**
1. **Mocks only.** Moodle's answers are modelled on the Moodle 5.0 source. No real Moodle has been tested, and the execution switch has been on only on throwaway test servers.
2. **Moodle's exact answer to a successful enrolment is unconfirmed.** L5 accepts only JSON `null` as confirmation. Anything else, including an empty answer, is treated as uncertain. That is safe, but if TST's Moodle answers differently, every success would need reconciling. Staging must confirm it.
3. **There is a short race window.** Between the final inspection and the write (normally a few seconds), someone outside the platform could enrol the learner: an LMS administrator, a cohort sync or self-enrolment. Moodle's enrol function would then **reset that enrolment's dates and reactivate it** (§2).
   - The platform lock and the re-validation under it close the window for the platform's own requests, but not for changes made in Moodle.
   - Core web services can't close it. A TST plugin function that enrols only if no enrolment exists would (decision D7).
4. **Identity depends on email visibility.** If the service account can't see learners' email addresses, every request is blocked at check 10. That is safe, but nothing can be sent.
5. **The role ID can't be verified through web services.**
   - If it names a role the account can't assign, Moodle refuses.
   - If it names another assignable role, such as a teacher role, Moodle would enrol the learner with that role.
   - It must come from the LMS administrator, in writing.
6. **The manual-method check is information only (§2).** L2 and L4 list `core_enrol_get_course_enrolment_methods` as needed for Course enrolment, but it can't show manual methods. A later stage could drop it from that list, with a re-test.
7. **Long web requests.** Validation and the read-back each run L4's full inspection inside the web request. If Hostinger cuts a request after Moodle confirmed, the request stays `submitting`, shows as stalled after 5 minutes, and is reconciled. The API suite tests this.
8. **Request rows block deletion.** Like L4's ownership records, request rows hold RESTRICT foreign keys, so learners, enrolments and orders with requests can't be deleted. Later stages need a release procedure.
9. **One operation at a time.** The server-wide lock serialises validate, send and reconcile. That is enough for manual Super Admin use, not for bulk processing.
10. **L2 regression run 1 failed once** and couldn't be reproduced (§11).
11. **Moodle 5.0** security support ended on 5 October 2026 (carried over from L2).

**Owner decisions**
- **D4 (from L4, still open):** approve the exact-selector change to the L1–L3 browser tests, or rename the tabs. L5's regressions ran with it.
- **D5:** an uncertain attempt that Moodle later shows as enrolled, without Moodle's confirmation, is marked "Enrolled (origin unconfirmed)" and is **not** recorded as platform-created (current). Keep this?
- **D6:** may staff-added platform enrolments without an order be sent (current: yes, labelled "no order"), or only paid orders?
- **D7:** accept the race window in warning 3 for the first staging and production runs, or ask the LMS team for a TST plugin function that enrols only if no enrolment exists?
- **D8:** the reconcile delay: 120 seconds after the request's timeout (current)?

**Needed from the TST LMS side**
- **X3:** a staging LMS, with:
  - a test course that has an enabled manual enrolment method;
  - a test learner never enrolled in it;
  - a test learner already enrolled (and one suspended).
- **X2:** a dedicated, non-administrator service account and token for Course enrolment.
- **Functions:** add `core_user_get_users_by_field` and `enrol_manual_enrol_users` to the Course enrolment service, as well as L4's `core_course_get_courses_by_field`. Then re-test the capability.
- **Permissions:** give the account `enrol/manual:enrol` and the right to assign the Student role in courses, as well as L4's read permissions.
- **Role ID:** the Student role ID, in writing.
- **Email visibility:** make learners' email addresses visible to the service account. Which permission does this on TST's Moodle must be confirmed on staging.
- Still open from earlier stages: X1, O1 and O2 (contact subscription); X4–X9; C1–C10; K-01; H2, H3 and H7; G9.

**Before any real enrolment (staging, then separate owner approval)**
1. Back up staging. Apply migration 037 there.
2. Connect staging; pass the L2 connection test and the Course enrolment capability test. Switch the capability on and set the role ID.
3. Validate the already-enrolled and suspended test learners: both must be blocked. Validate the new test learner: it must be Ready.
4. With your approval: set `LMS_ENROLMENT_EXECUTION_ALLOWED=true` **on staging only** and send one enrolment.
5. Check in Moodle: the role, no end date, active. Confirm Moodle's exact answer (warning 2).
6. Switch staging execution off again.
7. Try a course without a manual method: it must be refused, with nothing applied.
8. Report, then wait for your explicit approval before production. Production keeps the switch off until then.

## 15. Backup and rollback

- **Backup:** `backups/phase-L5-moodle-enrolment-2026-12-24/`, with `MANIFEST.sha256` (paths relative to `files/`).
  - 17 files were backed up and verified before the first edit (17 OK).
  - Thirteen were changed. Four ended up unchanged: `LmsOperationLedger.php`, `MoodleEnrolmentOwnership.php`, `lms-retention.php` and `test-security-phase1.cjs`.
  - Verified again at the end: 17 OK.
- **Rollback of code:** restore the backed-up files, then delete the new files listed in §3.
- **Rollback of the database:** see §10.

## 16. Cleanup

- **Processes:** I stopped only the PHP, Vite and gateway processes I started, by their recorded IDs. The suites stop their own test servers.
  - All my test ports are free: 8447, 5447, 3447, 8441, 8442 and 8471–8473.
  - The user's MariaDB (PID 13024) is still listening, and the user's dev servers were not touched.
- **Database:** I dropped `tst_l5_enrolment` and `tst_l5_app` (on 127.0.0.1 and localhost). It was created once. It was rolled back and re-migrated once, for the rollback test. The shared databases are unchanged.
- **Evidence:** the earlier stages' evidence files that the regressions overwrite were snapshotted, restored, and verified by hash (11 OK). The only docs files added or changed are the L5 evidence files listed in §3 and this report.
- **Scratchpad:** my temporary secrets, fixture and log files were deleted.
- **Secrets scan:** no token, password, key or personal data in any L5 file or evidence file (43 files checked).
  - Two random 32-character file names in the security evidence are the suite's upload probes, not secrets. The same two appear in the L4 evidence.
  - The made-up test tokens are clearly fake.

Stage L5 stops here, waiting for owner approval.
