# TST Moodle endpoint — integration assessment for the TST Platform, WeSafety and KPI

**Date:** 23 December 2026 · **Readers:** platform owner and engineering lead (approvers); section 7 is also written to
be forwarded to the TST LMS administrator.
**Endpoint assessed:** `https://tst.edu.vn/local/customuserview/webhookgetresponse.php` — POST, parameters `token`,
`action=subscribe`, `contact_email`, `contact_name`, `country`, `phone` (as supplied by the TST administrator).
**Final status:** **BLOCKED** (see §9). No code, migration, configuration or database was changed.

Evidence labels used below: **VERIFIED** (observed or read in source/documentation, evidence named), **INFERRED**
(reasoned from evidence, not confirmed), **UNKNOWN** (needs the LMS administrator).

## 0. Summary

* The endpoint **exists and runs inside Moodle**, and the LMS appears to be **Moodle 5.0** (VERIFIED by read-only
  probes: no token, no parameters, no personal data, no POST).
* The script reads `token` with Moodle's standard `required_param()`. That function takes values from a form-encoded
  (or multipart) POST body **or from the URL query string**, never from a JSON body. So requests must be form-encoded,
  and the existing platform LMS client (JSON only) cannot call it as it is (VERIFIED from the probe and the Moodle 5.0
  source).
* What `subscribe` actually does is **unknown**. The file name and three of the parameter names (`action=subscribe`,
  `contact_email`, `contact_name`) match GetResponse's "Subscribe callback". GetResponse is an email-marketing
  service; its callback notifies another system that someone joined a mailing list (VERIFIED against GetResponse
  documentation). `token`, `country` and `phone` are additions that GetResponse does not send. This is a **custom
  TST plugin** (`local_customuserview`), so it could add the contact to a list, create or update a Moodle account,
  or both. It must not be called until the administrator says which.
* The success and error formats for authenticated calls are **unknown**. A missing token returns **HTTP 404 with a
  55 KB Moodle HTML error page**, not a machine-readable error.
* **The endpoint provides no read data.** It cannot supply learner totals, registrations, enrolments, activity,
  progress, completion or course performance for WeSafety or KPI. That needs Moodle's web-service API, which is
  switched on at the site (VERIFIED: it answers `invalidtoken`), with a dedicated read-only token. Better still is an
  aggregate-only function from the administrator (§7).
* The KPIs that exist today (Total / Active / New learners, enrolments, completion rate) come from the **TST Platform
  database**, not from Moodle. LMS figures must be shown as a separate, labelled source and never mixed in.
* Two risks sit on the LMS side:
  * The endpoint authenticates with a shared token that it also accepts in the URL.
  * Moodle 5.0's security support ended on 5 October 2026, so the version must be confirmed (§6).

## 1. Verified endpoint capabilities

| Question in the brief | Finding | Status |
|---|---|---|
| Does the endpoint exist? | Yes. A made-up file in the same folder returns a 16-byte web-server `File not found.`; the endpoint returns a full Moodle page (title `Error \| tst-education`, Moodle headers). The script is installed and bootstraps Moodle | VERIFIED |
| Supported HTTP method | Not settled. GET and OPTIONS reach the script's parameter check (they are not rejected by method first). Moodle's `required_param()` reads `$_POST` first, then `$_GET`, so a GET carrying the parameters would probably be processed too. Whether the script itself refuses non-POST requests after the parameter checks is UNKNOWN. The administrator documents POST | Partly verified |
| Expected content type | `application/x-www-form-urlencoded` (or `multipart/form-data`) for at least `token`. PHP fills `$_POST` only for those two types; a JSON body would fail with `missingparam`. Whether the other five parameters are read the same way is INFERRED (same plugin, same style), not proven | VERIFIED for `token` |
| Authentication | A request parameter named `token`; without it, Moodle `missingparam`. Whether it is a plugin-specific shared secret or a Moodle web-service token, how long it is and how it is checked: UNKNOWN. No signature, timestamp or replay protection is visible in the parameter list | Partly verified |
| Success response format | Not observed: there is no token and no approved test environment | UNKNOWN |
| Error response format | Missing token: **HTTP 404**, `text/html`, Moodle error page, message "A required parameter (token) was missing", error code `missingparam`. Wrong token and invalid fields: not observed | Partly verified |
| Contacts only, or Moodle learner records too? | Not determinable from outside. Name and parameters mirror GetResponse's subscribe callback (mailing-list event). The plugin lives inside Moodle under the name "customuserview" ("custom user view"). Both interpretations remain possible | UNKNOWN |
| Idempotency (same email twice) | Not observable | UNKNOWN |
| Field formats (`country` code or name; `phone` format; one name or first/last) | Not documented | UNKNOWN |
| LMS platform | Moodle; the error page's documentation link is `docs.moodle.org/500/…`, which Moodle builds from its major version → **5.0** | VERIFIED (version: strong indication) |
| Moodle REST web service | Enabled: `/webservice/rest/server.php` without a token answers `invalidtoken` (XML) | VERIFIED |

Nothing here is assumed beyond what is labelled. In particular, this assessment does **not** treat `subscribe` as an
enrolment, a registration or a replacement for the Moodle API.

## 2. Request and response examples

### 2.1 Observed (read-only probes, 23 Dec 2026)

```
HEAD|GET|OPTIONS /local/customuserview/webhookgetresponse.php      (no parameters, no token)
→ HTTP/1.1 404 Not Found
  Server: nginx/1.18.0 (Ubuntu)
  Content-Type: text/html; charset=utf-8
  body (GET/OPTIONS): 55,759-byte Moodle error page — "A required parameter (token) was missing"
                      link: http://docs.moodle.org/500/en/error/moodle/missingparam

GET /local/customuserview/no-such-file-assessment.php                (control)
→ HTTP/1.1 404 Not Found   Content-Type: text/html; charset=UTF-8   body: "File not found." (16 bytes)

GET /webservice/rest/server.php                                       (standard Moodle REST, no token)
→ HTTP/1.1 200 OK   Content-Type: application/xml; charset=utf-8
  <EXCEPTION class="core\exception\moodle_exception"><ERRORCODE>invalidtoken</ERRORCODE>
  <MESSAGE>Invalid token - token not found</MESSAGE></EXCEPTION>
```

Full sanitised evidence: `docs/architecture/lms-assessment-evidence/endpoint-probe-2026-12-23.txt`. Cookies, session
keys and page bodies are left out.

### 2.2 Request the platform would send (PROPOSED, NOT SENT)

```
POST /local/customuserview/webhookgetresponse.php HTTP/1.1
Host: tst.edu.vn
Content-Type: application/x-www-form-urlencoded; charset=UTF-8
Accept: application/json, text/plain;q=0.9, text/html;q=0.5

token=<TST_LMS_SUBSCRIBE_TOKEN>&action=subscribe&contact_email=<email>&contact_name=<name>&country=<country>&phone=<phone>
```

* The token goes **only in the POST body**, never in the URL: the endpoint would accept it from the query string,
  where web servers, proxies and analytics record it.
* Only for a staging test once approved: the values come from a dedicated test contact the LMS administrator agrees
  to (for example an address on a domain TST controls, marked as a test). No real learner data is sent.

### 2.3 Responses still needed from the LMS administrator

| Case | Needed |
|---|---|
| Success, new contact | status code, body (format and fields, e.g. a contact or user id), what was created |
| Success, contact already exists | same, and whether anything changed |
| Wrong or expired token | status code and body |
| Invalid field (bad email, unknown country) | status code, body, error codes |
| Rate limited / temporarily unavailable | status code, any `Retry-After` |

## 3. Integration architecture (proposed; implement only after §9 unblocks)

```
 Website enquiry with marketing consent ─┐        (or a Super Admin "send to LMS" action)
                                        ▼
  LmsSubscriptionService::queue()  — validates, checks consent, normalises, de-duplicates
                                        │  INSERT … ON DUPLICATE (one row per normalised email)
                                        ▼
  lms_contact_subscriptions (new table, migration 033 — design only, not created)
                                        │  picked up after the request has finished, never inside it
                                        ▼
  database/lms-subscribe.php (scheduled worker, like send-mail.php)
        └─ TstLmsSubscribeClient  → LmsHttp::postForm() (new form-encoded mode, TLS verified, short timeouts,
                                                         token redacted from every message)
                                        ▼
  tst.edu.vn/local/customuserview/webhookgetresponse.php
                                        │
  status, attempts, HTTP code and a safe message are written back; one line per attempt in lms_sync_log
  Admin → LMS page: Super-Admin-only "Contact subscriptions" panel (status, attempts, last error, retry)
```

| Concern | Design | Reuses |
|---|---|---|
| Where it fits | A separate small client beside the existing `LmsProvider` adapters. Subscribe is not one of the connector's operations (`findUser`, `createUser`, `enrollUser`, …). If the administrator confirms that `subscribe` creates Moodle accounts, the decision moves under the existing `createUser` rules instead (no duplicates; find first) | `App\Services\Lms\*`, `LmsException` ambiguity model, `lms_sync_log` |
| Credentials | `TST_LMS_SUBSCRIBE_ENABLED=false` (default), `TST_LMS_SUBSCRIBE_URL`, `TST_LMS_SUBSCRIBE_TOKEN` in `.env` only. Read on the server, never sent to a browser, never returned by an API, never logged. The existing LMS key is different: it is stored encrypted in `lms_settings` and entered by the Super Admin. The brief asks for environment variables, so this token does not use that store | `Env`, `LmsHttp::safe()` redaction |
| Who is sent | Only records with a **separate, recorded marketing consent**: today that means `website_enquiries.marketing_consent = 1`, which keeps `marketing_consent_at` and `consent_version`. Platform learners (`students`) have no consent field and are **not** eligible until one exists. Nothing is sent for enquiries without that consent | migration 030 consent columns |
| What is sent | `contact_email` (trimmed, lower-case, validated, ≤ 190), `contact_name` (≤ 120, control characters removed), `country` (the format the administrator specifies; enquiries store ISO-3166 alpha-2), `phone` (only if given; normalised to the agreed format). Nothing else: no student codes, course choices or notes | enquiry phone normalisation |
| Validation | Server-side; invalid rows are stored as `failed` with a reason and never sent | — |
| Duplicates | A unique key on the normalised-email hash (plus the endpoint), so a second enquiry from the same person does not send again once one row is `sent`. A claimed row (`processing`) is never picked up twice; crashed attempts become reclaimable after a few minutes | `lms_enrollments` claim pattern |
| Time-outs | Connect ≤ 5 s, total ≤ `LMS_TIMEOUT_SECONDS` (10 s). The worker never runs inside a web request | `LmsHttp` |
| Errors and retries | **Definite failure** (DNS, refused or TLS error before sending; any 4xx including 404 `missingparam` and wrong token) → `failed`. Transport failures retry automatically with back-off (1, 5, 30 min, 2 h, 12 h; at most 5 attempts); 4xx are configuration or data errors, are not retried automatically, and alert the Super Admin. **Ambiguous** (time-out after sending, 5xx, a reply that is not the documented success) → `unknown`: never re-sent automatically unless the administrator confirms `subscribe` is idempotent per email; until then a Super Admin retries after checking the LMS | `LmsException::ambiguous` semantics, tested by `lms-http.test.cjs` |
| Attempt history | Per row: `attempts`, `last_attempt_at`, `next_attempt_at`, `last_http_status`, `last_error` (≤ 255, safe text only), `sent_at`. Per attempt: one `lms_sync_log` line (`operation = 'subscribe'`). Response bodies are not stored, because Moodle error pages are 55 KB of HTML and may echo input | `lms_sync_log` |
| Switch-off | `TST_LMS_SUBSCRIBE_ENABLED=false` stops all sending; queued rows stay `pending`. Turning it on needs owner approval (like public intake and live email) | existing feature-flag pattern |
| Access | Super Admin only (`auth:super_admin` + CSRF on retry). Existing KPI and LMS permissions are not changed | route middleware |

**Proposed table (design only):** `lms_contact_subscriptions` (`id`, `email_hash` CHAR(64) UNIQUE, `email`, `name`,
`country`, `phone`, `source_type` ENUM('website_enquiry','manual'), `source_id`, `consent_version`, `consent_at`,
`status` ENUM('pending','processing','sent','failed','unknown','cancelled'), `attempts`, `last_attempt_at`,
`next_attempt_at`, `last_http_status`, `last_error`, `sent_at`, `created_at`, `updated_at`). Retention follows the
enquiry retention policy the owner has still to approve.

## 4. WeSafety data mapping

WeSafety today: its training and competence module (a Moodle-style course → section → activity structure,
training plans and class enrolments for a client company's workforce) runs in the browser and keeps its data in
localStorage. It has **no connection to `tst.edu.vn`**; the references in its code are brand and contact text only.
It has no server-side store in the integrated platform (Stage 1.4.0 issue W-03).

| WeSafety metric | From this endpoint? | From Moodle (verified LMS data) | Preconditions | Recommendation |
|---|---|---|---|---|
| Learner registration metrics | **No** (write-only; returns no data) | Users created in a period: no standard aggregate function. Possible via an aggregate function on the LMS side (§7) | Mapping between a WeSafety client company and its learners (e.g. a Moodle cohort or profile field per company); decision H3 (server-side WeSafety data) | Not before both preconditions |
| Course enrolment metrics | **No** | `core_enrol_get_enrolled_users` per course (counts), or an aggregate function | Same, plus the course mapping (`lms_course_map`) | As above |
| Learner activity and progress | **No** | `core_enrol_get_enrolled_users` (access times, field list to confirm on 5.0), `core_completion_get_activities_completion_status` per learner and course | Activity completion enabled in the courses; employer access to an employee's progress needs its own consent and agreement | Aggregates per company only |
| Course completion statistics | **No** | `core_completion_get_course_completion_status` (one learner per call), or an aggregate function | Course completion criteria configured in Moodle | Aggregates per company only |

Rules: subscription records are **never** counted, labelled or displayed as registrations, enrolments, progress or
completion. In WeSafety, course completion is not competence (WeSafety's own text already says so). LMS completion
can be shown only as training evidence alongside the competence decision.

## 5. KPI data mapping

Current source: `DashboardService` / `AnalyticsService` read the **TST Platform database** only (`students`,
`user_sessions`, `enrollments`, orders). "Completion rate" means platform enrolments marked `completed` ÷ those
completed or cancelled; it is not Moodle completion.

| KPI | Today (platform DB) | From this endpoint? | From Moodle | Notes |
|---|---|---|---|---|
| Total learners | `students` rows | **No** | No standard count. `core_user_get_users` returns matching users (personal data, heavy). Preferred: aggregate function | Show as "LMS learners (tst.edu.vn)", never added to the platform figure |
| New registrations | `students.created_at` in period | **No** | Aggregate function (users created in period) | Moodle self-signup exists; the platform cannot see it today |
| Course enrolments | `enrollments` | **No** | `core_enrol_get_enrolled_users` per mapped course (count), or aggregate | Only courses mapped in `lms_course_map` |
| Course completion | platform `enrollments.status` | **No** | `core_completion_get_course_completion_status` per learner × course, or aggregate | Requires completion tracking in each course |
| Learner activity | platform sign-ins (`user_sessions`) | **No** | Last-access fields (to confirm on 5.0), or aggregate of the log store | Platform sign-ins and Moodle activity are different measures |
| Course performance | revenue, orders, platform completion | **No** | `gradereport_user_get_grade_items` / `gradereport_overview_get_course_grades`, or aggregate | Grades are personal data; aggregate only |

Rules:
* Actual LMS data only; no mock figures.
* A KPI with no LMS source shows "Not available from the LMS", never 0 or an estimate.
* The source and "as of" time are shown on every LMS figure.
* No KPI permission changes: LMS figures would appear only in the views the KPI permissions already allow.
* The KPI module itself is under owner decision K-01 (Stage 1.4.0), so LMS KPIs should wait for that decision.

## 6. Security assessment

| # | Finding | Severity | Owner | Recommendation |
|---|---|---|---|---|
| L-01 | The endpoint authenticates with a shared `token` parameter only. It accepts parameters from the URL query string (Moodle `required_param` reads `$_GET` after `$_POST`), so a caller using GET would leak the token into logs. There is no signature, timestamp or replay protection, and the endpoint is publicly reachable | High | LMS administrator | Reject anything but POST (405) before reading parameters. Use a long random token (≥ 32 bytes) issued **per caller** (not shared with any GetResponse callback URL). Add rate limiting, an allow-list of the platform server's address if it has a fixed one, and a rotation procedure. Ideally use an HMAC signature with a timestamp |
| L-02 | The LMS appears to run Moodle 5.0. Moodle 5.0 general support ended on 20 April 2026 and **security support on 5 October 2026** (Moodle planning documentation and two independent version trackers) | High (LMS platform) | LMS administrator | Confirm the exact version (Site administration → Notifications). Plan an upgrade to a supported release |
| L-03 | `subscribe` may create or change Moodle accounts. That would let the platform create learner accounts, conflicting with the standing rules (no duplicate learner accounts; learner registration stays on `tst.edu.vn`) | High (until answered) | Owner + LMS administrator | Do not call it until its effect is documented. If it creates accounts, decide whether the platform may do that at all |
| L-04 | Personal data (name, email, phone, country) would go to the LMS, and possibly on to an email-marketing provider outside Vietnam if the plugin forwards to GetResponse | Medium | Owner (+ legal review) | Send only with recorded marketing consent. The privacy notice names the recipients. Check cross-border transfer rules. Send phone only if needed |
| L-05 | Errors come back as 404 HTML pages (55 KB), not machine-readable | Low | LMS administrator | Ask for JSON errors with distinct codes. The platform client will not store or log bodies |
| L-06 | `Server: nginx/1.18.0 (Ubuntu)` is disclosed | Low | LMS administrator | `server_tokens off` (the version alone does not prove a vulnerability; Ubuntu back-ports fixes) |
| L-07 | Three of the first probe connections from this machine failed during the TLS handshake (the server requested renegotiation), then succeeded | Info | Engineering lead | The client treats failures before sending as definite and retries them. Re-check from the production host |

Platform-side controls (design): the token stays in server environment variables, never in frontend code, API
responses or logs; error messages pass through the existing redaction (`LmsHttp::safe`); TLS verification stays on;
no redirects are followed; calls are made only by the server worker and only when the feature flag is on; only the
Super Admin can see the panel or retry.

## 7. Missing Moodle capabilities (for the LMS administrator)

**A. About this endpoint**
1. What does `action=subscribe` do exactly? Mailing list only (which system: GetResponse? which list?), a Moodle user
   account (created? updated? cohort?), an enrolment, or several of these? Are other actions available?
2. The success and error responses (status codes and bodies) for: new contact, existing contact, wrong token, invalid
   field, rate limit.
3. Is it idempotent per email address (sending the same contact twice changes nothing)?
4. Field formats: `country` (ISO code or name?), `phone` (E.164?), `contact_name` (full name, or split?), maximum
   lengths, required versus optional.
5. The token: a plugin secret or a Moodle web-service token? Issued per caller? How is it rotated and revoked? Can the
   endpoint refuse GET and limit request rates?
6. A **staging copy** of the LMS with its own token and an agreed test contact, plus a way to delete test records.
7. Is GetResponse (or another service) configured to call this endpoint, and with which token?

**B. Read access for reporting (only standard Moodle functions; names confirmed in Moodle's function list, to be
confirmed on the 5.0 site under Site administration → Server → Web services → API documentation)**
* A dedicated external service and service account with a token limited to read functions:
  `core_webservice_get_site_info`, `core_course_get_courses_by_field`, `core_enrol_get_enrolled_users`,
  `core_enrol_get_users_courses`, `core_user_get_users_by_field`, `core_completion_get_course_completion_status`,
  `core_completion_get_activities_completion_status`, `gradereport_user_get_grade_items`,
  `gradereport_overview_get_course_grades`. Plus the capabilities these need, and no write functions on the same
  token.
* Completion tracking switched on, with completion criteria in every course to be reported.
* For the existing enrolment connector (separate token, if the owner later enables it): `core_user_create_users`,
  `enrol_manual_enrol_users`, `enrol_manual_unenrol_users`.

**C. Preferred for KPIs: one aggregate-only function** (in the existing local plugin or a new one), for example
`local_<plugin>_get_learning_summary(from, to)` returning totals only:
* users in total and users created in the period;
* enrolments per course;
* completions per course;
* active learners (last access in the period);
* average course grade.

It returns no names, emails or per-learner rows. The standard functions above need one call per learner and course
and move personal data the KPIs do not need. Moodle's report-builder retrieval functions were **not** found in the
function list checked and are not relied on.

**D. Optional, for near-real-time updates:** observers in a local plugin on the Moodle events
`\core\event\user_created`, `\core\event\user_enrolment_created` and `\core\event\course_completed` (Moodle Events
API) that send signed webhooks to the platform. Moodle core has no outgoing webhooks. On the platform side this would
mean a new public receiving route with signature and replay checks, which is a separate stage.

## 8. Testing evidence

| Test | Result | Evidence |
|---|---|---|
| Endpoint reachability, method and content-type probes (HEAD, OPTIONS, GET; no token, no parameters, no data) | Script exists; Moodle `missingparam` for `token`; HTTP 404 HTML | `lms-assessment-evidence/endpoint-probe-2026-12-23.txt` |
| Control requests (made-up files; standard Moodle login page) | 16-byte `File not found.` versus Moodle page; login 200 | same file |
| Moodle REST web service status | Enabled (`invalidtoken`) | same file |
| Moodle version | Documentation link `…/500/…` → 5.0 | same file |
| Parameter source (`required_param`) | MOODLE_500_STABLE `lib/classes/param.php`: "Parameters are fetched from POST first, then GET"; missing → `moodle_exception('missingparam')`; English string "A required parameter ({$a}) was missing" | github.com/moodle/moodle (MOODLE_500_STABLE) |
| GetResponse subscribe callback parameters | `action` (always `subscribe`), `ACCOUNT_ID`, `account_login`, `CAMPAIGN_ID`, `campaign_name`, `CONTACT_ID`, `contact_name` (optional), `contact_email`, `contact_ip` (optional), `contact_origin`; no token, phone or country; 4 s timeout, no retries | apidocs.getresponse.com/v3/callbacks, /v3/callbacks/subscribe |
| Moodle function names in §7 | All listed functions present in Moodle's web service function list (archived at 3.11); `core_reportbuilder_*` not found | docs.moodle.org/dev/Web_service_API_functions |
| Existing LMS connector tests (unchanged code) | **8 / 8 pass**: confirmed answer; POST time-out after sending is ambiguous; 5xx on POST ambiguous, 4xx definite; refused before sending definite; non-JSON reply to POST ambiguous; API key never in an error message; mock provider refused outside testing; reconcile handles confirmation, ambiguity, duplicates and identity conflicts | `node --test tests/lms-*.test.cjs` (apps/platform) |
| All platform unit tests | **85 / 85 pass** | `node --test tests/*.test.cjs` |
| Authenticated subscribe, wrong token, duplicate submission, time-outs and retries **against the endpoint** | **Not run.** These need a token, a staging LMS and a test contact approved by the owner and the LMS administrator. No POST was sent to the production LMS | — |

## 9. Implementation recommendation and final status

**Final status: BLOCKED.**

The brief allows implementation only once the endpoint is confirmed to support contact subscription. It is not
confirmed. Its effect, response formats, idempotency and field formats are unknown, and there is no token, no staging
LMS and no approved test contact. Implementing now would mean guessing, which this project's rules forbid. The
reporting objectives (WeSafety and KPI) are **not supported by this endpoint at all**: they need the Moodle read
access in §7 B/C. Once the administrator answers §7 A and provides staging, the endpoint would at best be **partially
supported** (contact subscription only).

**To unblock, in order:**
1. **LMS administrator:** answers §7 A; provides a staging LMS, a per-caller test token and an agreed test contact;
   confirms the Moodle version and upgrade plan (L-02); tightens the endpoint (L-01).
2. **Owner decisions:**
   * **O1** — Purpose: mailing-list subscription only, or Moodle accounts too (L-03)?
   * **O2** — Which records may be sent: website enquiries with marketing consent only (recommended), and who triggers
     sending (automatic after consent or a Super Admin action)?
   * **O3** — Privacy-notice wording naming the recipients, and legal review of any transfer outside Vietnam (L-04).
   * **O4** — Whether to request read access §7 B or the aggregate function §7 C (recommended) for KPI and WeSafety
     figures.
   * **O5** — Stage 1.4.0 decisions that gate this work: K-01 (KPI module) and H3 (WeSafety data storage).
3. **Then, as separate approved stages:**
   1. **Subscription client.** The design in §3, switched off by default. Built and tested against a local fake
      endpoint (wrong token, duplicate, time-out after sending, 5xx, retries, token never logged), then one approved
      contract test on staging with the test contact. Migration 033 is created, not applied anywhere but test
      databases.
   2. **LMS read connector for KPI.** A separate read-only token. Labelled "LMS" KPIs, no permission changes, "Not
      available" where the LMS gives no data.
   3. **WeSafety training evidence.** Only after H3 and a company↔learner mapping exist. Aggregates per company.

Restrictions observed in this assessment: nothing was deployed or activated. No learner account, migration, KPI
permission or workspace change was made. No real or test learner data was sent. No token was used or stored. The
endpoint was not treated as a replacement for the Moodle API. Files added: this document and
`docs/architecture/lms-assessment-evidence/endpoint-probe-2026-12-23.txt`.

Sources: GetResponse callbacks (https://apidocs.getresponse.com/v3/callbacks,
https://apidocs.getresponse.com/v3/callbacks/subscribe); Moodle source MOODLE_500_STABLE (`lib/moodlelib.php`,
`lib/classes/param.php`, `lang/en/error.php` on github.com/moodle/moodle); Moodle web service function list
(https://docs.moodle.org/dev/Web_service_API_functions); Moodle Events API (https://docs.moodle.org/dev/Events_API);
Moodle 5.0 support dates (https://docs.moodle.org/fr/Planification, https://endoflife.date/moodle,
https://endoflife.ai/article-moodle-50-eol-october-2026).
