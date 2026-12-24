# Stage L4: Moodle course catalogue, course mapping and enrolment safety

**Status: PASS WITH WARNINGS**: built and tested, against a fake Moodle only.

**Date:** 24 December 2026

**Scope:** TST Central LMS Integration, stage L4. It builds on L1 (foundation), L2 (connection and authentication) and L3 (read-only reporting).

L4 lays the safety foundation for later paid-learner enrolment. It does not enrol anyone. The Super Admin now has a **LMS → Moodle courses** tab with four parts:
- **Moodle course catalogue:** a read-only copy of the TST LMS courses (ID, names, category, visibility, dates).
- **Course mapping:** links each TST Platform course to one Moodle course, checked live in Moodle at the moment of mapping.
- **Read-only enrolment inspection:** answers whether a Moodle user already has any enrolment in a Moodle course, as `EXISTING`, `NOT_FOUND` or `UNKNOWN`.
- **Ownership tracking:** a database table for enrolments the platform itself creates. Nothing writes to it in L4.

| Item | Status |
|---|---|
| Staging LMS | None available (X3), so every test used a loopback fake Moodle. No request went to tst.edu.vn or any real Moodle. |
| Capabilities | All five are still OFF. Course enrolment was switched on only inside the throwaway test database, for the tests, then switched off. |
| Learner data | No Moodle account was created. Nobody was enrolled or unenrolled. No enrolment was reactivated or changed. No learner record was stored. |
| Payment and orders | Not connected. Nothing in L4 is called by payment or order processing. |
| Production | Nothing was deployed. No production database was touched. No cron job was added. Migrations 029 and 031 are unchanged. |

---

## 1. Preflight

| Check | Result |
|---|---|
| Git status | There is no git repository (as in earlier stages). |
| Files changed since the L3 report | None, before L4 began. |
| Migration 029 | `a96615898f58a01a`: unchanged before and after. |
| Migration 031 | `cfb8443ae6fef74f`: unchanged before and after. |
| KPI module `tst-kpi-module.js` | `b3ffa23c41f7f533`: unchanged before and after. |
| WeSafety menu `wesafety-platform-integrated.js` | `4aacd723f761253d`: unchanged before and after. |
| Migrations | 35 before, 36 after (adds 036). |
| Shared databases (read-only) | `tst_partner_platform`: 39 migrations, last applied 2026-12-21 11:26:47. `tst_partner_platform_test`: 35 migrations, last applied 2026-11-15 20:00:19. Unchanged at the end. |
| Database safety | Established. All tests used a throwaway database, `tst_l4_courses`, with its own user. Both were dropped afterwards. |

## 2. Moodle facts this stage relies on

These come from the Moodle 5.0 source (`MOODLE_500_STABLE`), read during this stage. None was confirmed against a real TST LMS.

- **`core_course_get_courses_by_field`**
  - With no field, it returns every course the account can see, including the site front page (course 1). With `field=id`, it returns one course.
  - Hidden courses appear only to an account with `moodle/course:viewhiddencourses`.
  - Where the account can't open the course context, Moodle returns only public information, without visibility or dates.
  - The answer also carries course summaries and teachers' names (`contacts`). L4 discards both.
- **`core_enrol_get_enrolled_users`**
  - Always needs `moodle/course:viewparticipants`. The `onlyactive` option also needs `moodle/course:enrolreview`.
  - It returns no enrolment status and no start or end dates.
  - **It drops users silently.** Moodle applies the page limit first, then removes users the account may not see in detail (without `moodle/user:viewdetails`). In a separate-groups course, an account without `moodle/site:accessallgroups` sees only its own groups, or nobody.
  - `onlyactive` means: active enrolment, enabled method, already started and not ended. The full list (no option) includes suspended, expired and not-yet-started enrolments.
- **No core function** returns one user's enrolment records with status and dates.

What this means for L4:
- Suspended and expired enrolments can't be told apart. Both show as `EXISTING (not active)`, and both block enrolment.
- An empty result never proves "no enrolment" on its own. L4 adds the checks in §6.

## 3. Implemented files

### New files

| File | Purpose |
|---|---|
| `apps/platform/api/database/migrations/036_lms_moodle_courses.sql` | Five new tables (§8). |
| `apps/platform/api/database/rollbacks/036_lms_moodle_courses.rollback.sql` | Rollback for 036. |
| `apps/platform/api/app/Services/Lms/Moodle/MoodleCourseCatalogue.php` | Pure parsing and assessment of Moodle course answers (§4). |
| `apps/platform/api/app/Services/Lms/Moodle/MoodleEnrolmentInspection.php` | Pure enrolment-inspection logic: paged reading and the decision (§6). |
| `apps/platform/api/app/Services/Lms/MoodleEnrolmentOwnership.php` | Records platform-created enrolments, after confirmation only (§7). |
| `apps/platform/api/app/Services/MoodleCourseService.php` | Catalogue refresh and lookup, mappings, inspection, the visibility confirmation and the Super Admin view. |
| `apps/platform/src/components/admin/lms/MoodleCoursesTab.tsx` | The Super Admin tab (§9). |
| `apps/platform/tests/moodle-courses.test.php` | 52 pure checks of the catalogue and inspection logic. |
| `apps/platform/tests/moodle-courses.test.cjs` | 4 unit tests: runs the 52 checks and makes static checks (no Moodle URL or REST call in the UI, Super Admin-only tab, routes and middleware, nothing records ownership, enrol and account functions still forbidden). |
| `scripts/test-moodle-courses-l4.cjs` | API suite against a fake Moodle (102 checks). |
| `scripts/moodle-ownership-check-l4.php` | Ownership checks run by the API suite, inside one transaction that is rolled back. |
| `scripts/test-moodle-courses-ui-l4.cjs` | Browser test (49 checks). |

### Changed files

| File | Change |
|---|---|
| `app/Services/MoodleIntegrationService.php` | Course enrolment is now marked "in use". New `testedFunctions()` and `tokenRef()`. Log retention keeps any operation that an ownership record points to. |
| `app/Services/Lms/Moodle/MoodleCapabilities.php` | Course enrolment description updated: read-only catalogue, mapping checks and inspection in L4; enrolling is a later stage. |
| `app/Controllers/MoodleController.php` | Eight new actions (§10). |
| `routes/api.php` | Eight new routes, all Super Admin only (§10). |
| `config/app.php`, `.env.example` | `LMS_INSPECT_PAGE_SIZE` (default 500, range 2–1000). |
| `src/api/moodle.ts`, `src/hooks/useMoodle.ts` | L4 types, API calls and hooks. The L4 catalogue and mapping actions refresh their data after a refused request too (§12). |
| `src/components/admin/lms/LmsIntegrationPage.tsx` | Adds the "Moodle courses" tab, shown on the Super Admin portal only. |
| `src/components/admin/lms/MoodleIntegrationTab.tsx` | The Course enrolment row now says it is used read-only by LMS → Moodle courses and that nothing enrols. |
| `scripts/test-moodle-ui-l1.cjs`, `test-moodle-ui-l2.cjs`, `test-moodle-analytics-ui-l3.cjs` | **Test-only change (needs your approval, D4):** the Moodle tab selector is now exact (§13). |

`MoodleClient.php` is unchanged. Its forbidden list still blocks every enrol, unenrol and account function.

### Evidence

- L4 suites: `phase-l4-moodle-courses-results.json` (API, final run) and `phase-l4-moodle-courses-ui-results.json` (browser, final run).
- Earlier runs, kept: `phase-l4-moodle-courses-results-run1.json`, `phase-l4-moodle-courses-ui-results-run1.json` and `-run2.json`.
- Regressions: `phase-l4-regression-moodle-l1.json`, `-moodle-l2.json`, `-moodle-l3.json`, `-moodle-ui-l1.json`, `-moodle-ui-l2.json`, `-moodle-ui-l3.json`, `-isolation1314.json`, `-security-phase1.json` and `-security.json`.

All are in `docs/architecture/`.

## 4. Course catalogue adapter

- **One read-only function:** `core_course_get_courses_by_field`. Refresh sends it with no field. Lookup sends `field=id`.
- **Kept per course:** Moodle course ID, full name, short name, category ID and name, visibility, start and end dates, and whether full details were seen. Nothing else is stored: no summary, teacher, file or learner data. Text is stripped of HTML and control characters.
- **Site front page** (course 1) is always left out.
- **All or nothing.** A refresh is rejected as a whole if the answer is malformed, has duplicate IDs, has more than 20,000 courses, or is empty when a copy already exists. A failed refresh keeps the previous copy and records the failure.
- **Courses no longer returned** stay in the copy, marked "no longer seen in Moodle".
- **One refresh at a time.** A second refresh while one runs gets 409.
- **Manual only.** It runs from the Refresh button. There is no cron job.
- **Lookup by ID.** It reads one course live and adds it to the copy. This also covers catalogues too large to refresh in one answer. A course Moodle does not return is refused (422) and never added.
- **States:**

| State | Meaning | Mappable |
|---|---|---|
| `available` | Visible, full details seen, not ended | Yes |
| `hidden` | Hidden in Moodle | No |
| `ended` | End date in the past | No (owner decision D1) |
| `unverified` | Moodle sent only public information, so visibility and dates are unknown | No |
| `missing` | No longer returned by Moodle | No |

- **Retries:** L3's settings (`LMS_REPORT_ATTEMPTS`, `LMS_REPORT_RETRY_DELAY_MS`) apply to retryable failures (timeouts, HTTP 5xx).

## 5. Course mapping design

- **One row per TST Platform course** (UNIQUE), so a platform course never points at two Moodle courses.
- **One active mapping per Moodle course.** The column `active_moodle_course_id` holds the Moodle ID while the mapping is active and NULL otherwise, under a UNIQUE key. A CHECK constraint keeps it in step with the status (owner decision D2).
- **Duplicates are refused twice.** The service answers 409 (`already_mapped` or `moodle_course_taken`). The database refuses them too, if the service is bypassed.
- **No invented IDs.** A Moodle course can be mapped only if Moodle itself returned it, by refresh or lookup (otherwise 422 `moodle_course_unknown`).
- **Live check at mapping time.** Creating a mapping, changing its Moodle course, or reactivating it reads the course live from Moodle first:
  - not available → 422 `moodle_course_inactive`, and the copy is updated;
  - Moodle unreachable → 409, nothing saved.
- **Deactivation** never contacts Moodle. The row stays, as inactive, and the Moodle course becomes free again.
- **Who and when:** the row records who created, last changed and deactivated it, and when. `lms_moodle_course_map_events` keeps the full history (created, changed from → to, deactivated, reactivated, with who, when and the note). Each change is also written to the activity log and the LMS sync log.
- **Platform course IDs are never changed.** The mapping refers to `courses.id` by foreign key; no L4 code writes to `courses`. The suites confirm the course ID list is identical before and after.
- **Mapping status:** each mapping shows its Moodle course's current state from the latest copy. An active mapping whose course has become hidden, ended or missing is flagged "Needs attention".
- **If a platform course is deleted,** its mapping and history are deleted with it (CASCADE). The activity log entries remain.

## 6. Enrolment inspection logic

**Input:** a Moodle user ID and a Moodle course ID. **Output:** `EXISTING`, `NOT_FOUND` or `UNKNOWN`, with a list of checks. The user ID is not stored or logged. Nothing Moodle lists is stored.

**Steps:**
1. **Gate.** The Course enrolment capability must be usable: L2 tests passed, switched on, and LMS traffic allowed on the server. Both functions must also be in the token's last tested function list. Otherwise the answer is `UNKNOWN` and nothing is sent.
2. **Course check.** The course is read live. If Moodle does not return it, the answer is `UNKNOWN` and the participant lists are not read.
3. **Full list** (all enrolment states). It is read in pages sorted by user ID, with these safeguards:
   - pages overlap by one row, and each page must start with the previous page's last ID;
   - IDs must rise strictly;
   - a short page must be followed by an empty read at the next offset. Anything else means Moodle dropped users after paging, and the list is incomplete.
   - the read stops early once the user is found;
   - at most 50 requests per list.
4. **Active-only list** (`onlyactive`). It is read when the user was found, or when the full list was complete. It tells active from not active, and is cross-checked against the full list.
5. **Decision:**

| Situation | Result |
|---|---|
| User found in either list | `EXISTING`: `active`, `not_active` (suspended, expired, not started, disabled method) or `unclear` |
| Any list incomplete, malformed, changing while read, too long, timed out or refused | `UNKNOWN`, with the warning |
| An active user missing from the full list | `UNKNOWN` |
| Separate-groups course with an empty list | `UNKNOWN` |
| Participant visibility not confirmed by the Super Admin | `UNKNOWN` |
| Both lists complete and consistent, user absent, visibility confirmed | `NOT_FOUND` |

**The warning:** "The enrolment information could not be fully verified. Treat this learner as possibly already enrolled: do not enrol them."

**Blocking:**
- Only a verified `NOT_FOUND` has `mayEnrol: true`. `EXISTING` and `UNKNOWN` always block.
- L4 itself never enrols, so `mayEnrol` is used by nothing yet. The UI says "No enrolment found (Stage L4 never enrols)".

**Participant-visibility confirmation:**
- No web service reports an account's permissions. So `NOT_FOUND` needs the Super Admin to confirm that the TST LMS administrator has given the service account `moodle/course:viewparticipants`, `moodle/course:enrolreview`, `moodle/user:viewdetails` and `moodle/site:accessallgroups` at site level.
- The confirmation is tied to the site address and a fingerprint of the stored encrypted token: the first 16 characters of its SHA-256, never the token itself.
- It lapses when either changes. The UI then says it no longer applies (owner decision D3).

**Error mapping:**
- `nopermissions`, `requireloginerror`, `accessexception`, `errorcoursecontextnotvalid`, `coursehidden`, `notenrolled` and token errors give "missing permission".
- Timeouts and unreachable servers have their own messages.
- All of them give `UNKNOWN`.

**Limits:**
- Each inspection has a time budget of 180 seconds; past it, the answer is `UNKNOWN`.
- Page size is `LMS_INSPECT_PAGE_SIZE`, 500 by default.

**Ownership check:** the result also says whether the platform has an ownership record for that Moodle user and course. An existing Moodle enrolment is never treated as created by the platform.

## 7. Ownership tracking design

**Table:** `lms_moodle_enrolment_ownership`. Each record holds:
- Moodle user ID and Moodle course ID;
- the TST Platform learner (`students.id`);
- the TST Platform enrolment and/or order reference (at least one);
- the operation key, which links to `lms_operations`;
- status (`owned` or `released`), enrolment time, creation time, and release time and actor.

**Written only after confirmed success.** `MoodleEnrolmentOwnership::record()` refuses unless all of these hold:
- the operation key equals the key derived from this Moodle user, course and platform reference;
- the operation exists, is a `course_enrolment` / `moodle_enrol` operation, and has status `succeeded` with a completion time (processing, failed and unknown are refused);
- the learner exists;
- the enrolment belongs to that learner, and its platform course is actively mapped to that Moodle course;
- the order belongs to that learner.

**Further rules:**
- **Idempotent:** recording the same operation again returns the existing record.
- **One owned record per Moodle user and course,** enforced by a UNIQUE pair key, which is NULL once released.
- **Database guards:**
  - foreign keys to students, enrolments, orders and the operation (RESTRICT);
  - CHECK constraints that require the pair key while owned and forbid it once released;
  - a CHECK that requires an enrolment or order reference.
- **Retention:** the log clean-up never deletes an operation that an ownership record points to.
- **Logging:** the ownership log line names only the record ID and the Moodle course, never the user or learner.

**Nothing calls `record()` in L4.** No route reaches it; the unit tests check this. Later enrolment stages must call it only after a confirmed successful enrolment.

## 8. Database migration and rollback

Migration `036_lms_moodle_courses.sql` adds five tables and changes no existing table:

| Table | Purpose |
|---|---|
| `lms_moodle_courses` | Catalogue copy: ID, names, category, visibility, dates, details seen, present, first and last seen |
| `lms_moodle_course_map` | Mappings, with who and when |
| `lms_moodle_course_map_events` | Mapping history (append-only by design) |
| `lms_moodle_enrolment_ownership` | Platform-created enrolments (§7) |
| `lms_moodle_course_settings` | One row: participant-visibility confirmation, and the last catalogue refresh result |

**Tests on the throwaway database:**
- fresh migrate with seed: 36 migrations;
- rollback: 35, with the five tables gone and the 11 L1–L3 tables kept;
- re-migrate: 36 again;
- `lms-retention.php`: exit 0.

This was done twice, the second time to apply the corrected CHECK constraints (§12).

**Rollback:** run `database/rollbacks/036_lms_moodle_courses.rollback.sql` by hand. Roll back 036 before 035. Once later stages write ownership records, export them first, because the rollback drops them. In production, the policy remains to restore the database backup.

## 9. Super Admin interface

The LMS → **Moodle courses** tab is shown on the Super Admin portal only.
- **Gate banner:** whether Course enrolment is ready, or why Moodle is not contacted, and the statement "Read-only: nothing here creates Moodle accounts, enrols, unenrols or changes an enrolment."
- **Moodle course catalogue:**
  - Refresh button and last-refresh status;
  - search, and an "Available only" filter;
  - lookup by ID;
  - a table with ID, names, category, state, dates and the platform course it is mapped to.
- **Course mapping:**
  - choose an unmapped platform course and an available Moodle course; courses already mapped are disabled;
  - optional note, with field errors shown under the fields;
  - a table with mapping status, Moodle state, who and when, history, and Change / Deactivate / Reactivate.
- **Enrolment inspection:**
  - the visibility confirmation;
  - Moodle user ID, and Moodle course ID typed or picked from the mapped courses;
  - the result: status badge, "Future enrolment: blocked" or "No enrolment found (Stage L4 never enrols)", the warning in a `role="alert"` box, and each check with its status;
  - the ownership count.
- Staff Admin portals keep the earlier LMS tabs without it. Sales Agents never see the LMS page.

## 10. Security controls

- **Authorisation:** all eight routes are `auth:super_admin`. The six that change something also need CSRF (419 without it). The suites confirm:
  - unauthenticated: 401;
  - staff Admin and Sales Agent: 403, including the catalogue and inspection;
  - the LMS sync log stays 403 for Sales Agents.
- **Routes:**
  - `GET /api/lms/moodle/courses`;
  - `GET /api/lms/moodle/courses/catalogue`;
  - `POST /api/lms/moodle/courses/catalogue/refresh`;
  - `POST /api/lms/moodle/courses/catalogue/lookup`;
  - `POST /api/lms/moodle/courses/mappings`;
  - `PUT /api/lms/moodle/courses/mappings/{id}`;
  - `PUT /api/lms/moodle/courses/inspection`;
  - `POST /api/lms/moodle/courses/inspect`.
- **Capability gate:**
  - everything goes through the existing Course enrolment capability, OFF by default;
  - it requires its own passing L2 test, the server switch, and the needed functions in the tested list;
  - a passing general connection test is not enough. The suite checks this.
- **Read-only towards Moodle:**
  - only `core_course_get_courses_by_field` and `core_enrol_get_enrolled_users` are used;
  - the client's forbidden list still blocks enrol, unenrol and account functions;
  - the suites record every function the fake Moodle receives: no account or enrolment call arrived.
- **Transport (L2, unchanged):**
  - server-side only, with TLS verification, no redirects, size limits and timeouts;
  - tokens stay encrypted and are never sent to React or put in URLs;
  - the browser test confirms the browser never contacted Moodle.
- **No personal data stored or shown:**
  - course summaries and teachers' names are discarded;
  - participant lists are reduced to IDs in memory and never stored, returned or logged;
  - the suites check that no participant ID, name, email, token, service-account name or Moodle debug information appears in any response, log or audit entry.
- **Logging:** inspections are logged as "Moodle course X: STATUS (state)", with no user ID.
- **Separation:** platform analytics carry no Moodle data. Every non-LMS platform table is unchanged by the suites (checksums).

## 11. Test results

| Suite | Result |
|---|---|
| PHP lint (all new and changed PHP files) | Clean |
| TypeScript (`tsc --noEmit`) | Exit 0, also after the last change. |
| Unit tests `node --test tests/*.test.cjs` | **109 passed, 0 failed**: 105 earlier and 4 new. Re-run after the last UI change: 109 passed. |
| Migration 036 / rollback / re-migrate / retention | As in §8. |
| **L4 API suite** `test-moodle-courses-l4.cjs` | Run 1: 98 passed, 3 failed. One was a real defect, the other two were test patterns (§12). Run 2: **102 passed, 0 failed.** |
| **L4 browser test** `test-moodle-courses-ui-l4.cjs` | Run 1: 48 passed, 1 failed (a real UI defect, §12). Run 2: 49 passed, but one check probed a wrong route (§12). Run 3: **49 passed, 0 failed.** |
| L1 API suite (regression) | **57 passed, 0 failed** |
| L2 API suite (regression) | **51 passed, 0 failed** |
| L3 API suite (regression) | **64 passed, 0 failed** |
| L1 browser test (regression; LMS traffic not allowed) | **22 passed, 0 failed** |
| L2 browser test (regression) | **23 passed, 0 failed** |
| L3 browser test (regression) | **26 passed, 0 failed** |
| Sales Agent isolation (1.3.14) | **30 passed, 0 failed** |
| Security Phase 1 | **236 passed, 0 failed.** 1 expected warning: no Secure cookie flag over local HTTP. 1 skip: Apache. |
| Main security suite | **124 passed, 0 failed** |

The L1–L3 browser regressions ran with the exact-selector change (§13).

**Coverage of the §7 test list:**

| Required test | Where |
|---|---|
| Catalogue retrieval | API: one read-only request, 12 courses kept, site front page left out, only safe fields kept; refresh failures keep the previous copy (malformed, Moodle error, empty, timeout); a second refresh while one runs gets 409. Browser: refresh, states, search, filter, lookup. |
| Duplicate mapping prevention | API: same platform course (409); same Moodle course (409), at creation, change and reactivation; the database refuses both directly. Browser: mapped courses disabled or removed from the pickers. |
| Inactive course rejection | API: hidden, ended and unverified courses (422); a course hidden since the refresh (live check); Moodle unreachable (409). Browser: a course hidden since the refresh is refused, with the reason under the field. |
| Mapping create / update / deactivate | API and browser: create (201, who and when), change with history, deactivate without contacting Moodle, reactivate with a live check, invalid updates (422/404). |
| Existing active, suspended, expired enrolments | API and browser: `EXISTING (active)`, `EXISTING (not active)` twice, all blocked. |
| Multiple enrolment records | API: one active and one suspended record → `EXISTING (active)`, counted once. |
| Incomplete participant list | API and browser: hidden participants → `UNKNOWN` with the warning. Also checked: a list that changes while being read, a malformed list, a separate-groups course listing nobody. |
| Moodle timeout and permission failure | API: timeout after a retry → `UNKNOWN`; a timeout then a good answer recovers; `nopermissions` → `UNKNOWN`. Browser: permission failure. |
| `UNKNOWN` blocks future enrolment | Every `UNKNOWN` result has `mayEnrol: false`. The UI shows "Future enrolment: blocked". |
| Ownership only after confirmed success | API (rolled-back harness): no operation, processing, failed, unknown, wrong operation, another user or course, another learner's enrolment or order, an unmapped course, a duplicate, and the database guards. Only a succeeded platform operation is recorded. |
| Sales Agent 403 | API: every L4 route and the sync log. Browser: no tab, and 403 for courses, catalogue, inspection and the sync log. |
| No account creation or enrolment | API and browser: only read-only functions reached the fake Moodle. |
| L1–L3 regressions | All pass (above). |

## 12. Defects found and fixed during testing

1. **CHECK constraints let NULL through (migration 036).** SQL passes a CHECK whose result is unknown. So an `active` mapping without its key, or an `owned` record without its pair key, would have been accepted. Both constraints now require the key explicitly (`IS NOT NULL`). The ownership harness gained a check for this. Found by API run 1.
2. **Stale page after a refused mapping (UI).** When the live check refused a mapping, the server had already updated its catalogue copy, but the page refreshed only after successful requests. So the picker kept offering the course. The L4 catalogue and mapping actions now refresh after failures too. The L1–L3 actions are unchanged. Found by browser run 1.
3. **Double full stop** in the catalogue status line ("…7 courses.. Last successful"). Fixed, and the browser test now checks the line.
4. **Test-code problems, not product defects:**
   - API run 1: a log pattern expected an empty field that `CONCAT_WS` drops;
   - API run 1: a "no user records" pattern also matched the Moodle *course* `fullname`;
   - browser run 2: the Sales Agent check probed `/api/lms/sync-log`, which does not exist (404), and accepted 404. It now uses the real route `/api/lms/log` and requires 403.

## 13. Deliberate behaviour changes

1. **Course enrolment is now marked "in use"** in the L1/L2 Moodle view, with a description saying it is used read-only by L4. KPI reporting is still in use (L3). The other three capabilities are "not in use".
2. **New methods in `MoodleIntegrationService`:** `testedFunctions()` and `tokenRef()`.
3. **Log retention** now keeps operations that ownership records point to.
4. **Earlier tests (needs approval, D4).** The new tab is named "Moodle courses". Playwright matches tab names as substrings, so the L1, L2 and L3 browser tests' `getByRole('tab', { name: 'Moodle' })` would have matched two tabs and failed; L1 even counts that exactly one tab matches. I changed those six selectors (2 + 2 + 4 lines) to `{ name: 'Moodle', exact: true }`. Nothing else in those tests changed, and no check was removed or weakened. The originals are in the L4 backup. The alternative is a tab name without "Moodle".

## 14. Warnings, decisions and outstanding staging requirements

**Warnings**
1. **Mocks only.** Answer formats come from reading the Moodle 5.0 source; no real Moodle has been tested. The first staging run should be: refresh the catalogue, look up one course, then inspect a known test user.
2. **The catalogue function isn't in the token's service yet.** `core_course_get_courses_by_field` was not on L2's Course enrolment list. Adding it there would change L2's capability test, so L4 checks the token's last tested function list instead. Until the LMS administrator adds the function and the capability is re-tested, the tab says so and nothing is sent.
3. **Permissions decide whether `NOT_FOUND` is possible.** Without the four site-level permissions in §6, inspection can only return `EXISTING` or `UNKNOWN`. Without `moodle/course:viewhiddencourses`, hidden courses show as unverified.
4. **Suspended and expired are indistinguishable** with core functions. Both block enrolment. A custom read-only function in a TST plugin would be needed to show per-user enrolment status and dates.
5. **Catalogue size.** Moodle includes course summaries in the answer, and L2 limits answers to 2 MB. A large catalogue may fail to refresh; lookup by ID is the fallback. Staging should measure it.
6. **Inspection runs inside the web request.** It reads up to two full participant lists, in pages of 500, within a 180-second budget. On Hostinger shared hosting, proxy or PHP timeouts may cut it short. The result is then a failed request or `UNKNOWN`, never `NOT_FOUND`. Staging should measure large courses.
7. **Ownership records block deletion.** They hold RESTRICT foreign keys, so a learner, enrolment or order with an ownership record can't be deleted. This is intentional, to preserve the record. Later stages need a release procedure.
8. **Moodle 5.0** security support ended on 5 October 2026 (carried over from L2).

**Owner decisions**
- **D1:** Treat ended Moodle courses as not mappable (current), or allow them?
- **D2:** Keep one active mapping per Moodle course (current)? If several platform courses should share one Moodle course (for example, language versions), the design needs changing.
- **D3:** Accept the Super Admin's participant-visibility confirmation as the condition for `NOT_FOUND`?
- **D4:** Approve the exact-selector change to the L1–L3 browser tests (§13), or rename the tab instead.

**Needed from the TST LMS side**
- **X3:** a staging LMS for the read-only first run.
- Add `core_course_get_courses_by_field` to the Course enrolment service, then re-test the capability.
- Give the Course enrolment service account, at site level:
  - `moodle/course:viewparticipants`;
  - `moodle/course:enrolreview`;
  - `moodle/user:viewdetails`;
  - `moodle/site:accessallgroups`;
  - `moodle/course:viewhiddencourses`.
  Then confirm in writing, before the Super Admin ticks the confirmation.
- **X2:** a dedicated, non-administrator service account and token for Course enrolment.
- Optional: a custom read-only function returning one user's enrolment records (status, start and end dates) in a course.
- Still open from earlier stages: X1, O1 and O2 (contact subscription); X4–X9; C1–C10; K-01; H2, H3 and H7; G9.

## 15. Backup and rollback

- **Backup:** `backups/phase-L4-moodle-courses-2026-12-23/`, with `MANIFEST.sha256` (paths relative to `files/`).
  - 15 files were backed up and verified before the first edit (15 OK). Ten were changed; five ended up unchanged (`MoodleClient.php`, `MoodleReportMetrics.php`, `LmsOperationLedger.php`, `lms-retention.php` and `test-security-phase1.cjs`).
  - The three earlier browser tests were added before their edit (18 OK).
  - Verified again at the end: 18 OK.
- **Rollback of code:** restore the backed-up files, then delete the new files listed in §3.
- **Rollback of the database:** see §8.

## 16. Cleanup

- **Processes:** I stopped only the PHP, Vite and gateway processes I started, by their recorded IDs. My test ports are free. The user's MariaDB (PID 13024) and dev servers were not touched.
- **Database:** I dropped `tst_l4_courses` and `tst_l4_app` (on 127.0.0.1 and localhost). It was created twice, the second time for the final browser run. The shared databases are unchanged.
- **Evidence:** the earlier stages' evidence files that the regressions overwrite were snapshotted, restored, and verified by hash (11 OK). The only docs files added are the L4 evidence files listed in §3.
- **Scratchpad:** my temporary secrets, fixture and log files were deleted.
- **Secrets scan:** no token, password, key or personal data in any L4 file or evidence file. The made-up test tokens are clearly fake.

Stage L4 stops here, waiting for owner approval.
