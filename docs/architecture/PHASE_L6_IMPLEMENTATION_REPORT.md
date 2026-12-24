# Stage L6: Moodle completion tracking and learner progress

**Status: PASS WITH WARNINGS**: built and tested, against a fake Moodle only.

**Date:** 24 December 2026

**Scope:** TST Central LMS Integration, stage L6. It builds on L1 (foundation), L2 (connection and authentication), L3 (read-only reporting), L4 (course catalogue, mapping and enrolment inspection) and L5 (controlled enrolment execution). The L6 brief is taken as approval of L5. Decisions D4–D8 from L4 and L5 were never answered. L6 keeps the current behaviour for all five, and the regressions ran with it (§13).

L6 adds **read-only** learner progress from Moodle:
- **Links.** The Super Admin links a platform learner to that learner's **existing** Moodle user ID. Learners are never matched by name.
- **Manual sync.** The Super Admin starts a sync. It reads each linked learner's course completion state from Moodle, for the learner's platform courses that have an L4 course mapping.
- **Results.** Each learner and course gets one of four states: complete, incomplete, unavailable or unknown. Results are stored in new tables, apart from platform progress and every KPI.

The results appear in a new **Analytics → Moodle Progress** section, on the Super Admin portal only, labelled "Source: Moodle LMS".

| Item | Status |
|---|---|
| Moodle access | Read only. Two Moodle read functions are used (§2). Nothing is written to Moodle: no account, enrolment or completion change. |
| Staging LMS | None available (X3), so every test used a loopback fake Moodle. No request went to tst.edu.vn or any real Moodle. |
| Capabilities | All five are still OFF. Course enrolment was switched on only inside the throwaway test database, for the tests, then switched off. Global LMS integration and L5's enrolment execution switch are still off by default. |
| Learner data | Only the minimum is stored (§6). No email address, name, grade, answer, message or last-access date is stored. Nothing learner-level is sent to WeSafety. |
| Platform progress and KPIs | Unchanged. Moodle progress has its own tables and is never mixed into platform progress or KPI figures. |
| Production | Nothing was deployed. No production database was touched. No cron job was added. Migrations 029 and 031 are unchanged. |

---

## 1. Preflight

| Check | Result |
|---|---|
| Git status | There is no git repository (as in earlier stages). |
| Files changed since the L5 report | None, before L6 began. At the end, only the L6 files in §3 and the L6 evidence files have changed. |
| Migration 029 | `a96615898f58a01a`: unchanged before and after. |
| Migration 031 | `cfb8443ae6fef74f`: unchanged before and after. |
| KPI module `tst-kpi-module.js` | `b3ffa23c41f7f533`: unchanged before and after. |
| WeSafety menu `wesafety-platform-integrated.js` | `4aacd723f761253d`: unchanged before and after. |
| Migrations | 37 before, 38 after (adds 038). |
| Shared databases (read-only) | `tst_partner_platform`: 39 migrations, last applied 2026-12-21 11:26:47. `tst_partner_platform_test`: 35 migrations, last applied 2026-11-15 20:00:19. Unchanged at the end. |
| Database safety | Established. All tests used a throwaway database, `tst_l6_progress`, with its own user. Both were dropped afterwards. |

## 2. Moodle functions and permissions used

These facts come from the Moodle 5.0 source (`MOODLE_500_STABLE`). None was confirmed against a real TST LMS.

### Functions

| Function | Use | What L6 keeps |
|---|---|---|
| `core_user_get_users_by_field` (`field=id`, up to 50 IDs per request) | Confirms each link: the account exists, is the one asked for, is not deleted, and its email address matches the platform learner's. | Only whether the link is verified. The email is compared in memory and never stored. A suspended account is still identified, because reading progress changes nothing. |
| `core_enrol_get_users_courses` (`userid`, `returnusercount=0`) | One request per verified learner. It gives completion data for every course the learner is actively enrolled in. | For each **mapped** course only: the state, Moodle's percentage when usable, and when Moodle reported it. The other courses and fields in the answer are discarded at once. |

**What `core_enrol_get_users_courses` provides:**
- It lists **active enrolments only**. For another user, a course is listed only when the service account can open the course, view its participants and view the learner's profile.
- `enablecompletion` is always returned.
- `completed`, `completionhascriteria`, `completionusertracked` and `progress` are filled in only when two things hold:
  - completion is enabled for the course;
  - Moodle's `completion_can_view_data()` allows it: site and course completion on, and `report/completion:view` or `moodle/user:viewuseractivitiesreport`.

  Otherwise Moodle returns `completed = null`, `progress = null` and both flags false.
- `progress` is Moodle's own figure (`get_course_progress_percentage`):
  - 100 when the course is complete;
  - otherwise the share of the learner's activities with completion tracking that are complete;
  - null when the learner isn't tracked or no activity has completion tracking.
- It returns **no grade** and **no course completion date**.
- It also returns `lastaccess`. Last activity was not approved, so it is discarded.

**Not used:**
- `core_completion_get_course_completion_status`. Its per-criterion details are free text that may carry grades, and it gives no completion date either.
- Every write function. L6 builds its Moodle client **without** the enrol function. `MoodleClient::call()` still refuses every enrol, unenrol, account and completion-changing function.

### Permissions the service account needs (to confirm on staging)

- Both functions in the token's web service.
- Course access in each mapped course, so that `validate_context` passes.
- `moodle/course:viewparticipants` in each mapped course.
- Profile access to the learners, as `user_can_view_profile` requires.
- `report/completion:view` (or `moodle/user:viewuseractivitiesreport`) in each mapped course.
- Completion enabled for the site, and for each course that should report.
- Learners' email addresses visible to the account, for the identity check. Which permission does this on TST's Moodle must be confirmed on staging (as in L5).

### Capability

L6 uses the **Course enrolment** capability's token, through a client that can call only the two read functions. A sync is refused unless:
- Course enrolment is switched on, with its own capability test passed less than 24 hours ago (L2 rules);
- the general L2 connection test passed less than 24 hours ago;
- the token's last test listed both functions.

Course enrolment's own capability test also needs L4's and L5's functions, including `enrol_manual_enrol_users`. So the token L6 uses must also hold the enrol function, which L6 never calls (decision D9, §13).

## 3. Implemented files

### New files

| File | Purpose |
|---|---|
| `apps/platform/api/database/migrations/038_lms_moodle_progress.sql` | Four new tables (§9). |
| `apps/platform/api/database/rollbacks/038_lms_moodle_progress.rollback.sql` | Rollback for 038. |
| `apps/platform/api/app/Services/Lms/Moodle/MoodleProgress.php` | Pure logic: request parameters, identity batches, the state of one course from Moodle's answer, percentage rules, retry and stop rules, error explanations. |
| `apps/platform/api/app/Services/MoodleProgressService.php` | The workflow: gate, view, links, retention setting, sync, preserve-on-failure, retention clean-up (§4–§6). |
| `apps/platform/src/components/admin/analytics/MoodleProgressSection.tsx` | The Analytics → Moodle Progress section (§5). |
| `apps/platform/tests/moodle-progress.test.php` | 53 pure checks: states, percentages, identity, request parameters, retry and stop rules, error explanations. |
| `apps/platform/tests/moodle-progress.test.cjs` | 12 unit tests: runs the 53 checks, plus static checks (§7). |
| `scripts/test-moodle-progress-l6.cjs` | API suite against a fake Moodle (76 checks). |
| `scripts/test-moodle-progress-ui-l6.cjs` | Browser test (31 checks). |

### Changed files

| File | Change |
|---|---|
| `app/Services/Lms/Moodle/MoodleEnrolmentChecks.php` | `identity()` has a new optional argument, `requireActive` (default `true`). With `false` it checks identity only: exists, same user, not deleted, email matches. It skips L5's rules about an account that may be enrolled (suspended, cannot log in, unconfirmed). L5 keeps the default, and the L5 suites pass. |
| `app/Controllers/MoodleController.php` | Five new actions. |
| `routes/api.php` | Five new routes, all Super Admin only (§7). |
| `config/app.php`, `.env.example` | `LMS_PROGRESS_MAX_LEARNERS` (default 200, range 1–2000): the most learners one sync reads. |
| `database/lms-retention.php` | Also runs the Moodle progress retention clean-up (§6) and reports its counts. |
| `app/Services/Lms/Moodle/MoodleCapabilities.php` | The Course enrolment description now also mentions the read-only learner progress and its two functions. The capability test is unchanged. |
| `src/api/moodle.ts`, `src/hooks/useMoodle.ts` | L6 types, five API calls and their hooks. |
| `src/components/admin/analytics/analyticsMeta.ts` | The new section ID `moodle-progress` and its label. |
| `src/components/admin/analytics/AnalyticsPage.tsx` | Shows the Moodle Progress section on the Super Admin portal only. The L3 tab expression is kept as it was, and the new section is appended to it. |
| `src/components/admin/lms/MoodleIntegrationTab.tsx` | The Course enrolment row also says: "read-only learner progress for Analytics → Moodle Progress (manual sync)". |

Not changed: `MoodleIntegrationService.php`, `MoodleClient.php`, the analytics route file, every KPI and dashboard service, and every L1–L5 test script.

### Evidence

All in `docs/architecture/`:
- **L6 final runs:**
  - `phase-l6-moodle-progress-results.json` (API, 76 passed);
  - `phase-l6-moodle-progress-ui-results.json` (browser, run 2, 31 passed).
- **Earlier run, kept:** `phase-l6-moodle-progress-ui-results-run1.json` (31 passed). The API suite's run 1 results file was overwritten by run 2. Its two failures are described in §11.
- **Regressions:**
  - `phase-l6-regression-moodle-l1.json`, `-moodle-l2.json`, `-moodle-l3-run1.json`, `-moodle-l3.json`, `-moodle-l4.json` and `-moodle-l5.json`;
  - `-moodle-ui-l1.json`, `-moodle-ui-l2.json`, `-moodle-ui-l3.json`, `-moodle-ui-l3-run2.json`, `-moodle-ui-l4.json` and `-moodle-ui-l5.json`;
  - `-isolation1314.json`, `-security-phase1.json` and `-security.json`.

## 4. Completion data model

### Identity and mapping

Progress is linked through three things only:
1. **The existing Moodle user ID**, entered by the Super Admin for one platform learner.
   - One link per learner, and one learner per Moodle user ID. The database enforces both with unique keys.
   - A new link is "Not checked yet" until the next sync verifies it.
2. **The platform learner reference**: the learner's platform record, shown as the learner code and name from platform data.
3. **The L4 course mapping**: platform course to Moodle course.
   - One mapping per platform course (L4's unique key).
   - The mapping must be active, and its Moodle course must appear exactly once in L4's catalogue.

Names are never used for matching. If the identity or the mapping can't be verified, the state is `unknown`, and it is never shown as a confirmed result.

### Scope

A sync covers each learner's platform enrolments with status `active` or `completed` whose course has a mapping (the latest enrolment per learner and course).
- Rows that drop out of scope are deleted at the next sync. They are hidden from the view at once.
- An unmapped course, or a cancelled or pending enrolment, gets no row.

### States

| State | Meaning | Reasons |
|---|---|---|
| `complete` | Moodle reports the course as complete. | – |
| `incomplete` | Moodle reports the course as not yet complete. | – |
| `unavailable` | Moodle answered, but there is no completion data to report. | `completion_disabled` (tracking off for the course), `not_tracked` (the learner isn't tracked), `no_criteria` (the course has no completion criteria). |
| `unknown` | Anything that can't be verified. | `no_link`, `not_mapped`, `mapping_unverified`, `identity_unverified`, `not_listed` (Moodle doesn't list the course for the learner), `withheld` (Moodle withheld the completion data), `invalid_answer`, `incomplete_answer`, `request_failed`. |

**Percentage.** Shown only for `complete` and `incomplete`, and only when Moodle gave a number from 0 to 100. Anything else (missing, null, text, out of range) shows no percentage, with a note. The database refuses a percentage on any other state, or over 100.

**Completion date.** None. Moodle's web services don't provide one. The view says "Not provided by Moodle". The table has no column for it.

**Last activity date.** Not approved, so not read or stored.

**Report time.** `state_at` is when Moodle last reported the state. Each sync also records:
- the source ("Moodle LMS");
- the Moodle site address and release;
- who started it;
- start and finish times, and counts.

**Platform "completed" is not Moodle completion.** A platform enrolment with status `completed` is shown with whatever Moodle reports. API check 38 tests this.

## 5. Synchronisation

### Starting a sync

1. **Gate** (§2, Capability). If it fails, the sync is refused with 409 and a code (`capability_unusable`, `connection_test` or `functions_missing`). Nothing is sent. The refusal is recorded in the LMS sync log and the activity log.
2. **One at a time.** A sync takes a single database "running slot" (unique key).
   - A second sync gets 409 `sync_running`, even from another server sharing the database.
   - A sync whose lock has expired (PHP stopped mid-sync) is closed as "Abandoned" (failed), and a new one can start.
3. **Limits.**
   - At most `LMS_PROGRESS_MAX_LEARNERS` learners per sync (default 200). Those checked longest ago go first, and the rest wait for the next sync.
   - The sync also stops starting new reads after 240 seconds.

### Reading

- Per batch of up to 50 learners:
  1. one identity request;
  2. one progress request for each learner whose identity is verified.
- A read with no answer, or HTTP 5xx, is tried again (2 attempts by default, L3's setting). A Moodle refusal is never retried.
- Each mapped course's state is worked out from that learner's answer (§4). The rest of the answer is discarded.

**When the whole connection fails, the sync stops.** That covers no answer after the retries, `accessexception` (function no longer allowed), `invalidtoken`, `webservicenotavailable`, and L3's other stop conditions. Learners not reached keep their previous results. `nopermissions` for one learner does not stop the sync.

**Sync result:**
- `succeeded`: every row read, nothing left.
- `partial`: some rows failed or were left for later.
- `failed`: Moodle was needed and gave no usable answer.

### Preserving the last successful result

A failed read **never** replaces a confirmed result. The failures are:
- no answer;
- a Moodle refusal;
- an answer that isn't a list of courses (`invalid_answer`);
- an answer missing a completion field (`incomplete_answer`).

On a failure:
- The previous state, percentage and report time are kept, if the previous row was for the same link and Moodle course.
- The error is recorded on the row, with its time.
- Only the Moodle error **code** is kept. Moodle's own error text, which may name the user, is not stored.

If there is no comparable previous result, the row becomes `unknown` with the failure as its reason.

Local unknowns (`no_link`, `not_mapped`, `mapping_unverified`) are saved again at every sync, with that sync's time.

### Idempotency

- One row per learner and platform course (unique key). A sync updates rows in place. A second sync gives the same row IDs and no duplicates.
- One sync record per run.

### Super Admin section: Analytics → Moodle Progress

- **Header:**
  - the "Source: Moodle LMS" badge;
  - the "Sync now" button, disabled with the reason (and a link to LMS settings) when the gate fails or a sync is running;
  - the last successful sync, the Moodle release and the capability state.
- **Last sync notice:** the result, and any failure.
- **State counts**, and a status filter.
- **Progress table:** learner reference, mapped course (platform and Moodle), status with its reason, Moodle percentage if verified, completion date ("Not provided by Moodle"), when Moodle reported it, and any read error.
- **Learner links:**
  - choose a platform learner of a mapped course, and type the Moodle user ID;
  - each link shows "Not checked yet", "Verified" or "Not verified";
  - removing a link asks for confirmation, then deletes that learner's Moodle progress rows.
- **Retention:** the number of days (§6).
- **Access history:** who viewed or synchronised learner progress, and when.
- **Sync history.**

The platform period filters don't apply to this section and are hidden. The section never contacts Moodle: all Moodle traffic is server-side. Sales Agents and staff Admins have no section, and the API refuses them.

## 6. Privacy and retention controls

### Stored (minimum)

| Table | Learner data |
|---|---|
| `lms_moodle_learner_links` | Platform learner ID, Moodle user ID, verification state, message and times, who created it. |
| `lms_moodle_progress` | Platform learner, course and enrolment IDs, link and mapping IDs, Moodle course ID, state, reason, message, percentage, report time, last error (code-based) and check time. |
| `lms_moodle_progress_syncs` | No learner data: who, when, source, site and release, counts. |
| `lms_moodle_progress_settings` | No learner data: the retention period. |

**Never stored:** a token; any Moodle answer; the Moodle email, name or username; grades; assessment answers; messages; last access or activity data.

**Moodle user ID encryption.** The Moodle user ID is stored unencrypted. It is a numeric internal key, not contact data. The unique "one learner per Moodle user" key and the lookups need it. No email or name is stored next to it (decision D10, §13).

### Access control and audit

- **Every endpoint is Super Admin only** (§7). Staff Admins and Sales Agents get 403. Sales Agents never see global learner progress.
- **Audit**, in the activity log:

| Action | Logged |
|---|---|
| `lms.moodle_progress_viewed` | Every Super Admin view of the progress list, with the row count and filter only. |
| `lms.moodle_progress_sync` | Every sync, started or refused, with its result or refusal code. |
| `lms.moodle_progress_link_created`, `…_link_deleted` | The link ID only. |
| `lms.moodle_progress_settings_updated` | The new retention period. |

  Syncs, link changes and settings changes are also in the LMS sync log, under Course enrolment. The section shows the last 10 audit entries, with names.
- **No learner data in logs.** The sync log, the audit trail and the PHP server log contain no learner code, name, email or Moodle user ID (API check 69).

### Retention

- Set by the Super Admin: 30 to 1,825 days (default 365). Out-of-range values are refused.
- Clean-up runs after each sync and in `database/lms-retention.php`. It deletes:
  - progress rows not checked for longer than the period;
  - finished syncs older than the period, except the newest successful one.
- Learner links stay until the Super Admin removes them.
- Removing a link deletes that learner's progress rows straight away.
- Deleting a learner or course removes their progress rows (CASCADE), so progress never blocks a deletion.
- Activity log and LMS sync log retention are unchanged.

### Separation

- **KPIs and platform progress.** No platform table, platform progress field (`enrollments.progress`) or KPI query reads or writes the L6 tables. The suites confirm that every platform table is unchanged after the syncs.
- **WeSafety.** Nothing is sent to WeSafety.
- **Unit test.** It confirms three things:
  - the progress service never writes platform enrolments or reads platform progress;
  - the progress service refers to no KPI or WeSafety code;
  - the analytics, dashboard and report services and the KPI module don't read the L6 tables.

## 7. Security checks

- **Server-side only.** All Moodle traffic comes from PHP, through L2's transport, which is unchanged:
  - TLS certificates verified, redirects refused;
  - request and response size limits, timeouts.

  The browser test confirms the browser never contacts Moodle. A unit test confirms the section contains no Moodle address or function name.
- **Super Admin only.** Five routes:

  | Route | Middleware |
  |---|---|
  | `GET /api/lms/moodle/progress?state=` | `auth:super_admin` |
  | `POST /api/lms/moodle/progress/sync` | `auth:super_admin`, `csrf` |
  | `PUT /api/lms/moodle/progress/settings` | `auth:super_admin`, `csrf` |
  | `POST /api/lms/moodle/progress/links` | `auth:super_admin`, `csrf` |
  | `DELETE /api/lms/moodle/progress/links/{id}` | `auth:super_admin`, `csrf` |

  - Unauthenticated: 401. Staff Admin and Sales Agent: 403. Missing CSRF token: 419.
  - Refused requests create, change and send nothing. Existing Sales Agent permissions are unchanged.
- **Read-only client.** The progress client is allowed only the two read functions. The unit tests confirm three things:
  - the service calls only those two;
  - it never asks for an enrol-capable client;
  - no completion-status, grade or write function appears in it.

  The suites confirm that only read functions reached the fake Moodle.
- **Gates.**
  - `LMS_INTEGRATION_ALLOWED`;
  - the Course enrolment capability (OFF everywhere), with a fresh capability test;
  - a fresh connection test;
  - both functions on the token.
- **No secrets or learner details in answers.** No token, email address, Moodle name, username, last access or Moodle debug information appears in any response, log or audit entry. The suites search for all of them.
- **Safe errors.** Messages repeat only Moodle's error code, never Moodle's text.
- **Inputs.** The Moodle user ID must be a whole number of at least 1, and the learner must exist. The status filter accepts only the known states (422 otherwise).

## 8. Safety restrictions (brief §6)

| Restriction | How it is met |
|---|---|
| Read-only Moodle operations | Two read functions only (§2); the client refuses every write. |
| No learner account creation or change | No account function is called. A missing Moodle user only blocks (`identity_unverified`). |
| No enrolment or unenrolment | No enrolment function is called. The progress client has no enrol function. |
| No change to course completion | No completion function is called. |
| No automatic certificates, payments or commissions | Nothing in L6 is connected to certificates, orders, payments or commissions. |
| No production or live Moodle access | Fake Moodle only. No staging was available. |
| All five capabilities OFF | Confirmed at the end of every suite. |

## 9. Migration and rollback

Migration `038_lms_moodle_progress.sql` adds four tables and changes no existing table:

| Table | Purpose |
|---|---|
| `lms_moodle_learner_links` | One row per platform learner linked to an existing Moodle user ID. |
| `lms_moodle_progress` | One row per learner and mapped platform course, with the state and its details (§4). |
| `lms_moodle_progress_syncs` | One row per sync: who, when, source, site and release, counts, message, Moodle error code. |
| `lms_moodle_progress_settings` | One row: the retention period, who set it and when. |

**Database guards (CHECK constraints and unique keys):**
- the state and reason lists;
- a percentage only on `complete` and `incomplete`, from 0 to 100;
- a reason required for `unavailable` and `unknown`;
- Moodle user ID ≥ 1, and Moodle course ID ≥ 2, so the site front page is excluded;
- a verified link must have its verification time;
- one link per learner, and one per Moodle user;
- one progress row per learner and course;
- one running sync (unique slot). A running sync must hold the slot, and a finished one must not;
- one settings row, with 30–1,825 days.

The API suite checks these guards directly.

**Foreign keys:**
- Learner and course: CASCADE, so derived progress never outlives the learner or blocks deletion.
- Enrolment, link, mapping, sync and users: SET NULL.

**Tests on the throwaway database:**
- fresh migrate with seed: 38 migrations;
- rollback: 84 tables and 37 migrations, with the four L6 tables gone and the L1–L5 tables kept;
- re-migrate: 88 tables and 38 migrations again, with the settings row back (365 days) and the hardened slot check in place.

**Rollback:**
- Run `database/rollbacks/038_lms_moodle_progress.rollback.sql` by hand, after deploying the L5 code. Roll back 038 before 037.
- It deletes the stored progress, the links, the sync history and the retention setting. Links must be entered again after re-migrating.
- Moodle is not affected, because L6 never writes to it. No platform enrolment, platform progress or KPI figure changes.
- In production, the policy remains to restore the database backup.

## 10. Test results

| Suite | Result |
|---|---|
| PHP lint (all new and changed PHP files) | Clean. |
| TypeScript (`tsc --noEmit`) | Exit 0. Run twice, the second time at the end. |
| ESLint (changed front-end files) | No rule errors other than formatting. The new section: 0. The other changed files have the same formatting-note counts as before (`moodle.ts` 7, `useMoodle.ts` 5, `analyticsMeta.ts` 4, `AnalyticsPage.tsx` 0, `MoodleIntegrationTab.tsx` 23). |
| Unit tests `node --test tests/*.test.cjs` | **129 passed, 0 failed**: 117 earlier and 12 new, including the 53 PHP checks. Run twice, before and after formatting. |
| Migration 038 / rollback / re-migrate | As in §9. |
| **L6 API suite** `test-moodle-progress-l6.cjs` | Run 1: 74 passed, 2 failed. Both were wrong test expectations (§11). Run 2: **76 passed, 0 failed.** |
| **L6 browser test** `test-moodle-progress-ui-l6.cjs` | Run 1: **31 passed, 0 failed.** Run 2, after formatting: **31 passed, 0 failed.** |
| L1 API suite (regression) | **57 passed, 0 failed** |
| L2 API suite (regression) | **51 passed, 0 failed** |
| L3 API suite (regression) | Runs 1 and 2: **63 passed, 1 failed**, the same check both times. A timing issue in the test, not a platform change (below). |
| L4 API suite (regression) | **102 passed, 0 failed** |
| L5 API suite (regression) | **76 passed, 0 failed** |
| L1 browser test (regression; LMS traffic not allowed) | **22 passed, 0 failed** |
| L2 browser test (regression) | **23 passed, 0 failed** |
| L3 browser test (regression) | **26 passed, 0 failed**. Run again after formatting: 26 passed. |
| L4 browser test (regression) | **49 passed, 0 failed** |
| L5 browser test (regression, switch off) | **28 passed, 0 failed** |
| Sales Agent isolation (1.3.14) | **30 passed, 0 failed** |
| Security Phase 1 | **236 passed, 0 failed.** 1 expected warning: no Secure cookie flag over local HTTP. 1 skip: Apache (not configured). |
| Main security suite | **124 passed, 0 failed** |

During development, one full unit run had 127 passed and 2 failed: the L2 TLS test timed out once. It passed alone, and in both later full runs. Nothing in L6 touches the transport.

**The L3 regression failure.**
- The failing check is "platform analytics and dashboard KPIs answer exactly as before the syncs". It compares the dashboard answer before and after L3's syncs.
- The dashboard answer includes "minutes ago" values (`minutesAgo` in recent orders, recent enrolments and recent activity). They are worked out from the clock when the answer is built. L3's comparison strips only `generatedAt`, `asOf`, `serverTime` and `now`. So once a minute boundary passes between the two readings, the answers differ.
- **Proof:**
  - A time-only test read the dashboard, waited 65 seconds with no other request, and read it again. Only the `minutesAgo` values had changed.
  - A scratchpad copy of the L3 suite that also strips `minutesAgo` passed **64 of 64**, with both answers otherwise identical.
- The same suite's check that every platform table is unchanged passed in every run.
- The L3 test file in the repository is unchanged. Whether to add `minutesAgo` to its list is decision D12.

**Coverage of the §7 test list:**

| Required test | Where (API check numbers refer to the final results file) |
|---|---|
| Complete learner | API 22 (complete, 100%). Browser: "Complete", 100%. |
| Incomplete learner | API 23 (incomplete, 40%) and 37 (two courses from one request). Browser: "Incomplete", 35%. |
| Missing completion data | API 24 (Moodle withheld the data: unknown, no percentage) and 35 (percentage out of range: not shown). |
| Unknown learner identity | API 26 (no link: never matched by name), 27 (email differs) and 28 (Moodle user doesn't exist: nothing created). Browser: "Unknown · No Moodle link". |
| Invalid course mapping | API 32 (mapping deactivated: `not_mapped`, Moodle not asked) and 33 (Moodle course no longer in the catalogue: `mapping_unverified`). |
| Missing completion permission | API 24 (completion data withheld) and 51 (`nopermissions` for one learner: previous result kept, the sync goes on). |
| Disabled completion tracking | API 25 (`completion_disabled`), and 31 (learner not tracked, no criteria). |
| Unsupported Moodle functions | API 14 (token without the identity function: 409 `functions_missing`, nothing sent) and 54 (`accessexception` mid-sync: stops, the rest keep their results). |
| Invalid or incomplete API responses | API 49 (not a list: previous result kept) and 50 (tracking flag missing: previous result kept). |
| Timeout and retry | API 20 and 36 (a timed-out read retried once and read), 47 (Moodle unreachable: failed, previous results kept). |
| Failed sync preserving previous results | API 47–55. Browser: the failure shown, and the learner still "Complete, 100%" with the error. |
| Duplicate sync prevention | API 57 (409 `sync_running`), 58 (an abandoned sync is closed), 59 (the database refuses a second running sync) and 60 (two servers at once). |
| Super Admin access | API 6 and 42–43. Browser 1–27. |
| Sales Agent 403 | API 3. Browser 28–30: no section; every route refused. |
| No personal learner data in logs | API 69–72. Browser 23–24. |
| Platform KPIs unchanged | API 74–75: every platform table unchanged. Browser 27. |
| Full L1–L5 regression | All pass, except the L3 timing check explained above. |

Also tested:
- authentication and CSRF (API 1–5);
- defaults and the capability gate (7–9, 15 and 76);
- link validation and uniqueness (10–13);
- only the two read functions sent (21 and 73);
- the scope (34);
- idempotency (45–46);
- the learner cap (56);
- removing a link (61–62);
- retention (63–64);
- the audit trail (65–68).

## 11. Defects found and fixed during testing

1. **The running-slot check could pass on NULL (real defect).**
   - The first version of the check on `lms_moodle_progress_syncs` was `(status = 'running' AND running_slot = 1) OR (...)`. A database CHECK accepts an unknown result, so a running sync with no slot passed. That would allow a second running sync.
   - Fix: the check now also requires `running_slot IS NOT NULL`, with a comment. It was fixed before the test database was created, and API check 59 tests it.
2. **`deleteLink` read the route parameter itself.** The controller passes the ID as a string, as everywhere else. Fixed to use it.
3. **Test-code problems, not product defects:**
   - **L3 unit test.** It pins the analytics tab expression. Instead of editing it, L6 keeps that expression unchanged and appends the new section to it.
   - **Two of my own static checks matched too much.** They were narrowed. One now checks the exact settings-access pattern. The other checks that the email is held in exactly one place in memory.
   - **After formatting,** one static check's pattern was relaxed to allow line breaks.
   - **API run 1, check "every result kept as it was".** It compared report times on all rows. Local unknown rows (no link, not mapped) are saved again at every sync with the sync's time, by design. The check now compares states and percentages for all rows, and report times for confirmed rows only.
   - **API run 1, audit count.** It expected at least 8 audited views. Exactly 7 happen: the 422 for an unknown filter is refused before anything is logged. The check now expects exactly 7.
   - **The API suite's expected counts** were corrected during development, before its first full run, to match the fixture data.

## 12. Deliberate behaviour changes

1. **Course enrolment's token is also used for read-only progress**, through a client limited to two read functions. Its descriptions in the API and the LMS screen say so.
2. **`MoodleEnrolmentChecks::identity()` has an identity-only mode** for progress. L5 keeps the stricter default.
3. **New Super Admin section:** Analytics → Moodle Progress. The other analytics sections are unchanged.
4. **New server setting:** `LMS_PROGRESS_MAX_LEARNERS` (default 200).
5. **`lms-retention.php`** also cleans up Moodle progress, by the Super Admin's retention period.

## 13. Warnings, decisions, and staging requirements

**Warnings**
1. **Mocks only.** Moodle's answers are modelled on the Moodle 5.0 source. No real Moodle has been tested.
2. **Active enrolments only.** Moodle lists a course only while the learner's enrolment is active. A learner whose Moodle enrolment ended or was suspended shows `unknown` (`not_listed`), even after completing the course.
3. **No completion date.** Core web services don't provide one. Possible later options, both needing verification and approval:
   - a custom report read through Moodle's Report Builder web service;
   - a TST plugin function.
4. **The percentage is Moodle's activity-based figure.** It counts activities with completion tracking, not the course's completion criteria, and it is 100 when the course is complete. It is labelled "Moodle progress".
5. **Identity depends on email visibility.** If the service account can't see learners' email addresses, every link stays unverified and every row is `unknown`. That is safe, but nothing is reported.
6. **Over-fetch.** `core_enrol_get_users_courses` returns all of a learner's active courses. Only mapped courses are kept, and the rest is discarded in memory without being stored or logged.
7. **The token must hold the enrol function** (§2), although L6 never calls it.
8. **Sync size.** 200 learners per sync and a 240-second limit, in one web request. Hostinger's request limits must be checked on staging. A stopped request leaves a sync that is closed as abandoned when its lock expires; the API suite tests this.
9. **Links are verified only during a sync.** A new link shows "Not checked yet" until then.
10. **Every view writes an audit row**, as the brief requires. Frequent viewing grows the activity log.
11. **The L3 regression check fails on timing** (§10), not because of a platform change.
12. **Activity log times look like local time.** `user_activity_logs.created_at` appears to be about 5 hours ahead of the database's UTC clock. This was there before L6, and L6 didn't change it. The access history shows these times as they are stored.
13. **The security suite probes the new routes** as the seeded Super Admin, so its refused sync attempts appear in the throwaway database's logs. That is expected.
14. **Moodle 5.0** security support ended on 5 October 2026 (carried over from L2).

**Owner decisions**
- **Still open from L4 and L5 (current behaviour kept):**
  - **D4:** the exact tab selector in the L1–L3 browser tests.
  - **D5:** `reconciled_enrolled` gets no ownership record.
  - **D6:** staff-added enrolments without an order may be sent.
  - **D7:** the race window, or a TST plugin function.
  - **D8:** the 120-second reconcile delay.
- **D9:** keep using Course enrolment's token for progress (current), or add a sixth "Completion tracking" capability with its own read-only token? A sixth capability is least-privilege, but the L1 tests pin five capabilities and would need changing.
- **D10:** store the Moodle user ID unencrypted (current, §6), or encrypt it with a keyed hash for lookups?
- **D11:** last activity date. Moodle provides `lastaccess`, which is discarded because it wasn't approved. Approve it, or keep it out?
- **D12:** add `minutesAgo` to the L3 test's list of time-dependent fields (§10)?
- **D13:** the sync limits: 200 learners and 240 seconds per sync?

**Needed from the TST LMS side**
- **X3:** a staging LMS, with:
  - a mapped test course with completion tracking and criteria;
  - a test learner who completed it;
  - a test learner who hasn't;
  - a course with completion tracking off.
- **X2:** a dedicated, non-administrator service account and token (or a separate read-only token, if D9 is approved).
- **Functions:** `core_user_get_users_by_field` and `core_enrol_get_users_courses` in the service.
- **Permissions:** as listed in §2, including `report/completion:view` and email visibility. Completion must be enabled for the site.
- Still open from earlier stages: X1, O1 and O2 (contact subscription); X4–X9; C1–C10; K-01; H2, H3 and H7; G9.

**Staging verification (then separate owner approval)**
1. Back up staging. Apply migration 038 there.
2. Connect staging. Pass the L2 connection test and the Course enrolment capability test. Switch the capability on (L5's execution switch stays off).
3. Link the test learners and run one sync.
4. Compare with Moodle's own completion report:
   - complete, incomplete and tracking-off courses;
   - Moodle's percentage;
   - a learner with an ended enrolment (`not_listed`).
5. Remove the service account's `report/completion:view` and sync again. The rows must show `withheld` or keep their previous results, never a confirmed result.
6. Confirm that only the two read functions appear in Moodle's web service log.
7. Time a sync of the expected number of learners against Hostinger's limits (D13).
8. Report, then wait for your explicit approval before production.

## 14. Backup and rollback

- **Backup:** `backups/phase-L6-moodle-progress-2026-12-24/`, with `MANIFEST.sha256` (paths relative to `files/`).
  - 15 files were backed up and verified before the first edit (15 OK).
  - Twelve were changed. Three ended up unchanged: `MoodleIntegrationService.php`, `_shell.analytics.index.tsx` and `test-security-phase1.cjs`.
  - Verified again at the end: 15 OK.
- **Rollback of code:** restore the backed-up files, then delete the new files listed in §3.
- **Rollback of the database:** see §9.

## 15. Cleanup

- **Processes:** I stopped only the PHP, Vite and gateway processes I started. The suites stop their own test servers.
  - All my test ports are free: 8448, 5448, 3448, 8481–8483 and 8174.
  - The user's MariaDB (PID 13024) is still listening, and the user's dev servers were not touched.
- **Database:** I dropped `tst_l6_progress` and `tst_l6_app` (on 127.0.0.1 and localhost). No `tst_l*` database or user remains. It was rolled back and re-migrated once, for the rollback test. The shared databases are unchanged.
- **Evidence:**
  - The earlier stages' evidence files that the regressions overwrite were snapshotted, restored and verified by hash (13 OK).
  - The only docs files added or changed are the L6 evidence files listed in §3 and this report.
- **Scratchpad:** my temporary secrets, log and diagnostic files were deleted.
- **Secrets scan:** no token, password, key or personal data in any L6 file or evidence file (39 files checked).
  - Two random 32-character file names in the security evidence are the suite's upload probes, not secrets.
  - The made-up test tokens are clearly fake.

Stage L6 stops here, waiting for owner approval.
