# Pre-production release review — mail subsystem

Date: 9 October 2026. Branch `main`, HEAD `654725a` (“Make Super Admin platform settings editable”).
All findings below concern the **uncommitted working tree**. Nothing was committed, pushed, stashed
or reset. Inputs read first: [audit fixes review](AUDIT_FIXES_AND_PRODUCTION_REVIEW.md),
[mail hardening report](MAIL_HARDENING_REPORT.md), [production initialization](PRODUCTION_INITIALIZATION.md),
`api/deploy/README.md`, `api/README.md` (Email section) and the tests under `tests/`.

**Not production-ready.** Real-provider delivery, deployed configuration and scheduler execution are
unverified (see [production blockers](#5-production-blockers)).

> **Update:** [STAGING_GATE.md](STAGING_GATE.md) supersedes the lint and TypeScript statements below.
> They were then compared only with a dirty-tree record; a per-finding comparison against `HEAD` now
> proves 0 new findings. It also adds the test-reset safety analysis and the current staging gate.

## 1. Phase 1 — read-only review

### Working-tree inventory

| Origin | Files |
| --- | --- |
| Mail feature (SMTP settings, outbox, reset flow, UI) | new `api/app/Services/Mail/*`, `MailController.php`, `PasswordResetService.php`, `api/database/send-mail.php`, migration `021_mail.sql`, vendored `api/lib/PHPMailer`, `src/api/mail.ts`, `src/hooks/useMail.ts`, `MailSettingsPanel.tsx`, `ForgotPasswordDialog.tsx`, `ResetPasswordPage.tsx`, `src/routes/reset-password.tsx`; edits to `AuthController.php`, `AccountService.php`, `NotificationService.php`, `PlatformSettingsService.php`, `bootstrap.php`, `config/app.php`, `routes/api.php`, `.env.example`, `api/README.md`, `api/deploy/*`, `src/api/auth.ts`, `src/api/settings.ts`, `NotificationSettings.tsx`, both sign-in forms, `_shell.settings.index.tsx`, `routeTree.gen.ts` |
| Mail hardening phase (edits to the above) | `NotificationService.php`, `PasswordResetService.php`, `Mail/EmailNotifier.php`, `Mail/MailOutbox.php`, `Mail/SmtpTransport.php`, new `Mail/MailTransport.php`, `Mail/TrackedSmtp.php`, `send-mail.php`, `api/deploy/README.md`, `crontab.txt`; new `tests/mail-hardening.test.php`, `tests/smtp-fixture.php`, `tests/mail-smtp.test.cjs` |
| Earlier dummy-data audit (pre-existing) | `admin/students/StudentForm.tsx`, `students/StudentForm.tsx`, `StudentRegisterForm.tsx`, `StudentShell.tsx`, `MemberFormSheet.tsx`, `studentAuth.ts`, `_shell.affiliates.index.tsx` |
| Dashboard audit / production seeding (pre-existing) | `_shell.dashboard.index.tsx`, `_shell.enrollments.index.tsx`, `ActivityFilters.tsx`, `StatCard.tsx`, `AdminKpiCard.tsx`, `StudentDashboardPage.tsx`, `AffiliateDashboardPage.tsx`, `DatabaseSeeder.php`, `package.json`, `api/database/audit-readonly.php`, `tests/dashboard-regressions.test.cjs`, `tests/production-seeder.test.php`, `tests/compare-eslint.cjs`, `audit/*`, `DASHBOARD_STATIC_AUDIT_REPORT.md` |

Migration `021_mail.sql` is unchanged since before it was applied (file time 14:46, applied 16:22
local); `migrate.php` tracks migrations by file name only. No applied migration was rewritten.

### Confirmed findings (report matches source)

- **After-commit isolation** — `NotificationService::queueEmail()` wraps every optional mail call in
  `Database::afterCommit()` and its own `catch (\Throwable)` with a fixed log line (no exception text).
  Every transaction in `api/app` goes through `Database::transaction()`, which discards callbacks
  on rollback; no raw `beginTransaction()` exists outside `Database.php` and the read-only inspector.
- **Conditional claims** — `MailOutbox::dispatch()` claims with
  `UPDATE … SET status='sending', attempts=attempts+1, updated_at=? WHERE id=? AND status='pending'`;
  `MailOutbox::finish()` writes results only `WHERE status='sending' AND attempts=?`.
- **Ambiguous sends are not resent** — stale `sending` rows (20 min) become `skipped / delivery_unknown`
  with the payload removed; `SmtpTransport::run()` maps any failure after `TrackedSmtp::data()`
  without a 4xx/5xx reply to `delivery_unknown` (permanent).
- **Timeouts** — `SmtpTransport::run()` sets both `Timeout` and `Timelimit` on the SMTP instance;
  `PHPMailer::smtpConnect()` propagates `Timeout` (`PHPMailer.php:2340`).
- **Reset flow** — `PasswordResetService::request()` stores only SHA-256 hashes, queues the link
  encrypted (`MailOutbox::queuePasswordReset()`), returns `GENERIC` for every outcome including
  processing errors; `reset()` re-checks expiry inside the single-use `UPDATE`, revokes all sessions.
- **Independent preferences** — `NotificationService::deliver()` queues the email copy in both the
  in-app-on and in-app-off branches; `MailOutbox::dispatch()` re-checks `notificationEmails()` and
  the stored `_emailPreference` before sending.
- **Exit codes** — `send-mail.php`: 0 ok/off, 1 failed or ambiguous, 2 error; no exception text printed.
- **Validation numbers reproduce** (commands in [§4](#4-validation)): `npm test` 14/14, seeder 3/3,
  mail harness 19/19, PHP lint 144 files / 0 failures, ESLint 495 errors / 17 warnings identical per
  file to `audit/mail-eslint.json`, build passes.

### Unverified or overstated claims

| Claim | Status |
| --- | --- |
| “Terminal recipient … redacted after 90 days, preserving event keys and technical delivery metadata” (hardening report, item 8) | **Not true for failed messages**: the 7-day payload step overwrites their error category and message (defect D2). |
| Failed reset deliveries are reported as failures | **Not true**: they are relabeled `skipped / expired` on the next worker run (defect D1). |
| ESLint result is “identical to the recorded pre-existing audit baseline” | Verified identical, but that baseline was recorded on the already-dirty tree (17:20), not at `HEAD`. The only changed file with ESLint problems is `_shell.enrollments.index.tsx` (40 formatting errors; the earlier audit measured 41 at `HEAD`). |
| “No existing standalone financial/authentication/notification suite was identified” | Out-of-repository end-to-end suites exist in the session scratchpad (`apimail.mjs`, `stmail-db.mjs` and 50 others, driven against an isolated `*_test` database). `apimail` last ran at 17:15, **before** the hardening edits (17:51–18:30), so it has not validated the hardened code. Re-running it requires reseeding the test database (`migrate --fresh --seed` on `tst_partner_platform_test`), which this phase forbids. |
| Delivery-unknown messages are “stopped for review” | Stopped, yes; but the Super Admin UI does not surface them: the status card counts only pending / failed / sent-24h (`MailSettingsService::view()`), and the delivery-log filter has no “skipped” option. Review currently requires SQL or the unfiltered log. |
| Provider TLS, credentials, acceptance, inbox, bounces, scheduler registration | Unverified; no provider or scheduler was touched. |

### Defects requiring correction

| ID | Location | Defect | Impact |
| --- | --- | --- | --- |
| D1 | `MailOutbox::dispatch()`, reset-expiry sweep | `WHERE template='password_reset' AND status IN ('pending','failed') AND (params IS NULL OR …expiresAt <= now)`. A terminal reset failure always has `params = NULL` (wiped by `finish()`), so the next run rewrites it to `skipped / expired`. | Auth, TLS, recipient or key failures on reset emails disappear from the failed count and log within a minute; monitoring cannot see that password reset is broken. |
| D2 | `MailOutbox::dispatch()`, 7-day retention step | Sets `last_error_category='retention'` and replaces `last_error` for every row with a payload, including `failed` rows. | The reason an email failed is lost after 7 days, contradicting the report’s retention statement. |
| D3 | `audit/PRODUCTION_INITIALIZATION.md` step 8 | Names `MAIL_FRONTEND_URL`; the code reads `APP_FRONTEND_URL` (`api/config/app.php`). | A deployment following the guide gets links from the `FRONTEND_ORIGINS` fallback instead of the intended URL. |

Observations that are **not** treated as defects in this phase (product decisions or out of scope):
the worker does not re-check account status before sending an already-queued email; switching
email off and on later sends the backlog (pending rows older than 7 days are dropped by retention);
the mail UI does not highlight `delivery_unknown` (see above).

### Unrelated results from an earlier full regression run

A full run of the out-of-repository suites was in progress when this review started; it was stopped
because it reseeds the isolated test database with `--fresh`, which this phase forbids. Of the 52
suites, 49 completed; all 24 API suites passed. Browser failures observed:
`stmail-db` (asserts the old forgot-password wording — test expectation outdated by hardening item 4),
`stpayouts-db` (asserts old dashboard copy changed by the dashboard audit — test outdated),
`stcourses-db` image check and three `page.goto` timeouts in `stenrollments` / `staffiliates-db`
(ran concurrently with the hardening phase’s build and lint; not reproduced — rerun required).
None point to a mail defect.

## 2. Phase 2 — corrections (demonstrated defects only)

Each regression scenario was added first and observed failing against the unfixed source, then
passing after the fix.

| ID | Fix | Regression evidence |
| --- | --- | --- |
| D1 | `MailOutbox::dispatch()`: the reset-expiry sweep now matches only `status = 'pending'`; a separate statement removes any remaining reset ciphertext from non-pending, non-sending rows without changing their status or error. | `tests/mail-hardening.test.php` → “failed reset delivery stays a visible failure on later worker runs” (failed before the fix with *Later run keeps the failure…*). |
| D2 | `MailOutbox::dispatch()`: the 7-day payload step labels only `pending` rows as `retention`; `failed` rows keep their category and message. The `CASE` labels are assigned **before** `status`, because MariaDB evaluates `SET` left to right. | Same file → “payload retention keeps the failure reason of failed messages” (failed before the fix with *Failed row: payload removed, failure reason kept*). |
| D3 | `audit/PRODUCTION_INITIALIZATION.md` step 8 now names `APP_FRONTEND_URL` (and `MAIL_CA_FILE` only for a private CA). | Documentation; matches `api/config/app.php`. |

The in-memory fixture models SQL by text, so the corrected statements were also executed on the
real MariaDB 10.4 server. The actual `MailOutbox::dispatch()` ran (delivery off) against
**session-only `TEMPORARY` copies** of `mail_outbox` / `mail_settings` in the isolated
`tst_partner_platform_test` database, behind a guard that aborts unless the connected database name
ends in `_test`. Local root was used because the app user correctly lacks `CREATE TEMPORARY TABLES`.
Results for seven seeded rows: a failed reset kept `failed / auth`; an expired pending reset became
`skipped / expired`; a live reset was untouched; an 8-day-old failed message lost its payload but
kept `failed / recipient`; an 8-day-old pending message became `skipped / retention`; a recent
failure was untouched; stray reset ciphertext on a failed row was removed with status and reason
unchanged. The temporary tables ended with the session; no persistent table in any database was
written.

Unchanged by design: after-commit isolation, conditional claims and stale-result fencing, no
automatic resend of ambiguous deliveries, reset-token hashing, link encryption, generic responses,
session revocation, independent preferences, bounded retries, no digest delivery, no new
categories, applied migrations untouched.

Test expectations also updated: `tests/mail-smtp.test.cjs` expects 21 harness scenarios. Outside
the repository, three outdated assertions in the scratchpad suites were aligned with the new
forgot-password wording (`apimail.mjs`, `stmail-db.mjs`) and the new dashboard copy
(`stpayouts-db.mjs`).

New, read-only: `api/database/mail-readiness.php` (see §3), referenced from `api/deploy/README.md`.

## 3. Staging verification checklist

Preconditions — **all must exist before any item marked “provider” is attempted; none exist yet**:
a designated non-production server with a **new empty** database, an approved SMTP account for that
environment, an explicitly approved test mailbox the team controls, and written approval to send.
Until then, only the read-only and fake-SMTP items can be performed.

Record four outcomes separately and never infer one from another:

- **(a) Connection** — TLS and authentication succeeded (*Test connection*).
- **(b) Acceptance** — the server answered `250` after DATA (`status = 'sent'`, *Accepted* in the log).
- **(c) Inbox receipt** — the message is visible in the approved mailbox.
- **(d) Delivery / bounce** — the provider's logs or bounce notices for the same Message-ID
  (`<outbox-uuid@frontend-host>`).

| # | Check | Steps (staging only) | Pass when | Result | Evidence |
| --- | --- | --- | --- | --- | --- |
| 1 | Separate fresh database | Follow `PRODUCTION_INITIALIZATION.md` steps 1–3 with a new DB name and SQL user; never copy the development DB. | `audit-readonly.php` shows no business records before seeding. | ☐ pass ☐ fail | |
| 2 | Migrations and first Super Admin | `php api/database/migrate.php`, then `--seed` in production mode; sign in at `/secure-admin-login`; change the password; remove `SEED_SUPER_ADMIN_PASSWORD`. | `mail-readiness.php` → *Migrations applied … none pending*; exactly 1 user. | ☐ pass ☐ fail | |
| 3 | Environment validation | `php api/database/mail-readiness.php` in the same environment as the web server and scheduler. | No FAIL lines (APP_ENV production, COOKIE_SECURE, https origins). | ☐ pass ☐ fail | output (contains no secrets) |
| 4 | Mail key | Generate base64 of 32 random bytes privately into the secret store; restart PHP. | *MAIL_ENCRYPTION_KEY valid*, *differs from LMS key*, *Mail encryption usable*; key backed up separately. | ☐ pass ☐ fail | |
| 5 | Trusted frontend URL and origins | Set `APP_FRONTEND_URL=https://<staging host>` and a matching `FRONTEND_ORIGINS`. | *set explicitly*, *uses https*, *is an allowed origin*; the Mail tab shows the same URL. | ☐ pass ☐ fail | |
| 6a | SMTP connection (**provider**) | Settings → Mail: save host, port, STARTTLS or SSL, username, password, verified sender; *Test connection*. | *Connected and signed in*; status card *Passed*. Proves (a) only. | ☐ pass ☐ fail | timestamp |
| 6b | Acceptance and inbox (**provider**, approved recipient) | *Send test email* to the approved mailbox only. | (b) *accepted* and log row *Accepted*; (c) message in the inbox with the right sender, HTML and text parts; (d) provider log shows the Message-ID, no bounce within 24 h. | ☐ (b) ☐ (c) ☐ (d) | Message-ID, provider log reference |
| 6c | Certificate verification | Use a host name that doesn't match its certificate (or omit a private CA). | *Test connection* fails with category `tls`; never passes by disabling checks. | ☐ pass ☐ fail | |
| 7 | Password reset end to end (**provider**) | Turn email on. On `/login`, request a reset for a staging test account (approved mailbox) and for an unknown address. Open the link, change the password, reuse the link; request another and wait past `PASSWORD_RESET_MINUTES`; check other signed-in sessions. | Identical response for both addresses; link host = `APP_FRONTEND_URL`; token removed from the address bar; reused and expired links show *This link can't be used*; other sessions signed out; a *password changed* email arrives; the reset's outbox row has no payload after sending. | ☐ pass ☐ fail | |
| 8 | Invitations and affiliate decisions (**provider**) | Create a team member, a sales agent, an active affiliate with a password and a learner with a password, each with an approved mailbox; approve and reject a test affiliate application. | One invitation per account, no password in the email; affiliate decision emails arrive; links open `/login` (Super Admin: `/secure-admin-login`). | ☐ pass ☐ fail | |
| 9 | Preferences and `security_only` | With a test learner: in-app category off and email on → email still queued; email off → no notification email, in-app notice present. Then switch to *Security & account emails only* and trigger a notification and a password change. | Notification emails skipped (not queued, or `skipped / preferences` if queued before the change); security and account emails still sent. | ☐ pass ☐ fail | |
| 10 | Concurrent workers and stale claims | Queue several messages to the approved mailbox; start two workers at the same moment **without** `flock`. For stale recovery use a test relay that never answers after DATA (as in the `tests/mail-smtp.test.cjs` lost-reply case), then run the worker again after 20 minutes. | Each message sent once (one log row, 1 attempt); the stale claim becomes `skipped / delivery_unknown`, is not resent and has no Retry; the worker exits 1. | ☐ pass ☐ fail | |
| 11 | `delivery_unknown` procedure | For each such row: take the outbox UUID / Message-ID and time; search the provider logs. | A recorded decision (delivered / not delivered); if not delivered, a **new** business action (e.g. a new reset request) — never an SQL status reset. | ☐ done | ticket reference |
| 12 | Scheduler | Install **one** scheduler (crontab *or* Windows tasks) after `-WhatIf` / manual review; confirm with `crontab -l`, or `Get-ScheduledTask -TaskPath '\TST Partner\' -TaskName 'Send email'` and `Get-ScheduledTaskInfo`. Configure rotation for `scheduler.log`. | *Scheduler log freshness* PASS; last run result 0 (1 only with explained failures); *Payloads past 7-day retention* stays 0; rotation configured. | ☐ pass ☐ fail | |
| 13 | No secrets in output or logs | After items 6–12, search API responses (`/api/settings/mail`, `/api/settings/mail/deliveries`), `php-error.log`, `scheduler.log`, web-server logs and the activity log for the SMTP password and username, the key, `reset-password?token=`, `v1:` ciphertext and raw SMTP replies. | No matches; the delivery log shows masked recipients (`ab•••@domain`). | ☐ pass ☐ fail | search commands used |

## 4. Validation

Run on 9 October 2026 against the working tree, without the working database.

| Command | Result |
| --- | --- |
| `npm test` | **14/14 pass** (9 dashboard regressions, 4 loopback SMTP transport tests, 1 PHP harness run) |
| `C:\xampp\php\php.exe tests\mail-hardening.test.php` | **21 scenarios pass** (19 existing + 2 new) |
| `C:\xampp\php\php.exe tests\production-seeder.test.php` | **3/3 pass** |
| `php -l` over `api/` and `tests/` | **145 files, 0 failures** (144 plus `mail-readiness.php`) |
| `node node_modules/typescript/bin/tsc --noEmit -p .` | 11 errors, **0 new** against the recorded baseline (pre-existing) |
| `npm run build` | **pass** (existing chunk-size warnings) |
| `npx eslint .` | **495 errors, 17 warnings — still failing.** Identical per file to `audit/mail-eslint.json`; no file changed in this phase has findings; the only changed file in the tree with findings is `_shell.enrollments.index.tsx` (40 pre-existing formatting errors). This is **not** a lint-clean release. |
| Real SQL check of D1/D2 (temporary tables, `_test` DB) | 7/7 expected outcomes |
| `php api/database/mail-readiness.php` (isolated `_test` DB, local dev environment) | Ran read-only; correctly reported 5 FAILs for local dev configuration (http origins, no mail key, insecure cookies) |

Not run, by design: real-provider mail, migrations or seeders, the mail worker against any
persistent table, scheduler installers, financial jobs, and the out-of-repository end-to-end suites
(they reseed the test database with `--fresh`). Re-running `apimail.mjs` and `stmail-db.mjs` on the
hardened code is recommended once reseeding the isolated test database is approved.

## 5. Production blockers

1. No approved staging environment, SMTP account or test mailbox exists. Checklist items 6a–8
   (connection, acceptance, inbox, bounce, reset and invitation flows) are unverified.
2. `MAIL_ENCRYPTION_KEY` and an explicit https `APP_FRONTEND_URL` are not configured in any verified
   environment; the local snapshot has no key.
3. No scheduler is installed or verified. Delivery, retention and stale-claim recovery happen only
   when the worker runs (items 10–12). Rotation for `scheduler.log` is not configured.
4. No new empty production database has been initialized (`PRODUCTION_INITIALIZATION.md`). The local
   database contains suspected development data and must not be promoted.
5. The out-of-repository end-to-end suites have not been re-run on the hardened code; three browser
   suites need a clean rerun (`stcourses-db`, `stenrollments`, `staffiliates-db`).
6. Repository ESLint fails (495 errors, 17 warnings) and TypeScript reports 11 errors, all
   pre-existing. A release-policy decision is needed on whether that debt blocks release.
7. Operational gap to decide before go-live: `delivery_unknown` rows are not surfaced in the Super
   Admin UI (no count, no filter). Until that changes, item 11 relies on `mail-readiness.php` or
   read-only SQL.

## 6. Change summary for this review

Modified: `api/app/Services/Mail/MailOutbox.php` (D1, D2); `tests/mail-hardening.test.php` (the
fixture follows each statement's filters, plus 2 scenarios); `tests/mail-smtp.test.cjs` (expects 21);
`audit/PRODUCTION_INITIALIZATION.md` (D3); `api/deploy/README.md` (readiness-check pointer).
Added: `api/database/mail-readiness.php` and this report. All other uncommitted work was preserved;
nothing was committed, pushed, stashed or reset.
