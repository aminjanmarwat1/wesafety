# Phase L1 – Central LMS Integration Foundation: implementation report

| | |
|---|---|
| Date | 23 December 2026 |
| Stage | L1 of `TST_CENTRAL_LMS_INTEGRATION_PLAN.md` |
| Status | **PASS WITH WARNINGS**: all brief items built and tested with mocks; nothing deployed, connected or switched on |
| Backup | `backups/phase-L1-central-lms-foundation-2026-12-23/`: 5 files, `MANIFEST.sha256` verified before and after |
| Migration | `033_lms_moodle_foundation.sql` (additive). Applied only to a throwaway test database, since dropped |

## 1. Summary

The PHP API now has a Moodle adapter, encrypted Moodle credentials, five capability switches (all off), an operation
ledger for retry-safe calls, health checks, sync logging with retention, and a Super Admin **Moodle** tab on the LMS
page. Two locks protect every Moodle request:

1. the server switch `LMS_INTEGRATION_ALLOWED`, off by default;
2. a per-capability switch, which a Super Admin can turn on only after that capability's connection test passes.

No request was sent to any real Moodle. All tests used a local fake Moodle.

The existing JSON LMS connector (`LmsProvider`, `LmsHttp`, `LmsIntegrationService`, `/api/lms/*`) is unchanged.

## 2. Preflight

| Check | Result |
|---|---|
| Git | No repository (as in earlier stages) |
| Changes by others since the central plan | None found (mtime scan) |
| Protected files (must not change) | Unchanged before and after: 029 `a96615898f58a01a`, 031 `cfb8443ae6fef74f`, `tst-kpi-module.js` `b3ffa23c41f7f533`, `wesafety-platform-integrated.js` `4aacd723f761253d` (sha256, first 16 hex) |
| Migrations | 32 before L1, 33 after (033 added; none overwritten) |
| Shared databases | `tst_partner_platform` and `tst_partner_platform_test` read only; never written to |

## 3. What was built

### 3.1 Moodle adapter (`app/Services/Lms/Moodle/`)

- **Requests**
  - `MoodleClient` POSTs form-encoded data to `{site}/webservice/rest/server.php`.
  - The token goes in the request body only, never in the URL.
  - Nested parameters use PHP form notation.
- **Transport** (`CurlMoodleTransport`, behind the `MoodleTransport` interface)
  - TLS verification on, no redirects.
  - Connect timeout of 5 s at most; total timeout `LMS_TIMEOUT_SECONDS` (default 10 s, minimum 2 s).
  - Answers are capped at 2 MB.
- **HTTP 200 errors.** Every answer is checked for Moodle's `{exception, errorcode, message}` shape before it counts
  as a success. Errors are classified as follows:

  | Class | Error codes |
  |---|---|
  | auth | `invalidtoken`, `accessexception`, … |
  | config | `nopermissions`, `wsnoinstance`, … |
  | remote | any other code |

- **Other answers**
  - Non-JSON, 5xx, 404, oversized and `null` answers are handled. `null` counts as success only for functions that
    return nothing.
  - Each failure is marked as *definite* or *ambiguous*. A write with no answer is ambiguous and is never retried
    automatically.
- **Function guard**
  - Only allow-listed functions can be called.
  - These are refused in L1 without sending anything: `core_user_create_users`, `core_user_update_users`,
    `core_user_delete_users`, `enrol_manual_enrol_users`, `enrol_manual_unenrol_users`.
- **Safe errors**
  - Moodle's `debuginfo` and response bodies are never kept.
  - Messages are redacted: the token in raw, URL and form encodings, email addresses and control characters are
    removed, and messages are capped at 250 characters.
- **Site address**
  - A pasted REST path is reduced to the site address.
  - User, password, query and fragment are refused.
  - In production the address must use https, and private, loopback and localhost hosts are refused.
- **Site info.** Only the release, version, site name and function names are kept. The service account's username and
  id are dropped.

### 3.2 Credentials

- **Storage**
  - Tokens are stored encrypted with the existing `LmsCrypto` (AES-256-GCM, `v1:` prefix, `LMS_ENCRYPTION_KEY`).
  - There is one connection token, plus an optional token per capability, so each Moodle service account can have its
    own token (plan SC-2).
- **What the browser sees**
  - The browser only ever receives `hasToken`, a mask (`••••••••` + the last 4 characters) and whether the token can
    be decrypted.
  - Token fields are write-only and cleared after saving.
- **What the logs see**
  - Tokens are never logged.
  - The audit log (`user_activity_logs`) records only the names of the fields that changed.
- **Server switch.** New server setting `LMS_INTEGRATION_ALLOWED` (default `false`; added to `.env.example` and
  `config/app.php`). When it is off:
  - nothing is sent to Moodle, not even a test (the attempt is logged as `skipped`);
  - no capability can be switched on;
  - the health job does nothing.

### 3.3 Capabilities

There are five independent switches, stored in `lms_moodle_capabilities`. Migration 033 seeds them all at `0`.

| Capability | Required Moodle functions | Can be tested in L1 |
|---|---|---|
| Contact subscription | (custom plugin) | **No**: blocked until X1, so it can never be switched on in L1 |
| Learner lookup | site info, `core_user_get_users_by_field` | Yes |
| Course enrolment | site info, `core_enrol_get_course_enrolment_methods`, `core_enrol_get_users_courses`, `core_enrol_get_enrolled_users`, `enrol_manual_enrol_users` | Yes. The switch has no effect yet: enrolment calls stay refused in L1 |
| KPI reporting | site info, `core_reportbuilder_list_reports`, `core_reportbuilder_retrieve_report` | Yes. No consumer yet |
| WeSafety reporting | same as KPI reporting | Yes. No consumer yet |

**Switching a capability on.** All of these must hold:

1. the server allows LMS traffic;
2. the capability can be tested;
3. a site address is set;
4. a token is present and decrypts with the current key;
5. the last test passed;
6. that test was less than 24 hours ago;
7. a Super Admin sends `enabled: true`.

A test on its own never switches anything on.

**How a capability is tested**

- One `core_webservice_get_site_info` call.
- The functions the token holds are compared with what the capability needs.
- The test fails if a function is missing.
- It also fails if the token holds account-changing or enrolment functions the capability does not need (least
  privilege). For example, a lookup token that can create accounts is refused.

**Automatic switch-off**

| Change | Effect |
|---|---|
| Site address changed | Every capability is switched off |
| Connection token changed | Capabilities that use the connection token are switched off |
| Capability token changed | That capability is switched off |
| Test or health check fails | That capability is switched off |

### 3.4 Super Admin interface

The LMS page has a new **Moodle** tab, shown only in the Super Admin portal (`/lms`; the staff Admin portal does not
show it). It contains:

- **Banners**
  - LMS traffic is not allowed on this server.
  - No `LMS_ENCRYPTION_KEY` is set.
- **Connection card**
  - Status (not configured / not tested / connected / failed / token unreadable).
  - Last successful connection.
  - Site address.
  - Token field (write-only, mask shown).
  - Moodle version field, with match or mismatch against the site's reported release.
  - Remove token, Test connection (disabled while traffic is not allowed) and Save.
- **Capabilities card**
  - One row per capability.
  - A switch, locked with the reason when it can't be switched on.
  - The last test result, an optional own token and a Test button.
- **Activity card**
  - Last sync status.
  - Error summary (24 h / 7 days).
  - Recent errors, with Moodle error codes and no personal data.

### 3.5 Logging, health and retry safety

- **Operation ledger** (`lms_operations`, `LmsOperationLedger`)
  - Each operation has a unique key; the deterministic form is `capability:operation:` plus the first 40 hex
    characters of sha256(subject).
  - A completed key is not sent again; the stored result is returned.
  - A definite failure may be retried.
  - An ambiguous write becomes `unknown` and is resent only after staff confirm it.
  - Concurrent workers can't claim the same key.
  - A stale interrupted write is parked as `unknown`; a stale read is reclaimed.
  - Connection tests use a fresh random key, because they are repeatable reads.
- **Sync log.** `lms_sync_log` gained `capability`, `operation_key`, `http_status`, `lms_errorcode` and
  `duration_ms`. Every test writes one row.
- **Health checks** (`lms_health_checks`)
  - The CLI job `database/lms-health.php` re-tests enabled capabilities every 15 minutes (cron template).
  - It exits 1 when any check fails.
- **Retention**
  - The CLI job `database/lms-retention.php` (daily, cron template) deletes sync log rows older than 365 days, health
    checks older than 90 days, and finished ledger rows older than 365 days.
  - Unfinished (`unknown` / `processing`) operations are kept for staff.
- **Personal data.** Ledger and log rows hold record codes and hashes. Email addresses are redacted from every stored
  message.

### 3.6 API routes

All routes are Super Admin only (the role plus a Super Admin portal session). Changes also need the CSRF token.

| Method | Path | Middleware |
|---|---|---|
| GET | `/api/lms/moodle` | `auth:super_admin` |
| PUT | `/api/lms/moodle/connection` | `auth:super_admin`, `csrf` |
| POST | `/api/lms/moodle/test` | `auth:super_admin`, `csrf` |
| PUT | `/api/lms/moodle/capabilities/{capability}` | `auth:super_admin`, `csrf` |
| POST | `/api/lms/moodle/capabilities/{capability}/test` | `auth:super_admin`, `csrf` |

Staff Admins and Sales Agents get 403. Unauthenticated requests get 401. A change without the CSRF token gets 419.
No existing route, permission or response shape changed.

## 4. Migration 033

`apps/platform/api/database/migrations/033_lms_moodle_foundation.sql` is additive only.

- **New tables**
  - `lms_moodle_settings` (single row)
  - `lms_moodle_capabilities` (5 rows, `enabled = 0`, inserted with `INSERT IGNORE`)
  - `lms_operations` (unique `operation_key`)
  - `lms_health_checks`
- **Changed table.** `lms_sync_log` gains 5 nullable columns and the index `idx_lms_sync_log_capability`.
- **Rollback.** `database/rollbacks/033_lms_moodle_foundation.rollback.sql` drops the 4 tables, the 5 columns and the
  index, and removes the `schema_migrations` row. Run it by hand on development or staging only.
- **Where it was applied.** Only on the throwaway database `tst_l1_moodle`, cleanly; that database has been dropped.
  It was **not** applied to `tst_partner_platform`, `tst_partner_platform_test` or any production database.

## 5. Files

**Changed** (all 5 backed up first):

| File | Change |
|---|---|
| `apps/platform/api/routes/api.php` | `use MoodleController` and the 5 routes above |
| `apps/platform/api/config/app.php` | `lms.integration_allowed`, `lms.log_retention_days` (365), `lms.health_retention_days` (90) |
| `apps/platform/api/.env.example` | `LMS_INTEGRATION_ALLOWED=false`, with a comment |
| `apps/platform/api/deploy/crontab.txt` | Health (`*/15`) and retention (`40 3`) lines. A template only; not installed anywhere |
| `apps/platform/src/components/admin/lms/LmsIntegrationPage.tsx` | Moodle tab trigger and content, Super Admin portal only |

**Created**

- **API**
  - `app/Services/Lms/Moodle/` holds the adapter: `MoodleClient.php`, `MoodleCapabilities.php`, `MoodleException.php`,
    `MoodleTransport.php`, `MoodleRawResponse.php` and `CurlMoodleTransport.php`.
  - `app/Services/Lms/LmsOperationLedger.php`
  - `app/Services/MoodleIntegrationService.php`
  - `app/Controllers/MoodleController.php`
  - `database/lms-health.php` and `database/lms-retention.php`
  - Migration 033 and its rollback
- **React**
  - `src/api/moodle.ts`
  - `src/hooks/useMoodle.ts`
  - `src/components/admin/lms/MoodleIntegrationTab.tsx`
- **Tests**
  - `apps/platform/tests/moodle-client.test.cjs` and `moodle-client-fixture.php`
  - `apps/platform/tests/moodle-foundation.test.cjs` and `moodle-foundation.test.php`
  - `scripts/moodle-l1-fixtures.php`
  - `scripts/test-moodle-foundation-l1.cjs`
  - `scripts/test-moodle-ui-l1.cjs`
- **Evidence**
  - `docs/architecture/phase-l1-moodle-foundation-results.json`
  - `docs/architecture/phase-l1-moodle-ui-results.json`
  - `docs/architecture/phase-l1-regression-isolation1314.json`
  - `docs/architecture/phase-l1-regression-security-phase1.json`
  - `docs/architecture/phase-l1-regression-security.json`

## 6. Test results (actually executed, 23 Dec 2026)

All tests ran on the throwaway database `tst_l1_moodle` (on the local MariaDB, with `APP_ENV=testing`) against a
loopback fake Moodle. Final runs:

| Suite | Result |
|---|---|
| PHP lint, every new and changed PHP file | Clean |
| `tsc --noEmit` (platform) | Exit 0 |
| Platform unit tests `node --test tests/*.test.cjs` | **94 passed, 0 failed**: 85 existing (the LMS connector tests among them) and 9 new. The new ones are the 8 adapter tests and the foundation test, which runs 18 PHP checks |
| L1 API suite `scripts/test-moodle-foundation-l1.cjs` | **57 passed, 0 failed** |
| L1 browser smoke test `scripts/test-moodle-ui-l1.cjs` (Edge, headless, gateway stack) | **22 passed, 0 failed** |
| Regression: Stage 1.3.14 Sales Agent isolation | **30 passed, 0 failed** |
| Regression: Security Phase 1 suite | **236 passed, 0 failed**, 1 warning (`COOKIE_SECURE` on local HTTP, expected), 1 skipped |
| Regression: `test-security.cjs` | **124 passed, 0 failed** |

The brief's test list and where each item is covered:

| Brief item | Covered by |
|---|---|
| Form-encoded requests | Adapter test 1. API check 18 (POST, form-encoded, token in the body, no query string) |
| Moodle errors with HTTP 200 | Adapter test 3. API check 32 |
| Invalid credentials | API checks 32–34 (`invalidtoken` logged; capability can't be enabled) |
| Timeouts | Adapter test 5 (a timed-out read is definite, a timed-out write ambiguous). API checks 36–37 and 42 |
| Encrypted token storage | Foundation checks (encrypts, decrypts, and can't be decrypted with another key). API check 12. Browser check |
| Token redaction | Adapter test 4. API checks 11, 27, 33 and 53. Browser checks (token absent from the page and API responses) |
| Capability switches | API checks 6–8, 15–16 and 20–31. Browser checks (5 switches, off, locked) |
| Super Admin permissions | API checks 1–5 (401 / 403 for staff Admin and Sales Agent / 419 without CSRF) |
| Retry and duplicate prevention | API checks 43–51 (ledger) |
| Existing LMS connector regression | Existing unit tests (in the 94). API checks 56–57 (`/api/lms/settings` shape, `/api/lms/overview`) |

**First-run failures, all fixed in the test harness, not in product code**

- An event-loop block in the health-job check (fixed with an asynchronous child process).
- A missing `FRONTEND_ORIGINS` value for a directly started PHP server.
- A fixture teardown that removed the seeded owner account (narrowed to its own `l1test_` users).
- Selector and timing fixes in the browser test.

After each fix the full suite was re-run on a fresh database.

## 7. Safety confirmations

- No request was sent to any real Moodle, including `tst.edu.vn`. The fake Moodle only ever received site-info calls
  (API check 55).
- No Moodle account is created, changed or deleted, and no enrolment is made. The adapter refuses those functions.
- No KPI or WeSafety code changed. `tst-kpi-module.js` and `wesafety-platform-integrated.js` are byte-identical.
- No integration was activated:
  - `LMS_INTEGRATION_ALLOWED` defaults to `false`;
  - all switches default to off;
  - nothing was deployed;
  - no production database or credential was touched.
- No new dependency was added. No existing route, permission, response structure or UI outside the new tab changed.

## 8. Warnings and limitations

1. **Mocks only.** The adapter has not met a real Moodle 5.0 server. Error codes and function lists follow the Moodle
   5.0 source. A staging LMS (X3) is needed before any live test.
2. **Switches without consumers.** Course enrolment, KPI reporting and WeSafety reporting can be tested and switched
   on, but no code uses them yet (`inUse: false`). That code comes in L2 and L3. Contact subscription cannot be
   switched on until X1.
3. **Capability tests check permissions, not data.** A test calls site info and compares function lists. It does not
   call the capability's own functions, which comes with L2 and L3 together with strict id and metric validation
   (plan SC-6).
4. **Deployment prerequisites.** Each server needs `LMS_ENCRYPTION_KEY` and migration 033. The cron lines must be
   installed by whoever runs the server. None of this is done.
5. **Moodle 5.0 is out of security support** (L-02, since 5 Oct 2026). Going live on it needs the owner to accept that
   risk, or an upgrade.

## 9. Outstanding blockers (unchanged from the central plan)

| Item | Blocks |
|---|---|
| X1: specification of `local/customuserview` / `webhookgetresponse.php`, plus decisions O1 and O2 | Contact subscription |
| X2: one external service and service account per capability, each with a token | Any live test; least privilege |
| X3: staging LMS with test courses and test learners | All live tests |
| X4: confirmed Moodle version and upgrade plan (L-02); email uniqueness | L2, risk sign-off |
| X5: student role id, manual enrolment methods, Moodle course ids | L2 (enrolment) |
| X6, X7 (X8 optional): completion tracking; report-builder reports with their ids | L3 (KPI / WeSafety reporting) |
| X9: rate limits and maintenance windows | Scheduler settings |
| C1–C10: owner decisions in the central plan (C2 no account creation, C3 nothing automatic on cancel, C4 R1 reporting, C5/C6 who sees metrics, …) | L2 onwards |
| K-01/A1, H2, H3, H7 | Showing Moodle figures in the KPI module or WeSafety |
| G9: the Stage 1.3.14 S1 Sales Agent fix, pending approval | Unchanged; the new routes are Super Admin only |

## 10. How to run the tests again

Use a throwaway `tst_*` database with migrations applied and `APP_ENV=testing`. The scripts refuse any other database.

```
cd apps/platform && node --test tests/*.test.cjs
DB_DATABASE=tst_… APP_ENV=testing (+ DB_* and key variables) node scripts/test-moodle-foundation-l1.cjs
BASE=http://127.0.0.1:<gateway> DB_DATABASE=tst_… APP_ENV=testing node scripts/test-moodle-ui-l1.cjs
```

**Restoring the backup.** Copy the files under `backups/phase-L1-central-lms-foundation-2026-12-23/files/` back to the
same paths, and delete the created files listed in §5. If migration 033 was applied to a database, run its rollback
there.
