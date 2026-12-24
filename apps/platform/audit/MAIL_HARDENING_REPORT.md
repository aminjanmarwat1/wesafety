# Mail hardening and production verification

Date: 9 October 2026. This review starts from [the latest audit](AUDIT_FIXES_AND_PRODUCTION_REVIEW.md), read before edits. That report establishes source findings and a read-only **local** database snapshot, not deployed production status. The existing mail subsystem was hardened, not rebuilt.

## Implemented fixes

1. Notification mail callbacks now catch global `\Throwable`, redact raw exception text, and run through the existing `Database::afterCommit` mechanism. A queue-insert failure, including a database deadlock, cannot roll back the already committed business operation or its in-app notification. Rollback discards deferred callbacks. Account/invitation/activity mail uses the same isolation.
2. Email and in-app preferences are independent. An in-app category opt-out does not suppress its email channel. Staff email follows the category email switch; students, affiliates and agents use their global email switch. Security and account messages bypass optional preferences; reset links remain security messages. Email still requires configured/enabled delivery. `security_only` mode allows account and security messages and suppresses ordinary notifications.
3. Newly queued optional notifications carry portal/category preference metadata. The worker rechecks those email preferences and the global mode before sending. Existing optional rows without this metadata retain their original queue-time preference decision; the global mode is still rechecked. No unsupported digest delivery was added.
4. Forgot-password responses say the request was **accepted for processing**, with conditional delivery. Known and unknown addresses get the same generic successful response, including reset-queue transaction failures; failed transactions roll back tokens and log a generic diagnostic. No inbox-delivery claim is made. Existing validation and network rate limits remain. Token consumption rechecks expiry in its conditional single-use update.
5. Worker claims are conditional `pending -> sending` updates, with an explicit claim timestamp. Result writes require `status = sending` and the same attempt number. A late worker cannot overwrite stale recovery. Dispatch inside a business transaction is rejected.
6. Stale sending claims older than 20 minutes become `skipped / delivery_unknown`, with payload removed. They are **not automatically resent** and cannot use the ordinary Retry action. A failure after entering SMTP DATA without a definitive rejection also becomes delivery-unknown. Pre-DATA connection/timeouts and definite temporary SMTP rejections remain bounded retries.
7. Both PHPMailer's socket timeout and SMTP response-loop time limit use the configured timeout. Previously the response loop could retain its 300-second default. Automatic attempts retain the existing 1, 5, 15, 60 minute backoff and maximum of five attempts. Stable per-outbox Message-ID aids relay investigation; it is not a deduplication guarantee.
8. Successful ordinary payloads and skipped preference/ambiguous payloads are removed immediately. Failed ordinary payloads remain available for bounded manual retry for at most seven days from creation. Pending payloads expire after seven days. Reset ciphertext is removed on success, terminal failure, expiry and stale recovery. Expiry/retention housekeeping runs even when delivery is disabled. Terminal recipient address, user reference and subject are redacted after 90 days, preserving event keys and technical delivery metadata. No existing database rows were modified by this review.
9. CLI failures no longer print raw exception messages; newly encountered ambiguous outcomes are counted and return exit code 1, including when delivery is disabled. Retry requests reject a concurrently changed row rather than claiming success. Existing SMTP diagnostics remain categorized and redact raw provider replies.

## Delivery guarantees and recovery limits

Atomic claims prevent ordinary concurrent workers from both sending the same pending row. They do **not** provide exactly-once SMTP delivery. The server may accept DATA and the process may die before persisting `sent`, or the acceptance response may be lost. Database and SMTP cannot commit atomically. The worker therefore favors avoiding an automatic duplicate: it stops ambiguous messages for review. This can leave an email unsent when a worker died before actually sending it.

For `delivery_unknown`, examine relay logs using the outbox UUID/stable Message-ID, time and restricted recipient information. If acceptance cannot be established, record the decision before generating a **new** business message; a new reset request is safer than retrying an old reset. Do not reset skipped rows by SQL. Provider-side idempotency is not implemented, and Message-ID alone cannot ensure it.

After-commit optional queueing has another explicit tradeoff: a process crash after business commit but before the callback queues mail can lose an optional email copy. This preserves business integrity but is not a durable atomic business-event relay. A separate durable event relay/reconciliation phase would be needed to close that gap. Password-reset token and reset-outbox creation continue to share their dedicated transaction.

## Stored data and retention

The outbox stores recipient email/user reference, subject, template/category, event key, UUID, attempts, timestamps and safe result diagnostics. JSON template parameters contain first name, notification title/body/path/category, invitation role/login path, support request number/subject/path, and optional preference metadata. Support/notification text may contain personal information and is **not encrypted**. It is access restricted and removed by the policy above.

Reset parameters contain first name, lifetime, UTC expiry and `linkEncrypted`: the complete trusted frontend reset URL, including its bearer token, encrypted with AES-256-GCM. It is **not merely a token hash**. The token table stores SHA-256 token hashes, expiry and use timestamps. Plain links exist only in worker memory and the intended SMTP message. Neither outbox API nor safe logs returns ciphertext or plaintext links. Migration 021's old comment describing immediately sent resets is inaccurate; its applied history was preserved.

Payload deletion/redaction occurs when the scheduled worker runs, so retention depends on scheduler health. No records are deleted. Retained event keys can still link technical history to business identifiers; limit access and review longer metadata retention with the organization's policy. Reset-token-table hash retention and encrypted-backup expiry remain deployment data-retention decisions; this change does not purge that table or existing backups. Backups must have their own bounded, encrypted retention.

## Actual implementation status

| Capability | Source status | Operational verification |
| --- | --- | --- |
| SMTP settings UI | Super Admin Settings > Mail; authenticated/CSRF-protected save, connection test, isolated-address test email, delivery log | UI/source inspected; real endpoints not invoked |
| Credential encryption | AES-256-GCM, separate server key; password write-only, blank input preserves stored password | Isolated round-trip/wrong-key tests |
| Reset email | Random 256-bit token, hash at rest, trusted frontend URL, encrypted queued link, expiry/single use, session revocation | Isolated reset/SMTP tests; no real inbox |
| Invitations/activation decisions | Account creation invites/welcome and affiliate decision notices; no password in template | Source verified; not a separate email-verification activation-token flow |
| Support/transactional mail | Explicit event allowlists and support confirmation/reply templates | Source verified and generic notification path tested |
| Preferences | Independent channels; security/account exceptions; current mode/preferences rechecked for newly queued notifications | Isolated queue/dispatch tests |
| Logs/retries | Masked recipient API, categorized failures, conditional claims, bounded retry, ambiguous stop, retention | In-memory PDO and loopback SMTP tests |

The preserved local audit found zero mail-settings, outbox and reset-token rows and no ready mail encryption key. SMTP was unconfigured and disabled at that snapshot. This review did not refresh or mutate the snapshot, inspect deployed production, or establish a provider connection. **No claim of operational SMTP delivery is made.**

## Deployment configuration and scheduler checklist

1. Use a new empty production database and follow [the reviewed initialization procedure](PRODUCTION_INITIALIZATION.md). Do not import the demo database, rerun seeds against it, use `--fresh`, rewrite applied migrations, or edit financial records. Apply outstanding migrations only in the selected deployment environment with a backup.
2. Add `MAIL_ENCRYPTION_KEY` to the deployment secret store/server environment: base64 encoding of 32 cryptographically random bytes, generated separately from `LMS_ENCRYPTION_KEY`. Generate and transfer it privately; do not print it in shared logs, reuse development keys, or overwrite an existing `.env`. Back up the key separately and securely. Changing it makes stored SMTP credentials and queued reset links unreadable.
3. Set `APP_FRONTEND_URL` to the exact trusted HTTPS frontend base URL. The configuration falls back to the first `FRONTEND_ORIGINS` entry, but production should set it explicitly. The variable is **APP_FRONTEND_URL**, not MAIL_FRONTEND_URL. Set allowed frontend origins/cookie security for the same deployment. Request Host headers do not determine mail links.
4. In Super Admin Settings > Mail, save provider host/port, STARTTLS or TLS, authentication username/password, verified sender address/name, and optional reply-to. SMTP credentials are saved encrypted in `mail_settings`, not supplied by this review. Unencrypted/no-auth transport is restricted to a loopback relay. Keep TLS certificate checks enabled; `MAIL_CA_FILE` adds a private CA when necessary. `MAIL_TIMEOUT_SECONDS` is clamped to 5–60 in production configuration.
5. Keep delivery disabled until an **explicitly approved non-production provider test** establishes connection/authentication and one test inbox. Connection success does not prove message acceptance; acceptance does not prove inbox receipt. Confirm sender/domain authorization and provider-side delivery/bounce monitoring. No such provider test was run here.
6. Scheduler source verification: Linux crontab defines `send-mail.php` every minute with `flock -n`; Windows registration defines **Send email** every minute with `IgnoreNew`. Review paths, runtime identity and log permissions. Linux install command replaces the chosen user's crontab; merge with its existing entries when needed. Windows `-WhatIf` previews all tasks, including financial jobs; review before installing. Do not run either installer during an audit.
7. Read-only registration checks after deployment: Linux `crontab -l` for the worker's account; Windows `Get-ScheduledTask -TaskPath '\TST Partner\' -TaskName 'Send email'` and its `Get-ScheduledTaskInfo`. Confirm executable, working directory, next/last run times, account access to secrets and recurrence. This review did not install or verify live task registration.
8. Monitor fresh worker log entries, last-run exit codes, pending age, `sending` claims older than 20 minutes, `delivery_unknown`, expired/retention skips and provider failures. An enabled worker with pending messages should advance attempts/status; an empty or disabled worker should still complete and enforce retention. Check scheduler freshness as well as `lastSuccessAt`: a quiet inbox alone cannot prove the worker is healthy. Rotate logs and alert on stopped jobs. Manual invocation of `send-mail.php` can send real pending mail and perform retention writes; only do so in the approved deployment environment.

## Validation and limitations

Automated tests use a loopback-only fake SMTP server and a deterministic in-memory PDO adapter. They never load `api/bootstrap.php`, read deployment `.env`, connect to the working database, or send real mail. The SMTP tests exercise the actual vendored PHPMailer and transport. The service tests exercise actual Database transaction/after-commit logic, NotificationService, MailOutbox, MailCrypto, templates and PasswordResetService, with isolated account/session/audit collaborators.

Coverage includes SMTP success/authentication failure/pre-DATA timeout/lost acceptance reply; retries/backoff; overlapping dispatch and stale/late result recovery; crash after acceptance before result persistence; duplicate events; independent/current preferences/security mode; reset expiry/single use/session revocation/generic responses; escaping; ciphertext and safe diagnostics; queue-deadlock isolation; rollback; missing key/config; and retention. Financial coverage specifically verifies transaction commit/rollback survives optional mail failure; it does not establish full ledger/accounting correctness.

In-memory overlap is a deterministic interleaving test, not a live multi-process MySQL contention test. Provider TLS, CA trust, actual credentials, DNS/network reachability, real-provider acceptance/inbox/bounce behavior and installed scheduler operation remain unverified. No existing standalone financial/authentication/notification suite was identified in the repository; the added isolated regressions cover the paths affected here.

### Validation results

- `npm test`: **14/14 passed**, comprising nine existing dashboard regressions, four actual-transport loopback SMTP tests and one PHP harness covering **19** isolated mail/authentication/notification/business-transaction scenarios.
- `php tests/production-seeder.test.php`: **3 grouped checks passed**, covering minimum production initialization, credential preflight and encryption/tamper/key isolation.
- `npm run build`: **passed**; output in `audit/mail-build.log`.
- PHP lint: **144 files checked, zero failures** across API and PHP tests. Final changed PHP files were checked again after the final edits.
- Repository ESLint: **495 errors, 17 warnings**, identical to the recorded pre-existing audit baseline. The new mail JavaScript test has **zero errors/warnings**. Repository lint is still failing; unrelated existing issues were not changed. Machine-readable results: `audit/mail-eslint.json`.
- No real-provider mail, migrations, scheduler registration, business jobs or working-database writes were performed. The preserved database snapshot remains at `audit/database-records.json` (SHA-256 `1A4A51C4472ECE38AE93FB670196719049440179D92CC759456164157D853B5C`).

## Files changed in this phase

- `api/app/Services/NotificationService.php`
- `api/app/Services/PasswordResetService.php`
- `api/app/Services/Mail/EmailNotifier.php`
- `api/app/Services/Mail/MailOutbox.php`
- `api/app/Services/Mail/SmtpTransport.php`
- New `api/app/Services/Mail/MailTransport.php` and `TrackedSmtp.php`
- `api/database/send-mail.php`
- `api/deploy/README.md` and `crontab.txt`
- New `tests/mail-hardening.test.php`, `smtp-fixture.php`, `mail-smtp.test.cjs`
- This report. All other existing uncommitted work was preserved; no commit or push was made.
