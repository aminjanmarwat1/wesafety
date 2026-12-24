# TST Partner Platform — Operations guide

Deployment checklist, scheduled jobs, backups and restore, migration rollback, LMS failure
recovery and the reconciliation procedure. Applies to Linux servers and to Windows / XAMPP.

| File                         | What it is                                                         |
| ---------------------------- | ------------------------------------------------------------------ |
| `crontab.txt`                | Scheduled jobs for Linux cron (one crontab, web server user)       |
| `register-windows-tasks.ps1` | The same jobs for Windows Task Scheduler (idempotent; `-Remove`)   |
| `backup-db.sh`               | Database + uploads backup (Linux)                                  |
| `backup-db.ps1`              | Database + uploads backup (Windows / XAMPP)                        |

Run exactly one scheduler per database: either the crontab or the Windows tasks, never both,
and never on two servers that share a database.

---

## 1. First production deployment

### Server

- PHP 8.1+ (tested on 8.2) with `pdo_mysql`, `mbstring`, `fileinfo`, `openssl`, `curl`, `bcmath`.
- MySQL 8 or MariaDB 10.6+ (`utf8mb4`).
- Apache with `mod_rewrite` (or nginx with the same rewrite to `api/public/index.php`).
- HTTPS everywhere. Session cookies are `Secure` in production and won't be sent over http.

### PHP settings (`php.ini`, production)

| Setting                    | Value       | Why                                                        |
| -------------------------- | ----------- | ---------------------------------------------------------- |
| `display_errors`           | `Off`       | errors go to `api/storage/logs/php-error.log` only         |
| `log_errors`               | `On`        |                                                            |
| `expose_php`               | `Off`       | no PHP version header (the API also strips it)             |
| `upload_max_filesize`      | `8M`        | support attachments are up to 5 MB (`SUPPORT_MAX_FILE_BYTES`) |
| `post_max_size`            | `12M`       | photos arrive as data URLs inside JSON (body limit 6 MB)   |
| `memory_limit`             | `256M`      | report exports                                             |
| `max_execution_time`       | `60`        | web requests; the CLI jobs aren't limited                  |
| `opcache.enable`           | `1`         |                                                            |

The app runs in UTC internally whatever `date.timezone` says. The business day uses
`APP_TIMEZONE` (default `Asia/Karachi`).

### Web server

- API: point the virtual host's `DocumentRoot` at `api/public`. If `api/` must sit inside a web
  root, `api/.htaccess` routes everything to `public/index.php` and serves no other file.
- Frontend: published by Lovable, or built with `npm run build`. The simplest setup serves the
  frontend and the API on the same origin, with `/api` proxied to PHP, so the session cookie is
  first-party. If the API is on another origin, set `VITE_API_URL` at build time and list the
  frontend origin in `FRONTEND_ORIGINS`.
- Add at the host or proxy for the frontend:
  `Strict-Transport-Security: max-age=31536000; includeSubDomains`, `X-Frame-Options: DENY`
  (or CSP `frame-ancestors 'none'`), and a Content-Security-Policy that allows the app's own
  scripts and the API origin. The app already sends `X-Content-Type-Options`, `Referrer-Policy`
  and `Permissions-Policy`. It does not set framing rules itself, because the Lovable editor
  previews it in an iframe.
- The API sends its own `nosniff`, `X-Frame-Options: DENY`, `CSP default-src 'none'`,
  `Referrer-Policy: no-referrer` and `Cache-Control: no-store`. Add HSTS for the API host too.

### `api/.env` (copy from `.env.example`)

- `APP_ENV=production`. This blocks `--fresh`, the demo seed and the test LMS adapter.
- `FRONTEND_ORIGINS`: the exact https origin(s) of the frontend (never `*`).
- `DB_*`: a dedicated app user. `migrate.php` grants it SELECT/INSERT/UPDATE/DELETE only.
  `DB_ROOT_*` is only needed while running migrations; remove it afterwards if your process
  allows.
- `COOKIE_SECURE=true`, `COOKIE_SAMESITE=Lax` (use `None` only for a cross-site frontend over
  HTTPS), `COOKIE_DOMAIN` if the cookie must cover subdomains.
- `TRUSTED_PROXY`: the proxy or load balancer IP. Without it, rate limits see the proxy's IP
  for every user.
- `LMS_ENCRYPTION_KEY`: generate a new one for production
  (`php -r "echo base64_encode(random_bytes(32));"`). Never reuse a development key, and keep
  a copy in your password manager. Without it, the stored LMS API key can't be decrypted.
- `MAIL_ENCRYPTION_KEY`: generated the same way, and different from `LMS_ENCRYPTION_KEY`. It
  encrypts the SMTP password saved in Settings → Mail. Without it, email can't be configured.
- `APP_FRONTEND_URL`: the https address of the web app (e.g. `https://partners.example.com`),
  used for links in emails. Defaults to the first `FRONTEND_ORIGINS` entry.
- `MAIL_TIMEOUT_SECONDS` (default 15), `MAIL_CA_FILE` (only for a relay with a private CA) and
  `PASSWORD_RESET_MINUTES` (default 30) can usually stay as they are.
- `SEED_SUPER_ADMIN_EMAIL` / `SEED_SUPER_ADMIN_PASSWORD`: the first Super Admin.
- Leave `SEED_TEAM_PASSWORD` empty (development only).
- `SUPPORT_EMAIL` / `SUPPORT_PHONE` / `SUPPORT_WHATSAPP` / `SUPPORT_HOURS`: shown in Help
  only when set.
- File permissions: `api/.env` is readable by the web server user only (`chmod 640`).
  `api/storage/logs` and `api/storage/uploads/*` are writable by that user. Everything else
  is read-only.

### Database

Start from a new, empty database:

```bash
php api/database/migrate.php --seed     # APP_ENV=production: roles, permissions, departments, Super Admin only
```

With `APP_ENV=production` the seed creates no demo accounts, sample team, sample course
catalogue, students, orders or rewards. **Never copy a development database to production.**
The development database (`tst_partner_platform`) holds demo accounts with published
passwords (e.g. `student@example.com` / `Student@123`), 38 demo students, 13 sample courses
and 7 fictional instructors.

### After the first deploy

1. `GET /api/health` returns `{"success":true,…}`.
2. The Super Admin signs in at `/secure-admin-login` and changes the password in the portal.
   Then delete `SEED_SUPER_ADMIN_PASSWORD` from `api/.env`.
3. Add the team (Super Admin → Team), the course catalogue (Courses), commission rules and
   loyalty rules.
4. External LMS: Super Admin → LMS, only once the real LMS adapter exists. See section 5.
5. Install the scheduled jobs (section 2) and the daily backup (section 3).
6. Run `php api/database/reconcile-all.php`. It should report "all checks pass".

### Every later deploy

1. Back up first (section 3).
2. Deploy the code, then run `php api/database/migrate.php` (no flags). It applies only the
   new migrations, which are recorded in `schema_migrations`.
3. Run `php api/database/reconcile-all.php` and check that `api/storage/logs/php-error.log`
   has no new errors.

---

## 2. Scheduled jobs

Times are the server's local time. Mail uses atomic claims to prevent concurrent sends;
SMTP delivery is not exactly-once. Stale claims require review instead of automatic resend.

| Job                     | Script                                     | Schedule        | What it does                                                                                    | Exit codes                   |
| ----------------------- | ------------------------------------------ | --------------- | ----------------------------------------------------------------------------------------------- | ---------------------------- |
| Send email              | `api/database/send-mail.php`               | every minute    | sends queued email (50 per run), bounded retries and retention; recovery/retention runs while email is off | 0 ok, 1 failed/ambiguous, 2 error |
| Notification schedule   | `api/database/schedule-notifications.php`  | every 5 min     | queues due daily/weekly summaries and mail held by quiet hours (`--limit=50`, max 200); never sends itself | 0 ok, 2 error                |
| Follow-up reminders     | `api/database/notify-due.php`              | every 15 min    | notifies sales agents of follow-ups due within the hour (once each)                             | 0 ok, 2 error                |
| Release commissions     | `api/database/release-commissions.php`     | hourly at :05   | commissions past their validation period → `available` and credited to the wallet             | 0 ok, 2 error                |
| LMS sync retry          | `api/database/lms-sync.php`                | hourly at :20   | retries enrollments not yet in the LMS (200 per run); does nothing while the LMS is off        | 0 ok, 1 some failed, 2 error |
| Expire loyalty          | `api/database/expire-loyalty.php`          | daily 02:30     | expires balances inactive for `LOYALTY_EXPIRY_MONTHS`                                          | 0 ok, 2 error                |
| Reconcile wallets       | `api/database/reconcile-wallets.php`       | daily 03:00     | proves every wallet from its ledger (read-only)                                                 | 0 ok, 1 mismatch, 2 error    |
| Reconcile loyalty       | `api/database/reconcile-loyalty.php`       | daily 03:10     | proves every loyalty account from its ledger (read-only)                                        | 0 ok, 1 mismatch, 2 error    |
| Database backup         | `api/deploy/backup-db.sh` / `.ps1`         | daily 01:30     | database + uploads backup (section 3)                                                           | non-zero on failure          |
| Enquiry retention       | `api/database/purge-enquiries.php`         | daily 04:00 (**off until approved**) | deletes spam / unlinked enquiries and anonymises linked ones past `ENQUIRY_RETENTION_DAYS` / `ENQUIRY_SPAM_RETENTION_DAYS`; prints counts only | 0 ok, 1 error |

The notification schedule and enquiry retention rows were added in Stage 1.3.14; earlier copies of
`crontab.txt` and `register-windows-tasks.ps1` did not run them. Enquiry retention is **commented out**
in both files: enable it only after the owner approves the retention periods together with the privacy
notice, and after `php api/database/purge-enquiries.php --dry-run` shows the expected counts. Run the
notification producer once with `--dry-run` before installing the jobs.

Commission release and due notifications also happen lazily when people use the portals. The
jobs keep balances and reminders on time when nobody signs in. `reconcile-all.php` (all
ledgers) is run on demand; see section 6.

**Linux:** edit `APP`, `PHP` and `MAILTO` in `crontab.txt`, then
`sudo crontab -u www-data api/deploy/crontab.txt`. Note that this replaces that user's
crontab. Each job runs under `flock -n`, so a slow run never overlaps the next. A
reconciliation mismatch prints its report, and cron mails it to `MAILTO`.

**Windows / XAMPP:** in an elevated PowerShell, run
`powershell -ExecutionPolicy Bypass -File api\deploy\register-windows-tasks.ps1 -WhatIf`,
check the preview, then run it again without `-WhatIf`. The tasks go in the `\TST Partner\`
folder and run as SYSTEM. They never run two copies at once, and append their output to
`api\storage\logs\scheduler.log`. Re-running the script updates the same tasks, so there are
no duplicates. `-Remove` uninstalls them. A reconciliation mismatch shows as Last Run Result
`0x1`: check it daily, or alert on it.

**Monitoring:** watch `api/storage/logs/scheduler.log` and `php-error.log`. Rotate both, e.g.
with logrotate weekly, keeping 8 weeks.

---

## 3. Backups

- **What:** the database (consistent snapshot with `--single-transaction`; no table locks)
  and `api/storage/uploads` (avatars, course images, support attachments). Also keep a copy of
  `api/.env` in your password manager. It is not in the backup.
- **When:** daily (scheduled), plus manually before every deploy, migration or bulk change.
- **Where:** the scripts write to `api/storage/backups` (never served) or `BACKUP_DIR` /
  `-BackupDir`. Copy each backup **off the server** too (another machine or bucket, encrypted
  at rest). A backup on the same disk doesn't survive losing that disk.
- **Retention:** nothing is deleted unless you set `KEEP_DAYS` / `-KeepDays`. Then only files
  the script itself wrote, older than that, are removed. Suggested: 30 days of dailies on the
  server; off-server, 30 dailies plus one per month for a year. Never delete backups by hand
  without checking you have a newer, verified one.
- **Verify:** once a month, restore the latest backup into a scratch database and run the
  reconciliation against it (below). An untested backup is not a backup.

```bash
api/deploy/backup-db.sh                                               # Linux
powershell -ExecutionPolicy Bypass -File api\deploy\backup-db.ps1     # Windows / XAMPP
```

The scripts read the connection from `api/.env`. To use a read-only backup account instead,
set `BACKUP_DB_USER` and `BACKUP_DB_PASSWORD`. `SELECT` on the database is enough today;
add `SHOW VIEW` and `TRIGGER` if views or triggers are ever introduced.

### Restore

Always restore into a **new** database first, check it, and only then switch.

```bash
# 1. Restore into a scratch database
mysql -u root -p -e "CREATE DATABASE tst_restore_check CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci"
gunzip -c api/storage/backups/tst_partner_platform-YYYYMMDD-HHMMSS.sql.gz | mysql -u root -p tst_restore_check
#    (Windows: expand the .sql.zip, then:  mysql -u root -p tst_restore_check < file.sql)

# 2. Check it: migrations, then every ledger
DB_DATABASE=tst_restore_check php api/database/migrate.php        # applies migrations newer than the backup
DB_DATABASE=tst_restore_check php api/database/reconcile-all.php  # must say "all checks pass"

# 3. Switch (maintenance window): stop the web server and the scheduler, then either
#    point DB_DATABASE in api/.env at the restored database, or import the same file into the
#    production database. Restore the uploads to match:
tar -xzf api/storage/backups/uploads-YYYYMMDD-HHMMSS.tar.gz -C api/storage
#    Start the web server and the scheduler again.
```

After a restore, everything since the backup is gone: orders, payments, payouts and sign-ups.
Re-enter payments and payouts from the bank or provider records, through the portals (never
by SQL), then run `reconcile-all.php` again. Sessions from the backup are still valid, so
people stay signed in where they were. Revoke them from Team or Security if needed.

---

## 4. Migrations and rollback

- Migrations in `api/database/migrations` are forward-only and recorded in `schema_migrations`.
  `migrate.php` applies each once. Never edit or renumber a migration that has run anywhere.
  Fix things with a new migration.
- `--fresh` (drop everything) is refused when `APP_ENV=production`, and for every database except
  the local automated-test database `tst_partner_platform_test` named explicitly in both
  `DB_DATABASE` and `MIGRATE_FRESH_CONFIRM`. It is never a deployment step.
- **Rollback = restore the backup taken just before the migration** (section 3), then deploy
  compatible previous code after reviewing data written since the backup. Preserve applied
  migration history. A schema correction requires a new reviewed forward migration; do not
  manually undo tables/indexes or delete rows from `schema_migrations`.

---

## 5. External LMS — failure recovery

TST is the record for orders, payments and commercial enrollment eligibility. The external
LMS must confirm learning enrollment/access and be authoritative for catalog, content,
progress, completion, quizzes and certificates. The current local catalog/progress/certificate
paths still require that authority transition. Real vendor documentation and non-production
credentials are required before enabling a production adapter.

- **LMS down or failing:** enrollments stay active in TST. Their LMS status shows
  `failed` or `pending` in Admin → LMS, with the reason in the sync log, and nothing is lost.
  The hourly `lms-sync.php` retries them. Staff can also use **Retry** on one enrollment, or
  **Sync all active enrollments**. Claims and lookups reduce duplicate requests; they do not
  guarantee exactly-once provider effects. Ambiguous outcomes require supported provider lookup
  or explicit investigation before a new attempt.
- **Course not mapped:** the enrollment shows `not_mapped`. Map the course in Admin → LMS, then
  use Sync all active enrollments.
- **Credentials changed:** a Super Admin enters the new API key in Admin → LMS. It is stored
  encrypted with `LMS_ENCRYPTION_KEY` and never shown again.
- **`LMS_ENCRYPTION_KEY` lost or changed:** the page says the stored key can't be decrypted.
  Enter the LMS API key again.
- **Switching the LMS off:** syncing stops and TST keeps working. Switch it on again and run
  Sync all active enrollments.
- Automated tests use the built-in test adapter on 127.0.0.1 and never call a real LMS. That
  adapter is unavailable when `APP_ENV=production`.

### Email — failure recovery

Email never blocks the action that caused it: a payment, enrollment, support reply or password
change is saved first, and its email is queued in `mail_outbox`. `send-mail.php` sends the queue
every minute.

- **Mail server down or refusing:** the email stays queued and is retried after 1, 5, 15 and 60
  minutes, then every 4 hours, up to 5 attempts. Super Admin → Settings → Mail → Delivery log
  shows each email (recipient masked), its status, attempts and error category. **Retry** gives a
  failed email 3 more attempts while its ordinary payload remains within seven days of creation.
  A recipient the server refuses is not retried automatically. Ambiguous SMTP outcomes and stale
  claims are skipped, their payloads removed, and must be checked against relay logs before any new send.
- **"Sent" means the mail server accepted it**, not that it reached the inbox. Check spam
  folders and the relay's own logs for anything after that.
- **SMTP password changed:** enter the new one in Settings → Mail, then **Test connection**.
  Leaving the field blank keeps the stored password; it is never shown again.
- **`MAIL_ENCRYPTION_KEY` lost or changed:** the page says the stored password can't be read.
  Enter the SMTP password again.
- **Certificate errors:** fix the relay's certificate, or set `MAIL_CA_FILE` to its private CA.
  Certificate checks are never turned off.
- **Switching email off:** nothing more is queued and the job sends nothing. Password reset by
  email is unavailable while email is off, and the sign-in pages say so.
- Password-reset links in the queue are stored encrypted, removed once sent, and never sent
  after they expire.
- Automated tests use a local fake SMTP server and never send real email.
- See [mail hardening and deployment verification](../../audit/MAIL_HARDENING_REPORT.md) for
  independent channel preferences, retention, failure isolation tradeoffs and the scheduler checklist.
- **Readiness check:** `php api/database/mail-readiness.php` (read-only; prints PASS / WARN / FAIL,
  never secret values) checks keys, https origins, migrations, SMTP configuration, outbox health
  and scheduler-log freshness. The staging checklist is in
  [the release review](../../audit/RELEASE_READINESS_REVIEW.md).

---

## 6. Reconciliation procedure

```bash
php api/database/reconcile-all.php          # all ledgers (read-only), report
php api/database/reconcile-all.php --quiet  # exit code only: 0 = everything reconciles
```

It checks:

- orders against their items, payments, refunds and payment status;
- commissions against their orders, beneficiaries and amounts;
- payouts against their payout transactions and reserved balances;
- sales orders against agent commissions;
- payment-ledger totals against order totals;
- every wallet and loyalty account, proved from its ledger.

The Super Admin sees the same report in Reports → Reconciliation. The nightly jobs cover
wallets and loyalty. Run `reconcile-all.php` weekly, after every deploy or restore, and
before month-end payouts.

**When a check fails:**

1. Don't edit balances or ledger rows in SQL. The ledgers are append-only, and the
   reconciliation proves balances from them.
2. Open the listed records (the report shows up to 20 examples per check) and find the cause:
   a manual SQL change, a restore, or a bug.
3. Correct it through the portal with a recorded reason: wallet adjustment (Super Admin),
   loyalty adjustment, payment or refund entry, or commission reversal or restore. Each
   correction is a new, audited ledger row.
4. Run the reconciliation again until it passes, and keep a note of what was corrected and why.

---

## 7. Where to look

- `api/storage/logs/php-error.log`: server errors. A client sees only the reference
  `server_error:<id>`; search the log for that id.
- `api/storage/logs/scheduler.log`: output of the scheduled jobs.
- Super Admin → Activity: who did what. Admin → LMS → Sync log: LMS calls.
