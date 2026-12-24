# Phase L2 – Moodle connection & authentication: implementation report

| | |
|---|---|
| Date | 23 December 2026 |
| Stage | L2 of `TST_CENTRAL_LMS_INTEGRATION_PLAN.md` (builds on `PHASE_L1_IMPLEMENTATION_REPORT.md`) |
| Status | **PASS WITH WARNINGS**: built and tested with mocks only. No staging LMS was available. Nothing was deployed or switched on |
| Backup | `backups/phase-L2-moodle-connection-auth-2026-12-23/`: 21 files, `MANIFEST.sha256` verified before the first edit and again at the end |
| Migration | `034_lms_moodle_connection_checks.sql` (additive, nullable columns only). Applied only to a throwaway test database, since dropped |

## 1. Summary

A connection test is now a real verification. It reports eight named checks, in the order Moodle itself applies them:

1. site reachable over verified HTTPS, with no redirect;
2. REST web services enabled;
3. token accepted;
4. service account allowed to use web services;
5. service account identified;
6. Moodle version supported;
7. Moodle's own address matches the configured one;
8. functions available to the token.

Each capability test adds its own checks:

- the required functions are in the token's external service;
- least privilege (no unneeded write functions, and not a site administrator);
- one read-only permission probe;
- a note on what a read-only check cannot prove.

The Super Admin's Moodle tab shows all of this: token status, the service account, version support, the available functions, and clear messages for failed authentication and insufficient permissions.

**The general connection test never passes a capability.** A capability can be switched on only after its own test passes. All five capabilities remain OFF. No real Moodle was contacted.

## 2. Preflight

| Check | Result |
|---|---|
| Git | No repository |
| Changes since the L1 report | None (mtime scan) |
| Protected files | Unchanged before and after: 029 `a96615898f58a01a`, 031 `cfb8443ae6fef74f`, `tst-kpi-module.js` `b3ffa23c41f7f533`, `wesafety-platform-integrated.js` `4aacd723f761253d` |
| Migrations | 33 before, 34 after; none overwritten |
| Shared databases | `tst_partner_platform` (39 migrations, last applied 2026-12-21 11:26:47) and `tst_partner_platform_test` (35, 2026-11-15 20:00:19). Read only; unchanged at the end |

## 3. Authentication architecture

- **One path to Moodle.** React → PHP API (Super Admin only) → `MoodleClient` → `CurlMoodleTransport` → Moodle REST. The browser never contacts Moodle; a unit test scans `src/` for REST paths and `wstoken`.
- **Dedicated service-account tokens.**
  - There is one connection token, plus an optional token per capability, so each capability can use its own Moodle service account and external service.
  - Tokens are stored encrypted (AES-256-GCM, `LMS_ENCRYPTION_KEY`).
  - They are never returned to React. React sees only a mask with the last 4 characters and the token state.
  - They are never logged and never put in a URL.
- **Requests.** Form-encoded POST to `/webservice/rest/server.php`, with the token only in the body.
- **Failure handling.** Every answer is checked for Moodle's HTTP 200 error form. Each failure is mapped to a token state and a message saying what it means and who can fix it:

| What Moodle answers (verified in the Moodle 5.0 source) | Failing check | Token state shown |
|---|---|---|
| HTTP 403 with no content (`webservice/rest/server.php`: web services or REST disabled) | REST web services | Not verified |
| `invalidtoken`: an unknown or revoked token, or one Moodle deleted after it expired | Token accepted | Not recognised (invalid or revoked) |
| `accessexception`: an expired token, an IP restriction, a disabled service, or a function missing from the service. Moodle gives the reason only with debugging on, so the message lists these causes | Token accepted | Refused (expired or restricted) |
| `wsaccessusersuspended`, `…deleted`, `…unconfirmed`, `…expired` (password), `…nologin` | Service account | Service account blocked |
| `sitemaintenance` | Service account | Accepted (the site is in maintenance) |
| `nopermissions` from a probe | Capability permission check | Shows the Moodle permission named in Moodle's own message |

**Identity.** From `core_webservice_get_site_info` only these are kept: the service account's user name, its Moodle user id, the `userissiteadmin` flag, Moodle's own address, the site name, the release and version, and the function names. Name parts, email, picture and private access key are not kept. The service-account name appears only in the settings rows and the screen, never in logs or health checks.

**Change from L1.** L1 deliberately dropped the account name and id. L2 keeps them because the brief requires showing the service-account identity. The L1 `siteInfo()` method keeps its old shape; the new data comes from `siteDetails()`.

## 4. Moodle version verification

`MoodleVersionPolicy` uses the dates on moodledev.io/general/releases, read 23 Dec 2026.

| Release reported | Result |
|---|---|
| Older than 4.5 (for example 4.4, 4.1, 3.11) | **Fail**: unsupported (`too_old`) |
| No readable release | **Fail** (`unknown`) |
| 5.0: security support ended 5 Oct 2026 (also 4.4, which is below the minimum anyway) | **Warning** (`security_ended`). The connection passes, but going live needs the owner to accept the risk (plan L-02) |
| 4.5 LTS (until 4 Oct 2027), 5.1 (until 19 Apr 2027), 5.2 (until 4 Oct 2027), 5.3 LTS (until 1 Oct 2029) | Pass (`supported`) |
| A branch newer than the table | Warning (`newer`) |
| Differs from the **expected version** the Super Admin entered (prefix match: 5.0 matches 5.0.2+) | **Fail**, until the version is confirmed and the expected version updated. This acts as a pin against an unannounced branch upgrade |

## 5. API functions and permission checks

- **Function discovery.** The `functions` list in site info is the token's own external service (Moodle reads `external_services_functions`). The platform never assumes a function is enabled because Moodle core has it.
- **Probes.** Moodle has no web-service function that lists an account's permissions. So each capability runs one read-only probe that needs its permission but returns no learner data. What each probe cannot prove is shown on screen and listed in the "Cannot prove" column.

| Capability | Required functions (in the token's service) | Read-only probe | Proves | Cannot prove (shown as a note) |
|---|---|---|---|---|
| Learner lookup | site info, `core_user_get_users_by_field` | `core_user_get_users_by_field(field=id, values=[0])`: a user that can't exist | The function runs for this token | Seeing other users' emails (`moodle/user:viewdetails`). Needs a staging test learner (X3) |
| Course enrolment | site info, `core_enrol_get_course_enrolment_methods`, `core_enrol_get_users_courses`, `core_enrol_get_enrolled_users`, `enrol_manual_enrol_users` | `core_enrol_get_users_courses(userid=<the service account's own id>)` | The enrolment read functions run | Enrolling (`enrol/manual:enrol`, student role). `enrol_manual_enrol_users` is never called; needs staging (X3, X5) |
| KPI reporting / WeSafety reporting | site info, `core_reportbuilder_list_reports`, `core_reportbuilder_retrieve_report` | `core_reportbuilder_list_reports(page=0, perpage=1)`. Moodle checks `moodle/reportbuilder:view` first | The report permission | Access to each custom report, which depends on its audience (X7) |
| Contact subscription | — | none | — | **Blocked** until X1 (plugin source and behaviour); can never be tested or enabled |

**Least privilege.** A capability test fails if the token can call account-changing or enrolment functions the capability doesn't need. It also fails if the service account is a Moodle site administrator; at connection level that is a warning.

**Results with the fake Moodle** (L2 API suite):

- Learner lookup with a dedicated account: passes.
- Course enrolment: passes; its probe used the account's own id (103), and enrolment was never called.
- KPI reporting with a token lacking `moodle/reportbuilder:view`: fails as "Insufficient permissions (View custom reports)".
- WeSafety reporting with a token missing the report functions: fails and lists them; the probe was not run.
- A site-administrator token: fails least privilege.
- Contact subscription: blocked, and nothing was sent.

No real Moodle function list or permission has been verified. That needs a staging LMS (see §9).

## 6. Security checks

| Requirement | Implementation |
|---|---|
| Verify TLS certificates | `CURLOPT_SSL_VERIFYPEER` on, `VERIFYHOST 2`, **TLS 1.2 minimum (new)**. A certificate or handshake failure is reported as "tls", and the token never leaves the server. Proven with a throwaway self-signed certificate. Production servers need a CA bundle (`curl.cainfo`, which is set on this machine) |
| Reject redirects | No redirects are followed (`FOLLOWLOCATION` off, `MAXREDIRS 0`). **Fix:** L1 treated a 3xx answer like a normal answer, so a 3xx carrying JSON could have been accepted. Every 3xx is now a failure ("redirect") |
| Size limits | Requests over 64 KB are refused before sending (new). Answers over 2 MB are aborted (L1) |
| Timeouts | Connect timeout of 5 s at most; total `LMS_TIMEOUT_SECONDS` (default 10 s, minimum 2 s). A timeout is reported as "timeout" |
| Redaction | Tokens (raw, URL and form encodings) and email addresses are removed from every stored message. Moodle's `debuginfo` is never kept. Logs and health checks hold check messages without service-account names |
| Super Admin only | Same five routes as L1 (`auth:super_admin`; changes and tests also need `csrf`). No route, permission or middleware changed |
| No browser-side Moodle calls | Unit test: no REST path, `wstoken` or `wsfunction` anywhere in `apps/platform/src` |

## 7. Files

**Changed** (all backed up first):

| File | Change |
|---|---|
| `api/app/Services/Lms/Moodle/MoodleClient.php` | Request limit; redirect and "web services disabled" detection; transport reasons (tls, timeout, dns, connect, too_large); `siteDetails()` (identity, own address, admin flag); `wsaccessuserunconfirmed` added to auth errors |
| `api/app/Services/Lms/Moodle/CurlMoodleTransport.php` | TLS 1.2 minimum, `MAXREDIRS 0`, passes the cURL error number |
| `api/app/Services/Lms/Moodle/MoodleRawResponse.php` | `errno` field (optional; backwards compatible) |
| `api/app/Services/Lms/Moodle/MoodleException.php` | Optional `reason` field |
| `api/app/Services/Lms/Moodle/MoodleCapabilities.php` | Read-only permission probes and their limits |
| `api/app/Services/MoodleIntegrationService.php` | Checked test flow; token state and identity stored; connection test no longer passes capabilities; new fields in `GET /api/lms/moodle` (existing fields unchanged); connection status `auth_failed` |
| `src/api/moodle.ts` | Types for checks, token states, account, version support |
| `src/components/admin/lms/MoodleIntegrationTab.tsx` | Verification panel, check lists, token-status badges, "Authentication failed" and "Insufficient permissions" messages |
| `scripts/test-moodle-foundation-l1.cjs` | Adjusted to L2 behaviour (§8). Results file can be redirected |
| `scripts/test-moodle-ui-l1.cjs` | Results file can be redirected |

**Created**

- API: `MoodleConnectionVerifier.php` and `MoodleVersionPolicy.php` (both in `api/app/Services/Lms/Moodle/`).
- Database: migration 034 and its rollback, `api/database/rollbacks/034_lms_moodle_connection_checks.rollback.sql`.
- Tests:
  - `apps/platform/tests/moodle-connection.test.php` (46 pure checks), `moodle-connection.test.cjs` (7 tests) and `moodle-connection-fixture.php`;
  - `scripts/test-moodle-connection-l2.cjs` (API, 51 checks);
  - `scripts/test-moodle-ui-l2.cjs` (browser, 23 checks).
- Evidence:
  - `docs/architecture/phase-l2-moodle-connection-results.json`
  - `docs/architecture/phase-l2-moodle-ui-results.json`
  - `docs/architecture/phase-l2-regression-moodle-l1.json`
  - `docs/architecture/phase-l2-regression-moodle-ui-l1.json`
  - `docs/architecture/phase-l2-regression-isolation1314.json`
  - `docs/architecture/phase-l2-regression-security-phase1.json`
  - `docs/architecture/phase-l2-regression-security.json`

**Not changed:**

- routes, permissions, `config/app.php`, `.env.example` and the cron template (no new settings or jobs);
- the existing JSON LMS connector;
- migrations 029, 031 and 033;
- the KPI module and WeSafety.

**Migration 034** adds nullable columns to `lms_moodle_settings` and `lms_moodle_capabilities`:

- `token_state`
- `account_username`, `account_userid`, `account_is_admin`
- `site_name` and `site_url_reported` (settings only)
- `site_release` and `site_functions` (capabilities only)
- `last_test_errorcode`
- `last_checks` (JSON)

The rollback drops them; roll back 034 before 033.

## 8. Behaviour changes from L1 (deliberate)

1. A capability can be switched on only after **its own** test passes. In L1, the connection test also marked capabilities as passed (brief §3: "Never enable a capability just because the general connection test succeeds").
2. A failed connection test, or a token that lost a required function or belongs to a site administrator, marks the capabilities using that token as failed and switches them off if on (L1 did this only on failure).
3. A capability test's `ok` is now the capability's overall result, not just whether site info worked.
4. A refused token gives the connection status `auth_failed` (previously `failed`).
5. A capability test now also calls its read-only probe. L1's tests made only site-info calls.
6. A mismatch with the expected version now fails the test. In L1 it was only displayed.

The L1 API suite was adjusted for points 1, 3, 4 and 5; none of its checks were removed. Its fake Moodle now answers the probes.

## 9. Test results (actually executed, 23 Dec 2026, throwaway database `tst_l2_moodle`, fake Moodle only)

| Suite | Result |
|---|---|
| PHP lint (all new and changed PHP files) | Clean |
| `tsc --noEmit` | Exit 0 (after one fix: `JSX.Element` → `ReactNode`) |
| Platform unit tests `node --test tests/*.test.cjs` | **101 passed, 0 failed**: 94 earlier and 7 new. The new ones include the 46 pure checks and a real-cURL TLS test with a self-signed certificate |
| **L2 API suite** `scripts/test-moodle-connection-l2.cjs` | **51 passed, 0 failed** |
| **L2 browser test** `scripts/test-moodle-ui-l2.cjs` (Edge, gateway stack, LMS traffic allowed against the fake) | **23 passed, 0 failed**. Final run, after two problems in the harness were fixed: a stale PHP server on the test port, and an ambiguous locator |
| Regression: L1 API suite (adjusted, §8) | **57 passed, 0 failed** |
| Regression: L1 browser test (traffic not allowed) | **22 passed, 0 failed** |
| Regression: Sales Agent isolation (Stage 1.3.14) | **30 passed, 0 failed** |
| Regression: Security Phase 1 | **236 passed, 0 failed**, 1 warning (`COOKIE_SECURE` on local HTTP, expected), 1 skipped (no Apache) |
| Regression: `test-security.cjs` | **124 passed, 0 failed** |

The brief's test list and where each item is covered:

| Brief item | Covered by |
|---|---|
| Valid token | API checks 6–13 (8 checks pass, identity, version, functions). Browser |
| Invalid token | API 25–27 (`auth_failed`, invalid, logged `invalidtoken` with HTTP 200). Unit. Browser |
| Expired / revoked token | API 29 (`accessexception`, "refused") and 25 (revoked = `invalidtoken`). Unit |
| Missing permissions | API 19–20 (nopermissions → "missing_permission") and 23 (site administrator). Browser ("Insufficient permissions") |
| Disabled web services | API 32. Unit, with real cURL on a 403 with no content |
| Unsupported version | API 33 (4.3 fails), 34 (5.0 warns), 35 (expected-version mismatch). Unit version policy |
| Missing API functions | API 15 and 21 (listed; probe skipped). Unit |
| Moodle HTTP 200 errors | API 25–31. Unit |
| Network timeout | API 36 (within 2 s). Unit, with real cURL |
| TLS failure | API 37 (self-signed certificate; the request never reached the server). Unit, with real cURL |
| Token redaction | API 42–45 (responses, logs, health, ledger, audit, stored checks; debuginfo not stored). Browser (page and API responses). Unit |
| Super Admin access restrictions | API 1–5: 401 unauthenticated, 403 for staff Admin and Sales Agent on every route including tests, 419 without CSRF, and nothing reached Moodle |

All five capabilities were OFF at the end of every suite; the L2 suites never switch one on. Only read-only functions ever reached the fake Moodle.

## 10. Staging connection results

**Not performed.** No staging LMS or service-account token has been provided (request X3 to the TST LMS administrator). Per the brief, mocks were used. No request was sent to `tst.edu.vn` or any other real Moodle.

## 11. Warnings

1. **Mocks only.** Error codes, site-info fields and probe behaviour follow the Moodle 5.0 source, but have not met a real server. The first staging run should be read-only: one connection test, then each capability test.
2. **Moodle 5.0 is out of security support.** If the TST LMS is still on 5.0 (likely, from earlier probes), its connection test will pass with a version warning. The owner must decide whether to accept that risk or upgrade (L-02); the warning could instead be made blocking.
3. **Probes are partial.** They show a capability's functions run and, for reporting, that `moodle/reportbuilder:view` is held. Viewing other users' details, enrolling, and access to specific reports can only be confirmed on staging with test data. The screen says so.
4. **Ambiguous `accessexception`.** With debugging off, Moodle gives the same code for an expired token, an IP restriction, a disabled service or a missing function. The message lists all four. A token Moodle has deleted after expiry later shows as "invalid".
5. **CA bundle.** TLS verification needs a CA bundle on each production server (`curl.cainfo` or the system store).

## 12. Outstanding blockers (unchanged)

| Item | Blocks |
|---|---|
| X3: staging LMS with test accounts and courses | Any live (read-only) verification |
| X2: one external service and service account (not an administrator) per capability, each with a token | Real least-privilege results |
| X1: specification of the subscribe plugin; O1/O2 | Contact subscription (stays blocked) |
| X4 / L-02: confirmed version and upgrade plan | Version sign-off |
| X5, X6, X7 (X8 optional), X9 | Enrolment and reporting stages |
| C1–C10, K-01/A1, H2, H3, H7, G9 | Later stages, as in the central plan |

## 13. Rerunning and rollback

```
cd apps/platform && node --test tests/*.test.cjs
DB_DATABASE=tst_… APP_ENV=testing (+ DB_* and key variables) node scripts/test-moodle-connection-l2.cjs
BASE=http://127.0.0.1:<gateway> DB_DATABASE=tst_… APP_ENV=testing node scripts/test-moodle-ui-l2.cjs   # the gateway's PHP API must run with LMS_INTEGRATION_ALLOWED=true; the script's fake is its only target
MOODLE_L1_RESULTS=<file> … node scripts/test-moodle-foundation-l1.cjs
```

**Rollback**

1. Copy the files under `backups/phase-L2-moodle-connection-auth-2026-12-23/files/` back to the same paths.
2. Delete the files listed under "Created" in §7.
3. If migration 034 was applied, run its rollback.
