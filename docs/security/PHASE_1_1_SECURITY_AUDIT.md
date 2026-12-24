# PHASE 1.1 — Security Audit and Cleanup

**Project:** TST Platform (PHP 8.2 API + MariaDB, Node.js dev proxy, React portals, WeSafety, website/LMS integration)
**Workspace:** `C:\xampp\htdocs\TST-WESAFETY-INTEGRATED` (local development machine, not under git)
**Audit date:** 16–17 December 2026
**Scope:** Tasks 1–5 of the Phase 1.1 brief. Phase 1.2 has **not** been started.

> No secret values appear in this report. Where a secret matters, only its *name*, its *location* and whether it is
> *empty* are given. Demo, seed and test-fixture passwords are deliberately not reproduced.

---

## 1. Executive summary

The platform's PHP API is in good shape at its core. All 335 protected API routes refused requests without a valid
session, and CSRF protection was present on every authenticated route that changes data. Low-privilege roles could
not reach any of the 25 Super-Admin-only routes or any of the 204 permission-guarded staff routes. Prepared statements
were used throughout, and upload validation already checks file contents rather than trusting the file name. Sessions,
password reset and 2FA were designed carefully.

The serious problems were in the **development tooling around the API**, not in the API itself:

* **High (fixed):** the Vite dev server listened on every network interface. It also served private API files:
  the PHP error log, PHP configuration source, private marketing-material uploads and the audit evidence. The URL
  forms that worked were `/@fs/…`, case variants such as `/API/…` and encoded paths such as `/%61pi/…`, both
  directly and through the Node proxy. Vite's built-in protection did refuse `.env` itself. This is a second variant
  of the file-exposure problem behind the historical path traversal, and it had not been reported before.
* **Medium (fixed):** `scripts/security-fixtures.php` creates sign-in-capable accounts, including a temporary Super
  Admin, and prints their session tokens. It sits under the Apache document root and had no command-line-only guard.
  The current XAMPP `php.ini` keeps it from running over the web, which is the only reason it was not exploitable.
* **Low (fixed):** DNS rebinding against the dev proxy, internal details in the proxy's 502 message, argument values
  in PHP stack traces, a production cookie `Secure` flag that depended on a single variable, and 22 places where
  sending a JSON array instead of a string produced an unhandled HTTP 500. Four of those 22 were on public sign-in
  and sign-up endpoints.

**The historical path traversal** (Node proxy, 1–2 November 2026) is **fully fixed**, and that was re-verified
in this audit. While it was open, any file the developer account could read on drive C: could be fetched, including
the original `apps/platform/api/.env`. The proxy listened on `127.0.0.1` only, but DNS rebinding made remote
exploitation possible in principle. **No access logs exist for that period**, so exploitation can be neither
confirmed nor ruled out. Following the brief, compromise is not assumed. Credential rotation is still recommended as
a precaution; see section 9.

**What remains** needs decisions or actions outside a code fix:

* Rotate the precautionary credentials.
* Stop running the API as passwordless MySQL `root`.
* Take the rest of the repository out of Apache's document root.
* Decide on the publicly served WeSafety copies (`/learner/`, `/iso/`, `/customers/`, `/v42/`).
* Configure `TRUSTED_PROXY` for production.

| Evidence (all executed on 17 Dec 2026, isolated test stack) | Result |
|---|---|
| New suite `scripts/test-security-phase1.cjs`, final run | **254 passed, 0 failed**, 5 warnings (documented open risks), 0 skipped |
| Existing suite `scripts/test-security.cjs`, final run | **124 passed, 0 failed** |
| Platform unit tests (`node --test tests/*.test.cjs`) | **68 passed, 0 failed** |
| TypeScript `tsc --noEmit` (apps/platform) and ESLint (`vite.config.ts`) | pass |
| `php -l` on all 17 modified PHP files; `node --check` on modified/new JS | pass |

**Status: PASS WITH WARNINGS** (see the end of this report).

---

## 2. Vulnerabilities discovered

### 2.1 Fixed in this phase

| ID | Severity | Finding | Where |
|---|---|---|---|
| P11-01 | **High** (dev environment) | Vite dev server bound to `::` (all IPv4/IPv6 interfaces) and served private API files: `api/storage/logs/php-error.log`, `api/config/*.php`, `api/bootstrap.php`, private marketing materials in `api/storage/materials/`, and `audit/*` evidence. Reachable via `/@fs/<absolute path>`, case variants (`/API/`, `/Api/`) and percent-encoded paths (`/%61pi/`). Vite's `/api` proxy rule is case-sensitive but Windows paths are not, so the case variants fell through to the file server. Reachable directly on :5173 and through the Node proxy on :3000. `.env` was refused by Vite's built-in deny list. | `apps/platform/vite.config.ts`, `start-dev.cjs`, `apps/website/local-server.cjs` |
| P11-02 | **Medium** | The repository sits inside the XAMPP document root, and Apache listens on port 80 on all interfaces. Test scripts (including the fixture generator), integration and security reports, audit logs and backups were all servable. | `C:\xampp\htdocs` + Apache `AllowOverride All` |
| P11-03 | **Medium** (latent) | `scripts/security-fixtures.php` had no CLI guard. With `register_argc_argv` enabled, a web request `?setup` would create active accounts, including a temporary Super Admin, and print their session tokens. XAMPP's current `php.ini` disables `register_argc_argv` for web requests, which is the only reason it was not exploitable. | `scripts/security-fixtures.php` |
| P11-04 | Low | DNS rebinding: the dev proxy accepted any `Host` header, so a malicious web page could read the proxy's responses. This would have made the historical traversal remotely exploitable from a browser on this machine. | `apps/website/local-server.cjs` |
| P11-05 | Low | The proxy's 502 response included the upstream port and the raw connection error. | `apps/website/local-server.cjs` |
| P11-06 | Low | Static files served by the proxy had no `X-Content-Type-Options: nosniff`. | `apps/website/local-server.cjs` |
| P11-07 | Low | PHP stack traces recorded argument values (`zend.exception_ignore_args` was off). PHP truncates string arguments to 15 characters, and PHP 8.2 masks `SensitiveParameter` values such as the PDO password. Even so, `php-error.log` holds 15-character prefixes of one session token and one CSRF token (12 Oct 2026, written by an earlier copy of the project), plus e-mail prefixes. A 15-character prefix leaves 196 of 256 bits unknown, so it cannot be used to hijack a session. | `apps/platform/api/bootstrap.php` |
| P11-08 | Low | The session cookie's `Secure` flag depended only on `COOKIE_SECURE`. The local `.env` sets it to `false`; copied to production unchanged, session cookies would travel over plain HTTP. | `apps/platform/api/config/app.php` |
| P11-09 | Low | **Type confusion → HTTP 500.** 22 input sites cast request values with `(string)`. A JSON array or object (e.g. `{"password": {"$ne": ""}}`) raised "Array to string conversion", which the global error handler turns into an exception, so the API returned a generic 500. No data was disclosed (the response-leak scan passed). However, it bypassed normal validation and let **unauthenticated** callers fill the error log with stack traces through `/api/auth/login`, `/admin-login`, `/register` and `/reset-password`. Found by the new test suite. | `Request.php` + 13 services (see §5) |

### 2.2 Outstanding (reported, not changed in this phase)

| ID | Severity | Finding | Why it was not changed |
|---|---|---|---|
| P11-10 | **Medium** | The rest of the repository is still browsable through Apache. That includes source (`start-dev.cjs`, `apps/website/local-server.cjs`, `package.json`) and the WeSafety shell and its bridge script (`apps/wesafety/public/…`), served **outside the proxy's Super Admin gate**. The shell is client code; its data still needs an API session. `.env`, `*.sql`, `*.log` and `storage/` are refused by the existing `.htaccess` rules (verified). | A repository-wide deny could break whatever Apache is used for on this machine. It is a deployment decision (move the project out of `htdocs`, or bind Apache to loopback). |
| P11-11 | **Medium** | `/learner/` (a complete 12.6 MB copy of the WeSafety shell), `/iso/`, `/customers/` and `/v42/` are served to anonymous visitors by the proxy. They hold browser-local data only today. | Product decision, already flagged in `docs/integration/SECURITY_FIX_REPORT.md`. Gating them changes how those apps are used. |
| P11-12 | **Medium** | The API connects to MySQL as **`root` with an empty password** (current `.env`). `root@localhost/127.0.0.1/::1` and `pma@localhost` have no password, and this server hosts about 60 other projects' databases. A compromise of the API would therefore expose every one of them. No root account accepts remote hosts (no `root@%`), but `my.ini` has no `bind-address`. | Changing database credentials was explicitly out of bounds. See the rotation checklist. |
| P11-13 | **Medium** (production config) | Behind a reverse proxy, the per-IP login throttle sees the proxy's address unless `TRUSTED_PROXY` is set. All users then share one bucket: 20 failures in 15 minutes from anyone would lock everyone out of signing in, and the per-IP limit would not slow an attacker. In development, every request through the Node proxy appears as `127.0.0.1`. | Deployment configuration. The value depends on the production proxy. |
| P11-14 | Low | Learner registration answers "An account with this email already exists", so it reveals which e-mail addresses are registered. Sign-in and forgot-password don't reveal this. | Changes user-facing behaviour. The sign-up throttle limits harvesting. |
| P11-15 | Low | `POST /api/referrals/track` is public and de-duplicated only by a visitor cookie, so click counts can be inflated. Commissions depend on orders, not clicks. | Analytics integrity only. |
| P11-16 | Low | The client's sign-in fallback (common login, then admin login) records a failed attempt twice, so users hit the 5-attempt lockout after about 3 tries. | Frontend behaviour change. Not a bypass. |
| P11-17 | Low | Passwords of up to 128 characters are accepted, but bcrypt uses only the first 72 bytes. | Needs a policy decision (cap at 72 bytes, or pre-hash). |
| P11-18 | Low | Support attachments accept any ZIP renamed to `.docx`/`.xlsx`, and no malware scanning is done. Files are stored outside the web root under random names and served as downloads with `nosniff` and a sandbox CSP. | Needs an OOXML structure check or an AV service. |
| P11-19 | Low | `apps/platform/node_modules` is a junction into the sibling project `TST-PLATFORM-FULL`, so dev builds execute dependencies from another folder. | Environment layout. |
| P11-20 | Low | A default development credential exists in `database/seeds/DatabaseSeeder.php`, and demo accounts are documented in `apps/platform/api/README.md`. Both are guarded by `demoAllowed()` (local/testing only); production requires `SEED_SUPER_ADMIN_PASSWORD` of at least 12 characters. | By design for local development. Must never reach a shared environment. |
| P11-21 | Low | The WeSafety "Demo: view as" selector lets an authenticated Super Admin act as demo users. | WeSafety demo feature, already flagged earlier. |
| P11-22 | Low | No rate limiting on the proxy's shell gate (the API throttles sign-ins itself). | Dev proxy only. |

### 2.3 Historical path-traversal review (Task 2)

| Question | Finding |
|---|---|
| What was the flaw? | The proxy's `/iso`, `/customers` and `/learner` handlers decoded the URL **before** `path.join`, so `/iso/..%2f..%2f..%2fplatform%2fapi%2f.env` escaped the static folder. |
| When was it open? | From the creation of this integrated copy on 1 Nov 2026 until the `safeJoin()` fix on 2 Nov at about 12:50. An outside process reverted the tree at 13:15:41 to the original `TST-PLATFORM-FULL` proxy, which has **no** `/iso` handler. The fix was re-applied between 13:21 and 13:23 (see `docs/integration/TEST_RESULTS.md`). |
| What was exposed? | Any file the developer account could read on drive C:. That includes the original `apps/platform/api/.env`, other projects' `.env` files under `htdocs`, the user profile, and in principle the MariaDB data files under `C:\xampp\mysql\data` (whether those can be read while MariaDB holds them open was not tested). |
| Could credentials or keys have been read? | **Yes, they were readable.** The original `.env` held at least the `tst_app` database credentials: `php-error.log` shows `tst_app` as the user at the time, with the password masked. It probably also held the seed Super Admin password, plus whichever of `MFA_ENCRYPTION_KEY`, `MAIL_ENCRYPTION_KEY`, `LMS_ENCRYPTION_KEY` and `DB_ROOT_PASSWORD` were set. The contents can't be checked now: the file was **deleted on 2 Nov by a process outside the earlier session** and replaced at 13:48 with a 9-key file. That file has no encryption keys and connects as `root` with an empty password. |
| Was anything actually exposed? | The only **confirmed** read is the earlier session's own reproduction test. Reach was limited to processes on this machine and to DNS rebinding from a browser on it, since the proxy bound to `127.0.0.1`. **No access logs exist** (the proxy didn't log requests), so other access can be neither confirmed nor ruled out. |
| Is it completely fixed? | **Yes, re-verified.** `safeJoin()` holds against `%2f`, `%5c`, double encoding, NTFS alternate data streams (`::$DATA`), UNC and drive-letter forms on every static route (section 10 of the suite). This phase adds four layers: a Host allow-list (no rebinding), a private-path denial in front of Vite, security logging of refusals, and `nosniff`. The new P11-01 finding was a **separate** file-exposure path, now closed. |
| Evidence or logs of exploitation? | **None found, and the logs that could show it don't exist.** The Node proxy kept no access log. `php-error.log` (2,236 lines) contains no traversal-like entries (`%2e%2e`, `..%2f`, `..%5c`, `/.env`, `::$DATA`). XAMPP's Apache `access.log` covers 29 Aug 2026 to today and records **zero** requests for this project, so nothing was fetched through Apache (relevant to P11-02/P11-10). It says nothing about the Node proxy. The new proxy code writes a `[security]` line to its console for every refused Host, private path or traversal attempt. |

---

## 3. Severity summary

| Severity | Fixed in Phase 1.1 | Outstanding |
|---|---|---|
| Critical | 0 | 0 |
| High | 1 (P11-01) | 0 |
| Medium | 2 (P11-02, P11-03) | 4 (P11-10, P11-11, P11-12, P11-13), plus precautionary credential rotation (§9) |
| Low | 6 (P11-04 … P11-09) | 9 (P11-14 … P11-22) |

No Critical findings: nothing was exploitable without authentication against the API itself, and the exposures
above affect the local development environment.

---

## 4. Files inspected

**PHP API core:**
* `public/index.php`, `bootstrap.php`, `routes/api.php` (346 routes, analysed with a recording router)
* `app/Core/{Router,Request,Env,Config,Database,HttpException}.php`, `app/Responses/ApiResponse.php`
* `app/Middleware/{Auth,Cors,Csrf,Permission}Middleware.php`, `app/Helpers/{Cookie,Spreadsheet,Validator}.php`
* `config/app.php`, `config/database.php`

**Authentication and accounts:**
* `AuthService`, `PasswordResetService`
* `MfaService`, `MfaCrypto`, `MfaPolicy`
* `MaintenanceMode`
* `Models/Session`, `Models/LoginAttempt`

**Files and uploads:**
* `SystemController`, `PhotoStorage`, `MaterialService`, `MaterialController`
* `SupportService` (attach, download, `cleanName`), `HelpService` (`FILE_TYPES`), `LearnerProfileService` (photo)

**Settings and integrations:**
* `MailSettingsService`, `LmsIntegrationService`, `LmsProviders`, `PlatformSettingsService`

**Data services** (input handling, ordering and paging):
* `WalletService`, `PayoutService`, `CampaignService`, `ReportContext`, `TransactionService`, `ReferralService`
* `CourseService`, `CommissionRuleService`, `OrderService`, `EnrollmentService`, `LoyaltyService`
* `SalesLeadService`, `SalesOrderService`, `SalesAgentService`
* `StudentService`, `StudentImportService`, `TeamService`, `AffiliateService`

**Static scans:**
* SQL built by string interpolation across all of `app/`
* every `(string)` cast of request input

**Database and seeds:**
* `database/migrate.php`, `database/seeds/DatabaseSeeder.php`, migrations 001–027 (schema review)

**Web-server rules:**
* `api/.htaccess`, `api/public/.htaccess`, `api/storage/.htaccess`

**Secrets** (key names and empty/non-empty only; no values printed):
* `apps/platform/api/.env`, `.env.example`
* `php-error.log` (counts and patterns only)
* MySQL account list (user, host, password present or absent)

**Node and dev tooling:**
* `apps/website/local-server.cjs`, `start-dev.cjs`
* `apps/platform/vite.config.ts`, plus the resolved Vite server configuration (host, port, `fs.allow`/`fs.deny`)
* the sibling project's `local-server.cjs`, read-only

**Infrastructure:**
* XAMPP `httpd.conf`, `httpd-xampp.conf`, `httpd-vhosts.conf`, `httpd-ssl.conf`
* MariaDB `my.ini`

**Frontend and WeSafety:**
* `wesafety-platform-integrated.js`, `tst-kpi-module.js`

**Docs and tests:**
* `docs/integration/*` (`SECURITY_FIX_REPORT.md`, `TEST_RESULTS.md`, …)
* `scripts/test-security.cjs`, `scripts/security-fixtures.php`, `apps/platform/tests/*`

---

## 5. Files modified

All pre-change copies are in `backups/phase-1.1-security-2026-12-17/`, which mirrors the repository paths.
`MANIFEST.sha256` in that folder records the pre-change SHA-256 of each file (21 entries, all verified with
`sha256sum -c`).

| File | Pre → post SHA-256 (12 chars) | Change |
|---|---|---|
| `apps/platform/vite.config.ts` | `9ccfd3250851 → c1dfde78c460` | `denyPrivateFiles()` plugin (lines 13–68); `server.host: "127.0.0.1"` (line 82) |
| `start-dev.cjs` | `a64cc648a29c → e6152b249fcf` | Vite spawned with `--host 127.0.0.1` (line 94) |
| `apps/website/local-server.cjs` | `ab3526e4b49b → 8fed0f53dbf1` | Host allow-list, private-path denial, security log, generic 502, `nosniff` |
| `scripts/security-fixtures.php` | `6a4fe1538df9 → d69e3bffc718` | CLI-only guard (lines 12–19) |
| `apps/platform/api/bootstrap.php` | `41706576ddb0 → d79e70e88761` | `zend.exception_ignore_args = 1` (line 52) |
| `apps/platform/api/config/app.php` | `113c1bc25057 → f4bc84ed78a3` | `Secure` cookie forced when `APP_ENV=production` (line 34) |
| `apps/platform/api/app/Core/Request.php` | `c3f703d7a2c9 → 082c36e57d69` | New `Request::text()` helper (line 93) |
| `app/Services/AuthService.php` | `9fbeed13b853 → 403ab357e09e` | 6 password inputs → `Request::text()` |
| `app/Services/PasswordResetService.php` | `0763c28ea7cc → 8654d6babc4e` | 2 inputs → `Request::text()` |
| `app/Services/AffiliateService.php` | `d1730782ab31 → 11b2853303b6` | 2 inputs → `Request::text()` |
| `app/Services/TeamService.php` | `3d5c196e81c7 → 091ebaa5b150` | 2 inputs → `Request::text()` |
| `app/Services/LmsIntegrationService.php` | `718fa8514718 → 03f77fc45d93` | `apiKey` → `Request::text()` |
| `app/Services/NotificationService.php` | `eae636945482 → 3fc05c626197` | `tab` → `Request::text('tab', 'all')` |
| `app/Services/SalesAgentService.php` | `5754aefb643b → 71da3c88c419` | `password` → `Request::text()` |
| `app/Services/StudentService.php` | `9ece4ed7a6e6 → 94db6dd53269` | `temporaryPassword` → `Request::text()` |
| `app/Services/PayoutService.php` | `1bb4be98df32 → 176493611bb4` | `is_scalar` guard on `amount` (line 152) |
| `app/Services/WalletService.php` | `265dc75932a0 → 5413b5a7817a` | `is_scalar` guard on `amount` (line 540) |
| `app/Services/CommissionRuleService.php` | `98b8fbe424e9 → ebbda4dd6bd6` | `is_scalar` guards on `rateType` and `status` (lines 390, 431) |
| `app/Services/OrderService.php` | `ad8f50381783 → 4b449893de2f` | `is_scalar` guard on `affiliateId` comparison (line 1053) |
| `app/Services/CourseService.php` | `5d6a0511b81e → a8b35c765417` | `is_scalar` guard on `description` in activation check (line 478) |
| `docs/integration/security-test-results.json` | `991b54b30df0 → ca659a2f00b1` | Overwritten by the existing suite's run on the isolated stack (original backed up) |

**Created:**

| File | Purpose |
|---|---|
| `scripts/test-security-phase1.cjs` | New automated security suite (§7) |
| `docs/.htaccess`, `scripts/.htaccess`, `apps/platform/audit/.htaccess`, `backups/.htaccess` | `Require all denied` (non-web folders under the document root) |
| `docs/security/phase-1-1-test-results.json` | Machine-readable results of the final suite run |
| `docs/security/PHASE_1_1_SECURITY_AUDIT.md` | This report |
| `backups/phase-1.1-security-2026-12-17/` | Pre-change copies and manifest |

No files were deleted from the project. The temporary baseline copy of the old proxy that was used for comparison
has been removed. API response structures are unchanged: every fix either refuses a request the API previously
crashed on, using the API's normal 4xx error format, or affects only the development servers.

---

## 6. Fixes implemented

1. **Private files behind the dev servers (P11-01).**
   * `vite.config.ts`, `denyPrivateFiles()`: a middleware that runs **before** Vite's own. It refuses, with 404, any
     path that resolves into `apps/platform/api/` or `apps/platform/audit/`, and any secret-like name (`.env*`,
     `.git`, `.htaccess`, `.htpasswd`, `*.log`, `*.sql`).
   * Paths are matched by real path and without regard to case, after up to four percent-decoding passes. The
     `/@fs/` form and Windows trailing dots or spaces are covered; anything that can't be decoded is refused.
   * `/api…` requests are left to Vite's proxy, which forwards them to PHP, so the API is unaffected.
   * Vite now binds to `127.0.0.1` in `vite.config.ts` and in `start-dev.cjs`. Lovable's sandbox still applies its
     own host setting after this.
   * `local-server.cjs` applies the same check before forwarding anything to Vite (`isPrivateDevPath`,
     `proxyToVite`), so either layer alone is enough.

2. **Non-web folders under Apache (P11-02).** `Require all denied` in `docs/`, `scripts/`, `apps/platform/audit/` and
   `backups/`. Verified through a real Apache 2.4 (section 11 of the suite).

3. **Fixture generator (P11-03).** `if (PHP_SAPI !== 'cli') { http_response_code(404); exit; }` runs before the
   bootstrap is loaded. Verified with `php-cgi -d register_argc_argv=1 … ?setup`: the request gets `Status: 404`, no
   output and no accounts are created.

4. **Dev proxy hardening (P11-04 … P11-06).**
   * Only `localhost`, `127.0.0.1` and `[::1]` are accepted as `Host`. Anything else gets 421 for HTTP and a
     dropped socket for WebSocket upgrades.
   * Refused hosts, private paths and traversal attempts are logged as `[security] <time> <reason> <method> <url>
     from <ip>`, with the URL JSON-escaped and truncated to 300 characters.
   * The 502 message is now generic; the details go to the console only.
   * `nosniff` is sent on static responses.

5. **Stack-trace arguments (P11-07).** `ini_set('zend.exception_ignore_args', '1')` in `bootstrap.php`, so traces no
   longer carry argument values.

6. **Production cookies (P11-08).** `'secure' => Env::bool('COOKIE_SECURE', true) || APP_ENV === 'production'` (any
   letter case). Local HTTP development can still opt out.

7. **Type confusion (P11-09).**
   * New `Request::text($key, $default = '')`. It returns `(string)` for scalars, exactly as the old casts did, and
     `$default` for arrays or objects. It does not trim, unlike `Request::str()`, which matters for passwords and keys.
     It replaces the 16 `(string) ($request->input('…') ?? '')` casts.
   * Six more sites that cast already-read values got `is_scalar` guards: payout and wallet amounts, commission-rule
     rate type and status, the order affiliate comparison, and the course activation description.
   * Every affected request now ends in the endpoint's normal 422 (or 401/404) instead of a 500.

Each code change carries a `Phase 1.1` comment pointing to this report.

---

## 7. Tests executed and actual results

### 7.1 Test environment (isolated; no production or real development data touched)

| Component | Setup |
|---|---|
| Database | XAMPP MariaDB 10.4.32 started with `--bind-address=127.0.0.1`. Dedicated database `tst_sec_audit_p11`, migrated and seeded with only a Super Admin. Dedicated least-privileged user `tst_sec_p11` with random credentials (never printed). The real local database `tst_partner_platform` was not used. |
| PHP API | Built-in server on `127.0.0.1:8111` with the isolated environment. |
| Vite | `127.0.0.1:5199` running the modified config. |
| Node proxy | Modified proxy on `127.0.0.1:3111`. An unmodified copy ran on `:3112` for baseline comparison only. |
| Apache | Temporary Apache 2.4 on **`127.0.0.1:8181` only**: XAMPP's config with the SSL and vhost includes removed. |
| Teardown (done) | All servers stopped; database and both `tst_sec_p11` accounts dropped; MariaDB shut down (it was not running before the audit); temporary files removed. The suite deleted the 4 files its own uploads created. |

### 7.2 New suite — `scripts/test-security-phase1.cjs`

Final run: **2026-12-17 09:26:35 UTC — 254 passed, 0 failed, 5 warnings, 0 skipped.**
Raw results: `docs/security/phase-1-1-test-results.json`.

| Section | Pass | Fail | Warn | What it proves |
|---|---|---|---|---|
| 0. Fixture script outside CLI | 3 | 0 | 0 | `php-cgi` with `register_argc_argv=1` gets 404, no tokens, no accounts |
| 1. Unauthenticated API requests | 5 | 0 | 0 | Only the 11 reviewed routes are public; every authenticated unsafe route has CSRF; **all 335 protected routes → 401** without a session and with a forged 256-bit token |
| 2. Invalid sessions | 12 | 0 | 0 | Malformed, SQL-ish, empty, oversized and Unicode tokens; expired, revoked and deactivated-account sessions → 401; token not accepted via `Authorization` or the query string; exact match only |
| 3. Sign-in, cookies, fixation, CSRF | 15 | 0 | 1 | HttpOnly, SameSite, `Path=/`, 64-hex token; **new token at login** (pre-set cookie not adopted); missing, wrong or another session's CSRF token → 419; CORS refuses foreign and `null` origins. WARN: no `Secure` flag on local HTTP (by configuration; production forcing checked in section 9) |
| 4. Privilege escalation | 13 | 0 | 0 | Student, affiliate, sales agent, staff admin and two forged-portal sessions refused on **all 25** Super-Admin-only routes; student and affiliate get 403 on **all 204** permission routes; sign-up ignores `role`/`role_id`/`status`/`portal`; profile update can't change role or e-mail; learner credentials refused by admin sign-in |
| 5. File uploads | 27 | 0 | 0 | Rejected with 422: PHP disguised as PNG, PDF, DOCX or `.php.png`, `x-php`, SVG with script, HTML, empty files, more than 3 MB, remote URL, path values, `.htaccess`, NUL-byte names, GIF avatars. Traversal file names neutralised; cannot attach to another user's message; real PNG and TXT accepted |
| 6. Unauthorized downloads and API traversal | 42 | 0 | 0 | Attachments: owner only; anonymous, another learner, affiliate, sales agent and forged sessions refused; IDOR on support requests refused. Materials: affiliate only, published only. Downloads use `attachment`, `nosniff` and a sandbox CSP. Traversal, SQL, NUL and encoded ids → 404 on attachments, materials, avatars and course images. Avatars need a session |
| 7. SQL injection | 26 | 0 | 0 | 8 payloads × 7 search endpoints: no 5xx and no widened results; whitelisted `sort`/`dir`/`page`/`per_page` on 5 endpoints; `SLEEP` payloads cause no delay; injected IDs → 4xx; login, admin-login and referral lookup safe; data intact afterwards |
| 8. Error disclosure and rate limiting | 8 | 0 | 0 | Malformed JSON → 4xx generic; unknown route → JSON 404; 405 sends `Allow`; no internals in errors; `nosniff`, no `X-Powered-By`; **6th failed login → 429 with `Retry-After`** |
| 8b. Type confusion | 11 | 0 | 0 | 9 targeted cases (login, admin-login, register, reset, change and verify password, payout, wallet, loyalty) → 4xx. **Sweep: 167 state-changing routes as Super Admin and 35 as a learner, each sent two bodies with array/object values → no 500** |
| 9. Configuration hardening | 5 | 0 | 0 | `APP_ENV=production` (any case) forces `Secure`; development can opt out; `zend.exception_ignore_args=1`; `display_errors` off |
| 10. Dev proxy and Vite | 68 | 0 | 0 | 23 private-file spellings refused **through the proxy and directly on Vite**; 16 traversal variants on `/iso`, `/customers`, `/learner` and `/` expose nothing; foreign Host → 421 (proxy) or 403 (Vite), also with a valid session; WebSocket with foreign Host dropped |
| 11. Apache web root | 18 | 0 | 4 | `.env`, `.env.example`, logs, SQL, storage, `scripts/` (incl. `?setup`), `docs/`, `backups/`, `audit/` → 403; PHP files never return source. **WARN (P11-10):** `start-dev.cjs`, `local-server.cjs`, the WeSafety bridge script and `package.json` are still served |
| 12. Leak scan | 1 | 0 | 0 | No stack trace, SQL error or server path in any API response of the whole run |

**Runs during the audit, for transparency:**
* **Run 1** stopped early because of a bug in the test script (it misread the support-request response shape).
* **Run 2:** 242 passed, 1 failed. Array-typed password → **500**, which led to P11-09.
* **Run 3:** 252 passed, 2 failed. `POST /api/commission-rules` → **500** (same bug class, fixed), and one transport
  `ETIMEDOUT` after thousands of short-lived local connections. A single retry for transport errors only was added;
  HTTP responses are never retried.
* **Run 4 and the final run:** 254 passed, 0 failed.

**Baseline comparison** (unmodified code, same isolated stack):
* The original Vite configuration served the PHP error log, PHP config source, a private material and audit
  evidence through `/@fs/` and the `/API`, `/Api` and `/%61pi` spellings, directly and through the original proxy.
* The original proxy answered a request with `Host: attacker.example` with **200** (32 KB).
* With the fixes, all of these are refused (sections 10 and 11).

### 7.3 Existing suite — `scripts/test-security.cjs`

Final run on the isolated stack: **2026-12-17 09:26:46 UTC — 124 passed, 0 failed.** It covers the anonymous shell
gate, tampered sessions, the role matrix, the Super Admin path, server-side logout and the bridge source checks.
Results are in `docs/integration/security-test-results.json`.

### 7.4 Regression checks

| Check | Result |
|---|---|
| `apps/platform`: `node --test tests/*.test.cjs` (run after all PHP changes) | **68/68 pass** |
| `tsc --noEmit -p apps/platform/tsconfig.json` | pass. Two strict-mode errors introduced by the new plugin were fixed. |
| `eslint vite.config.ts` | pass |
| `php -l` on the 17 modified PHP files | no syntax errors |
| `node --check` on `local-server.cjs`, `start-dev.cjs`, `test-security-phase1.cjs` | pass |
| App routes via Vite after a cold start (`/login`, `/dashboard`) | 200. Private paths: 404 |

### 7.5 Not executed (stated, not claimed)

* **Browser suites** (`test-role-routing.cjs`, `test-platform-compat.cjs`, `test-embedded-anonymous.cjs`, KPI browser
  tests) need Playwright and the full UI stack on :3000. Not run in this phase.
* **2FA end to end** (TOTP enrolment, sign-in, recovery codes) was reviewed in code but not exercised by an automated
  test. The current development `.env` has no `MFA_ENCRYPTION_KEY`, so MFA is unavailable in this environment.
* **The proxy's generic 502 message and `nosniff` on static `dist` files** were verified by code review only. A test
  would need the upstream stopped.
* **No HTTPS or production-like deployment** was tested.
* **Operational note:** when `vite.config.ts` changes, Vite restarts in-process and TanStack Start's SSR then stops
  serving routes ("Cannot GET"). A full restart of the dev server fixes it. This is unrelated to the security changes.

---

## 8. Outstanding security risks

In priority order:

1. **Precautionary credential rotation** (§9). Not performed, per the brief.
2. **P11-12: API runs as MySQL root without a password.** Switch to a least-privileged user, set a root password,
   and add `bind-address=127.0.0.1` to `my.ini`.
3. **P11-10: the repository is still under Apache's document root.** Move the project out of `htdocs`, bind Apache to
   `127.0.0.1`, or point a vhost's `DocumentRoot` at `apps/platform/api/public` only.
4. **P11-11: public WeSafety copies** (`/learner/`, `/iso/`, `/customers/`, `/v42/`). Gate them or remove them before
   real customer data is used.
5. **P11-13: `TRUSTED_PROXY`** must be set wherever the API runs behind a reverse proxy.
6. **Low items P11-14 … P11-22**, in this order of value: password length cap (P11-17); upload structure checks and
   AV scanning (P11-18); sign-in double count (P11-16); registration enumeration (P11-14); the rest.
7. **No access logging existed for the historical incident.** Keep access logs from now on, at the edge in production
   and via the new proxy security log in development, so that a future incident can be investigated.
8. **`php-error.log`** still holds pre-fix traces with 15-character argument prefixes (P11-07) and now also the test
   runs' entries. Consider archiving and truncating it.

---

## 9. Credential rotation checklist

Nothing has been rotated. **Basis:** while the historical traversal was open (1–2 Nov 2026), anything on drive C:
readable by the developer account could be fetched. That included the original `apps/platform/api/.env`, which
no longer exists. There is **no evidence** that anyone other than the earlier test read it. These items are therefore
**precautionary**, ordered by impact.

| # | Credential (name only) | Where it lives | Exposure basis | Action | Priority |
|---|---|---|---|---|---|
| 1 | MySQL `tst_app` password (both hosts) | Original `.env` (`DB_PASSWORD`); the account still exists | Readable via traversal (log evidence shows `tst_app` was the configured user) | `ALTER USER` with a new random password for `tst_app@localhost` and `@127.0.0.1`, or drop the account. Then point `.env` at it instead of `root` (P11-12). | High |
| 2 | MySQL `root`, and `pma` (phpMyAdmin control user) | MariaDB accounts | Both currently have **no password** | Set strong passwords; update phpMyAdmin's `config.inc.php`; add `bind-address=127.0.0.1`. | High |
| 3 | MySQL `tst_migrate` password, and `DB_ROOT_*` if set | Original `.env` (`DB_ROOT_USERNAME`/`DB_ROOT_PASSWORD`, if used) | Readable via traversal if it was set (unknown) | Rotate, or drop the account if migrations run as an administrator interactively. | Medium |
| 4 | Super Admin account password(s) | `users` table (bcrypt) | Seed password (`SEED_SUPER_ADMIN_PASSWORD`) was probably in the original `.env`; DB files were in reach of the file read | Check the last password change. The earlier report says it changed during the 2 Nov session, but if that was before 12:50 on 2 Nov or can't be confirmed, reset it. Enable 2FA. | Medium |
| 5 | Seed team and demo passwords (`SEED_TEAM_PASSWORD`, seeder default) | Seeder and `.env` | Development-only, documented | Reset or delete demo and team accounts in any database that leaves this machine; never seed them outside `local`/`testing`. | Medium |
| 6 | `MFA_ENCRYPTION_KEY` | Original `.env`; absent now | Readable via traversal if set | Generate a new 32-byte key for every environment. If any account enrolled 2FA under the old key, have it re-enrol; recovery codes still work. | Medium |
| 7 | `MAIL_ENCRYPTION_KEY` and stored SMTP credentials | `.env` key; SMTP password encrypted in the database | Key readable via traversal; DB files in reach | If SMTP credentials were saved in a database on this machine, change the SMTP password at the mail provider, generate a new key and re-enter them. | Medium (only if configured) |
| 8 | `LMS_ENCRYPTION_KEY` and stored LMS API keys | `.env` key; API keys encrypted in the database | As above | If an LMS key was saved, revoke it at the LMS and issue a new one; generate a new encryption key. | Medium (only if configured) |
| 9 | Other projects' secrets on drive C: | Other `htdocs/*/.env` files, the user profile (SSH, cloud CLI and Git credential stores) | Same arbitrary file read | List the ones that grant access to shared or production systems and rotate those, according to your risk appetite. | Risk-based |
| 10 | Active sessions in the local database | `user_sessions` (SHA-256 hashes only) | Hashes can't be reversed, so low risk | Optional: revoke sessions issued before 2 Nov 13:23. | Low |
| 11 | Leftover temporary test accounts (`@sec-test.invalid`) | Local `tst_partner_platform` (from earlier sessions) | Inactive or soft-deleted by the fixture teardown | Verify that none is active. | Low |
| — | JWT secrets | — | **None used** (opaque, hashed server sessions) | N/A | — |
| — | OAuth client secrets | — | **None found** in code or configuration | N/A | — |
| — | Payment gateway credentials | — | **None found.** Card, bank transfer, JazzCash and Easypaisa exist only as payment-method labels; there are no gateway API calls or keys. | N/A | — |

**Services that need new credentials:** MariaDB (`tst_app`, `root`, `pma`, `tst_migrate`); the platform's Super
Admin account(s); the SMTP provider and LMS provider, only if credentials were stored on this machine; and any external
service whose key sits elsewhere on drive C: (item 9).

---

## 10. Production deployment recommendations

1. **Web root:** point the API's `DocumentRoot` at `apps/platform/api/public`. Deploy only built artefacts: never
   `scripts/`, `docs/`, `backups/`, `apps/platform/audit/`, tests or seeders' demo data. Never run the Node dev proxy
   or the Vite dev server in production.
2. **Environment:**
   * Set `APP_ENV=production`; the `Secure` cookie is then forced.
   * Serve over HTTPS only, with HSTS.
   * Set `COOKIE_SAMESITE=Lax` (or `Strict`).
   * Set `FRONTEND_ORIGINS` to the exact production origins.
   * Set `TRUSTED_PROXY` to the reverse proxy's address, and verify that the login throttle sees real client IPs.
3. **Secrets:** generate fresh values in a secret store; never reuse development values.
   * Database: a least-privileged user (the grants `migrate.php` creates); never `root`.
   * Keys: `MFA_ENCRYPTION_KEY`, `MAIL_ENCRYPTION_KEY` and `LMS_ENCRYPTION_KEY`, each 32 random bytes, base64.
   * `SEED_SUPER_ADMIN_PASSWORD` must be at least 12 characters and used only once.
   * `.env` must be readable by the PHP user only.
4. **Database:** bind MariaDB/MySQL to loopback or a private network. Require passwords on all accounts. Give each
   application its own database user and grants. Encrypt backups.
5. **PHP:** `display_errors=Off`, `log_errors=On`, `expose_php=Off`. Keep logs outside the web root and rotate them.
   `zend.exception_ignore_args` is already set by `bootstrap.php`.
6. **Accounts:** require 2FA for the Super Admin and staff. When no platform setting exists, `MfaPolicy` falls back
   to `app.mfa.required_for_staff`, which is `false`.
   Confirm that `demoAllowed()` is false, so no demo accounts or default credentials exist.
7. **Uploads:** add malware scanning if outside users upload files. Validate the OOXML structure of `.docx` and `.xlsx`
   files. Cap passwords at 72 bytes, or pre-hash them, before bcrypt.
8. **WeSafety:** decide on, and gate or remove, the public copies (`/learner/`, `/iso/`, `/customers/`, `/v42/`) and
   the "Demo: view as" selector before real data is loaded.
9. **Observability:** keep edge access logs with retention, and alert on spikes of 401, 403, 419 and 429 and on proxy
   `[security]` lines. This incident could not be investigated for lack of logs.
10. **Verification:** run `scripts/test-security-phase1.cjs` and `scripts/test-security.cjs` against **staging**
    before each release. The new suite writes test data and refuses non-loopback targets unless
    `ALLOW_NON_LOOPBACK=1` is set. **Never point it at production.**

---

## Status

### **PASS WITH WARNINGS**

Every vulnerability confirmed in the audited scope has been fixed, documented and backed up. Each fix is covered by
automated tests that were actually executed:
* new suite: 254 passed, 0 failed
* existing suite: 124 passed, 0 failed
* platform unit tests: 68 passed, 0 failed

There are no Critical findings and no failing tests.

The warnings are items that need your decision or action rather than a code change:
* precautionary credential rotation (§9)
* the API running as passwordless MySQL root (P11-12)
* the repository still under Apache's document root (P11-10)
* the publicly served WeSafety copies (P11-11)
* `TRUSTED_PROXY` for production (P11-13)

**Phase 1.2 has not been started. Awaiting approval.**
