# Stage L3: Moodle read-only data and reporting

**Status: PASS WITH WARNINGS**: built and tested, against a fake Moodle only.

**Date:** 23 December 2026

**Scope:** TST Central LMS Integration, stage L3. It builds on L1 (foundation) and L2 (connection and authentication).

The platform can now show TST LMS totals in a separate **Analytics → Moodle LMS** section for the Super Admin:
- registered, active and suspended learners;
- total, active and inactive courses;
- course enrolments;
- course completions, once confirmed.

How it works:
- **Server only.** The platform server reads the figures from Moodle. The browser never contacts Moodle.
- **Report Builder.** Each figure comes from one Report Builder report that the TST LMS administrator builds.
- **Aggregates only.** Only counts are requested; no learner record is.
- **Validated.** Every answer is checked before it is used.
- **All or nothing.** A sync is saved as a whole snapshot or not at all.

| Item | Status |
|---|---|
| Staging LMS | None available (X3), so every test used a loopback fake Moodle. No request went to tst.edu.vn or any real Moodle. |
| Capabilities | All five are still OFF. KPI reporting was switched on only inside the throwaway test database, to test Sync Now, then switched off. |
| Learner data | No learner account was created or changed. No enrolment was touched. No subscription request was sent. |
| Production | Nothing was deployed. No production database was touched. No cron job was added. Migrations 029 and 031 are unchanged. |

---

## 1. Preflight

| Check | Result |
|---|---|
| Git status | There is no git repository (as in earlier stages). |
| Files changed since the L2 report | None, before L3 began. |
| Migration 029 | `a96615898f58a01a`: unchanged before and after. |
| Migration 031 | `cfb8443ae6fef74f`: unchanged before and after. |
| KPI module `tst-kpi-module.js` | `b3ffa23c41f7f533`: unchanged before and after. |
| WeSafety menu `wesafety-platform-integrated.js` | `4aacd723f761253d`: unchanged before and after. |
| Migrations | 34 before, 35 after (adds 035). |
| Shared databases (read-only) | `tst_partner_platform`: 39 migrations, last applied 2026-12-21 11:26:47. `tst_partner_platform_test`: 35 migrations, last applied 2026-11-15 20:00:19. Unchanged at the end. |
| Database safety | Established. All tests used a throwaway database, `tst_l3_reporting`, with its own user. Both were dropped afterwards. |

## 2. Moodle facts this stage relies on

These were read in the Moodle 5.0 source (MOODLE_500_STABLE). Nothing was run against a real Moodle.

**`core_reportbuilder_retrieve_report(reportid, page = 0, perpage = 10)`**
- Source: `reportbuilder/classes/external/reports/retrieve.php`.
- It checks the report's context and `permission::require_can_view_report`.
- It returns `details`, `data` and `warnings`:
  - `details`: the report's `id`, `name`, `source` (the report source class), `type` and other fields. It also includes `modifiedby`, a summary of the user who last edited the report.
  - `data`: `headers` (strings), `rows` (each `{columns: [...]}`) and `totalrowcount` (an integer).

**Count columns**
- The "Count" and "Count distinct" aggregations format their value as a PHP int.
- Source: `reportbuilder/classes/local/aggregation/count.php` and `countdistinct.php`.

**Count-only reports always return one row**
- When a report has only aggregated columns, no GROUP BY is added.
- So the report always returns exactly one row. The count is 0 when nothing matches.
- Source: `custom_report_table.php` and `base_report_table.php`. This was inferred from the code, not run.

**Report sources**

| Source | Class |
|---|---|
| Users | `core_user\reportbuilder\datasource\users` |
| Courses | `core_course\reportbuilder\datasource\courses` |
| Course participants | `core_course\reportbuilder\datasource\participants` (includes the enrolment and course-completion entities) |

No other core report source covers completions.

**Error codes:** the Moodle error codes used to explain a refused report, such as `errorreportview` and `invalidrecord`, were not confirmed in the source. Any unrecognised code shows Moodle's own message.

## 3. Implemented files

The backup was created before any edit and verified (15 files). 13 of those files were changed; `MoodleClient.php` and `MoodleException.php` were backed up but not changed.

### New files

| File | What it does |
|---|---|
| `apps/platform/api/app/Services/Lms/Moodle/MoodleReportMetrics.php` | The reporting adapter's rules, with no database or network access: the 8 metric definitions, answer validation, consistency checks, and the retry, stop and explanation rules. |
| `apps/platform/api/app/Services/MoodleReportingService.php` | The view, report set-up, and manual sync: gate checks, lock, retries, time budget, the all-or-nothing snapshot, logging and retention. |
| `apps/platform/api/database/migrations/035_lms_moodle_reporting.sql` | New tables `lms_moodle_report_metrics` (one row per metric; unique `report_id`) and `lms_moodle_report_syncs` (sync runs and snapshots; unique `running_slot`). |
| `apps/platform/api/database/rollbacks/035_lms_moodle_reporting.rollback.sql` | Manual rollback: drops both tables and the migration record. |
| `apps/platform/src/components/admin/analytics/MoodleAnalyticsSection.tsx` | Analytics → Moodle LMS: metric tiles, Sync Now, status, failed-sync alert, consistency checks and sync history. |
| `apps/platform/src/components/admin/lms/MoodleReportingCard.tsx` | LMS → Moodle → "Reporting reports": report IDs and the completions confirmation. |
| `apps/platform/tests/moodle-reporting.test.php` | 53 pure checks of the rules. |
| `apps/platform/tests/moodle-reporting.test.cjs` | 4 unit tests: the 53 checks, plus scans for direct Moodle calls, made-up values and portal scope. |
| `scripts/test-moodle-reporting-l3.cjs` | API end-to-end suite (64 checks) against a fake Moodle. |
| `scripts/test-moodle-analytics-ui-l3.cjs` | Browser test (26 checks). |

### Changed files

| File | Change |
|---|---|
| `apps/platform/api/app/Services/MoodleIntegrationService.php` | New `canUse()`: the capability is on, its own test passed under 24 hours ago, and the last connection test passed. New `clientFor()`: builds a client limited to read-only functions; the token stays inside it. New `reportingContext()`. `logSync()` is now public. `inUse` is true for KPI reporting. |
| `apps/platform/api/app/Controllers/MoodleController.php` | Three new methods: `reporting`, `saveReporting`, `syncReporting`. |
| `apps/platform/api/routes/api.php` | Three Super-Admin-only routes (§6). |
| `apps/platform/api/config/app.php` | `report_attempts` (from `LMS_REPORT_ATTEMPTS`, default 2, range 1–3) and `report_retry_delay_ms` (from `LMS_REPORT_RETRY_DELAY_MS`, default 500, range 0–5000). |
| `apps/platform/api/.env.example` | Documents the two new keys. |
| `apps/platform/api/app/Services/Lms/Moodle/MoodleCapabilities.php` | New KPI reporting description. |
| `apps/platform/api/database/lms-retention.php` | Also deletes reporting syncs older than 365 days, except the newest successful snapshot. |
| `apps/platform/src/api/moodle.ts` | Types and the three API calls. |
| `apps/platform/src/hooks/useMoodle.ts` | `useMoodleReporting`, `saveReports` and `sync`. |
| `apps/platform/src/components/admin/analytics/AnalyticsPage.tsx` | New `moodle` prop. When it is set, a "Moodle LMS" tab is added, and the filters and period are hidden on that tab. |
| `apps/platform/src/components/admin/analytics/analyticsMeta.ts` | Adds `"moodle"` to the section type and adds `MOODLE_SECTION`. `SECTIONS` (the platform tabs) is unchanged. |
| `apps/platform/src/routes/_shell.analytics.index.tsx` | The Super Admin route passes `moodle`. The Admin portal route is unchanged, so it never shows the tab. |
| `apps/platform/src/components/admin/lms/MoodleIntegrationTab.tsx` | Shows the reporting card, and the line "Used by Analytics → Moodle LMS" for KPI reporting. |

### Evidence

All in `docs/architecture/`.
- L3 suites: `phase-l3-moodle-reporting-results.json` and `phase-l3-moodle-analytics-ui-results.json`.
- Regressions: `phase-l3-regression-moodle-l1.json`, `-moodle-l1-run1.json`, `-moodle-l2.json`, `-moodle-ui-l1.json`, `-moodle-ui-l2.json`, `-isolation1314.json`, `-security-phase1.json` and `-security.json`.

## 4. Reporting adapter and functions

**The only Moodle function a sync can call is `core_reportbuilder_retrieve_report`**, read-only:
- The client is built with that function alone on its allow-list.
- Account and enrolment functions stay forbidden in any case.

**Each request:**
- A form-encoded POST with `reportid`, `page=0` and `perpage=1`.
- The token is sent only in the request body.

**One report per metric.** The TST LMS administrator builds each report with a single count column (request X7). The Super Admin enters the report IDs in LMS → Moodle → Reporting reports.

| Metric | Report source | Report definition shown to the Super Admin |
|---|---|---|
| Registered learners | Users | User ID with "Count distinct"; conditions for which accounts count as learners. |
| Active learners | Users | The same report, plus "Suspended: No". |
| Suspended learners | Users | The same report, plus "Suspended: Yes". |
| Courses | Courses | Course ID with "Count distinct". |
| Active courses | Courses | Plus "Course visibility: Shown". |
| Inactive courses | Courses | Plus "Course visibility: Hidden". |
| Course enrolments | Course participants | "Count": one per learner enrolment in a course. |
| Course completions | Course participants | "Count" with "Course completion: Completed: Yes". Read only after the Super Admin confirms that completion tracking is on (X6). Until then it shows "not verified". |

**Reporting period and source:**
- Every figure is a point-in-time total, "as at" the moment it was read. `retrieve_report` takes no date parameters.
- Each snapshot records `period_end`, the site address, the Moodle release, and the report ID behind each value.
- Moodle figures are always labelled "Source: Moodle LMS".

## 5. Data validation

| Rule | How it is done |
|---|---|
| Validate before saving or showing | `MoodleReportMetrics::validate` checks each answer, in this order: <br>1. It is an object with `details` and `data`. <br>2. `details.id` is the requested report. <br>3. `details.source` is one of the metric's allowed sources. <br>4. `headers`, `rows` and `totalrowcount` are present. <br>5. There is exactly 1 column. <br>6. There is exactly 1 row and `totalrowcount` is 1. <br>7. That row holds exactly 1 value. <br>8. The value is an integer, or a string of 1–12 digits, between 0 and 999,999,999,999. <br>Decimals, thousands separators, HTML, empty values, null, booleans and negative numbers are all rejected. |
| Zero is distinct from unavailable or failed | A value can be `ok` (the count; 0 is a real value), `not_configured` or `not_verified` (unavailable: shown as "Unavailable", value null), or `failed` / `skipped` (the whole sync fails). The UI never shows a missing figure as 0. A unit test scans for `?? 0` and `\|\| 0` fallbacks. |
| No duplicate counting | **At set-up:** a report can serve only one metric (a UNIQUE key, plus a 422 response). **At sync:** active + suspended must equal the learners total, active + inactive must equal the courses total, and no part may exceed its total; any mismatch fails the sync. Completions above enrolments only warn, because Moodle keeps completions after unenrolment. **Across syncs:** each snapshot replaces the last on screen; nothing is added up between syncs. |
| Period and source recorded | `period_end`, `site_url`, `site_release` and the report ID of each metric. |
| Incomplete or malformed answers rejected | Problems are named `malformed`, `wrong_report`, `wrong_source`, `not_aggregate` and `bad_value`. Messages describe only the answer's shape and never quote report content. A wrongly built report could hold names or email addresses. |
| Missing values never invented | Unconfigured metrics stay null. A failed sync stores no values. The UI shows "No Moodle figures yet" until the first successful sync. |
| Moodle kept apart from platform metrics | Moodle figures live in their own tables and API, under their own Analytics tab. Platform KPI calculations, tables and endpoints are untouched; a test checksummed 61 platform tables before and after every sync. |

## 6. Central API

All three routes are Super Admin only. Changes also need the CSRF token.

| Route | Middleware | What it does |
|---|---|---|
| `GET /api/lms/moodle/reporting` | `auth:super_admin` | Returns the latest successful snapshot, the last sync, a 10-run history, the set-up, whether a sync can run (and why not), and the limits. |
| `PUT /api/lms/moodle/reporting/reports` | `auth:super_admin`, `csrf` | Saves the report IDs and the completions confirmation. Platform set-up only: nothing is sent to Moodle. Changing the completions report withdraws its confirmation. |
| `POST /api/lms/moodle/reporting/sync` | `auth:super_admin`, `csrf` | Sync Now. Answers 409 `sync_running` while another sync runs. |

What the API returns, sends and logs:
- **Responses:** no learner names, email addresses, user IDs or records; the suites checked for these. The service-account name is not included either.
- **Moodle traffic:** server-side only.
- **Logging:** each sync writes one `lms_sync_log` row (`report_sync`, status, `moodle-report-sync:<id>`, HTTP status, Moodle error code, duration) and one `lms.moodle_report_sync` activity-log entry. Neither contains personal data or the token.

## 7. Synchronisation (manual only)

**Gate.** Before anything is sent, a sync requires all of the following:
- `LMS_INTEGRATION_ALLOWED` is true;
- KPI reporting is switched on (it is OFF by default);
- its own test passed less than 24 hours ago;
- the last connection test passed;
- at least one metric has a report.

**Overlap prevention:**
- A unique `running_slot` lets only one sync row hold the "running" state.
- A second request gets 409.
- A crashed sync is closed as "Abandoned" once its lock expires. The lock lasts the time budget plus 60 seconds: 236 seconds with the defaults.

**Timeouts and retries:**
- Each read times out after `LMS_TIMEOUT_SECONDS` (default 10).
- Only a read with no answer (timeout, connect, DNS, network) or an HTTP 5xx is tried again, up to `LMS_REPORT_ATTEMPTS` (default 2), with `LMS_REPORT_RETRY_DELAY_MS` between tries.
- Moodle refusals, TLS failures and malformed answers are never retried.
- A failure that affects the whole connection stops the remaining reads: an invalid or revoked token, an access exception, disabled web services, a redirect or TLS. Their metrics are marked `skipped`.
- The whole sync has a budget of min(240 s, 8 × attempts × (timeout + 1)): 176 seconds with the defaults.

**All or nothing:**
- A sync succeeds only if every configured report was read and validated, at least one value was read, and no consistency check failed. Only then does it become the snapshot.
- A failed sync keeps statuses and messages but no values. The previous successful snapshot stays on show, with a "The last Moodle sync failed" alert.

**Not scheduled:** no cron job was added and nothing runs on a timer.

## 8. React Analytics

**Analytics → Moodle LMS** (Super Admin portal only):
- learner, course, enrolment and completion totals;
- "Source: Moodle LMS" and the site address;
- the last successful sync, the reporting period ("Totals as at …") and the Moodle version;
- consistency checks and sync history;
- Sync Now, disabled with its reason when a sync can't run;
- clear states: "No Moodle figures yet"; "Unavailable" with "No Moodle report set" or "Not verified"; and "The last Moodle sync failed", which names each rejected report and says the previous snapshot is shown.

The platform date filters are hidden on this tab, since they don't apply to Moodle figures. The other tabs and their calculations are unchanged.

**LMS → Moodle → Reporting reports:**
- eight report-ID fields, each with its source and definition;
- the completions confirmation;
- error messages shown under each field.

## 9. Security controls

| Restriction | How it is enforced |
|---|---|
| Reporting OFF by default | The migration default is 0. A test verified it at the start and the end. |
| Needs a passing L2 connection test and a separate capability test | `canUse()` checks both on every sync. A passing general test never switches reporting on; a test checks this. |
| No learner-level data | Aggregate reports only. `perpage=1`. Answers are validated and then discarded; only the count is kept. Report editor details (`modifiedby`) are never read. |
| No account creation or change, no enrolment, no subscription | The sync client allows only `core_reportbuilder_retrieve_report`. `MoodleClient::FORBIDDEN` refuses the rest. Contact subscription stays blocked. |
| No direct Moodle request from React | All calls go to `/api/lms/moodle/reporting*`. A unit test scans for Moodle REST paths and absolute URLs. The browser test recorded no browser request to the fake Moodle. |
| Super Admin only | The routes use `auth:super_admin` (and `csrf`); there are 401, 403 and 419 tests. The tab is offered only by the Super Admin route. |
| Token | Decrypted only inside `clientFor()`. Never in a URL, response, log or snapshot; checked in responses, logs, snapshots and audit entries. |
| Logs | Moodle error messages pass through `MoodleClient::safe()`, which removes the token and email addresses. `debuginfo` is never stored. |
| No live Moodle access | Mocks only. `LMS_INTEGRATION_ALLOWED` stays false in `.env.example`. |

## 10. Test results

All of these ran on 23 December 2026 against the fake Moodle.

| Suite | Result |
|---|---|
| PHP lint (all new and changed PHP files) | Clean |
| TypeScript (`tsc --noEmit`) | Exit 0. The first run found 2 errors in the new files (`errorMessage` needs a fallback text); both were fixed. |
| Unit tests `node --test tests/*.test.cjs` | **105 passed, 0 failed**: 101 earlier and 4 new, including 53 pure checks. |
| Migration 035 on a fresh database | Applied. Result: 35 migrations, 8 metric rows, all capabilities OFF. |
| Rollback 035, then migrate again | Rollback: both tables dropped and the migration record removed (34). Re-migrate: 35 again. |
| `lms-retention.php` | Exit 0. |
| **L3 API suite** `test-moodle-reporting-l3.cjs` | **64 passed, 0 failed.** The first run had 56 passed and 2 failed, both test-code problems. A substring check for "4800" also matched seeded platform figures; it was replaced by a "no Moodle field in platform analytics" check. A JSON parse failed because `mysql -B` escapes backslashes; it now uses raw output. |
| **L3 browser test** `test-moodle-analytics-ui-l3.cjs` | **26 passed, 0 failed** (first run). |
| L1 API suite (regression) | Run 1: 56 passed, 1 failed. Run 2: **57 passed, 0 failed.** The suite assumes an empty `lms_moodle_settings` table, which the L3 browser test had left filled. It passed unchanged once the row was cleared. Both runs are kept as evidence. |
| L2 API suite (regression) | **51 passed, 0 failed** |
| L2 browser test (regression) | **23 passed, 0 failed** |
| L1 browser test (regression; PHP with LMS traffic not allowed) | **22 passed, 0 failed** |
| Sales Agent isolation (1.3.14) | **30 passed, 0 failed** |
| Security Phase 1 | **236 passed, 0 failed.** 1 expected warning: no Secure cookie flag over local HTTP. 1 skip: Apache. |
| Main security suite | **124 passed, 0 failed** |

**What the L3 suites cover:**
- valid aggregate reports;
- zero values, as distinct from not configured or not verified;
- missing report permission, at the capability test (`nopermissions`) and per report (HTTP 200 `errorreportview`);
- missing reporting function, at the capability test and during a sync (`accessexception`);
- invalid formats: a report that lists learners, a malformed answer, the wrong source, a non-integer value, no rows;
- Moodle HTTP 200 errors (`errorreportview`, `invalidrecord`, `invalidtoken`);
- a timeout followed by a successful retry, a timeout on both attempts, and HTTP 502 followed by a successful retry;
- overlapping syncs: a seeded running row; a real concurrent pair on two API servers sharing one database; recovery of a crashed sync;
- totals that don't add up (double counting);
- every failed sync keeping the previous snapshot;
- Super Admin only: 401, 403 for staff Admin and Sales Agent, and 419 without the CSRF token;
- platform KPI data unchanged: 61 table checksums, `/api/analytics` and `/api/analytics/dashboard` identical before and after;
- no token, learner name or email, report-editor details, service-account name or debuginfo in any response, log or table.

## 11. Deliberate behaviour changes

1. KPI reporting is now marked "in use" in the L1/L2 Moodle view, because Moodle Analytics uses it. The other capabilities are still "not in use".
2. `MoodleIntegrationService::logSync()` is now public, so the reporting service can write to the same log.

No earlier test was changed.

## 12. Warnings and outstanding staging requirements

**Warnings**
1. **Mocks only.** The report answer format comes from reading the Moodle 5.0 source; no real Moodle has been tested. The first staging run should be read-only (Sync Now only).
2. **The report contract is the LMS administrator's job (X7).** Moodle's web service does not show a column's aggregation. The platform therefore rejects anything that is not a single whole number from the right source, and cross-checks the totals. A one-cell report holding some other number from the right source would still pass, so each report must be built as defined in §4.
3. **The add-up checks are strict.** If the TST LMS definitions are meant to differ (for example, if total learners includes accounts that are neither active nor suspended), every sync will fail. You may prefer those checks as warnings.
4. **Point-in-time totals only.** Moodle's `retrieve_report` takes no dates. Period figures, such as new enrolments this month, would need date-conditioned reports. They are not in this stage.
5. **Re-test daily.** No cron job was added, so without the health check KPI reporting must be re-tested at least every 24 hours before Sync Now.
6. **Sync runs inside the web request.** In the worst case that is up to about 3 minutes with the defaults. On Hostinger shared hosting, proxy or PHP timeouts may cut it short. The lock then expires on its own; nothing partial is saved.
7. **Unconfirmed error codes.** Moodle's error codes for a report the account may not view (`errorreportview` and similar) were not confirmed in the source. Unknown codes show Moodle's own message.
8. **Moodle 5.0.** The warning carried over from L2 still applies: Moodle 5.0's security support ended on 5 October 2026.

**Needed from the TST LMS side, or decisions**
- **X3:** a staging LMS for a read-only first sync.
- **X7 (now concrete):** eight count-only custom reports as in §4. The service account must be in each report's audience and hold `moodle/reportbuilder:view`.
- **X6:** confirmation that completion tracking is on, before course completions are shown.
- **X2:** a dedicated, non-administrator service account and token for KPI reporting.
- Still open from earlier stages: X1, O1 and O2 (contact subscription); X4, X5, X8 and X9; C1–C10; K-01; H2, H3 and H7; G9.

## 13. Backup and rollback

- **Backup:** `backups/phase-L3-moodle-reporting-2026-12-23/`. It holds 15 files with `MANIFEST.sha256`, whose paths are relative to `files/`. It was verified before the edits and again at the end (15 OK).
- **Rollback of code:** restore those 15 files and delete the new files listed in §3.
- **Rollback of the database:** run `database/rollbacks/035_lms_moodle_reporting.rollback.sql` by hand. In production, the policy is to restore the database backup.

## 14. Cleanup

- **Processes:** I stopped the PHP, Vite and gateway processes I started, after checking each command line. My test ports are free. The user's MariaDB (PID 13024) and dev servers were not touched.
- **Database:** I dropped `tst_l3_reporting` and `tst_l3_app` (on 127.0.0.1 and localhost). The shared databases are unchanged.
- **Evidence:** the earlier stages' evidence files that the regressions overwrite were snapshotted, restored, and verified by hash.
- **Scratchpad:** my temporary secrets, fixture and log files were deleted.

Stage L3 stops here, waiting for owner approval.
