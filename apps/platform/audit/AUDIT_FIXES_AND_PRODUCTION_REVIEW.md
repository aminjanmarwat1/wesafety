# TST audit fixes and production data review

Date: 9 October 2026 (Asia/Karachi).

## Scope and safeguards

The starting point was `DASHBOARD_STATIC_AUDIT_REPORT.md`, dated 9 October 2026. It was read before changes. Its findings establish source behavior, not the provenance of any production records. The five main dashboards continue to use their existing backend API datasets. Admin and Manager share a portal.

The database inspected is the currently configured **local** `tst_partner_platform` database, running MariaDB 10.4.32 with PHP 8.2.12. No deployed production database was identified or inspected. See [the redacted database snapshot](database-records.json) for the exact UTC inspection timestamp, table counts, date ranges, classification counts and record IDs. MySQL session read-only mode and a consistent-snapshot transaction were used; the transaction was rolled back. Only metadata and SELECT queries were issued inside that transaction.

No records were inserted, updated, deleted or truncated. No migrations, seeders, reconciliation jobs, mail workers, SMTP connection tests or email-send endpoints were executed against the database. No financial records or LMS architecture were changed. Passwords/hashes, keys, national IDs, account/bank details, full contact addresses and message bodies were not exported. Existing uncommitted work was preserved. Nothing was committed or pushed.

## 1. Findings confirmed from the original report

The original report's F01, F02 and F08 interactions were confirmed: a fixed-period button without a handler, an unsupported Activity Custom Range option silently selecting 30 days, and a Study Nudge dialog with a dispatch-style action despite having no sending path. API error states could leave apparent zero KPIs or empty top-course/top-affiliate results. These findings were source-level problems, not fake operational datasets.

Other source findings remain outside this implementation scope: F03 session-only Super Admin quick-action preferences/history; F04 announcements; F05 marketing materials; F06 affiliate campaigns; F07 learner course catalog; F09–F11 personal programme preferences; F12 email digest; F13 two-factor authentication/maintenance lock-out; F14 two-tier royalties and student referrals; F15 SMS/webhooks; F16 automatic payout/tax processing; F17 configurable reminder timing. Existing mail implementation does not by itself make any of these unavailable workflows operational.

## 2. Fixes actually implemented

| Area | Implemented behavior | Validation |
| --- | --- | --- |
| Super Admin reporting period, F01 | Replaced the nonworking button with non-interactive text explaining that revenue, orders and sales export use the fixed last-30-days period. The existing backend overview resolves `30d`; the export continues to pass `date.preset = "30d"`. No new selectable range was introduced. | Rendered dashboard test plus source contract checks; production build. |
| Unrelated widget periods | Explicitly labeled revenue trend as last 12 months, commissions as an independent monthly series, transactions/recent orders as latest across all dates, active affiliates as current with approvals this month, and pending payouts as current open requests. | Rendered dashboard test. |
| Activity, F02 | Removed Custom Range from both date dropdowns. Supported existing presets and their existing API mappings remain. There are no custom dates to silently ignore. | Regression checks for both controls. |
| Study Nudge, F08 | Changed menu/dialog to Draft Study Nudge; description states it is neither saved nor sent. Dispatch is disabled and labeled Delivery unavailable; removed the send handler. The former cohort action now accurately says Draft Nudge for First Learner because it opens only the first learner's draft. | Draft-only regression check; build. No messaging backend was invented. |
| Super Admin overview failures | Revenue/orders/affiliate cards show Unavailable and suppress stale trends/period hints after their request fails. Recent activity, top affiliates and top courses show retryable errors before considering empty results. | Render tests cover failed requests with both missing and cached data. |
| Independent payout failures | The payout card follows its own request's error state and does not imply zero requests after failure. Successful overview data remains usable. | Render test with successful overview and failed payout query. |
| Learner loyalty failures/loading | The loyalty metric follows the separate loyalty request's loading/error state; the quick-action points line reports unavailability after failure. Successful zero balances remain zero. | Render tests with successful learner dashboard and failed/pending/successful loyalty data. |
| Affiliate wallet error | Wallet quick-action description prioritizes request failure over a cached balance. | Source review and build; no authenticated wallet workflow tested. |
| Production seeding | Requires explicit valid owner email and a unique password of at least 12 characters before writing. In production, returns after system reference data and the protected owner account, before agent-profile creation, financial/loyalty backfills and student updates. No seeding was run against the inspected database. | Isolated fake-database regression tests for missing credentials, new owner and existing owner paths. |

Shared metric cards now support an error state. This preserves genuine successful zero values and avoids displaying stale changes as current results. The primary dashboards were not rewritten.

## 3. New database audit findings

Counts include all stored rows, including soft-deleted records. **16 of the 82 user rows are soft-deleted**. This is not an active-account count. Classification counts are mutually exclusive within each table; counts across related tables must not be added together as a count of people or fabricated events.

| Records / table | Total | Confirmed system defaults/reference identifiers | Suspected demo or associated with suspected demo owners | Legitimate / unknown |
| --- | ---: | ---: | ---: | ---: |
| Users/accounts | 82 | 1 | 76 | 5 |
| Students | 52 | 0 | 48 | 4 |
| Courses | 13 | 0 | 13 | 0 |
| Instructors | 7 | 0 | 7 | 0 |
| Course categories | 6 | 0 | 6 | 0 |
| Affiliates | 2 | 0 | 2 | 0 |
| Sales agent profiles | 8 | 0 | 8 | 0 |
| Sales leads / customers / follow-ups / lead activities / sales orders / targets | 0 each | 0 | 0 | 0 |
| Orders / order items / payments | 0 each | 0 | 0 | 0 |
| Enrollments | 82 | 0 | 81 | 1 |
| Commissions / adjustments / commission rules | 0 each | 0 | 0 | 0 |
| Wallets | 3 | 0 | 3 | 0 |
| Wallet transactions | 0 | 0 | 0 | 0 |
| Payout requests / payout transactions | 0 each | 0 | 0 | 0 |
| Loyalty accounts | 52 | 0 | 48 | 4 |
| Loyalty transactions | 1 | 0 | 0 | 1 |
| Loyalty rewards / redemptions | 0 each | 0 | 0 | 0 |
| Notifications | 12 | 0 | 9 | 3 |
| Support requests / messages / attachments | 0 each | 0 | 0 | 0 |
| Roles | 8 | 8 | 0 | 0 |
| Permission definitions | 112 | 112 | 0 | 0 |
| Role-permission grants | 211 | 211 | 0 | 0 |
| Departments | 6 | 6 | 0 | 0 |
| Loyalty earning rules | 3 | 3 | 0 | 0 |
| Loyalty settings | 1 | 1 | 0 | 0 |
| Platform settings singleton | 1 | 0 | 0 | 1 |
| Migration bookkeeping | 21 | 21 | 0 | 0 |
| Mail settings / outbox | 0 each | 0 | 0 | 0 |
| Notification preferences | 0 | 0 | 0 | 0 |

### Evidence and interpretation

- The classification script compares identities against `api/database/seeds/DatabaseSeeder.php` **without running it**. It matches explicit seed emails, the seed's generated team emails and reserved sample domains such as `example.com`. It does not flag every `tstpartner.com`, Gmail or unfamiliar domain address as fake.
- The protected Super Admin matches the configured initial owner identity. Its default/system role is confirmed; this does not establish whether its operational use is legitimate or whether its credential is production-ready.
- All 13 course codes/titles and all seven instructor identities match the development catalog. All courses share creation time `2026-10-03 07:22:23 UTC`; instructors share `2026-10-03 08:10:47 UTC`. Course statuses are 12 active and one draft. These matches and clustered dates support suspicion; they do not prove courses have never been used legitimately or edited.
- Seeded user/student definitions include historic/backdated timestamps. The enrollment rows were created within an 18-second interval on 3 October 2026. This supports development initialization evidence rather than treating old timestamps alone as proof.
- Ownership relationships flag affiliates/agent profiles/wallets/loyalty accounts belonging to suspected sample users. 81 enrollments have suspected-demo students. Relationships do **not** prove a particular enrollment, wallet or notification was fabricated. Creator/admin ownership alone was deliberately not used to flag arbitrary business records.
- The one loyalty ledger row is an `earned` transaction with source `welcome`. It remains legitimate/unknown. No claim was made that it is fake. The 12 notifications are one loyalty-points-earned event, one referral-signup event and ten student-registration events. Nine have suspected-demo recipients, but may be genuine runtime system events about those accounts.
- Unknown user IDs: **76, 78, 79, 81, 82**. Unknown student IDs: **47, 49, 50, 52**. Unknown enrollment ID: **82**. Unknown loyalty-account IDs: **47, 49, 50, 55**. Unknown loyalty transaction ID: **1**. Unknown notification IDs: **1, 3, 8**. These must not be deleted based on this audit.
- Exact suspected-record IDs and reasons are in `database-records.json`. The JSON also inventories supporting tables, including one affiliate link, one referral, ten student groups and 40 group memberships. No production-cleanup SQL has been supplied or run.
- “Confirmed system defaults” means reference identities/grants match system definitions or launch policy values match migration 011. It is not a cryptographic provenance check. Migration filenames match the repository; historical applied SQL checksums were not available for verification.

### Safe production initialization

Use a **new empty production database**, rather than deleting records from this local database. Follow [PRODUCTION_INITIALIZATION.md](PRODUCTION_INITIALIZATION.md). It covers dedicated DB/user names, effective production environment checks, schema-only migrations, minimum production seeding, read-only acceptance counts, secret handling, mail enablement and existing LMS setup. This procedure was documented, not executed.

The production seeder's old operational backfills have been excluded from its production path. It does not remove preexisting demo data and must not be used as a cleanup utility. The migration CLI can create databases/change SQL user grants; the procedure requires a separate new target and SQL user before running it.

## 4. Actual mail-delivery implementation status

Mail is implemented in the current **uncommitted working tree**, but is **not configured or operationally verified** in the inspected local database. Migration `021_mail.sql` is recorded as applied at `2026-10-09 11:22:12 UTC`; both mail tables exist. There are **zero settings rows**, **zero outbox rows** and **zero password-reset token rows**. `MailCrypto::ready()` is false; `MailSettingsService::configured()` and `deliveryEnabled()` are false.

| Feature | Implementation evidence | Verified current status / limits |
| --- | --- | --- |
| SMTP configuration | `api/app/Services/Mail/MailSettingsService.php`, `api/app/Controllers/MailController.php`, mail settings routes in `api/routes/api.php`, `src/components/super-admin/settings/MailSettingsPanel.tsx` | Super Admin settings/tests/log UI exists. No saved SMTP host/sender/credential configuration; no connection test executed. |
| SMTP transport | `api/app/Services/Mail/SmtpTransport.php`; vendored `api/lib/PHPMailer/src/*`; namespace mapping in `api/bootstrap.php` | Actual PHPMailer SMTP send code exists. TLS peer/name verification is enabled; unencrypted SMTP is restricted to loopback. Vendor hashes match the local provenance README. Provider connectivity, authentication and delivery remain unverified. |
| Credential encryption | `api/app/Services/Mail/MailCrypto.php` | AES-256-GCM with separate base64 32-byte mail key; stored SMTP password is write-only in API responses. No valid local mail key. Isolated roundtrip/tamper/wrong-key tests pass without SMTP. |
| Password-reset email | `api/app/Services/PasswordResetService.php`, forgot/reset API routes and reset UI, `MailOutbox::queuePasswordReset()` | Expiring single-use SHA-256 token records, encrypted queued link, invalidation, rate limiting and session revocation are implemented. Available flag is false locally. No real reset request or send was invoked. This is queued delivery, not immediate inbox delivery. |
| Invitation / activation | `Mail/EmailNotifier.php::fromActivity()/invite()`; `Mail/MailTemplates.php` | Welcome/invitation and affiliate decision/activation notification paths exist. Invitation emails contain a sign-in link and instructions for a separately provided temporary password or Forgot password. They are **not** a dedicated one-click email-verification/activation-token flow. No invitations were sent. |
| Support reply email | `NotificationService.php` support-reply routing; `EmailNotifier.php` member event list | Eligible support replies queue notification emails with subject/reference and a portal link, subject to preferences. The full reply/attachments are not embedded by this event path. Request-received confirmation template also exists. Support tables are empty; runtime delivery unverified. |
| Transactional notification emails | `EmailNotifier.php` explicit member/staff/account/security event lists; `NotificationService.php::deliver()/fromActivity()` | Implemented for selected events: learner order/payment/refund/enrollment events, partner payout events, affiliate account decisions, staff review/support/system queues and security events. This is a deliberate subset, not every in-app event. Disabled locally; no queue rows. |
| Email preferences | `NotificationService.php::preferencesFor()`, `EmailNotifier.php::wantsEmail()`, account/settings APIs and UI | Stored/default preference logic exists: staff category email switches, member email switches, global preferences/security-only mode. Notification-preference table is empty, so defaults apply. Digest emails remain unsupported. |
| Delivery logs / retries | `MailOutbox.php`, `mail_outbox` schema, delivery/retry routes, `api/database/send-mail.php` | Database queue/log with event-key deduplication and claim before send. Default five attempts, backoff 1/5/15/60 minutes, permanent failures stopped; manual retry grants up to three further attempts (with numeric cap). Expired reset messages fail and encrypted links are wiped on terminal handling. Actual logs/attempts are empty. |
| Worker scheduling | `api/deploy/crontab.txt`, `api/deploy/register-windows-tasks.ps1` | Both deployment definitions include the mail worker every minute. Inspection could not verify a live `\TST Partner\` task folder. Installation/running state is unverified. No jobs were installed or run. |

### Mail findings and remaining verification

1. **SMTP acceptance is not inbox delivery.** `sent` records mean the server accepted a message; no bounce/webhook/inbox confirmation implementation was found in this mail subsystem. No provider or inbox test was performed.
2. **Exactly-once delivery is not guaranteed.** Unique event keys prevent duplicate queuing and claims prevent normal overlapping sends. A crash after SMTP acceptance but before persisting `sent`, followed by stale-claim recovery after ten minutes, can resend. The source comments claiming overlapping/retried runs can never send twice are stronger than this implementation guarantees.
3. **Failure isolation needs review.** `NotificationService::deliver()` uses `catch (Throwable $e)` for the mail-copy call without importing global `Throwable`; it resolves to the service namespace. The outer `fromActivity()` does catch `\Throwable`, but that inner handler does not provide the intended isolation. This is a new source finding, not a mail-code change made in this task.
4. **Queued messages retain data.** Ordinary outbox `params` store template parameters including notification body and portal path; reset links are encrypted until terminal processing. UI/migration comments claiming message contents/links are never stored or reset emails are immediate do not fully describe the current code. Data retention should be documented accurately.
5. **Preferences are evaluated while queuing.** Member/staff emails are produced through the in-app delivery path, so disabling a relevant in-app category can also prevent email despite an email switch being on. The worker does not re-evaluate preferences or account status before sending an already queued message. This behavior should be confirmed against product expectations.
6. **Reset request wording precedes transport acceptance.** The generic response says a link was sent even though it only queues delivery for eligible accounts. Generic anti-enumeration behavior is appropriate, but wording should distinguish a submitted request from a verified send.
7. **Secrets/configuration are still missing locally.** Implemented code cannot deliver until SMTP settings, the mail encryption key, a trusted production frontend URL and a worker are configured. Security/account emails still require delivery to be enabled; “always” in comments means preference bypass, not sending while mail is disabled.

No separate SMTP implementation is needed merely to establish that delivery code exists. A separate mail-hardening and deployment-verification phase is needed for the findings above, mock-transport integration tests, safe key/configuration setup, scheduler verification and any explicitly approved real delivery tests. These were not silently treated as completed.

## 5. Files changed by this task

Existing files edited:

- `src/routes/_shell.dashboard.index.tsx`: fixed period display, accurate widget period copy and error handling.
- `src/routes/_shell.enrollments.index.tsx`: honest draft-only nudge flow.
- `src/components/activity/ActivityFilters.tsx`: removed unsupported custom range.
- `src/components/common/StatCard.tsx` and `src/components/admin/dashboard/AdminKpiCard.tsx`: error-state rendering.
- `src/components/student/dashboard/StudentDashboardPage.tsx`: independent loyalty loading/error behavior.
- `src/components/affiliate/dashboard/AffiliateDashboardPage.tsx`: wallet-error precedence.
- `api/database/seeds/DatabaseSeeder.php`: production preflight and minimum-only production path.
- `package.json`: registered `npm test` for new regression tests.

Added:

- `api/database/audit-readonly.php`: CLI-only read-only inspector with redacted output and source/relationship classifications.
- `tests/dashboard-regressions.test.cjs`: isolated real-TSX render regressions with mocked hooks/UI and static checks for removed controls.
- `tests/production-seeder.test.php`: fake-database production initialization checks and isolated mail-crypto tests.
- `tests/compare-eslint.cjs`: read-only comparison of ESLint findings for changed source files versus Git HEAD.
- `audit/database-records.json`: redacted local database evidence.
- `audit/eslint-comparison.json`: exact per-file baseline comparison.
- `audit/PRODUCTION_INITIALIZATION.md` and this report.
- Validation logs under `audit/`: build, regressions, PHP lint/regressions and ESLint logs. `.log` files are ignored by the repository's existing ignore rules.

Preexisting mail/auth/settings files, migration 021, vendor code and generated route-tree changes were inspected but not edited by this task. The original static audit report was not changed.

## 6. Tests and deployment risks

| Check | Result | Evidence / limit |
| --- | --- | --- |
| `npm test` | **PASS: 9 tests** | `regressions.log`. Covers failed/missing/cached overview data, genuine zero values, independent payout failure, both KPI components, fixed period, removed custom range, draft-only nudge, learner loyalty failure and loading. Some unavailable-control checks are static source checks; rendered components use mocked hooks/UI. |
| `C:/xampp/php/php.exe tests/production-seeder.test.php` | **PASS: 3 grouped checks** | `php-regressions.log`. Credential preflight, new/existing owner minimum-only production paths, and AES-GCM roundtrip/tamper/key isolation. No real DB/SMTP. |
| `npm run build` | **PASS** | `build.log`. Production client/server artifacts built; existing plugin/dependency warnings remain. No deployment performed. |
| PHP lint | **PASS: 140 PHP files** | `php-lint.log`. Includes current API/services/seeder, vendor PHP and regression harness. The last read-only-inspector edit was also re-linted successfully. |
| ESLint for six changed frontend files and both JS test tools | **PASS** | `eslint-clean-files.log`. Includes dashboard, Activity filter, KPI components, learner/affiliate dashboards and test tooling. |
| ESLint for changed Enrollments route | **40 existing formatting errors; no warnings** | `eslint-comparison.json`: Git HEAD has 41 formatting errors, current file has 40. No new lint rule violations were introduced by the changes. Formatting unrelated code was left out of scope. |
| `npm run lint` across the working tree | **FAIL: 495 errors, 17 warnings** | `eslint.log`. Repository-wide existing/unrelated lint debt remains. Per-file comparisons establish the baseline for the files edited here; the audit does not claim this is a lint-clean release. |
| `git diff --check` on edited source/seeder files | **PASS** | No whitespace errors; Git's existing LF/CRLF notices remain. |
| Read-only database audit | **PASS on configured local DB** | `database-records.json`. Consistent read-only snapshot, followed by rollback; deployed production not verified. |

The regression tests use isolated API-hook/fake-database fixtures; they are not authenticated browser or production integration tests. No preexisting automated test suite/configuration was found; the added tests are registered through `npm test`.

Remaining work includes the original out-of-scope unavailable features, approved real-account/browser validation, mail hardening/configuration and worker/provider verification, deployment to a new empty database, and resolving existing repository-wide lint debt. The current local database contains suspected development data and must not be copied wholesale to production. All classifications remain evidence-based suspicions, not deletion authorization.
