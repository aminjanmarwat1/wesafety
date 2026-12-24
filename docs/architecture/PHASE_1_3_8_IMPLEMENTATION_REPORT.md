# Stage 1.3.8: Public Enquiry Foundation & Spam Protection — Implementation Report

| | |
|---|---|
| Date | 2026-12-20 |
| Scope | Backend foundation for public website enquiries: storage, public intake API, spam protection, Super Admin assignment, privacy and retention, regional markets. **No website form is connected or published.** |
| Environment | Local, throwaway test stacks only (MariaDB databases `tst_enq_p138`, `tst_auth_p138`, `tst_kpi_p138`; PHP built-in servers; the website's dev gateway; a local fake of Cloudflare's siteverify endpoint). Nothing deployed; no production data or credentials touched; no email sent. |
| Status | **PASS WITH WARNINGS** (see §13) |

## 1. Summary

1. **One central intake**, `POST /api/public/enquiries`, stores every website enquiry in a new table, `website_enquiries`. Each enquiry arrives **unassigned** (status `new`). The endpoint is **off by default** (`PUBLIC_ENQUIRIES_ENABLED=false`). When it is switched on but not fully configured, it still refuses enquiries (503).
2. **Spam protection, on the server:** Cloudflare Turnstile verification that fails closed; a honeypot field; per-IP, per-contact and site-wide rate limits stored in the database; a 4–16 KB body cap; strict validation and cleaning of every field. A new enquiry, a duplicate and a honeypot hit all get the **same** answer, so nothing about stored enquiries, emails or accounts is revealed.
3. **Super Admin only:** a staff inbox at `/api/enquiries*` lists, shows, assigns and closes enquiries. Three new permissions (`enquiries.view`, `enquiries.edit`, `enquiries.assign`) have **no portal scope**, so no other role can be granted them or use them. This was tested, including a grant written straight into the database.
4. **The CRM stays clean.** An enquiry becomes a sales lead only when the Super Admin assigns it: either one new lead with source `Website` for an active agent, or a link to the contact's existing open lead. The API refuses to create a second open lead for the same contact (it matches on email or phone).
5. **Privacy:** explicit consent is required, and its time and privacy-notice version are stored. Marketing consent is separate and optional. The IP address is stored only as a keyed hash. Unknown fields are dropped. A configurable retention job deletes or anonymises old enquiries.
6. **Regional:** markets `vn` (Vietnam: VND or USD) and `pk` (Pakistan: PKR). The market is required and there is no Pakistan default. Platform PKR defaults are unchanged.
7. **Security fix in `Request::ip()`:** `TRUSTED_PROXY` now takes a list of IPs and CIDR ranges, and the client address is read from the **right** of `X-Forwarded-For`. The old code took the left-most entry, which a client can forge whenever the proxy appends to that header.
8. **Tests:** 72/72 new unit checks; a new end-to-end suite passing 128/128 on its last two runs (§11.2 gives all four runs); and every earlier suite re-run (all earlier suites pass on their final runs: 1,131 regression checks, matching the Stage 1.3.6 baselines; one reviewed update to the Phase 1.1 public-route list, §11.3).

## 2. Business decisions applied

| Confirmed decision | How it is applied |
|---|---|
| Primary CRM: TST Platform CRM | Enquiries live in the platform database. Assignment creates or links platform `sales_leads`. Base.vn is not touched. |
| Learner accounts: `tst.edu.vn` stays authoritative | No learner or user account is created from an enquiry. Learner registration code is unchanged. |
| Markets: Vietnam (VND/USD), Pakistan (PKR) | `market` is required (`vn` or `pk`). The currency is checked against the market's list, and each market has its own default (VND, PKR). See §8. |
| Privacy: explicit consent, privacy notice, retention policy | Required `consent: true`, stored with its time and `ENQUIRY_PRIVACY_NOTICE_VERSION`. Marketing consent is separate. Retention job in §7.3. |
| Hosting: Hostinger shared hosting | Everything runs inside the existing PHP API and MariaDB: no new service, queue, Redis or daemon. Rate limits and locks use the database. Retention runs as a daily cron command. |
| Spam protection: Cloudflare Turnstile | Server-side siteverify on every enquiry (§6.1), plus a honeypot and rate limits. |
| Lead routing: central, unassigned, Super Admin assigns | Enquiries arrive `new` with no agent. Only the Super Admin can list and assign them. Assignment creates or links the lead (§5.2). |

## 3. Audit of the existing CRM lead and contact schema (done first)

| Finding | Consequence for the design |
|---|---|
| `sales_leads` (migrations 002 and 012) is the lead table: agent (nullable), name, email, phone, `phone_key` (last 10 digits), source, status, PKR `expected_value`. Lead history (`sales_lead_activities`) is **append-only**: a database trigger refuses deletes. | Assignment writes ordinary leads with source `Website` and an `assigned` activity, exactly as staff assignment does today. Test clean-up respects the trigger: leads are soft-deleted, never force-deleted. |
| Agents create leads through `SalesLeadService::create`, which requires the sales-agent role and a course. Their duplicate check only looks at the **same agent's** open leads. | The public intake does not reuse the agent path. Assignment checks open leads across **all** agents by email or `phone_key`. |
| Agent lead lists, pipeline KPIs and the Stage 1.3.6 dashboard count `sales_leads`. | Creating a lead per website submission would push spam into agents' lists and KPIs. Enquiries therefore stay in their own table until the Super Admin assigns them. This deliberately differs from the Stage 1.3.7 sketch, which suggested unassigned leads. |
| `customers` is a legacy table. `support_requests` needs a signed-in user. Conversion (`SalesLeadService::convert`) matches an existing learner by email or phone before creating one. | Neither table fits anonymous enquiries. Duplicate learners stay prevented by the existing conversion logic. |
| Staff `SalesAgentService::addLead` (`leads.assign`) validates names, phones and seats, and needs an active agent. | Assignment follows the same rules: active agent only, priority `medium`, status `new`. |
| Platform money fields (`expected_value`, orders, wallets) are PKR. `AuthService::registerStudent` stores the country as "Pakistan". | Enquiry currency is a **customer preference** field, not a money amount. Assigned leads get `expected_value = 0`, so no VND or USD amount is ever read as PKR. Registration is unchanged (out of scope). |

## 4. Architecture

```
Website form (later stage)                      Super Admin (signed in, CSRF)
        │  JSON + Turnstile token                        │
        ▼                                                ▼
POST /api/public/enquiries                     GET  /api/enquiries[?status=unassigned…]
  1 enabled + configured?        503           GET  /api/enquiries/{id}
  2 body ≤ cap (413), JSON (415/400)           POST /api/enquiries/{id}/assign  {agent} | {lead}
  3 per-IP limit (429)                         POST /api/enquiries/{id}/status  {closed|spam|new}
  4 honeypot  ─────────────► same 202, nothing stored           │
  5 validate + clean (422)                                      ▼
  6 repeated submission_id ─► same 202                 sales_leads (source Website)
  7 Turnstile siteverify (403 / 503)                   + sales_lead_activities 'assigned'
  8 duplicate? (DB lock) ───► same 202, duplicate_count+1   + audit log enquiries.*
  9 per-contact + hourly ceiling (429)
 10 INSERT website_enquiries (status new, unassigned)
        │
        ▼
     202 "Thank you. We have received your enquiry and will reply soon."
```

* **No new backend service.** The code is new classes inside the existing API: `App\Services\Enquiries\*`, two controllers and five routes.
* **Fails closed.** The endpoint is off by default. When enabled, it refuses enquiries until `TURNSTILE_SECRET_KEY`, `TURNSTILE_ALLOWED_HOSTNAMES`, `ENQUIRY_HASH_KEY` (32+ characters) and `ENQUIRY_PRIVACY_NOTICE_VERSION` are all set. If Turnstile can't be reached or answers badly, nothing is stored.
* **Ordering.** Validation runs before Turnstile, so a typo doesn't use up the visitor's single-use token. The duplicate check runs before the per-contact limit, so a double-click or retry never costs the visitor's daily allowance.

## 5. API endpoints

### 5.1 `POST /api/public/enquiries` (public; no sign-in, no session, no CSRF)

Request (JSON object, at most `ENQUIRY_MAX_BODY_BYTES`, default 16 KB):

| Field | Rule |
|---|---|
| `enquiry_type` | Required. `contact`, `course_interest`, `quotation`, `callback`, `consultant`, `partner`, `careers_candidate`, `careers_employer` or `careers_expert`: the website's forms (Stage 1.3.7 §4.1) plus the missing callback request (M9). |
| `market` | Required. `vn` or `pk`. |
| `currency` | Optional. Must be offered for the market (vn: VND, USD; pk: PKR). Default is the market's. |
| `language` | Optional `vi` or `en`. Default is the market's (vn → vi, pk → en). |
| `full_name` | Required, 2–120 characters, at least one letter. No `< > { } \`, no links. |
| `email` / `phone` | At least one. Email ≤ 190 characters, valid, stored lower-case. Phone: digits with `+ ( ) - . space`, 7–15 digits. `callback` requires a phone. |
| `organisation`, `course_interest` | Optional, ≤ 150 characters, no markup characters. `course_interest` is required for `course_interest` and `quotation`. |
| `country` | Optional ISO 3166 alpha-2 code. |
| `message` | ≤ 2000 characters, line breaks kept. Required for `contact`. |
| `preferred_contact` | Optional: `email`, `phone`, `whatsapp` or `zalo`. |
| `details` | Optional object. Only the keys allowed for that form type are kept (for example `quotation`: format, preferred_date, seats 1–1000, payment_method), each ≤ 120 characters. **CV and profile URLs are not accepted** while decision D7 is pending. |
| `source_page` | Optional same-site path. The query string is dropped. |
| `submission_id` | Optional UUID v4 that makes a retried request idempotent. Also sent to Cloudflare as `idempotency_key`. |
| `consent` | Required, exactly `true`. |
| `marketing_consent` | Optional boolean, default `false`. |
| `turnstile_token` or `cf-turnstile-response` | Required (Turnstile). |
| `website` | Honeypot: hidden, must be empty. |

Any other field is ignored and never stored. This includes attempts to set `status`, `assigned_agent_id`, `lead_id`, `consent_version`, `ip_hash` or a consent time (tested).

Responses:

| Status | When | Body |
|---|---|---|
| **202** | New enquiry stored, duplicate, repeated `submission_id`, or honeypot | `{"success":true,"message":"Thank you. We have received your enquiry and will reply soon.","data":null}`: the same bytes in every case |
| 400 / 415 | Broken JSON or a JSON array / not JSON | generic |
| 403 `verification_failed` | Turnstile token missing, invalid, expired, reused, or from the wrong hostname or action | generic; no Cloudflare error codes |
| 403 | Cross-origin request from an origin that is not allowed | `Origin not allowed.` |
| 413 `payload_too_large` | Declared or actual body over the cap | generic |
| 422 | Validation | field → message. Messages never repeat the submitted value. |
| 429 `too_many_requests` | Per-IP, per-contact or site-wide limit | generic + `Retry-After` |
| 503 `enquiries_unavailable` | Off or not fully configured | generic, with a fallback suggestion |
| 503 `verification_unavailable` | Cloudflare unreachable, timed out, answered badly, or refused our secret | generic + `Retry-After: 60` |

There is **no** public way to read enquiries. `GET /api/public/enquiries` is not a route (tested).

### 5.2 Super Admin inbox (`auth:super_admin` + permission; writes need CSRF)

| Route | Permission | Behaviour |
|---|---|---|
| `GET /api/enquiries?status=all\|unassigned\|new\|assigned\|closed\|spam&market=&type=&q=&page=&per_page=` | `enquiries.view` | Paged list (≤ 100 per page) with counts by status, types and markets. Never includes the IP hash, fingerprint or submission id. |
| `GET /api/enquiries/{uuid}` | `enquiries.view` | Full enquiry with consent record and details, plus the contact's **other enquiries** and **open leads** (any agent), so a duplicate lead can be avoided. |
| `POST /api/enquiries/{uuid}/assign` `{agent:"AGT-0001"}` or `{lead:"LD-00012"}` | `enquiries.assign` | `agent`: the agent must be an active sales agent. If the contact already has an open lead → **409 `existing_lead`** naming it, and nothing is created. Otherwise one lead is created (source `Website`, status `new`, priority `medium`, `expected_value` 0, notes summarising the enquiry) plus an `assigned` activity for the agent. `lead`: links to that open lead, which must have an agent and match the same email or phone; an activity is appended. Either way the enquiry becomes `assigned` with agent, lead, assigner and time, and an `enquiries.assigned` audit entry is written. Only `new` enquiries can be assigned. |
| `POST /api/enquiries/{uuid}/status` `{status, reason?}` | `enquiries.edit` | `new → closed`, `new → spam`, `closed/spam → new` (reopen). An assigned enquiry is followed up on its lead: 409. Audited as `enquiries.status`. |

## 6. Security controls

| Control | Implementation | Verified by |
|---|---|---|
| **Turnstile, server-side** (`TurnstileVerifier`) | POSTs `secret`, `response`, `remoteip` and `idempotency_key` to `https://challenges.cloudflare.com/turnstile/v0/siteverify` (form-encoded, TLS verified, 5 s timeout, no redirects). Accepts only `success: true` **and** a hostname in `TURNSTILE_ALLOWED_HOSTNAMES` **and** action `enquiry`. A missing token or one over 2048 characters fails without a call. Our-side errors (`invalid-input-secret`, `missing-input-secret`, `internal-error`), HTTP errors, timeouts and unreadable answers give 503 and store nothing. Tokens, secret and IP are never logged; only a short reason code is. | Suite §C (14 checks), §A; unit |
| Test-only siteverify URL | `TURNSTILE_VERIFY_URL` is honoured **only** when `APP_ENV` is `testing` or `local`, the same rule as the mock LMS. | Unit (6 environments); suite: a production-mode server ignored it and never called the fake |
| **Honeypot** | Field `website`. If filled, the answer is the same 202, nothing is stored and Turnstile is not called. | Suite §D |
| **Rate limits** (`EnquiryRateLimiter`, table `enquiry_rate_events`) | Each attempt is inserted first and then counted, which stays correct under concurrency. Keys are HMACs, never raw IPs or emails. Per IP: every counted attempt, 20/hour by default (mobile and office networks share IPs). Per contact (email, or phone if no email): 5 **new** enquiries/day, counted only after Turnstile succeeds, so a stranger can't lock out someone's email with failed attempts. Site-wide ceiling: 500 stored/hour. 429 includes `Retry-After`. Events are pruned after 2 days. | Suite §F (12 checks) |
| **Client IP / `TRUSTED_PROXY`** (`Request::clientIp`) | `X-Forwarded-For` is used **only** when the direct peer is listed in `TRUSTED_PROXY` (IPs and/or CIDR, IPv4/IPv6). The header is read **right to left**, skipping trusted proxies, and stops at an invalid entry. Forged left-most entries are never used. | Unit (16 cases); suite: forged left entry still limited, untrusted peer's header ignored, gateway-forged header not passed to Cloudflare |
| **Validation and cleaning** (`EnquiryValidator`) | Whitelisted fields only. C0/C1 control characters and invisible bidi/format characters are removed. Single-line fields are collapsed. Lengths are capped. No markup or links in names. Consent must be exactly `true`. Off-site page references are refused. Errors never echo input. | Unit (≈50 checks); suite §E |
| **Size limits** (`Request::limitBody`) | A declared `Content-Length` over the cap gives 413 before reading. A chunked body is read up to cap + 1 byte, then 413. Only this route opts in: every other route keeps today's 6 MB read. | Suite §E (both paths) |
| **Generic responses** | Identical 202 for new, duplicate, replay and honeypot. No ids, numbers or echoes. The duplicate check is against enquiries only, never accounts. | Suite §B, §D, §G |
| **Duplicates and concurrency** | Unique `submission_id`, plus a content fingerprint (HMAC of type, market, email, phone key, course and message). A per-fingerprint `GET_LOCK` serialises identical submissions across PHP processes. A duplicate within 24 h only raises `duplicate_count`. | Suite §G: 8 parallel identical requests across 4 PHP processes gave 1 row with `duplicate_count` 7; 6 parallel requests with one `submission_id` gave 1 row; 8 parallel distinct requests gave 8 rows |
| **Cross-origin** (`CorsMiddleware`) | Unchanged for every other route. For **this path only**, origins in `ENQUIRY_ALLOWED_ORIGINS` (never `*`) may `POST` and preflight **without credentials**. Any other origin gets 403 on writes. | Suite §J |
| **Authorization** | Staff routes use `auth:super_admin` + `can:enquiries.*` + CSRF. The permissions have empty scope, so `RoleService` refuses to grant them (422 `permission_not_applicable`) and `RoleResolver` never applies them to another role. | Suite §H: Admin, Support, Finance, Marketing, Sales Agent, Affiliate and Learner each got 403 on all four routes; anonymous got 401; a database-injected grant still gave 403 |
| **Error handling and logging** | Unexpected errors go through the existing generic 500/503 handler. Configuration problems are logged by **setting name** only. The suite scanned the API error log written during the run: no secret, token or visitor email appeared. | Suite §K |
| **No email or notification** | Nothing is queued or notified in this stage. | Suite §K |

### 6.1 Security-related code changes (documented as required)

1. **`app/Core/Request.php`.** `ip()` now delegates to the new `clientIp()`, which reads trusted-proxy hops from the right and accepts IP/CIDR lists. Before: left-most `X-Forwarded-For` entry, one exact proxy address. A proxy that **overwrites** the header (like the local gateway) behaves exactly as before. Added `limitBody()`, which only the public enquiry route uses.
2. **`app/Middleware/CorsMiddleware.php`.** Added a narrow, credential-less allow-list (`ENQUIRY_ALLOWED_ORIGINS`) for `POST /api/public/enquiries` only. The platform origin rules (`FRONTEND_ORIGINS`) are untouched (suite §J re-checks credentialed CORS).
3. **`app/Services/PermissionCatalogue.php`.** Added the `enquiries` module (view, edit) and the extra `enquiries.assign`, all with empty scope. `RESERVED_MODULES` is unchanged.
4. **`routes/api.php`.** One public route (no middleware) and four Super Admin routes.

## 7. Privacy

### 7.1 Consent
* `consent` must be literally `true`. Strings and numbers are refused (tested). The server records `consent_at` (UTC) and `consent_version` from `ENQUIRY_PRIVACY_NOTICE_VERSION`. Neither can be set by the client (tested).
* `marketing_consent` is separate and optional. `marketing_consent_at` is set only when it is `true`.
* These are `DATETIME` columns on purpose. A `TIMESTAMP NOT NULL` column without a default is auto-updated by MariaDB 10.4 on every `UPDATE`, which would silently rewrite the consent time.

### 7.2 Minimisation and exposure
* Only the listed fields are stored. There is no user agent, no raw IP (keyed HMAC `ip_hash` only), no CV or profile URLs, and no query strings.
* Public answers never contain stored data. The staff view never shows `ip_hash`, `fingerprint` or `submission_id`.
* No user or learner account is created from an enquiry.

### 7.3 Retention (`php apps/platform/api/database/purge-enquiries.php [--dry-run]`, daily cron)

| Data | Rule (default) |
|---|---|
| Spam | Deleted after `ENQUIRY_SPAM_RETENTION_DAYS` (30) |
| Enquiries never linked to a lead (new, closed) | Deleted after `ENQUIRY_RETENTION_DAYS` (365; minimum 30) |
| Enquiries linked to a lead | **Anonymised** after `ENQUIRY_RETENTION_DAYS`: name, email, phone, organisation, course, message, details, page, hashes and submission id are removed. Type, market, currency, consent record, status and lead link are kept. The sales lead itself is not touched (it is CRM data under the CRM's rules). |
| Rate-limit events | Deleted after 2 days (also pruned during use) |

The job prints counts only. Anonymised enquiries can still be opened by the Super Admin but cannot be changed (tested). **The periods are defaults for the owner and legal advice to confirm**, and the public privacy notice must describe them before go-live.

## 8. Regional support

| Market | Currencies | Default currency | Default language |
|---|---|---|---|
| `vn` Vietnam | VND, USD | VND | `vi` |
| `pk` Pakistan | PKR | PKR | `en` |

* The market is **required**, so nothing is assumed to come from Pakistan. Invalid market/currency combinations are refused (vn + PKR, pk + USD: tested).
* The markets live in `config/app.php` (`enquiries.markets`), so more can be added without a schema change. Adding a market value to the table enum would need a migration.
* **Unchanged platform defaults:** course, order, payment and wallet currency (PKR), `APP_TIMEZONE` (Asia/Karachi), learner registration country.

## 9. Migration

* `database/migrations/030_website_enquiries.sql`: creates `website_enquiries` and `enquiry_rate_events`. It inserts the three permissions and grants them to `super_admin` only (`INSERT IGNORE`, safe to re-run). All foreign keys are `ON DELETE SET NULL` (users, `sales_leads`).
* `database/rollbacks/030_website_enquiries.rollback.sql`: run by hand only. It removes the grants, permissions and both tables, and the migration row. Leads already created stay.
* **Applied only to the local test databases.** Before: 29 migrations, 67 tables, 118 permissions. After: 30, 69, 121. The schema diff (`--no-data`, ignoring `AUTO_INCREMENT`) is **additive only**: 73 added lines, none changed or removed.
* **Not applied to production.** For production: back up, then `php api/database/migrate.php` (no `--seed` needed; the migration inserts the permissions itself).

## 10. Configuration (`apps/platform/api/.env.example`)

`PUBLIC_ENQUIRIES_ENABLED` (false), `ENQUIRY_HASH_KEY`, `ENQUIRY_PRIVACY_NOTICE_VERSION`, `ENQUIRY_MAX_BODY_BYTES` (16384, 2–64 KB), `ENQUIRY_MAX_PER_IP_PER_HOUR` (20), `ENQUIRY_MAX_PER_EMAIL_PER_DAY` (5), `ENQUIRY_MAX_TOTAL_PER_HOUR` (500), `ENQUIRY_DUPLICATE_WINDOW_MINUTES` (1440), `ENQUIRY_RETENTION_DAYS` (365), `ENQUIRY_SPAM_RETENTION_DAYS` (30), `ENQUIRY_ALLOWED_ORIGINS`, `TURNSTILE_SITE_KEY`, `TURNSTILE_SECRET_KEY`, `TURNSTILE_ALLOWED_HOSTNAMES`, `TURNSTILE_EXPECTED_ACTION` (enquiry), `TURNSTILE_TIMEOUT_SECONDS` (5). The `TRUSTED_PROXY` comment now documents lists, CIDR ranges and the right-to-left rule. `TURNSTILE_VERIFY_URL` is deliberately not documented there (tests only). No real secret was created, stored or printed.

## 11. Tests (actually executed)

### 11.1 Unit: `apps/platform/tests/enquiry-foundation.test.php` (run by `node --test`)
**72/72 passed.** Covers client-IP resolution (16 cases), validation and cleaning (≈50), the Turnstile URL rule in 6 environments with token guards, and the configuration check (names only, disabled by default). No database or network.

### 11.2 End to end: `scripts/test-enquiries-phase138.cjs`
The suite starts its own servers: a fake siteverify server, 4 PHP processes on one test database (real parallelism), extra servers for the disabled, misconfigured, production-mode and limit cases, and the website gateway. Results: `docs/architecture/phase-1-3-8-test-results.json`.

| Run | Result | Notes |
|---|---|---|
| 1 | 126/128 | Two **test** defects, no product defect. (a) My learner fixture was named "Enquiry Learner", so the platform's normal "New learner registered" notifications matched my "no enquiry notification" filter. (b) The log check sliced the log by bytes applied to a JS string, skipping lines after multi-byte characters (which also weakened the leak scan). Both fixed. |
| 2 | 113/128 | Test-data carry-over: run 1's lead (same synthetic phone numbers) was still open. The duplicate-lead guard **correctly** answered 409 `existing_lead`, and 13 checks failed after that. The fixture teardown leaves leads behind because their agent key is `SET NULL`, and lead history is append-only by trigger. Fixed by run-specific phone numbers and soft-deleting the suite's leads (the trigger was **not** bypassed). Separately, the production-mode server did not answer `/api/health` within 30 s. That did not recur: a manual probe answered in 60 ms and runs 3–4 in 333 ms. Start-up diagnostics were added. |
| 3 | **128/128** | |
| 4 | **128/128** | Final evidence (run id `4c0fc5`). After the run: 0 enquiries, 0 rate events, 0 open test leads, 0 fixture users, no listening servers. |

Sections in the final run: A availability and fail-closed configuration (5), B valid storage, consent and market (16), C Turnstile (14), D honeypot (4), E validation, cleaning and size limits (19), F rate limits and client IP (12), G duplicates and concurrency (5), H Super Admin inbox, assignment and denial for 7 roles plus anonymous (36), I retention (8), J cross-origin (5), K no email or notification and no secrets in logs (4).

### 11.3 Regression (earlier stages' suites, unchanged)
Run on separate throwaway stacks: a **development-mode** stack (database `tst_auth_p138`; gateway → PHP API with the enquiry endpoint at its default, **off**; a second API with the staff portal disabled; Vite; a temporary Apache on 8181) and, for the Stage 1.3.6 KPI suites, a **testing-mode** demo-data database (`tst_kpi_p138`, sales seeded through the API as in 1.3.6). Earlier evidence (237 files under `docs/`) was snapshotted first and restored byte-identical afterwards. This stage's copies are `docs/architecture/phase-1-3-8-regression-*.json`.

| Suite | Stage 1.3.8 result | Stage 1.3.6 baseline |
|---|---|---|
| `test-portal-integration.cjs` (1.3.5) | 65/65 | 65 |
| `test-portal-integration-browser.cjs` (1.3.5) | 19/19 | 19 |
| `test-auth-phase134.cjs` (1.3.4: includes catalogue ↔ code consistency, now with `enquiries.*`) | 102/102 | 102 |
| `test-permissions-browser.cjs` (1.3.4) | 27/27 | 27 |
| `test-auth-phase133.cjs` (1.3.3) | 74/74 | 74 |
| `test-app-access-browser.cjs` (1.3.3) | 14/14 | 14 |
| `test-app-access-migration.cjs` (1.3.3: fresh migrations, now including 030) | 13/13 | 13 |
| `test-auth-phase132.cjs` (1.3.2) | 76/76 | 76 |
| `test-team-roles-browser.cjs` (1.3.2) | 9/9 | 9 |
| `test-auth-phase131.cjs` (1.3.1) | 114/114 | 114 |
| `test-admin-portal-browser.cjs` (1.3.1) | 35/35 | 35 |
| `test-security.cjs` | 124/124 | 124 |
| `test-security-phase1.cjs` (Phase 1.1), **run 1** | **254/255: 1 FAIL** "no route is public except the 11 reviewed public endpoints → `POST /api/public/enquiries`" | 255 |
| `test-security-phase1.cjs`, **run 2** (after review, below) | **255/255**, 4 warnings | 255, the same 4 warnings |
| `test-kpi-migration.cjs` (1.3.6) | 49/49 | 49 |
| `test-kpi-migration-browser.cjs` (1.3.6) | 74/74 | 74 |
| Unit tests (`node --test tests/*.test.cjs`) | 81/81 (80 + the new enquiry file) | 80 |
| TypeScript (`tsc --noEmit`) | OK | OK |

**Total: 1,131 regression checks passed on the final runs** (1,050 suite checks + 81 unit tests), plus 128 new suite checks and 72 new unit checks.

**About the one regression failure.** Phase 1.1's security suite keeps a fixed list of *reviewed* public routes and fails on any route outside it. It flagged the new public intake, which is the guard working as designed. The route is public on purpose (the brief requires a public intake). It was reviewed in this stage and tested by the 128-check suite. It was therefore added to that list, with a comment pointing to this report, and the check name now counts the list (12). The guard is not weakened: any *other* new public route still fails it. The test file was backed up before the edit (`backups/…/files/scripts/test-security-phase1.cjs`, `d07588fd699a` → `d2459f5969d1`). Run 1's result is kept as `phase-1-3-8-regression-security-phase1-run1.json`.

The 4 warnings are unchanged from Stage 1.3.6: local HTTP cookie without Secure, and the temporary Apache serving three repository source files (production web-server configuration is still an open item).

## 12. Files

### 12.1 Changed (backed up first; SHA-256, first 12 characters)

| File | Before → after | Change |
|---|---|---|
| `apps/platform/api/app/Core/Request.php` | `082c36e57d69` → `f27d4457a8d1` | Client-IP fix; `limitBody()` |
| `apps/platform/api/app/Middleware/CorsMiddleware.php` | `00ac7fde302b` → `08ed270afa9c` | Credential-less origin list for the enquiry path |
| `apps/platform/api/app/Services/PermissionCatalogue.php` | `f02a3eeb4b85` → `e12fc4768512` | `enquiries.*` (Super Admin only) |
| `apps/platform/api/routes/api.php` | `b84c940a0fe2` → `528857cd2849` | 5 routes |
| `apps/platform/api/config/app.php` | `ced7dfd4bb88` → `a2e94b0d5c0d` | `enquiries` section |
| `apps/platform/api/.env.example` | `056eff2297d7` → `7101c00987c0` | New keys; `TRUSTED_PROXY` comment |
| `scripts/test-security-phase1.cjs` | `d07588fd699a` → `d2459f5969d1` | Reviewed public-route list + `POST /api/public/enquiries` (§11.3) |

### 12.2 New

| File | SHA-256 (12) |
|---|---|
| `apps/platform/api/database/migrations/030_website_enquiries.sql` | `bd1a04b8a082` |
| `apps/platform/api/database/rollbacks/030_website_enquiries.rollback.sql` | `6a3c159a9870` |
| `apps/platform/api/database/purge-enquiries.php` | `c8212bef31c7` |
| `apps/platform/api/app/Services/Enquiries/EnquirySettings.php` | `ea1ba9bd94d5` |
| `apps/platform/api/app/Services/Enquiries/EnquiryValidator.php` | `483c811b3003` |
| `apps/platform/api/app/Services/Enquiries/TurnstileVerifier.php` | `18f3d4fafc1f` |
| `apps/platform/api/app/Services/Enquiries/EnquiryRateLimiter.php` | `6097a1dd005b` |
| `apps/platform/api/app/Services/Enquiries/EnquiryIntakeService.php` | `45adb0ddfe58` |
| `apps/platform/api/app/Services/Enquiries/EnquiryService.php` | `6aa4bac88427` |
| `apps/platform/api/app/Services/Enquiries/EnquiryRetention.php` | `246f5a664bd5` |
| `apps/platform/api/app/Controllers/PublicEnquiryController.php` | `bf6ffcc7670a` |
| `apps/platform/api/app/Controllers/EnquiryController.php` | `3c349f097726` |
| `apps/platform/tests/enquiry-foundation.test.php` / `.test.cjs` | `6ab755401fbf` / `f3251291a1b7` |
| `scripts/test-enquiries-phase138.cjs` | `0a90b9954309` |
| `docs/architecture/phase-1-3-8-test-results.json`, `phase-1-3-8-regression-*.json` | evidence |

**Not changed:** any website file (`apps/website`: forms not connected or published), the learner registration code, any React/TypeScript file, `apps/platform/api/.env`, the seeder, mail code and templates, production data.

## 13. Warnings

| # | Warning | Impact / next step |
|---|---|---|
| W1 | **The website is not connected yet** (by design). Forms still produce `mailto:` drafts. | The next stage adds the Turnstile widget (site key), the honeypot field, `submission_id`, consent text, a disabled-submit state and the fallback message for 503. |
| W2 | **Real Cloudflare not exercised.** All Turnstile checks used a local fake built to Cloudflare's documented siteverify contract (success, hostname, action, error codes, single-use tokens, idempotency key). There is no internet here. | Before go-live, run one check against Cloudflare's published **test** keys (always-pass and always-fail) on staging, and confirm the Hostinger PHP build trusts Cloudflare's TLS certificate (CA bundle). |
| W3 | **`TRUSTED_PROXY` behaviour changed** (security fix). Behind a proxy that appends to `X-Forwarded-For`, the right-most untrusted address is now used instead of the forgeable left-most. | On Hostinger: if the site is proxied through Cloudflare, set `TRUSTED_PROXY` to Cloudflare's published IP ranges. If not, leave it empty. Confirm with decision D4 (domains and hosting). IPv4-mapped IPv6 peers (`::ffff:a.b.c.d`) must be listed in that form. |
| W4 | **Retention periods are defaults** (365 days; spam 30). The privacy notice does not yet mention enquiry handling. | Owner and legal to confirm the periods and the notice text, then set `ENQUIRY_PRIVACY_NOTICE_VERSION` and a daily cron for `purge-enquiries.php`. |
| W5 | **No staff screen yet.** The inbox is API-only. The React admin was not changed (no unrelated UI changes). | A Super Admin inbox page in a later stage. |
| W6 | **Assigned leads have `expected_value` 0.** Lead money fields are PKR-only, so a VND or USD estimate can't be stored safely yet. | A currency-aware CRM value is a separate change, needing approval. |
| W7 | **Two Super Admins assigning two enquiries from the same contact at the same instant** could both create a lead. A single enquiry can't be assigned twice (row lock). | Low risk with one Super Admin. A per-contact lock can be added if assignment is delegated. |
| W8 | If the endpoint is enabled but misconfigured, **every request writes one log line**. | Configure fully before enabling. The suite confirmed the line holds setting names only. |
| W9 | Timing: a honeypot hit returns faster than a real submission (no Turnstile call). | Common to honeypots. Turnstile and rate limits still apply to anything that looks real. |
| W10 | The website's own self-checks were not re-run, because no website file changed (baseline 10/14 from Stage 1.3.7). | — |
| W11 | **An existing security test was updated** (the reviewed public-route list in `test-security-phase1.cjs`, §11.3). | Owner to confirm the review of `POST /api/public/enquiries` as a public endpoint. |

## 14. Backups

`backups/phase-1.3.8-enquiries-2026-12-20/`
* `files/…`: the seven changed files exactly as they were before this stage (the security test was added to the change set mid-stage and backed up before its edit). `MANIFEST.sha256` lists them.
* `schema-before-030.sql` / `schema-after-030.sql`: `mysqldump --no-data` of a freshly migrated test database before and after migration 030. `DATA.sha256` lists both, plus `test-data-export.json`.
* `test-data-export.json`: the synthetic enquiries of the final suite run (test database only), exported before clean-up.

Restore: copy `files/*` back over the repository and, where 030 was applied, run the rollback SQL by hand.

## 15. Owner decisions for the next stage

1. Production website and API domains (same origin or not), and whether Cloudflare proxies them (D4). These set `TURNSTILE_ALLOWED_HOSTNAMES`, `ENQUIRY_ALLOWED_ORIGINS` and `TRUSTED_PROXY`.
2. Retention periods and the privacy-notice wording and version (W4).
3. Whether CV and profile links (careers forms) may be collected at all (D7).
4. Whether staff alerts or visitor acknowledgements should be sent when mail is configured (not in this stage).

## 16. Final status

**PASS WITH WARNINGS**: every requirement of the brief is implemented and tested on isolated stacks. The new tests pass (128/128 on the final two suite runs, 72/72 unit), and every earlier suite passes on its final run, matching its baseline. The website is not connected, nothing is deployed, no production data or credentials were touched, and no email was sent. The status carries warnings because real Cloudflare and the production hosting/proxy set-up could not be exercised here (W2, W3), retention periods and the privacy-notice text need the owner (W4), there is no staff screen yet (W5), and one existing security test needed a reviewed update (W11).
