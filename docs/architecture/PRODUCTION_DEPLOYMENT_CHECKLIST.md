# TST Platform — Production Deployment Checklist

Prepared in Stage 1.3.14 (22 December 2026). **This checklist has not been executed.** The Stage 1.3.14 decision
is **NOT READY FOR PRODUCTION** (see `PHASE_1_3_14_PRODUCTION_READINESS_REPORT.md`). Do not start step 1 until
every gate in §2 is ticked and the owner has approved the deployment in writing.

Companion documents: `PRODUCTION_ROLLBACK_PLAN.md` (how to undo each step) and `apps/platform/api/deploy/README.md`
(the operations guide that this checklist follows; section numbers below refer to it as "guide §n").

---

## 1. Roles

Each step names one responsible role. One person may hold several roles; the owner assigns them before go-live.

| Role | Responsible for |
|---|---|
| **Owner** | Go / no-go, business decisions (D1–D8, B4–B8), privacy notice approval, final sign-off |
| **Engineering lead** | Release package, configuration review, migrations, smoke tests, rollback decision with the owner |
| **Hosting operator** | Hostinger account: domains, DNS, SSL, PHP version, databases, file upload, cron jobs, web-server rules |
| **Moodle administrator** | `tst.edu.vn` (unchanged by this deployment); only needed for the later LMS stage |
| **Privacy / legal** | Privacy notice and registration terms, retention periods |
| **QA tester** | Runs §9 and §10 with real browsers and records results |

---

## 2. Go / no-go gates (all must be "Yes" before deployment day)

| # | Gate | Owner | Evidence required |
|---|---|---|---|
| G1 | Production topology decided (D4): which domain and host serves the API, the platform frontend, the public website and WeSafety (§3) | Owner + Hosting operator | Written decision |
| G2 | Outside changes resolved: migration 029 edited after being applied, migration 031 without a rollback, `tst-kpi-module.js` write actions, Central Dashboard menu item (report issue I-02) | Owner + Engineering lead | Approved or reverted; KPI suites updated or passing |
| G3 | Hosting verified on a staging copy of the real host: PHP 8.2 + extensions, MariaDB/MySQL version, `.htaccess` honoured, trigger creation allowed, cron available (§4) | Hosting operator | Staging run of §9 and §10 |
| G4 | Production web-server rules written and tested: API document root, deny rules, WeSafety application gate, security headers (§8) | Engineering lead | Requests in §9.3 refused on staging |
| G5 | All production secrets generated and stored in the password manager (§5, "secret" rows) | Engineering lead | Names checked off; values never in tickets or chat |
| G6 | Pre-deployment backup taken and test-restored (§6) | Engineering lead | Restore log |
| G7 | Course catalogue ready to load (real course codes and prices from the owner; none are invented) | Owner | Catalogue sheet |
| G8 | Learner entry point decided (D1–D3): keep, restrict or close platform learner sign-up | Owner | Decision recorded; `LEARNER_REGISTRATION_OPEN` set to match |
| G9 | Stage 1.3.14 code changes approved (S1 fix, scheduled-job templates, `.env.example`) | Owner | Approval of the Stage 1.3.14 report |
| G10 | WeSafety app test failures triaged (45 of 109 fail; readiness report I-24) before the WeSafety workspace is released | Engineering lead | Each failure fixed or its test updated; suite green |

The following are **not** required for go-live, because the features stay off (§11): Turnstile keys, privacy-notice
approval for the website forms, SMTP, Moodle access. Each becomes a gate for its own later activation.

---

## 3. Components and where they run (confirm under G1)

| Component | Source | What it needs in production |
|---|---|---|
| Platform API (PHP) | `apps/platform/api` | PHP 8.2, MariaDB 10.6+ / MySQL 8, HTTPS, document root = `api/public` |
| Platform frontend (React) | `apps/platform` (`npm run build` or the Lovable publish) | Same origin as the API with `/api` routed to PHP (recommended); otherwise `VITE_API_URL` at build time plus `FRONTEND_ORIGINS` |
| Public website | `apps/website/dist` (static) | Static hosting; `/api/public/enquiries*` reachable from its domain when the intake is later enabled |
| WeSafety central dashboard and app shells | `apps/wesafety/public` | Served behind the platform session with the application gate. Locally the Node gateway `apps/website/local-server.cjs` does this; **there is no production equivalent yet** (G4) |
| WeSafety vinext app | `apps/wesafety` (Cloudflare Worker + D1) | Separate hosting model; not covered by this checklist. Decide under G1 |
| Learner system | `tst.edu.vn` (Moodle) | Unchanged. Remains authoritative for learners |

**Never upload:** `docs/`, `scripts/`, `backups/`, `apps/platform/audit/`, `apps/platform/tests/`, `node_modules/`,
`start-dev.cjs`, `apps/website/local-server.cjs`, any `package.json` or lock file, `apps/platform/api/.env` from
development, any `*.sql` dump, and `apps/wesafety/public/customer-plans/`, which holds a third-party company's
document and must be reviewed by the owner first.

---

## 4. Server prerequisites (Hosting operator; verify on staging under G3)

| Item | Required | Note |
|---|---|---|
| PHP | 8.2 (8.1 minimum; MFA needs 8.2) | Extensions: `pdo_mysql`, `mbstring`, `fileinfo`, `openssl`, `curl`, `bcmath` |
| `php.ini` | `display_errors=Off`, `log_errors=On`, `expose_php=Off`, `upload_max_filesize=8M`, `post_max_size=12M`, `memory_limit=256M`, `max_execution_time=60`, `opcache.enable=1` | guide §1 |
| Database | MariaDB 10.6+ or MySQL 8, `utf8mb4` | Migrations 009–012 create 20 triggers: the migration account needs the `TRIGGER` privilege, and may need `log_bin_trust_function_creators=1` if binary logging is on |
| Database accounts | A migration account and a separate app account with SELECT/INSERT/UPDATE/DELETE only | On shared hosting where accounts cannot be restricted, the app account has full rights on its database. Record that as an accepted risk, or use a host that allows it |
| HTTPS | Valid certificate on every hostname; HTTP redirects to HTTPS | Session cookies are `Secure` in production and are not sent over HTTP |
| Rewrites | Apache `mod_rewrite` or LiteSpeed honouring `.htaccess` | Verify by requests (§9.3), not by reading the panel |
| Cron | PHP CLI cron jobs, ideally with `flock` | If `flock` is missing, keep one job per line and rely on the scripts' own claims |
| Outbound HTTPS | To `challenges.cloudflare.com` (Turnstile) and the SMTP relay, for later activations | Not needed at go-live |

---

## 5. Environment variables (`apps/platform/api/.env`; names only)

Copy `apps/platform/api/.env.example`, fill in the values, then `chmod 640` (readable by the web-server user only).
Keep a copy of the finished file in the password manager; it is not in the backups. The code reads 99 keys: 97 are
documented in `.env.example`, and the other two are test-only (`MIGRATE_FRESH_CONFIRM`, `TURNSTILE_VERIFY_URL`, the
latter ignored outside testing/local). **Secret** = generate a new value for production; never reuse a development
or test value.

| Group | Keys | Production value |
|---|---|---|
| Environment | `APP_ENV` | `production` (blocks `--fresh`, demo seeds, the test LMS adapter; forces `Secure` cookies) |
| | `APP_NAME`, `APP_TIMEZONE`, `API_BASE_PATH`, `PLATFORM_NAME`, `ORGANIZATION_NAME` | As decided; `API_BASE_PATH` only if the API is not at the web root |
| Origins | `FRONTEND_ORIGINS`, `APP_FRONTEND_URL`, `ENQUIRY_ALLOWED_ORIGINS` | Exact `https://` origins from G1, never `*` |
| Database | `DB_HOST`, `DB_PORT`, `DB_DATABASE`, `DB_USERNAME`, **`DB_PASSWORD` (secret)** | App account |
| | `DB_ROOT_USERNAME`, **`DB_ROOT_PASSWORD` (secret)** | Migration account; remove after migrating if the process allows |
| Cookies and proxy | `COOKIE_SECURE`, `COOKIE_SAMESITE`, `COOKIE_DOMAIN`, `SESSION_COOKIE`, `CSRF_COOKIE`, `TRUSTED_PROXY` | `true`, `Lax`; `TRUSTED_PROXY` = Cloudflare's published ranges if proxied through Cloudflare, else the host's proxy IPs if any, else empty |
| Sessions and sign-in | `SESSION_LIFETIME_MINUTES`, `SESSION_REMEMBER_DAYS`, `SESSION_IDLE_MINUTES`, `PASSWORD_MIN_LENGTH`, `PASSWORD_RESET_MINUTES`, `LOGIN_MAX_ATTEMPTS`, `LOGIN_MAX_ATTEMPTS_PER_IP`, `LOGIN_LOCKOUT_MINUTES`, `SIGNUP_MAX_PER_IP_PER_HOUR` | Defaults are acceptable |
| Portals | `STAFF_PORTAL_ENABLED`, `SUPER_ADMIN_COMMON_SIGNIN`, `LEARNER_REGISTRATION_OPEN`, `AFFILIATE_APPLICATIONS_OPEN` | `SUPER_ADMIN_COMMON_SIGNIN=false` recommended; `LEARNER_REGISTRATION_OPEN` per G8 (default is **true**) |
| Encryption keys | **`MFA_ENCRYPTION_KEY`**, **`LMS_ENCRYPTION_KEY`**, **`MAIL_ENCRYPTION_KEY`**, **`ENQUIRY_HASH_KEY`** (all secret) | Each generated separately (`php -r "echo base64_encode(random_bytes(32));"`; enquiry key 32+ chars). Losing one makes its stored data unreadable |
| First Super Admin | `SEED_SUPER_ADMIN_EMAIL`, **`SEED_SUPER_ADMIN_PASSWORD` (secret)** | Delete the password line after the first sign-in |
| | `SEED_TEAM_PASSWORD` | **Empty** (development only) |
| Mail | `MAIL_TIMEOUT_SECONDS`, `MAIL_CA_FILE` | Defaults. SMTP itself is configured later in Super Admin → Settings → Mail |
| LMS | `LMS_TIMEOUT_SECONDS` | Default. The LMS stays off (§11) |
| Website intake | `PUBLIC_ENQUIRIES_ENABLED` | **`false`** at go-live |
| | `ENQUIRY_PRIVACY_NOTICE_VERSION`, `ENQUIRY_MAX_BODY_BYTES`, `ENQUIRY_MAX_PER_IP_PER_HOUR`, `ENQUIRY_MAX_PER_EMAIL_PER_DAY`, `ENQUIRY_MAX_TOTAL_PER_HOUR`, `ENQUIRY_DUPLICATE_WINDOW_MINUTES`, `ENQUIRY_RETENTION_DAYS`, `ENQUIRY_SPAM_RETENTION_DAYS` | Notice version only after approval; retention periods per privacy approval |
| | `TURNSTILE_SITE_KEY`, **`TURNSTILE_SECRET_KEY` (secret)**, `TURNSTILE_ALLOWED_HOSTNAMES`, `TURNSTILE_EXPECTED_ACTION`, `TURNSTILE_TIMEOUT_SECONDS` | Empty until the intake activation stage |
| | `ENQUIRY_EMAIL_EVENTS`, `ENQUIRY_EMAIL_MAX_PER_HOUR`, `ENQUIRY_EMAIL_LANGUAGE_VN`, `ENQUIRY_EMAIL_LANGUAGE_PK`, `ENQUIRY_NOTIFY_VN`, `ENQUIRY_NOTIFY_PK` | Defaults / as decided |
| Business rules | `ORDER_TAX_RATE`, `ADMIN_REFUND_LIMIT`, `REFERRAL_*` (3), `ADMIN_MAX_COMMISSION_RATE`, `COMMISSION_*` (3), `WALLET_CURRENCY`, `WALLET_ADJUSTMENT_MAX`, `MIN_PAYOUT_AMOUNT`, `MAX_PAYOUT_AMOUNT`, `LOYALTY_*` (4), `SALES_*` (9) | Owner confirms each value; orders and wallets are PKR-only (B5) |
| Support | `SUPPORT_EMAIL`, `SUPPORT_PHONE`, `SUPPORT_WHATSAPP`, `SUPPORT_HOURS`, `SUPPORT_MAX_FILES`, `SUPPORT_MAX_FILE_BYTES`, `SUPPORT_MAX_REQUESTS_PER_HOUR` | Shown in Help only when set |

---

## 6. Pre-deployment backup (Engineering lead + Hosting operator)

First deployment (the production database is new and empty):

1. Back up whatever the target hosting already serves: download the current `public_html` (or the target folders)
   and export the DNS zone. Store both off the server with the date.
2. Record the current PHP version and `.htaccess` files of the target account.

Every later deployment:

1. Announce a maintenance window. Stop the scheduler (disable the cron jobs) so no job writes during the backup.
2. Run `api/deploy/backup-db.sh` (or `backup-db.ps1`): it writes `<db>-<stamp>.sql.gz` and `uploads-<stamp>.tar.gz`.
3. Copy both files **off the server**. Copy the live `api/.env` into the password manager entry for this release.
4. Archive the currently deployed code (the whole deployed folder) as `release-<previous-version>.tar.gz`.
5. Test-restore the database file into a scratch database and run `reconcile-all.php` against it (guide §3, Restore,
   steps 1–2). It must say "all checks pass". **Do not deploy without a verified backup.**

---

## 7. Deployment sequence

| Step | Action | Responsible |
|---|---|---|
| 1 | Confirm every gate in §2 is "Yes"; record the release version and the backup file names | Engineering lead |
| 2 | Put the target into maintenance (static maintenance page) | Hosting operator |
| 3 | Create the database and the two accounts (§4) | Hosting operator |
| 4 | Upload the API: `apps/platform/api` without `.env`, `storage/logs/*`, `storage/backups/*`, `storage/uploads/*` contents, and without the folders listed in §3 | Hosting operator |
| 5 | Point the API document root at `api/public` (or keep `api/.htaccess` routing if it must sit inside a web root) | Hosting operator |
| 6 | Create `api/.env` from §5 on the server; `chmod 640`; make `api/storage/logs` and `api/storage/uploads/*` writable by the web-server user only | Engineering lead |
| 7 | Run the migrations (§7.1) from the server shell or the host's CLI tool | Engineering lead |
| 8 | Build and upload the platform frontend; upload the public website `dist/`; apply the web-server rules (§8) | Engineering lead + Hosting operator |
| 9 | Install the scheduled jobs (§8.2), with enquiry retention left off | Hosting operator |
| 10 | Run the smoke tests (§9) on the production URL while still in maintenance (allow-list the testers' IPs if needed) | QA tester |
| 11 | Super Admin first sign-in at the private Super Admin page (`/secure-admin-login`); change the password; delete `SEED_SUPER_ADMIN_PASSWORD` from `.env` | Owner |
| 12 | Load the team, course catalogue (G7), commission and loyalty rules | Owner |
| 13 | Run `php api/database/reconcile-all.php` (must say "all checks pass") and check `php-error.log` | Engineering lead |
| 14 | Lift maintenance; run §10 | Hosting operator + QA tester |
| 15 | Record the result and sign-off (§12) | Owner |

If any step fails, stop and follow `PRODUCTION_ROLLBACK_PLAN.md`; do not improvise fixes on production.

### 7.1 Database migration order

First deployment: `php api/database/migrate.php --seed` (with `APP_ENV=production` it seeds roles, permissions,
departments and the first Super Admin only; no demo data). Later deployments: `php api/database/migrate.php` (no
flags). `migrate.php` applies files in name order and records each in `schema_migrations`; it never re-runs a file.

| Order | Migration | Note |
|---|---|---|
| 001–008 | `001_core` … `008_commissions` | Core, platform, students, courses, enrollments, orders/payments, affiliates/referrals, commissions |
| 009–012 | `009_wallets`, `010_payouts`, `011_loyalty`, `012_sales` | **20 triggers** (3 + 4 + 6 + 7): `TRIGGER` privilege required |
| 013–027 | `013_notifications` … `027_notification_email_events` | Notifications, learner progress, preferences, LMS (016, 022), support, indexes, platform settings, mail, announcements, campaigns, marketing materials, MFA, notification email events |
| 028 | `028_user_roles` | Rollback script exists |
| 029 | `029_application_access` | **Edited after it was applied elsewhere** (issue I-02). Rollback script exists |
| 030 | `030_website_enquiries` | Rollback script exists |
| 031 | `031_integrated_portal_catalogue` | **Outside change, no rollback script** (issue I-02) |
| 032 | `032_website_course_mapping` | Rollback script exists |

`--fresh` is refused in production and is never a deployment step. Never copy a development database
(`tst_partner_platform`, which holds demo accounts with published passwords) to production.

---

## 8. Web server and scheduled jobs

### 8.1 Web-server rules (G4)

- API: document root `api/public`; `api/.htaccess` and `api/storage/.htaccess` must be honoured (deny dotfiles,
  `.env`, `.sql`, `.log`, `.md`, the whole `storage/`).
- WeSafety shells: the rules in `apps/wesafety/public/.htaccess` are marked "local/test protection only". Production
  needs the equivalent of the Node gateway's application gate: no WeSafety page without a valid platform session and
  application access. **Not built yet.**
- Frontend and website: add `Strict-Transport-Security: max-age=31536000; includeSubDomains`, framing protection
  (`X-Frame-Options: DENY` or CSP `frame-ancestors 'none'`), and a Content-Security-Policy that allows the app's own
  scripts, the API origin and, once the intake is enabled, `https://challenges.cloudflare.com` in `script-src` and
  `frame-src`. Add HSTS for the API host too. The API already sends its own CSP, `nosniff`, `X-Frame-Options`,
  `Referrer-Policy` and `Cache-Control: no-store`.
- Remove the preview canonical domain from the website build once the production domain is decided (D4).

### 8.2 Scheduled jobs

Install exactly one scheduler per database: `api/deploy/crontab.txt` (Linux / hosting-panel cron) or
`api/deploy/register-windows-tasks.ps1` (Windows). Edit `APP`, `PHP`, `LOG` and `MAILTO` first. Run each new job
once with `--dry-run` where it has one.

| Job | Command (`api/database/…`) | Schedule | At go-live |
|---|---|---|---|
| Send email | `send-mail.php` | every minute | On (sends nothing while mail is off; still runs retention and claim recovery) |
| Notification schedule | `schedule-notifications.php --limit=50` | every 5 min | On (only queues; added in Stage 1.3.14) |
| Follow-up reminders | `notify-due.php` | every 15 min | On |
| Release commissions | `release-commissions.php` | hourly at :05 | On |
| LMS sync retry | `lms-sync.php` | hourly at :20 | On (no-op while the LMS is off) |
| Expire loyalty | `expire-loyalty.php` | daily 02:30 | On |
| Reconcile wallets / loyalty | `reconcile-wallets.php`, `reconcile-loyalty.php` | daily 03:00 / 03:10 | On; mismatches mailed to `MAILTO` |
| Database backup | `api/deploy/backup-db.sh` | daily 01:30 | On; set `KEEP_DAYS` and copy off the server |
| Enquiry retention | `purge-enquiries.php` | daily 04:00 | **Off** (commented out) until the owner approves the retention periods with the privacy notice; dry-run first |

Watch `api/storage/logs/scheduler.log` and `php-error.log`; rotate both.

---

## 9. Smoke-test checklist (step 10; production URL, before lifting maintenance)

### 9.1 Platform

- [ ] `GET /api/health` returns `{"success":true,…}` over HTTPS; HTTP redirects to HTTPS.
- [ ] Response headers on `/api/*`: CSP `default-src 'none'`, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Cache-Control: no-store`, HSTS; no `X-Powered-By`.
- [ ] Set-Cookie for the session: `Secure; HttpOnly; SameSite=Lax`.
- [ ] Super Admin signs in at `/secure-admin-login`; if `SUPER_ADMIN_COMMON_SIGNIN=false`, the shared `/login` refuses the Super Admin.
- [ ] Five wrong passwords for one account (`LOGIN_MAX_ATTEMPTS`, default 5) block further attempts for `LOGIN_LOCKOUT_MINUTES` (default 15); use a test staff account.
- [ ] A forced 500 (none expected) shows only `server_error:{id}`; the detail is in `php-error.log`.
- [ ] Each portal opens for one test account of its role (Admin, Support, Finance, Marketing, Sales Agent, Affiliate, Learner if kept) and refuses the others.
- [ ] A Sales Agent sees only their own leads, customers, orders and enrollments, and gets 403 on `/api/lms/enrollments` and `/api/lms/log`.
- [ ] Super Admin → Settings → Mail shows delivery **off**; Super Admin → LMS shows the integration **off**.

### 9.2 Website

- [ ] Every page loads over HTTPS from the production domain; canonical and `og:url` use the production domain.
- [ ] The enquiry forms prepare the email draft (offline mode), because the intake is off; `GET /api/public/enquiries/config` returns `"accepting": false` and `POST /api/public/enquiries` answers 503.

### 9.3 Must be refused (expect 403 or 404, never file contents)

- [ ] `/.env`, `/api/.env`, `/apps/platform/api/.env`, `/api/storage/logs/php-error.log`, `/api/storage/backups/`, `/api/database/migrations/001_core.sql`, `/api/deploy/README.md`
- [ ] `/docs/`, `/scripts/`, `/backups/`, `/start-dev.cjs`, `/package.json`, `/apps/website/local-server.cjs`
- [ ] `/api/database/send-mail.php` and every other CLI script over HTTP (they answer 404)
- [ ] WeSafety pages without a session (redirect to sign-in) and with a session that lacks the application (denied)

---

## 10. Post-deployment verification

| When | Check | Responsible |
|---|---|---|
| First hour | `php-error.log` has no new entries; `scheduler.log` shows each frequent job running with exit 0 | Engineering lead |
| First day | 01:30 backup file exists and was copied off the server; 03:00 / 03:10 reconciliations are silent (no mismatch mail) | Hosting operator |
| First day | Audit log shows the Super Admin sign-in and the team / catalogue changes; no unexpected accounts | Owner |
| First week | Test-restore the latest backup into a scratch database; `reconcile-all.php` passes | Engineering lead |
| First week | Review rate-limit and lockout events for abuse; confirm `TRUSTED_PROXY` shows real client IPs (not the proxy's) in sign-in attempts | Engineering lead |
| Monthly | Restore test; dependency and PHP security updates; review Super Admin accounts | Engineering lead |

---

## 11. Stays OFF at go-live (each needs its own approved activation stage)

| Feature | Switch | Activation prerequisites |
|---|---|---|
| Public website enquiry intake | `PUBLIC_ENQUIRIES_ENABLED=false` | Real Turnstile keys and hostnames, `ENQUIRY_HASH_KEY`, approved privacy notice and its version, `TRUSTED_PROXY` confirmed, website origin in `ENQUIRY_ALLOWED_ORIGINS`, CSP allowing Turnstile, D7 |
| Live email | Super Admin → Settings → Mail (off on a new database) | SMTP account, `MAIL_ENCRYPTION_KEY`, SPF/DKIM/DMARC, staging mailbox test, quiet-hours cadence verified |
| Moodle / LMS integration | Super Admin → LMS (off) | Blockers B1–B4 from Stage 1.3.13; the adapter does not exist yet |
| Enquiry retention job | Commented out in the scheduler files | Retention periods approved with the privacy notice; dry run |

---

## 12. Sign-off

| Item | Name / role | Date | Result |
|---|---|---|---|
| Gates G1–G10 confirmed | Owner | | |
| Backup verified (file names) | Engineering lead | | |
| Migrations applied (count in `schema_migrations`) | Engineering lead | | |
| Smoke tests §9 | QA tester | | |
| Go-live approved | Owner | | |
