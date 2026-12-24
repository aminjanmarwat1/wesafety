# Stage 1.3.13 — Learner Registration Alignment: Implementation Report

**Date:** 22 December 2026
**Scope:** align website course registrations with the existing `tst.edu.vn` learner system, with the TST Platform as the CRM.
**Final status:** BLOCKED (§14). The audit (Phase 1) is complete. The integration (Phases 2 and 3) was not built, because no API access to the `tst.edu.vn` learner system exists.

## 1. Summary

- **The `tst.edu.vn` learner system is a Moodle site.** On it, learners sign in with a username and password or with Google; they can create their own accounts; and guest access is offered (§3.1).
- **Moodle can support a secure server-to-server integration** through its REST web services. However, this instance has none of the following:
  - a confirmed web-service set-up;
  - a token;
  - a version;
  - a function list;
  - course IDs;
  - a student role ID;
  - a test instance.

  Nothing in the workspace, the server environment or the databases provides them (§4). Under the brief's rule ("If API credentials or integration access are unavailable, complete the audit and report BLOCKED rather than inventing an integration"), I built no integration.
- **The TST Platform already has a tested LMS bridge** (`LmsIntegrationService`, since migration 016). It covers about 90 % of Phase 2 and Phase 3:
  - an encrypted API key, never sent to the browser;
  - linking an existing account by email, and creating an account only when none exists;
  - one LMS link per learner, in both directions;
  - idempotent enrolment with an atomic claim;
  - a lookup before resending;
  - an "unknown" state that only a staff-confirmed retry can resend;
  - safe errors and a sync log;
  - an Admin → LMS page with Retry.

  What it lacks is an **adapter** for TST's LMS. The code says so explicitly: the provider "has no adapter until the LMS's API documentation is available — nothing is guessed". The 30 existing tests of the bridge pass (§10).
- **Duplicate-account risks exist today, outside any integration** (§6.3). The most important are:
  - the TST Platform's own public learner sign-up is **open by default** (`LEARNER_REGISTRATION_OPEN` defaults to true);
  - every platform student also gets a platform sign-in account.

  These need owner decisions before learner alignment can work.
- **The platform's orders and payments are PKR-only** (hard-coded). Vietnam registrations in VND or USD therefore can't become paid enrolments, and a paid or activated enrolment is the trigger for the LMS hand-off (§3.4, B5).
- **One pre-existing security finding** (§7.3, S1). Once the integration is switched on, Sales Agents could list every learner's LMS hand-off status and sync log, not only their own customers'. Today the tables are empty.
- **Nothing was changed.** No code, database, configuration, learner record, login or registration was touched. Public intake stays off; no email was sent; nothing was deployed.

## 2. Preflight

| Check | Result |
|---|---|
| Version control | There is no Git repository in the workspace. |
| Changes since Stage 1.3.12 began (21 Dec 12:00 UTC), by modification-time scan of every file outside dependency folders | Only my own 1.3.12 files, its evidence and backups, the website `dist/` rebuild, and the API error log written by the test runs. `dist/` matches my post-rebuild checksums exactly (1,439 files). Since my last test run (22 Dec 15:47 UTC), only my 1.3.12 report changed. |
| Protected outside files (migrations 029 and 031, `tst-kpi-module.js`, `wesafety-platform-integrated.js`) | Hashes unchanged since the 1.3.12 preflight (`a96615898f58`, `cfb8443ae6fe`, `b3ffa23c41f7`, `4aacd723f761`). Not modified. |
| Migration integrity | Unchanged since 1.3.12 established it; no new migration since 032. **Not blocked on database safety.** |
| Outstanding from earlier stages | 1.3.12 W1: the outside changes of 21 December still need the owner's decision. |

## 3. Existing learner system architecture

### 3.1 `tst.edu.vn` — the authoritative learner system (Moodle)

Evidence:

- **Website notes:** `apps/website/PLATFORM_INTEGRATION.md` says the Learning Portal is Moodle: "Public catalogue → authenticated server API → Moodle REST API".
- **Certificate link:** the website links to `https://tst.edu.vn/mod/customcert/verify_certificate.php`, the Moodle Custom Certificate plugin.
- **Public login page**, read on 22 December with a single GET (title "Log in to the site | tst-education"):
  - username and password sign-in;
  - a **Google** button (`/auth/oauth2/login.php`);
  - **"Create new account"** (`/login/signup.php`), so Moodle self-registration is switched on;
  - "Lost password?";
  - "Access as a guest";
  - a "Cookies notice" link with no target (`#`), and no privacy-policy link.
- **Not readable:** the home page and `https://tst.edu.vn/courseregistration.php` went into a redirect loop through the fetch tool, so their content is unverified. I didn't retry, and requested no other URLs.

What this means for the integration:

| Item | Status |
|---|---|
| Database | Moodle's own database. It is not reachable from the platform and must never be accessed directly; only Moodle's web services are an acceptable interface. |
| Learner identifiers | Moodle user `id`, `username`, `email`, optional `idnumber`. Moodle may allow several accounts with one email, depending on a site setting that isn't known. |
| Login | Moodle sessions: manual accounts, Google OAuth2, guest. Not to be changed (brief). |
| Course enrolment | Standard Moodle enrolment. Manual enrolment by API needs the `enrol_manual` plugin active in each course, plus the student role ID. |
| NEBOSH registration | A separate custom page, `courseregistration.php`. The website's NEBOSH preview (`/nebosh-registration/`) hands off to it without sending any data. No API is known for it. |

### 3.2 TST Platform learner records (the CRM side)

- **Students and sign-in accounts:** a platform student (`students` row) always comes with a sign-in account (`users`, role `student`). Students are created in four ways:
  - **Public sign-up:** `POST /api/auth/register`, gated by `LEARNER_REGISTRATION_OPEN`, which **defaults to true** (`config/app.php:125`). The local `.env` doesn't set it.
  - **Lead conversion by a Sales Agent** (`SalesLeadService::convert`): matches an existing student by email, then by phone. It refuses when a phone matches more than one student; otherwise it creates a student with an unusable random password that must be changed.
  - **Staff creation or import** (`students.create` / `students.import`).
  - **Walk-in customers** (lead created and converted at once).
- **Learner portal:** platform learners have their own portal (`/student/*`: courses, enrolments, certificates). Its "Start course" button opens the LMS only after the LMS confirms the enrolment (`LmsIntegrationService::learnerAccess`).
- **Today's LMS exchange is manual:** the WeSafety learner app imports e-learning completion reports "from LMS (Excel)" as files. There is no API.

### 3.3 How website registration enquiries reach the TST Platform (Stages 1.3.8–1.3.12)

1. **Website form** → `POST /api/public/enquiries` (off) → `website_enquiries`.
   - The row carries: market `vn`/`pk`; currency VND/USD/PKR; website course reference; request type `registration` / `quotation` / `interest`; consent time and privacy-notice version.
2. **Super Admin assigns** the enquiry to a Sales Agent → one `sales_leads` row, linked by `website_enquiries.lead_id`. The lead gets the platform course only if that course is mapped and active.
3. **The Sales Agent converts the lead** → a platform student, matched or created (§3.2) → order → payment verified by Finance → active enrolment.
4. **Active enrolment** → LMS hand-off by `LmsIntegrationService`. This is **only if the integration is switched on, which is impossible today** (§3.5).

The NEBOSH registration preview and `courseregistration.php` don't reach the platform at all.

### 3.4 Currency in the enrolment path

`OrderService` writes `'PKR'` into every order, and `payments` default to PKR. So:

- Market and currency survive on the enquiry, and in the lead notes since 1.3.12.
- But a Vietnam registration can't be recorded as a paid VND or USD order. The website's payment policy (VND → OnePAY, USD → PayPal) is not integrated.

As a result, Vietnam learners could reach the LMS hand-off only through manual staff activation.

### 3.5 The existing LMS bridge (migrations 016 and 022, `LmsIntegrationService`)

- **Tables:**
  - `lms_settings`: provider, base URL, API key encrypted with AES-256-GCM using `LMS_ENCRYPTION_KEY`, last 4 characters shown, enabled flag.
  - `lms_course_map`, `lms_user_map`, `lms_enrollments` (statuses: pending, processing, enrolled, unenrolled, failed, not_mapped, unknown).
  - `lms_sync_log`.
- **Trigger:** enrolment activity (created, activated, status changed, suspended, cancelled, completed). The service runs **after** the transaction commits, so an LMS failure never changes a payment or an enrolment.
- **Retry:**
  - The hourly `database/lms-sync.php` retries pending and failed hand-offs.
  - Staff use Retry (`POST /api/lms/enrollments/{id}/retry`, `enrollments.edit`).
  - An `unknown` hand-off is resent only after staff confirm the learner is not enrolled in the LMS.
- **"Enrolled" only when the LMS confirms it** (`active` / `enrolled`). This already satisfies "do not mark as enrolled until the learner system confirms".
- **Providers:**
  - `custom`, the TST LMS: credentials can be stored, but there is no adapter, so it can't be switched on.
  - `mock`: automated tests and local development only, refused in staging and production.
- **Live and local state:** no LMS settings exist in either local database (read-only check: `lms_settings` has 0 rows; maps and hand-offs have 0 rows). `LMS_ENCRYPTION_KEY` is absent from the server environment. The deploy guide says: "External LMS: Super Admin → LMS, only once the real LMS adapter exists."

## 4. Integration method

### 4.1 Is secure API integration supported?

| Requirement | Status |
|---|---|
| Moodle offers REST web services (token-based, HTTPS) | Yes, as a product feature. |
| Web services enabled on `tst.edu.vn`, REST protocol on, an external service with the needed functions | **Unknown.** No access, and I didn't probe production endpoints. |
| A dedicated web-service account and token, restricted to the platform server's IP | **Not provided.** |
| Moodle version, function availability, course IDs, student role ID, manual enrolment enabled in each course | **Not provided.** |
| A non-production Moodle for testing | **Not available.** Testing against production would touch real learners. |
| Owner rules for creating accounts in Moodle (who may, username policy, sign-in method, welcome email) | **Not decided.** |

Result: **integration access is unavailable → BLOCKED.**

### 4.2 Proposed method, for when access exists (not implemented)

- **Adapter:** a `MoodleLmsProvider` implementing the existing `LmsProvider` interface, registered as the `custom` provider. No other part of the bridge needs to change.
- **Transport:** server-to-server HTTPS POST to `<base>/webservice/rest/server.php` with `moodlewsrestformat=json`.
  - The token is stored encrypted, using the existing mechanism, and is sent only in the request body, never in a URL or a log.
  - `LmsHttp` currently sends JSON bodies. Moodle's REST server expects form-encoded parameters, so `LmsHttp` needs a form-encoded mode.
- **Functions**, matching the prepared website client `apps/website/server/moodle-client.mjs`, to be confirmed on the instance:

| Operation | Moodle function |
|---|---|
| Connection test / course lookup | `core_course_get_courses_by_field` |
| Find learner | `core_user_get_users_by_field` (field `email`) |
| Create learner (only if the owner approves platform-created accounts) | `core_user_create_users` |
| Enrol | `enrol_manual_enrol_users` (student role ID) |
| Reliable lookup, which makes retries safe | `core_enrol_get_users_courses` or `core_enrol_get_enrolled_users` |
| Unenrol (optional) | `enrol_manual_unenrol_users` |
| Completion (later) | `core_completion_get_course_completion_status` |

- **Moodle account:** a dedicated web-service user holding only the capabilities those functions need, with an IP restriction to the platform server.

## 5. Data mapping (proposed; to confirm with the Moodle administrator)

| TST Platform | `tst.edu.vn` (Moodle) | Rule |
|---|---|---|
| `students.email`, lower-cased | `user.email` | Match key. Exactly one Moodle account must match; several matches stop the hand-off for staff to resolve. |
| `students.first_name` / `last_name` | `firstname` / `lastname` | Sent only when an account is created. |
| Student ID | `user.idnumber` = `tst-student-{id}` | Proposal; confirm that `idnumber` is free for TST's use. |
| — | `username` | Owner policy needed, e.g. the lower-cased email. |
| — | `auth` | Owner decision: Google OAuth2, or manual. With manual accounts, Moodle's "create password" sends an email; that is live email and must not be used in tests. |
| `lms_user_map.lms_user_id` | `user.id` | Pinned after the first verified match. |
| `lms_course_map.lms_course_id` | `course.id` | Each mapping is verified through the API; manual enrolment must be enabled in the course. |
| Active enrolment (`enrollments`) | Manual enrolment, student role | Only after payment confirmation or staff activation (existing rule). |
| `lms_enrollments.external_ref` = `tst-enrollment-{id}` | (no field in Moodle) | Idempotency comes from the lookup before enrolling, plus the existing one-row-per-enrolment claim. |
| Website enquiry number, `website_course_ref`, `course_request`, market, currency | **Not sent** | They stay in TST: enquiry → lead (`lead_id`) → student → enrolment. Traceable in the CRM; Moodle needs none of them. |
| Phone, message, consent records, notes | **Not sent** | Data minimisation. |
| Moodle completion | (later) back to TST | Out of scope. |

## 6. Duplicate prevention strategy

### 6.1 Already in place (code reviewed; LMS parts covered by tests, §10)

| Layer | Rule |
|---|---|
| Enquiry | A fingerprint check merges resubmissions (1.3.8). A changed course reference alone doesn't create a second enquiry (1.3.12). |
| Lead | One open lead per contact; a second is refused with 409 `existing_lead` (1.3.9). |
| Platform student | Conversion matches by email, then phone; an ambiguous phone is refused. Account emails are unique (`User::emailOwner`). |
| LMS account | Unique link both ways (`lms_user_map`: student ↔ LMS user). Find by email before create. An LMS account already linked to another learner causes an explicit failure; the system never enrols under someone else's account and never creates a second link. |
| LMS enrolment | One `lms_enrollments` row per enrolment (unique `enrollment_id` and `external_ref`). The claim is atomic, so a second sender is blocked while a request is in flight. Lookup comes before enrol. An `unknown` outcome is never resent automatically, only after staff confirmation. Repeated events and bulk sync never resend. |

### 6.2 Needed in the adapter stage

1. **Refuse to link when an email matches more than one Moodle account.** Staff resolve it in Moodle, then retry.
2. **Verified match before reuse.**
   - Platform emails are typed by agents or learners and are not verified. A typo could link a stranger's Moodle account.
   - Recommendation: on the first link, staff confirm the match (name and email shown side by side), or the learner proves ownership by signing in to `tst.edu.vn`.
   - This needs an owner decision.
3. **Account creation follows owner policy.**
   - If learners must self-register on `tst.edu.vn`, the adapter doesn't offer `createUser`.
   - The bridge already handles that case with the message "No LMS account uses …, create it in the LMS, then retry".
4. **Never match by phone or name** in Moodle; only by email plus confirmation.

### 6.3 Duplicate-account risks found (no integration needed for these)

| # | Risk | Recommendation (owner decision; no change made) |
|---|---|---|
| D1 | Platform public learner sign-up is **open by default**. A person can hold a platform learner account and a separate `tst.edu.vn` account. | Set `LEARNER_REGISTRATION_OPEN=false` in production until alignment is decided. This is a configuration change, not code. |
| D2 | Every platform student also gets a platform sign-in account, including students created by lead conversion. That is a second learner login beside Moodle, even if unused. | Decide whether platform learner sign-in stays. If `tst.edu.vn` is the only learner login, platform students should be CRM records only, and the learner portal should be reviewed separately. |
| D3 | The website's only "Login" link goes to the TST Platform's `/login`, not to `tst.edu.vn`. | Decide the learner entry point before the website goes live (also linked to the open D4 production-domains decision). |
| D4 | Moodle self-registration and Google sign-in both create Moodle accounts, and Moodle may allow several accounts with one email. | Confirm the Moodle setting. The adapter refuses ambiguous matches (§6.2). |
| D5 | Email changes in either system after linking. | The link is pinned in `lms_user_map`, and conflicts are detected and reported (existing). |
| D6 | NEBOSH registrations go to `courseregistration.php` outside the platform, so the CRM can't see them. | Decide whether NEBOSH registrations should also arrive as platform enquiries. |

## 7. Security controls

### 7.1 Existing (verified in code)

- **API key:**
  - Stored encrypted with AES-256-GCM, using `LMS_ENCRYPTION_KEY` from the server environment.
  - Only the last 4 characters are shown.
  - Never returned, logged or included in an error; a test checks that the key never appears in errors.
  - Only the Super Admin can read or change the settings and run the connection test, and writes need CSRF.
- **Transport (`LmsHttp`):**
  - HTTPS required in production; certificates verified (`VERIFYPEER`, `VERIFYHOST=2`).
  - Redirects not followed; connect timeout ≤ 5 s, total 10 s.
  - Ambiguous and definite failures are classified separately.
- **Learner data never leaves to the browser.** No Moodle token, learner password or session is involved in the browser.
- **Replay and duplicate protection:** atomic claim, unique keys, lookup before enrol, staff-confirmed resend (§6.1).
- **Audit:**
  - `lms_sync_log` records every operation, with messages that carry no credentials.
  - The activity log records staff actions such as `lms.enrollment_retried`, including whether staff confirmed.
- **The test adapter is refused** in staging and production.

### 7.2 Required before the integration is switched on

- A dedicated Moodle web-service user with minimal capabilities and an IP restriction, and a token entered only on the Super Admin LMS page (never in chat or files).
- `LMS_ENCRYPTION_KEY` generated for production and kept in the password manager (deploy guide §1).
- Outgoing data limited to §5. All Moodle responses validated: IDs within a length limit; an ambiguous answer becomes `unknown`.
- The privacy and consent basis (§8) approved before any learner data goes to Moodle.

### 7.3 Security finding (pre-existing, not changed)

**S1. Sales Agents could see every learner's LMS hand-off records once the integration is on.**

- `GET /api/lms/enrollments` and `GET /api/lms/log` are guarded only by `can:enrollments.view`, which Sales Agents hold by default (`PermissionCatalogue`).
- The `can:` check doesn't consider the portal, and the queries aren't scoped to the agent's customers.
- They return all learners' names, student codes, courses, hand-off errors and the whole sync log.
- **Impact today: none.** The LMS tables are empty while the integration is off.
- Found by code reading; not exercised.
- **Recommendation:** in the stage that switches the integration on, restrict these routes to staff with `enrollments.edit`, or scope them to the agent's own customers. That changes Sales Agent access, so it needs approval; the brief asks to preserve Sales Agent permissions, so I didn't change them.

## 8. Authentication, privacy and data-sharing requirements

- **Authentication:**
  - Learners keep signing in to `tst.edu.vn` exactly as today (username/password, Google, guest); nothing changes.
  - The platform never handles Moodle passwords.
  - Single sign-on between the platform and Moodle is **not** provided by a REST token and would need its own approved configuration (website notes).
- **Lawful basis and consent:**
  - The website enquiry consent (`consent_at`, `consent_version`) covers handling the enquiry. It doesn't cover creating a learner account or enrolling the person on `tst.edu.vn`.
  - The registration terms and privacy notice must say that TST shares name and email with its learning system to set up access, and the version accepted must be recorded.
  - The privacy notice is still an open owner decision (1.3.8).
- **Data sharing:** name and email only (§5); no phone, message or payment data. Moodle is TST's own system, so this is a transfer within TST. Retention in Moodle follows Moodle's own policy, which should be documented.
- **Legal review:** Vietnam's personal-data rules and Pakistan's current requirements should be confirmed by TST's legal adviser before switch-on. This report doesn't give legal advice.
- **Moodle site notice:** the public login page's "Cookies notice" link has no target, and no privacy-policy link was visible. This is for the Moodle administrator to review.

## 9. Files and database changes

| Change | Detail |
|---|---|
| Code, configuration, migrations, database structures, data | **None.** |
| New files | This report. `backups/phase-1.3.13-learner-registration-2026-12-22/` (README and audited-file checksums). |
| Scratchpad only (not in the project) | Modification-time scan script and its output; unit test output. |

## 10. Test results (actual runs, 22 December 2026)

| Test | What it covers | Result |
|---|---|---|
| `apps/platform/tests/lms-reconcile.test.php` (real `LmsIntegrationService` code; fake LMS; no network) | **Existing learner matching:** linked by email, not duplicated. **New learner hand-off:** created once and linked. **Duplicate prevention:** an account linked to another learner is refused with no second link; an in-flight claim blocks a second sender; repeated events never enrol twice. **Retry:** a definite failure is retryable; a lookup finds an existing enrolment; an `unknown` outcome is resent only after staff confirmation; a stale claim is handled. **Failed requests:** safe error text; an unconfirmed reply is not counted as enrolled. **Course references:** an unmapped course becomes `not_mapped` with no call. Unpaid enrolments never reach the LMS. Sync-log messages carry no credentials. Learner access states. | **18 / 18 scenarios** |
| `apps/platform/tests/lms-http.test.cjs` | Ambiguous versus definite failures (timeouts, 5xx, 4xx, refused connection, non-JSON); the API key never appears in an error | **6 / 6** |
| `apps/platform/tests/lms-provider-environment.test.php` | The test adapter is available only in testing and local, never in staging or production | **6 / 6 checks** |
| Platform unit suite (`node --test tests/*.test.cjs`) | All unit tests, including the three above | **85 / 85** |
| Market and currency handling, course references, enquiry duplicates, assignment, permissions, audit (platform side) | Covered by the 1.3.8, 1.3.9 and 1.3.12 suites, which ran today on identical code: enquiries 128 / 0; enquiry admin 105 / 0 and browser 62 / 0; course mapping 95 / 0 (1.3.12 report §7). No file has changed since (§2). | Passed (today's runs) |

**Not run, and why:**

- **Tests against `tst.edu.vn`:** no test instance and no credentials, and testing production would touch real learners. Only three public pages were read (§3.1).
- **`apps/platform/audit/suites/apilms.mjs` and `stlms-db.mjs`** (older database-backed and browser suites of the LMS bridge with a fake LMS):
  - They sign in with fixed demo accounts and passwords that the current seeder no longer creates (it now seeds only the Super Admin from `SEED_SUPER_ADMIN_*`).
  - They default to the shared `tst_partner_platform_test` database, which is not to be modified.
  - Recommendation: port them to the security-fixtures approach in the adapter stage.
- **The full security, API and browser regression:** this stage changed no code, configuration or database structure (verified by hash and modification-time scan). The same code passed the full regression earlier today (1.3.12 report §7.3).
- **No new tests were written.** Tests for a Moodle adapter written now would test assumptions, not the instance.

## 11. Remaining blockers

| # | Blocker | Needed from |
|---|---|---|
| B1 | Moodle API access: confirmation that web services and REST are enabled on `tst.edu.vn`; Moodle version; an external service with the §4.2 functions; a dedicated web-service user and token with an IP restriction | TST / Moodle administrator |
| B2 | A non-production Moodle (a staging copy with test learners) for integration testing | TST / Moodle administrator |
| B3 | Moodle course IDs for each platform course; manual enrolment enabled in those courses; the student role ID | Moodle administrator |
| B4 | Account rules: may the platform create Moodle accounts, or must learners self-register; username policy; sign-in method (Google or manual); whether Moodle may send its welcome or password email; how a match is verified (§6.2) | Owner |
| B5 | Multi-currency enrolments: orders and payments are PKR-only, so Vietnam (VND/USD) registrations can't become paid enrolments. Choose staff activation for Vietnam, or a later multi-currency order stage | Owner |
| B6 | Privacy notice and registration terms covering sharing with `tst.edu.vn`; retention | Owner / legal |
| B7 | Platform learner sign-up and sign-in (D1–D3): keep, restrict or close | Owner |
| B8 | NEBOSH registration (`courseregistration.php`): its process and whether it should feed the CRM | Owner |

**Once B1–B4 are resolved, the next stage can deliver:**

- the Moodle adapter and form-encoded transport;
- the first-link confirmation step;
- the ambiguous-email refusal;
- a read-only "registration hand-off" line in the enquiry and lead drawers (enquiry → lead → student → enrolment → LMS status), with the Super Admin's review and retry on the existing Admin → LMS page;
- the S1 scoping fix;
- tests against the staging Moodle.

## 12. Backup location

`backups/phase-1.3.13-learner-registration-2026-12-22/`:

- No project file or database structure was changed, so nothing needed restoring copies.
- `MANIFEST-audited-files.sha256` records the checksums of the 37 files this audit relied on, including the protected outside files. A later stage can check with `sha256sum -c` whether the audited code has changed.
- `README.md` explains the folder.

## 13. Restrictions

| Restriction | Status |
|---|---|
| Do not replace the existing learner system | Kept |
| Do not migrate learner accounts | Kept: none read or moved |
| Do not create a second learner database | Kept: no table or database added |
| Do not change existing learner passwords or login | Kept |
| Do not enable public intake | Kept: `PUBLIC_ENQUIRIES_ENABLED` not set, so it defaults to off |
| Do not send live emails | Kept: no email sent |
| Do not deploy | Kept |
| If credentials or access are unavailable, report BLOCKED rather than invent an integration | Followed: no adapter, endpoint or guessed API was added |
| Live system | Only three public `tst.edu.vn` pages read with GET; no form submitted; no API endpoint probed |

## 14. Final status

**BLOCKED**

- **Phase 1 (audit) is complete.**
- **Phases 2 and 3 can't proceed** without Moodle API access, a test instance and the owner's account rules (B1–B4).
- The platform's existing LMS bridge is ready for an adapter, and its tests pass. The remaining work is mainly:
  - the adapter;
  - the verified-match and ambiguous-email rules;
  - the CRM hand-off view;
  - the S1 scoping fix.
- Owner decisions on D1–D3 (platform learner sign-up and sign-in) and B5 (PKR-only orders) are needed for true learner alignment, regardless of the API.
