# TST central LMS integration plan: Moodle (`tst.edu.vn`) with the TST Platform, WeSafety and KPI

| | |
|---|---|
| Stage | Central LMS integration: implementation assessment and plan (unnumbered; follows the LMS endpoint assessment of 23 Dec 2026) |
| Date | 23 December 2026 |
| Status | **PARTIALLY SUPPORTED.** The foundation can be built now against mocks, with every capability disabled. Live use is blocked until the TST LMS administrator provides access (§12). |
| Scope | Assessment and plan only. No application code, migration, configuration or database was changed. No request carrying a token or learner data was sent to `tst.edu.vn`. |
| Related | `LMS_WE_SAFETY_KPI_INTEGRATION_ASSESSMENT.md` (endpoint assessment, issues L-01…L-07, decisions O1–O5); `PHASE_1_4_0_INVESTIGATION_REPORT.md` (K-01, W-03…W-05, approvals A1–A10); `PRODUCTION_HOSTING_ARCHITECTURE.md` (H2, H3, H7, §9 Moodle boundary); `PHASE_1_3_13_*` (learner registration rules, B1–B8) |

**Verification labels used in this document**

| Label | Meaning |
|---|---|
| **CODE** | Read in this workspace on 23 Dec 2026 |
| **SRC** | Read in the Moodle 5.0 source code (branch `MOODLE_500_STABLE`) on 23 Dec 2026 |
| **LIVE** | Observed on `tst.edu.vn` by the parameterless read-only probes of 23 Dec 2026 (evidence: `lms-assessment-evidence/endpoint-probe-2026-12-23.txt`) |
| **UNVERIFIED** | Needs the TST LMS administrator or a staging copy of the LMS |
| **PROPOSED** | Design only; nothing built |

---

## 0. Summary

The TST LMS at `tst.edu.vn` is TST's own core learning platform (Moodle, probably 5.0). This plan treats it as one of
TST's systems, not as an outside vendor. It stays the authoritative record for learner accounts, enrolments,
progress and completion. The TST Platform stays the authoritative record for sales, orders and payments.

**What already exists (CODE)**
- The platform already has a solid LMS bridge with:
  - an encrypted credential that never reaches React;
  - an atomic, idempotent hand-off of paid enrolments;
  - an `unknown` state for unconfirmed writes;
  - a sync log;
  - a Super Admin connection screen.
- It has **no Moodle adapter**. Its HTTP client speaks only JSON, while Moodle's web services need form-encoded
  requests.
- A second, dormant Moodle client exists in the website app. Nothing uses it.

**What Moodle offers (SRC)**
- All 16 core web-service functions and both manual-enrolment functions this plan relies on exist in Moodle 5.0.
- **Aggregated statistics:** Moodle's report builder can serve them through `core_reportbuilder_retrieve_report`, so
  KPIs need no per-learner data. The earlier endpoint assessment said these functions were "not found". That was based
  on an older function list and is corrected here (§1.7).

**Two safety findings change the design**
- **G-4 (CODE):** when the platform finds a learner already enrolled in Moodle, it records that enrolment as its own. A
  later cancellation in the platform would then unenrol a learner whose Moodle enrolment the platform never created.
- **B-4 (SRC):** the Moodle enrol function, called for a learner who is already enrolled but suspended or
  time-limited, reactivates them and clears their end date. The lookup function that the obvious design would use
  cannot see suspended enrolments (B-5).
- Both are prevented by the rules in §4.3. Neither has caused harm: the integration is off and has no adapter.

**What is still blocked**
- Contact subscription through `webhookgetresponse.php` (its behaviour is undocumented).
- Anything live. That needs a staging LMS, tokens limited to specific functions, and the report definitions (§12).
- The KPI module, WeSafety display and per-learner training evidence depend on earlier owner decisions (K-01, H2, H3,
  H7). §11 shows how this plan avoids waiting on them.

**Recommendation:** approve the architecture (§3) and decisions C1–C10 (§15). Then approve **stage L1**: the
foundation, built and tested with mocks only, every capability off, no live requests (§13).

---

## 1. Audit

### 1.1 Platform LMS connector (`apps/platform/api`) — CODE

| Component | What it does today |
|---|---|
| `Services/Lms/LmsProvider.php` | Adapter interface. Operations: `testConnection`, `listCourses`, `getCourse`, `findUser(ByEmail)`, `createUser`, `enrollUser`, `unenrollUser`, `getEnrollment`, `getCourseUrl`; each adapter declares `supports()` |
| `Services/Lms/LmsProviders.php` | Registry. `custom` = "TST LMS (custom API)" **with no adapter** ("nothing is guessed"); `mock` only when `APP_ENV` is `testing`/`local` |
| `Services/Lms/LmsHttp.php` | cURL, **JSON bodies only**. TLS verification on, no redirects, connect ≤ 5 s, timeout `LMS_TIMEOUT_SECONDS` (10). Classifies failures: before sending = definite; POST timeout after sending, 5xx or non-JSON reply = *ambiguous*; 401/403 = key refused. `safe()` redacts the secret, caps messages at 250 characters |
| `Services/Lms/LmsCrypto.php` | AES-256-GCM with `LMS_ENCRYPTION_KEY` (env). The API key is stored encrypted in `lms_settings`; React sees only `hasApiKey` and the last 4 characters |
| `Services/LmsIntegrationService.php` | Settings, connection test, course mapping, enrolment reconcile (atomic claim, `tst-enrollment-{id}` reference, stale-claim recovery, `unknown` without lookup, staff-confirmed retry), `ensureUser` (map → email match → create), overview, log |
| `Controllers/LmsController.php` + routes | `/api/lms/settings`, `/test-connection` Super Admin only; courses/mappings by `courses.*`; enrolments/log by `enrollments.*`, with Sales Agents refused (1.3.14 S1 fix, gate G9 pending) |
| Migrations 016, 017, 022 | `lms_settings`, `lms_course_map`, `lms_user_map`, `lms_enrollments`, `lms_sync_log`; local progress retired; `unknown` status |
| `database/lms-sync.php` | Hourly retry of unsynchronised active enrolments; no-op while off |
| Tests | `tests/lms-http.test.cjs`, `lms-provider-environment.test.cjs`, `lms-reconcile.test.cjs`: 8/8 pass today (§14) |

**Gaps found**

| ID | Gap | Effect | Fixed in |
|---|---|---|---|
| G-1 | `LmsHttp` sends JSON only and treats HTTP status as the error signal. Moodle REST needs form-encoded POST, reports errors as **HTTP 200 + JSON `exception`** (B-2), and its enrol function returns JSON `null` (B-3). The current client would call a Moodle error a success and a successful enrol "not JSON" (ambiguous) | Cannot talk to Moodle correctly | L1 (`MoodleRestClient`) |
| G-2 | No Moodle adapter (`custom` has `adapter: false`) | Integration cannot be switched on (by design) | L1/L2 |
| G-3 | One credential for every operation | No least privilege; a read-only reporting token and an enrolment token cannot be separated | L1 (per-capability tokens) |
| G-4 | `reconcile()` adopts an enrolment it *found* in the LMS as its own (status `enrolled`, no origin recorded). If the platform enrolment is later suspended or cancelled, it calls `unenrollUser` on it | Could remove a learner's pre-existing Moodle enrolment. Not live: no adapter supports `unenrollUser` today | L1 (`origin` column; never change `found_existing`) |
| G-5 | `ensureUser()` creates an LMS account when no email match exists, if the adapter supports `createUser` | Would create Moodle accounts from the platform, against the standing learner-account rules (1.3.13) unless the owner allows it | L2: Moodle adapter reports `createUser` unsupported unless C2 allows it |
| G-6 | No reporting, progress or health operations; the log has no capability, latency or HTTP status; no circuit breaker | No statistics, no health history | L1/L3 |
| G-7 | One on/off switch in the database | Once an adapter exists, a single Super Admin click could activate live traffic on any environment | L1 (environment master switch, §10) |
| G-8 | `lms_sync_log` has no retention | Unbounded growth; holds learner codes | L1 (retention job, decision C9) |

### 1.2 React Admin → LMS page — CODE

- **Routes:** `/lms` (Super Admin) and `/admin/lms` (Admin portal).
- **Code:** `src/components/admin/lms/LmsIntegrationPage.tsx`.
- **Tabs:** Connection, Course mapping, Enrolment sync, Sync log.
- **Credentials:** the API key field is write-only. A blank field keeps the stored key. The page shows "••••••••" plus
  the last 4 characters, and whether the key can still be decrypted.
- **Access:** the Connection tab is Super Admin only. Course mapping follows `courses.edit` and enrolment retries
  follow `enrollments.edit`.
- **Decision:** the new configuration screen (§8) extends this page rather than replacing it.

### 1.3 Dormant website Moodle client — CODE

- **What it is:** `apps/website/server/moodle-client.mjs`, five Moodle functions.
- **Request shape:** form-encoded POST to `/webservice/rest/server.php` with `wstoken` in the body. This is correct for
  Moodle.
- **Usage:** nothing at runtime imports it. Only `verify-platform.mjs` and `verify-seo.cjs` reference it.
- **Recommendation:** never wire it in, because the PHP API is the single integration point and tokens live in only one
  place. Keep it dormant; any removal needs separate approval (decision C10).

### 1.4 The endpoint `local/customuserview/webhookgetresponse.php` — LIVE (from the endpoint assessment)

- **What is known:**
  - It exists inside Moodle, in a custom TST plugin.
  - It reads `token` through Moodle `required_param`, so from a form POST body or the query string; JSON does not work.
  - A missing token returns Moodle's "A required parameter (token) was missing" as an HTTP 404 HTML page.
  - It returns no data.
- **What is not known:**
  - what `subscribe` does: mailing list only, Moodle account creation, or both;
  - the success and error formats;
  - whether repeated calls are safe (idempotency);
  - the field formats.
- **Fastest way to settle it:** the plugin belongs to TST, so its source code (`local/customuserview`) can simply be
  read with the TST LMS administrator. That replaces guesswork with facts and is the first item in §12.

### 1.5 Moodle 5.0 web-service functions this plan uses — SRC

All present in `lib/db/services.php` or the plugin's `db/services.php` on `MOODLE_500_STABLE`. "On tst.edu.vn" is
**UNVERIFIED** for every row: availability depends on the external service and token the administrator sets up.

| Function | Type | Capabilities declared | Used for |
|---|---|---|---|
| `core_webservice_get_site_info` | read | — | Health check, version and available-function check |
| `core_user_get_users_by_field` | read | `moodle/user:viewdetails, moodle/user:viewhiddendetails, moodle/course:useremail, moodle/user:update` | Identity matching by email |
| `core_user_create_users` | write | `moodle/user:create` | **Not used** unless decision C2 allows it |
| `core_user_update_users` | write | `moodle/user:update` | **Never used** (no changes to Moodle accounts) |
| `core_course_get_courses_by_field` | read | — | Course lookup and mapping |
| `core_course_get_courses` | read | `moodle/course:view, moodle/course:update, moodle/course:viewhiddencourses` | Course list for mapping |
| `core_enrol_get_course_enrolment_methods` | read | — | Pre-check: manual enrolment enabled in the course |
| `core_enrol_get_users_courses` | read | `moodle/course:viewparticipants` | Active-enrolment lookup; per-learner `progress`, `completed`, `lastaccess` |
| `core_enrol_get_enrolled_users` | read | `…, moodle/site:accessallgroups` | Pre-check for non-active (suspended or expired) enrolments |
| `enrol_manual_enrol_users` | write | `enrol/manual:enrol` | Enrol a platform learner (only after all pre-checks) |
| `enrol_manual_unenrol_users` | write | `enrol/manual:unenrol` | **Not used** (decision C3) |
| `core_completion_get_course_completion_status` | read | `report/completion:view` | Per-learner completion detail |
| `core_completion_get_activities_completion_status` | read | — | Per-learner activity progress (later) |
| `gradereport_user_get_grade_items` | read | `gradereport/user:view` | Per-learner grades (later, if approved) |
| `core_reportbuilder_list_reports` | read | — (report audience rules) | Discover reports shared with the integration account |
| `core_reportbuilder_retrieve_report` | read | — (report audience rules) | **Aggregated statistics** for KPI and WeSafety |

### 1.6 Moodle behaviour that shapes the design — SRC

| ID | Behaviour (with source file) | Design consequence |
|---|---|---|
| B-1 | The REST server merges `$_GET` and `$_POST` and reads `wstoken`, `wsfunction`, `moodlewsrestformat` from either (`webservice/rest/locallib.php`, `parse_request`) | The token goes **only** in the POST body. Never build a URL containing it |
| B-2 | Errors are JSON `{exception, errorcode, message}` (+ `debuginfo` only when the site has debugging on); the HTTP status is not changed (`generate_error`, `send_error`) | Every response must be checked for `exception` before it is treated as success; `debuginfo` is never stored |
| B-3 | `enrol_manual_enrol_users`: `roleid`, `userid`, `courseid` required; `timestart`/`timeend` default 0; status active unless `suspend`; returns **null**; runs in a delegated transaction; fails with `wsnoinstance` ("Manual enrolment plugin instance doesn't exist or is disabled for the course") or `wsusercannotassign` (`enrol/manual/externallib.php`, `lang/en/enrol_manual.php`) | A JSON `null` reply is the success signal for this one call; confirmation still comes from a lookup. A Moodle exception reply is a definite failure (rolled back) |
| B-4 | `enrol_plugin::enrol_user()` on an **existing** enrolment updates `timestart`, `timeend` and `status` when they differ, then assigns the role (`lib/enrollib.php`) | Calling enrol for a learner who is suspended, or enrolled with an end date, would **reactivate them and clear the end date**. The platform must never call enrol when any enrolment exists for that learner and course |
| B-5 | `core_enrol_get_users_courses` calls `enrol_get_users_courses($userid, true, '*')`: **active enrolments only**. Returns `progress`, `completed`, `completionhascriteria`, `lastaccess` (progress and completion only when completion is on and the token's user may see it) (`enrol/externallib.php`) | Good for "is this learner actively enrolled?" and per-learner progress; **not enough** to prove "not enrolled" |
| B-6 | `core_enrol_get_enrolled_users` without `onlyactive` returns participants whatever their status; options `userfields`, `limitfrom`, `limitnumber`; `onlyactive`/`onlysuspended` need `moodle/course:enrolreview` | The second pre-check: page through the course's participants (ids only) to detect a non-active enrolment |
| B-7 | `core_reportbuilder_retrieve_report(reportid, page = 0, perpage = 10)` returns `details`, `data`, `warnings`; it validates the report's context and allows viewing to users with `moodle/reportbuilder:viewall`, report editors, or users in the report's **audience** (`reportbuilder/classes/external/reports/retrieve.php`, `classes/permission.php`) | The administrator builds aggregate custom reports and adds only the integration account to their audience. No site-wide capability is needed |
| B-8 | Moodle core has no outgoing webhooks (Events API only) | Near-real-time updates need a small TST plugin (§12, item X10). Until then: scheduled pulls |
| B-9 | A Moodle site can be configured to allow several accounts with the same email address (site setting; **UNVERIFIED** for `tst.edu.vn`) | Identity matching treats more than one match as a conflict and stops |

### 1.7 Corrections to the endpoint assessment of 23 Dec 2026

1. **Report builder functions exist in Moodle 5.0.**
   - Section 7C of the assessment said the report builder retrieval functions were "not found" in the function list it
     checked, which was Moodle 3.11.
   - They are present in 5.0 (B-7). Aggregated statistics are therefore possible without custom code, provided the
     administrator defines the reports. A custom aggregate function remains the better long-term contract (§4.5, R2).
2. **`enrol_manual_unenrol_users` should not be on the enrolment token.**
   - Section 7B listed it for that token. This plan recommends against using it (decision C3).
   - It also adds the B-4 rule: never call enrol for an existing enrolment.
3. **The LMS is TST's own system.**
   - Moving data between the platform and the LMS is processing inside TST, not disclosure to an outside party.
   - Owner decision O3 is reduced to two points:
     - the privacy-notice wording, already an open owner item since 1.3.8;
     - a cross-border check, only if the platform or the LMS is hosted outside the learner's country, or if the
       subscribe plugin forwards contacts to an outside mailing service.

---

## 2. Supported capabilities

| Capability | Interface | In Moodle 5.0 source | On `tst.edu.vn` | Can be built now | Can be used live |
|---|---|---|---|---|---|
| Connection and health | `core_webservice_get_site_info` | Yes (SRC) | REST server enabled (LIVE: `invalidtoken` reply); functions UNVERIFIED | **Yes**, against mocks | After token + staging (X2, X3) |
| Course catalogue and mapping | `core_course_get_courses_by_field`, `core_course_get_courses` | Yes | UNVERIFIED | **Yes** | After X2–X4 |
| Learner identity matching (find only) | `core_user_get_users_by_field` | Yes | UNVERIFIED | **Yes** | After X2–X4 |
| Learner account creation | `core_user_create_users` | Yes | UNVERIFIED | Not planned | Only if decision C2 allows |
| Course enrolment (platform-created only) | `enrol_manual_enrol_users` + pre-checks B-5, B-6 | Yes | UNVERIFIED | **Yes** | After X2–X5 and staging tests |
| Learner progress and completion (per learner) | `core_enrol_get_users_courses`, `core_completion_get_course_completion_status` | Yes | UNVERIFIED | **Yes** | After X2–X4, X6 |
| Aggregated course and learner statistics | `core_reportbuilder_retrieve_report` (R1) or a TST aggregate function (R2) | R1 yes; R2 does not exist yet | R1 UNVERIFIED; reports not defined | **Yes** (R1 adapter with mocks) | After X7 (report definitions) |
| Course performance (grades) | Per learner: `gradereport_user_get_grade_items`; aggregated: none verified | Per learner yes | UNVERIFIED | Per-learner only | Aggregated needs R2 (X8) |
| Contact subscription | `webhookgetresponse.php` | Custom plugin | Exists (LIVE); behaviour unknown | **No** | Blocked (X1, O1, O2) |
| Event-driven updates | None in core (B-8) | No | — | No | Needs a TST plugin (X10) |

---

## 3. Architecture (PROPOSED)

### 3.1 Principles

1. **Authority.**
   - Moodle owns learner accounts, enrolments, progress and completion.
   - The platform owns customers, orders, payments and the commercial enrolment record.
   - Neither copies the other's records except the identifiers needed to link them.
2. **One integration point.** Only the PHP API talks to Moodle. React, the KPI module, WeSafety and the website never
   do, and never hold a token.
3. **One adapter per capability, each switched on separately.** Turning on reporting does not turn on enrolment.
4. **Least privilege.** Each capability has its own Moodle token, limited to the functions it needs (§12, X2):
   - a reporting token that is read-only;
   - an enrolment token that holds `enrol_manual_enrol_users` and nothing broader.
5. **Read before write.** Every write is preceded by lookups that prove it is needed and safe, and is followed by a
   lookup that confirms it.
6. **Never change what the platform did not create.**
   - Pre-existing Moodle accounts and enrolments are recorded as `found_existing` and never modified, suspended or
     removed (fixes G-4 and B-4).
   - The platform never updates Moodle accounts.
7. **Aggregates for statistics.** KPI and WeSafety get counts, not learner rows.
8. **Every metric carries its source.**
   - Platform figures and Moodle figures are never added together or shown under one label.
   - A missing value is shown as "not available", never as 0.
9. **Off by default, with two locks.** A capability works only when:
   - the server environment allows LMS traffic (`LMS_INTEGRATION_ALLOWED=true`, default `false`); **and**
   - the Super Admin has enabled that capability after a successful test.

   Mocks remain limited to `testing`/`local`.
10. **Commerce never waits for the LMS.** Payments and enrolments complete in the platform; LMS work is queued, retried
    and visible.

### 3.2 Components

```
                       Super Admin (React: Admin → LMS → Capabilities, §8)
                                        │  HTTPS, session + CSRF, no tokens
                                        ▼
  React Analytics ─┐            PHP API  /api/lms/*
  KPI module ──────┼─ read-only ─►  ├─ LmsCapabilityService (registry, settings, two-lock enablement, health)
  WeSafety (later) ┘  metrics       ├─ LmsIntegrationService (existing enrolment hand-off; + origin rules)
                                    ├─ LmsReportService (snapshots, source labels)
                                    ├─ LmsSubscriptionService (queue; blocked)
                                    │
                                    ├─ Adapters
                                    │    MoodleLmsProvider   implements LmsProvider (identity, courses, enrolment, progress)
                                    │    MoodleReportAdapter (report builder R1 / aggregate function R2)
                                    │    TstSubscribeClient  (webhookgetresponse.php; blocked)
                                    │    MockMoodle*         (testing/local only; synthetic fixtures)
                                    │
                                    ├─ MoodleRestClient → LmsHttp::postForm()   (token in body; exception parsing)
                                    │
                                    └─ MariaDB: lms_* tables (§6)
                                                 │
   Scheduler (cron)                              ▼
   lms-sync.php (existing, hourly)      tst.edu.vn /webservice/rest/server.php
   lms-health.php (every 15 min)        tst.edu.vn /local/customuserview/webhookgetresponse.php (blocked)
   lms-reports.php (hourly)
   lms-subscribe.php (blocked)
```

| Component | New or existing | Responsibility |
|---|---|---|
| `LmsHttp` | Existing; add `postForm()` | Form-encoded POST; the existing timeouts, TLS rules and ambiguity classification; redaction also covers the URL-encoded token |
| `MoodleRestClient` | New | Builds Moodle REST calls (array parameters in `name[0][key]` form), checks for `exception` (B-2), maps `errorcode` to definite failure, auth failure or configuration error (§9.2), validates response shapes, refuses functions not on the capability's allow-list |
| `LmsCapabilityService` | New | Capability registry (`connection`, `identity`, `courses`, `enrolment`, `progress`, `reporting`, `subscription`): settings, write-only tokens, the two locks, test, health and circuit state |
| `MoodleLmsProvider` | New | Implements the existing `LmsProvider` interface. `supports()`: `testConnection`, `listCourses`, `getCourse`, `findUser`, `enrollUser`, `getEnrollment`, `getCourseUrl`. `createUser` and `unenrollUser` are unsupported unless decisions C2 and C3 say otherwise |
| `LmsIntegrationService` | Existing; small changes | Records `origin`; never suspends or removes `found_existing`; new `conflict` outcome for non-active enrolments; capability check |
| `MoodleReportAdapter` + `LmsReportService` | New | Pulls aggregate reports, validates every cell as a plain number, writes source-labelled snapshots, serves metrics |
| `LmsSubscriptionService` + `TstSubscribeClient` | New, **blocked** | The queue designed in the endpoint assessment §3; built only after X1, O1, O2 |
| `MockMoodle*` | New | Synthetic fixtures shaped like the Moodle 5.0 return structures (§1.5). Invented names on `example.test` addresses; no real data |

### 3.3 Capability states

```
unavailable ─(adapter built)─► available ─(token saved)─► configured ─(test passes)─► verified
     ▲                                                                                  │
     │                                     Super Admin enables AND LMS_INTEGRATION_ALLOWED=true
     │                                                                                  ▼
 (adapter removed)                 paused ◄─(auth failure / circuit open)─ enabled ─(disable)─► verified
```

- **Verified** means the test call succeeded and `core_webservice_get_site_info` lists every function the capability
  needs. Its documented fields, the function list and the release, are to be confirmed on staging.
- A token change or a failed test drops the capability back to **configured** and turns it off.

### 3.4 Main flows

1. **Paid enrolment to Moodle (enrolment capability).** Payment completes in the platform. `reconcile()` claims the
   row. Identity matching runs (§4.2). The pre-checks run (§4.3). Then one of three things happens:
   - **enrol:** the platform enrols the learner, confirms by lookup, and records `origin=created`;
   - **found:** the learner is already actively enrolled, so the platform records `origin=found_existing`;
   - **conflict:** a non-active enrolment exists, so the platform records `conflict` and leaves it to staff.

   Every outcome is logged.
2. **Statistics.** Hourly, `lms-reports.php` retrieves each configured aggregate report. The cells are validated and
   the snapshot is stored with its source and definition. Pages read snapshots, never Moodle directly.
3. **Health.** Every 15 minutes `lms-health.php` calls `core_webservice_get_site_info` once per configured token and
   records latency, release and missing functions. It opens the circuit on failure (§9.4).
4. **Subscription (blocked).** A website enquiry with marketing consent queues one contact. The worker sends it
   form-encoded with the token in the body. The result is stored (endpoint assessment §3).

---

## 4. Adapters

### 4.1 Connection and health
- **Test call:** `core_webservice_get_site_info`, with no learner data. It checks:
  - the token works;
  - the site release, so a Moodle version change can be reported;
  - that every function the capability needs is listed for this token.
- **Result:** `ok`, `latencyMs`, `release`, `missingFunctions[]` and a safe message. It never returns a token or
  `debuginfo`.

### 4.2 Learner identity matching (read-only)
1. Use the `lms_user_map` link if one exists; it is verified again by id on each enrolment attempt.
2. Otherwise call `core_user_get_users_by_field(field=email, values[0]=<trimmed, lower-cased email>)`.
   - **0 matches:** "no Moodle account". Without C2, stop and ask staff to have the account created in Moodle.
   - **1 match:** link it (`lms_status=linked`, new column `match_method=email`), unless the account is suspended or
     deleted, in which case it is a conflict.
   - **More than 1 match** (B-9): conflict; never pick one.
3. Never call `core_user_create_users` (unless C2 allows it) or `core_user_update_users`.
4. Email case handling on the TST site is **UNVERIFIED**. A staging test must cover a learner whose Moodle email
   differs only in letter case.

### 4.3 Course enrolment: rules that protect existing enrolments
Pre-checks, all read-only, in this order:
1. **Course is mapped.** Its manual enrolment method is enabled (`core_enrol_get_course_enrolment_methods`). If not,
   the outcome is `blocked_course_config`. Nothing is sent.
2. **Active-enrolment lookup** with `core_enrol_get_users_courses(userid)`. If the course is listed, record
   `enrolled`, `origin=found_existing`, and stop.
3. **Any-status lookup** with `core_enrol_get_enrolled_users(courseid, userfields=id, limitfrom/limitnumber paging)`.
   If the learner appears here but not in step 2, they hold a suspended, expired or not-yet-started enrolment. Record
   `conflict` and stop: enrolling would reactivate it and clear its dates (B-4). Staff decide in Moodle.
4. **Enrol only when steps 2 and 3 both say "none".** Call `enrol_manual_enrol_users` with `roleid` (from
   configuration, X5), `userid` and `courseid`, and no dates unless the owner sets an access-period rule.
5. **Confirm** with step 2 again. If confirmed, record `enrolled`, `origin=created`. If not confirmed, the outcome is
   ambiguous. The lookup exists, so a retry repeats steps 2–3 before sending anything (the existing
   `getEnrollment` path); no duplicate is possible because Moodle keeps one enrolment per user and instance (B-4).
   If that retry finds the enrolment active, it is recorded as `found_existing`, because the platform cannot prove it
   created it. This errs on the safe side: the enrolment is then never changed by the platform.

When a platform enrolment becomes suspended or cancelled:
- **`origin=found_existing`:** never touched (fixes G-4).
- **`origin=created`:** the default (C3) is **no automatic change**. The row is logged as `skipped`: "remove or
  suspend access in Moodle by hand". The existing UI already handles this.
- **Other options, owner's choice:**
  - suspend through `enrol_manual_enrol_users` with `suspend=1`, only for `created` rows;
  - unenrol, which is not recommended.

### 4.4 Learner progress (per learner, on demand)
- **What it shows:** for one platform enrolment linked to Moodle, `core_enrol_get_users_courses(userid)` gives
  `progress`, `completed` and `lastaccess` for that course. `core_completion_get_course_completion_status` gives the
  criteria detail if needed.
- **Where:** in place of today's "progress unavailable" notice (`LmsProgressUnavailable`), for:
  - the learner's own enrolment page;
  - staff who hold `enrollments.view`. Sales Agents stay refused until G9 is decided.
- **Caching:** at most 15 minutes, in a server table. Nothing is stored in the browser.
- **Limits:** the values are shown only when Moodle returns them. Moodle omits them when completion tracking is off or
  the token's user may not see them (B-5). In that case "not available" is shown.

### 4.5 Aggregated reporting adapter (for KPI and WeSafety)

| Route | How | Verdict |
|---|---|---|
| **R1** Report builder custom reports | The LMS administrator builds custom reports that already aggregate (for example a count of users grouped by month). Audience: only the integration account. The platform stores each report's id against a metric key and calls `core_reportbuilder_retrieve_report` | **Recommended to start.** The function is verified in Moodle 5.0. Which report sources, columns and aggregations TST's site offers is UNVERIFIED (X7) |
| **R2** TST aggregate function | A function in a TST local plugin, e.g. `local_tstreports_get_summary(from, to)`, returning only totals with exact definitions | **Best long-term contract** (stable field names, no display formatting). Needs Moodle development by TST (X8) |
| R3 Per-learner calls | Loop over courses and learners with the per-learner functions | **Rejected for KPIs.** Moves personal data, needs one call per learner and course, slow |

Adapter rules:
- Each metric has a definition record: key, label, unit, period rule and source report. The snapshot stores the
  definition version it used.
- Cells are accepted only if they are plain numbers. Otherwise the whole snapshot is `failed`; nothing is guessed or
  re-formatted.
- **History cannot be rebuilt for some metrics.** Moodle keeps only each user's *latest* access time, so "active
  learners" for a past period can't be calculated later. That history exists only from the first snapshot onwards,
  and pages say so. Totals at a past date are likewise not rebuilt.

Proposed metric definitions, to agree with the LMS administrator (X7):

| Metric key | Label shown | Definition (Moodle) |
|---|---|---|
| `moodle.accounts.total` | Moodle learner accounts (tst.edu.vn) | Users not deleted, not suspended, excluding guest and administrator accounts, as of fetch time |
| `moodle.accounts.new` | New Moodle accounts (tst.edu.vn) | Users created in the period |
| `moodle.learners.active_30d` | Learners active in Moodle, last 30 days | Users whose last access is within 30 days of the fetch time (snapshot only) |
| `moodle.enrolments.by_course` | Moodle enrolments per course | Active enrolments per course, as of fetch time |
| `moodle.enrolments.new` | New Moodle enrolments | Enrolments created in the period, per course (UNVERIFIED that the report source exposes this) |
| `moodle.completions.by_course` | Moodle course completions | Course completions recorded in the period, per course (requires completion tracking, X6) |
| `moodle.grade.avg_by_course` | Average final grade per course | R2 only (no verified aggregate source) |

### 4.6 Contact subscription (blocked)
- **Design:** the design in the endpoint assessment §3 stands (queue table, worker, back-off, `unknown` without
  automatic resend, marketing-consent gate).
- **Changes in this plan:**
  - the token is stored like the other capability tokens (C7), not in a separate environment variable;
  - it runs under the same two locks;
  - a subscription is **never** counted as a learner, a registration, an enrolment or a completion anywhere.
- **Blocked until:** X1 (plugin source and specification) and decisions O1 and O2.

---

## 5. Data mapping

### 5.1 KPI

Today every learner figure comes from the platform database:
- `DashboardService`: total, active and new learners;
- `AnalyticsService`: completion rate = platform enrolments `completed` ÷ (`completed` + `cancelled`).

These describe the platform's commercial records, not learning in Moodle. The two sets have different definitions and
must stay apart.

| KPI asked for | Platform figure today (source: TST Platform) | Moodle figure (source: TST LMS) | Rule |
|---|---|---|---|
| Total learners | Learner records in the platform | `moodle.accounts.total` | Two separate labelled figures; never summed |
| New registrations | Platform learners created in the period | `moodle.accounts.new` | Separate |
| Course enrolments | Platform enrolments (commercial) | `moodle.enrolments.by_course` / `.new` | Separate; a difference between them is expected (learners enrolled directly in Moodle) |
| Course completion | Platform enrolments marked completed | `moodle.completions.by_course` | Separate; the platform rate is **not** a learning completion rate and should be relabelled when the owner approves (§11, K-01) |
| Learner activity | Platform sign-ins in the period | `moodle.learners.active_30d` | Separate; Moodle history starts at the first snapshot |
| Course performance | None | Per learner only; aggregate needs R2 | Shown only when R2 exists |
| Subscriptions | — | — | **Never a KPI.** Shown only as operational status on the integration screen |

How metrics are served: each one comes with
`source: { system: "tst_lms" | "tst_platform", site: "tst.edu.vn", report, fetchedAt, definitionVersion }` (§7.2).
Pages show the source beside the figure. A failed or never-run snapshot shows "not available" with the reason. Values
are never inferred.

### 5.2 WeSafety
WeSafety's own training module (courses, sections, activities, training plans, `S.tdEnr` enrolments) runs entirely in
the browser and is separate from Moodle (W-03).

| WeSafety need | Supported by | When |
|---|---|---|
| Learner registration metrics | `moodle.accounts.total`, `.new` (R1) | After L3 + display route decision (§11) |
| Course enrolment metrics | `moodle.enrolments.*` (R1) | Same |
| Learner activity and progress | Aggregate: `moodle.learners.active_30d`. Per learner: §4.4 | Aggregate after L3. Per learner in WeSafety only after H3 is decided (server store) |
| Course completion statistics | `moodle.completions.by_course` (R1) | After L3 |
| HSE training evidence (a worker completed a required Moodle course) | Per-learner completion + a mapping from WeSafety training requirements to Moodle courses | Later stage. Needs H3 (personal data must not live only in browser storage), H2 and the owner's approval |

Rules:
- WeSafety reads metrics from the PHP API in the user's session and shows them **read-only**. It never stores them in
  browser storage. Responses carry `Cache-Control: no-store`.
- WeSafety's internal training records and Moodle records are never merged or relabelled as each other.

---

## 6. Database design (PROPOSED migration `033_lms_central_integration.sql`; not created)

- **Change type:** additive only. Existing tables, columns and values are unchanged.
- **Migration rules:** it follows the release policy (new numbered file, never edit an applied one, production rollback
  = restore backup).
- **Not touched:** migrations 029 and 031.

```sql
-- Per-capability settings and credentials (tokens encrypted with LmsCrypto, never returned).
CREATE TABLE IF NOT EXISTS lms_capabilities (
  capability          VARCHAR(30)  NOT NULL,          -- connection|identity|courses|enrolment|progress|reporting|subscription
  enabled             TINYINT(1)   NOT NULL DEFAULT 0,
  endpoint_url        VARCHAR(255) NULL,              -- NULL = lms_settings.base_url; subscription has its own URL
  token_encrypted     TEXT         NULL,              -- NULL = use the connection token (only where C7 allows)
  token_last4         CHAR(4)      NULL,
  config_json         JSON         NULL,              -- e.g. {"roleId":5} or {"reports":{"moodle.accounts.total":12}}
  state               ENUM('unavailable','available','configured','verified','enabled','paused') NOT NULL DEFAULT 'unavailable',
  last_test_at        DATETIME     NULL,
  last_test_ok        TINYINT(1)   NULL,
  last_test_message   VARCHAR(255) NULL,
  site_release        VARCHAR(60)  NULL,
  missing_functions   VARCHAR(500) NULL,
  consecutive_failures INT UNSIGNED NOT NULL DEFAULT 0,
  paused_until        DATETIME     NULL,
  pause_reason        VARCHAR(255) NULL,
  updated_by          BIGINT UNSIGNED NULL,
  created_at          TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at          TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (capability),
  CONSTRAINT fk_lms_capabilities_user FOREIGN KEY (updated_by) REFERENCES users (id) ON DELETE SET NULL
);

-- Protect pre-existing Moodle enrolments (G-4) and record conflicts (B-4).
ALTER TABLE lms_enrollments
  ADD COLUMN origin ENUM('created','found_existing') NULL AFTER status,
  MODIFY status ENUM('pending','processing','enrolled','unenrolled','failed','not_mapped','unknown',
                     'conflict','blocked_course_config') NOT NULL DEFAULT 'pending';

ALTER TABLE lms_user_map
  ADD COLUMN match_method ENUM('email','manual','created') NULL AFTER lms_status,
  ADD COLUMN verified_at DATETIME NULL;

-- Richer, still secret-free log (G-6).
ALTER TABLE lms_sync_log
  ADD COLUMN capability  VARCHAR(30)  NULL AFTER operation,
  ADD COLUMN http_status SMALLINT     NULL,
  ADD COLUMN lms_errorcode VARCHAR(60) NULL,   -- Moodle errorcode only, never message bodies or debuginfo
  ADD COLUMN duration_ms INT UNSIGNED NULL,
  ADD COLUMN correlation_id CHAR(26)  NULL,     -- groups the calls of one operation
  ADD KEY idx_lms_sync_log_capability (capability, created_at);

-- Health history (pruned, decision C9).
CREATE TABLE IF NOT EXISTS lms_health_checks (
  id          BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  capability  VARCHAR(30) NOT NULL,
  checked_at  DATETIME    NOT NULL,
  ok          TINYINT(1)  NOT NULL,
  latency_ms  INT UNSIGNED NULL,
  message     VARCHAR(255) NULL,
  PRIMARY KEY (id),
  KEY idx_lms_health (capability, checked_at)
);

-- Aggregated statistics only: no names, emails or per-learner rows.
CREATE TABLE IF NOT EXISTS lms_metric_definitions (
  metric_key   VARCHAR(60)  NOT NULL,
  label        VARCHAR(120) NOT NULL,
  unit         ENUM('count','percent','grade') NOT NULL,
  period_rule  ENUM('as_of_fetch','in_period','rolling_30d') NOT NULL,
  source_kind  ENUM('reportbuilder','aggregate_function') NOT NULL,
  source_ref   VARCHAR(100) NULL,               -- report id or function name
  version      INT UNSIGNED NOT NULL DEFAULT 1,
  updated_by   BIGINT UNSIGNED NULL,
  updated_at   TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (metric_key)
);

CREATE TABLE IF NOT EXISTS lms_metric_snapshots (
  id              BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  metric_key      VARCHAR(60)  NOT NULL,
  definition_version INT UNSIGNED NOT NULL,
  period_start    DATE NULL,
  period_end      DATE NULL,
  dimension_key   VARCHAR(100) NOT NULL DEFAULT '',  -- '' = site total; else e.g. Moodle course id
  dimension_label VARCHAR(255) NULL,                 -- course name (not personal data)
  value           DECIMAL(18,4) NULL,                -- NULL only with status <> 'ok'
  status          ENUM('ok','failed') NOT NULL,
  fetched_at      DATETIME NOT NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_lms_metric_snapshot (metric_key, period_start, period_end, dimension_key, fetched_at),
  KEY idx_lms_metric_latest (metric_key, dimension_key, fetched_at)
);

-- Contact subscription queue: exactly as designed in the endpoint assessment §3 (email_hash UNIQUE, consent
-- version and time, status pending|processing|sent|failed|unknown|cancelled, attempts, next_attempt_at,
-- last_http_status, last_error). Created only in stage L5.

-- Permission for viewing Moodle metrics: Super Admin only (no portal scope), like enquiries.* in migration 030.
INSERT IGNORE INTO permissions (module, action, name, description) VALUES
  ('lms_reports', 'view', 'lms_reports.view', 'View TST LMS (Moodle) statistics');
INSERT IGNORE INTO role_permissions (role_id, permission_id)
  SELECT r.id, p.id FROM roles r JOIN permissions p ON p.module = 'lms_reports' WHERE r.slug = 'super_admin';
```

The permission statements follow the pattern of migration 030 (CODE). `PermissionCatalogue` gains module
`lms_reports` with an empty scope, so it can never be granted to, or take effect for, another role. Existing KPI
permissions (`reports.view` and others) are unchanged.

---

## 7. API contracts (PROPOSED)

### 7.1 Existing endpoints
- All `/api/lms/*` routes and response shapes stay exactly as they are (§1.1).
- `GET /api/lms/settings` gains nothing secret.
- `lms_enrollments` rows can now show `conflict` or `blocked_course_config`. React treats them like `unknown`: a
  "check in Moodle" state.

### 7.2 New endpoints (same `ApiResponse` envelope `{success, message, data}`)

| Method and path | Guard | Purpose |
|---|---|---|
| `GET /api/lms/capabilities` | `auth:super_admin` | List capabilities with state, test, health; never tokens |
| `PUT /api/lms/capabilities/{capability}` | `auth:super_admin`, `csrf` | Save `{enabled, token?, endpointUrl?, config?}`; blank token keeps the stored one |
| `POST /api/lms/capabilities/{capability}/test` | `auth:super_admin`, `csrf` | Read-only test (§4.1); no learner data |
| `GET /api/lms/health` | `auth:super_admin` | Current health and last 24 h history |
| `GET /api/lms/metrics?period=&from=&to=` | `auth` + `can('lms_reports.view')` (Super Admin) | Source-labelled Moodle metrics from snapshots |
| `POST /api/lms/metrics/refresh` | `auth:super_admin`, `csrf` | Queue a refresh (rate-limited: once per 10 min) |
| `GET /api/lms/enrollments/{code}/progress` | Existing enrolment view rules; Sales Agents refused | Per-learner progress (§4.4) |
| `GET /api/lms/subscriptions`, `POST …/{id}/retry`, `POST …/{id}/cancel` | `auth:super_admin` (+ `csrf`) | Stage L5 only |

`GET /api/lms/capabilities` (example `data`; values illustrative):
```json
{
  "environmentAllowed": false,
  "capabilities": [
    {
      "key": "reporting", "label": "Statistics (aggregated)", "state": "configured", "enabled": false,
      "adapterAvailable": true, "hasToken": true, "maskedToken": "••••••••a1b2", "keyReadable": true,
      "requiredFunctions": ["core_webservice_get_site_info", "core_reportbuilder_retrieve_report"],
      "missingFunctions": [], "lastTest": { "at": "2027-01-10T08:00:00Z", "ok": true, "message": "Connected (Moodle 5.0.x)." },
      "health": { "status": "disabled", "latencyMs": null, "pausedUntil": null },
      "blockedReason": "The server does not allow LMS traffic (LMS_INTEGRATION_ALLOWED is off)."
    }
  ]
}
```

`PUT /api/lms/capabilities/{capability}` refuses enabling (HTTP 422, field `enabled`) unless all of these hold:
- the adapter exists;
- `LMS_INTEGRATION_ALLOWED=true`;
- a token is stored and decryptable;
- the last test passed within 24 h with no missing functions;
- for `enrolment`, a `roleId` is configured and decision C2's account rule is set;
- for `subscription`, stage L5 is approved.

Saving a new token disables the capability and clears the test. Audit entries record field names only.

`GET /api/lms/metrics` (example `data`):
```json
{
  "source": { "system": "tst_lms", "label": "TST LMS (Moodle, tst.edu.vn)" },
  "metrics": [
    { "key": "moodle.accounts.total", "label": "Moodle learner accounts (tst.edu.vn)", "unit": "count",
      "value": 1234, "status": "ok", "fetchedAt": "2027-01-10T08:00:00Z", "definitionVersion": 1,
      "periodRule": "as_of_fetch" },
    { "key": "moodle.completions.by_course", "label": "Moodle course completions", "unit": "count",
      "status": "not_available", "reason": "No report is configured for this metric.", "value": null }
  ]
}
```
The platform's own analytics endpoints are unchanged. When they are later labelled, they gain
`source.system = "tst_platform"` as an added field, so existing consumers keep working.

### 7.3 Outbound request to Moodle (built only by `MoodleRestClient`)
```
POST https://tst.edu.vn/webservice/rest/server.php
Content-Type: application/x-www-form-urlencoded
Accept: application/json

wstoken=<capability token>&wsfunction=core_enrol_get_users_courses&moodlewsrestformat=json&userid=<id>&returnusercount=0
```
- Array parameters use Moodle's form encoding, for example `enrolments[0][roleid]=…&enrolments[0][userid]=…&enrolments[0][courseid]=…`.
- No token ever appears in a URL, a log, an exception message or a response to React.

### 7.4 Moodle response handling

| Moodle answer | Classification | Platform action |
|---|---|---|
| JSON without `exception`, expected shape | Success | Continue |
| JSON `null` from `enrol_manual_enrol_users` | Success, unconfirmed | Confirm by lookup (§4.3 step 5) |
| JSON `exception` with `errorcode` `invalidtoken` (seen LIVE) or an access/permission error | Definite; auth | Capability → `paused` (auth); Super Admin notified in the app (no email); no retries until re-tested |
| JSON `exception`, `wsnoinstance` / `wscannotenrol` / `wsusercannotassign` (B-3) | Definite; configuration | Row → `blocked_course_config`; no automatic retry |
| JSON `exception`, `invalidparameter` or other | Definite | Row → `failed`; manual retry after correction |
| JSON with an unexpected shape | Read: definite; write: ambiguous | Write → retry is lookup-first |
| Timeout after sending, 5xx, non-JSON | Read: definite; write: ambiguous (existing `LmsHttp` rules) | Enrolment: lookup-first retry; subscription: `unknown`, staff confirm |
| Failure before sending (DNS, refused, TLS) | Definite | Back-off retry (§9.3) |

---

## 8. Super Admin configuration screen (PROPOSED; extends Admin → LMS)

- **Where:** a new **Capabilities** tab, shown only to Super Admins. The existing four tabs are unchanged; the existing
  Connection tab keeps the base URL and becomes the `connection` capability.

```
Admin → LMS Integration → Capabilities
┌───────────────────────────────────────────────────────────────────────────────────────┐
│ ⚠ Server switch: LMS traffic is NOT allowed on this server (LMS_INTEGRATION_ALLOWED).  │
│   Capabilities can be configured and tested on staging only.                           │
├───────────────────────────────────────────────────────────────────────────────────────┤
│ Statistics (aggregated)        State: Configured   Health: —      [ Off ]  (disabled)  │
│   Token  ••••••••a1b2  [Replace token]   Test: ✓ 10 Jan 08:00, Moodle 5.0.x  [Test]     │
│   Reports: Moodle learner accounts → report 12 · New accounts → report 13 · …  [Edit]  │
│   Missing functions: none                                                    [Log ▸]   │
├───────────────────────────────────────────────────────────────────────────────────────┤
│ Enrolment hand-off             State: Available    Health: —      [ Off ]  (disabled)  │
│   Token  not set  [Add token]   Student role id: —   Account rule: find only (C2)      │
├───────────────────────────────────────────────────────────────────────────────────────┤
│ Learner progress               State: Available …                                       │
│ Course catalogue               State: Available …                                       │
│ Contact subscription           State: Unavailable: waiting for the plugin specification │
└───────────────────────────────────────────────────────────────────────────────────────┘
```

Rules:
- **Token fields** are write-only (`autocomplete="off"`, never pre-filled) and are cleared from React state after
  saving.
- **The On switch** is disabled with the reason shown until the server's enabling conditions (§7.2) are met. The server
  repeats every check; it never trusts the switch state sent from React.
- **Test** never sends learner data.
- **The log link** opens the existing Sync log filtered by capability.
- **The health badge** shows `healthy`, `degraded` (latency > 3 s or a failure in the last hour), `down`,
  `paused (auth)`, `paused (circuit)` or `disabled`.
- **The Statistics metrics** appear in a separate "TST LMS (Moodle)" section of React Analytics, Super Admin only,
  with the source line under each figure (§5.1).

---

## 9. Sync logs, errors, duplicates, retries and health

### 9.1 Logging
- **What is logged:** every outbound operation writes one `lms_sync_log` row with:
  - capability, operation, entity (enrolment code, learner code or metric key) and status;
  - Moodle `errorcode`, HTTP status, duration and correlation id;
  - a safe message (at most 255 characters).
- **What is never logged:** tokens, request bodies, Moodle `debuginfo`, response bodies, emails or phone numbers. The
  learner code identifies the learner.
- **Audit trail:** settings changes go to `ActivityLogger` with field names only (the existing pattern).
- **Retention:** sync log 365 days, health checks 90 days, metric snapshots kept, subscription rows per the retention
  policy. Owner decision C9, together with the pending retention policy.

### 9.2 Error handling
- Classification follows §7.4.
- Platform commerce never fails because of the LMS: payments and enrolments complete, and LMS work is queued.
- Messages to staff say what to do ("Check in Moodle whether … then Retry with confirmation").

### 9.3 Duplicate prevention and retries

| Capability | Duplicate prevention | Automatic retry |
|---|---|---|
| Identity | Unique keys on `lms_user_map` (existing); never more than one link per learner or Moodle account; more than one email match = conflict | Reads: yes |
| Enrolment | Unique `enrollment_id` and `external_ref` (existing); atomic claim; lookups before every write; Moodle keeps one enrolment per user and instance (B-4) | Before sending: back-off 1, 5, 30 min, 2 h, 12 h (maximum 5). Ambiguous: lookup-first retry. `conflict`, `blocked_course_config`, auth errors: never automatic |
| Reporting | Unique snapshot key; the refresh holds a lock row | Hourly; a failed run keeps the last good snapshot and marks it stale after 26 h |
| Progress | Server-side cache (15 min) | On next view |
| Subscription | `email_hash` UNIQUE + consent version (endpoint assessment §3) | Before sending: back-off; ambiguous: `unknown`, never resent automatically unless X1 proves idempotency |

Manual retry controls (existing pattern):
- Retry one row, or "Sync all".
- `unknown` and `conflict` need explicit confirmation that the state was checked in Moodle.
- Both are refused while the capability is paused.

### 9.4 Circuit breaker and health monitoring
- **Opening the circuit:**
  - 5 consecutive definite transport failures pause the capability for 15 minutes, doubling up to 4 h;
  - an auth failure pauses it until a Super Admin re-tests successfully.
- **While paused:** queued work waits; nothing is dropped.
- **`lms-health.php`** runs every 15 minutes and only while the capability is enabled. It makes one
  `core_webservice_get_site_info` call per distinct token, then:
  - records latency, release and missing functions;
  - raises an in-app notification (existing `NotificationService`; no email) on state changes: down, auth failure, a
    function that has gone missing, or a Moodle release change.
- **`GET /api/lms/health`** feeds the screen badge.

---

## 10. Security

| ID | Control | Status |
|---|---|---|
| SC-1 | Tokens stored encrypted (AES-256-GCM, `LMS_ENCRYPTION_KEY` in env), never returned to React (only `hasToken`, last 4), never logged, never in URLs (B-1), redacted from errors including URL-encoded form | Existing for one key; extended per capability (L1) |
| SC-2 | One Moodle service account and token per capability, each limited to the functions it needs (an "external service" with an allow-list), no site administrator account. Optionally restricted to the platform server's IP address and given an expiry date. Moodle's token settings offer both (UNVERIFIED on 5.0) | Needs X2 |
| SC-3 | Two locks: `LMS_INTEGRATION_ALLOWED` (env, default `false`) **and** per-capability enable after a passing test; mocks only in `testing`/`local` (existing guard) | L1 |
| SC-4 | Backend authorisation: settings, tests and health are Super Admin only; Moodle metrics need `lms_reports.view` (Super Admin only, no portal scope); progress follows existing enrolment view rules with Sales Agents refused; existing KPI permissions unchanged | L1/L3 |
| SC-5 | TLS verification on, no redirects, short timeouts (existing `LmsHttp`) | Existing |
| SC-6 | Strict response validation: ids must be positive integers, metric cells plain numbers, unexpected shapes rejected | L1 |
| SC-7 | Data minimisation: aggregates for statistics; per-learner calls only for a platform learner's own linked enrolment; no learner data in WeSafety browser storage | Design |
| SC-8 | No changes to Moodle accounts; no enrolment changes to `found_existing`; no unenrol (C3) | L1/L2 |
| SC-9 | Testing only with mocks and synthetic fixtures; live tests only on an approved staging LMS with dedicated test accounts and courses; never production learner data | All stages |
| SC-10 | Moodle `debuginfo` never stored or shown; staging should have debugging off for the integration account | L1 + X3 |

Residual risks (owners):
- L-02: Moodle 5.0 security support ended on 5 Oct 2026. The TST LMS administrator should confirm the exact version and
  plan an upgrade; the integration should not go live on an unsupported release without the owner accepting the risk.
- L-01: the subscribe endpoint's shared token is accepted in the query string. The administrator should harden it
  (endpoint assessment §6).
- L-07: TLS handshake retries.
- W-05: WeSafety's CDN libraries must be fixed (H7) before LMS figures are shown inside WeSafety (§11).

---

## 11. Dependencies and proposed resolutions

This plan avoids waiting on most earlier decisions by keeping LMS work away from the parts they affect. The owner
still decides each item; the "proposed resolution" is a recommendation.

| Dependency | Why it matters here | Proposed resolution for this integration | Still needs the owner |
|---|---|---|---|
| **KPI scope: K-01 / A1** (the KPI module `tst-kpi-module.js` holds unapproved write features; must not be edited) | The KPI module is one place Moodle metrics could appear | Show Moodle metrics first in a **separate Super Admin section of React Analytics** (L3). The KPI module is not touched until A1 is decided. After that, a read-only "TST LMS" panel calling `GET /api/lms/metrics` is added in its own stage (L4). The platform's existing "completion rate" gets a clearer label in the same stage | A1 (approve or restore the module); approve the label change |
| **WeSafety data storage: H3 / W-03** (WeSafety data only in the browser) | Per-learner LMS data must not live only in a browser | **Aggregates only** in WeSafety, fetched read-only from the PHP API, never persisted client-side, `no-store`. This works with any H3 choice. Per-learner training evidence waits for H3 option (b) or (c) | H3 before per-learner evidence |
| **WeSafety gate: H2** (no production WeSafety gate) | Showing LMS figures in WeSafety in production needs an authenticated gate | Until H2 exists, LMS figures appear only in the React portal | H2 |
| **Security: W-05 / H7** (CDN libraries with advisories in a Super Admin page) | The same page would hold LMS figures and a session that can reach LMS settings | WeSafety LMS panel only after H7; React portal unaffected | H7 |
| **Security: W-04** (vinext backend trusts injected identity headers) | Must never be the path to LMS data | LMS data flows only through the PHP API; the vinext backend is not used | None (rule recorded) |
| **Sales Agent scoping: G9** (1.3.14 S1 fix pending approval) | LMS enrolment lists and the new progress view must stay closed to agents | New endpoints follow the S1 rule; keep it | G9 |
| **Learner accounts: 1.3.13 rules, I-17** (`LEARNER_REGISTRATION_OPEN` default true) | Identity matching and any account creation | Find-only matching; no account creation (C2); recommend closing platform self-registration while `tst.edu.vn` is authoritative (I-17) | C2, I-17 |
| **Hosting and domains: D4, H1, H-06** | The production host must reach `tst.edu.vn`; Moodle may restrict tokens by IP | Health check from the production host on staging; give the administrator the server's outbound IP once known | D4/H1 |
| **Privacy notice and retention (1.3.8)** | Subscription consent and log retention | Reuse the website enquiry consent fields; retention per C9 | Notice wording; C9 |
| **Version control: H-03 / R6** | A multi-stage integration without Git is hard to review and roll back | Strongly recommended before L1 | R6 |

---

## 12. Missing interfaces: request to the TST LMS administrator

| ID | Request | Needed for |
|---|---|---|
| X1 | The source code (or a written specification) of `local/customuserview`, including `webhookgetresponse.php`: what `subscribe` does, success/error responses, idempotency, field formats, where contacts go (GetResponse?), how the token is issued and rotated (endpoint assessment §7A) | Subscription (L5), O1–O3 |
| X2 | Moodle **external services** with function allow-lists, a dedicated service account each (not an administrator), and a token per service: **Reporting** (`core_webservice_get_site_info`, `core_reportbuilder_list_reports`, `core_reportbuilder_retrieve_report`); **Identity and courses** (`core_user_get_users_by_field`, `core_course_get_courses_by_field`, `core_course_get_courses`); **Enrolment** (`core_enrol_get_course_enrolment_methods`, `core_enrol_get_users_courses`, `core_enrol_get_enrolled_users`, `enrol_manual_enrol_users`; *not* `enrol_manual_unenrol_users`, `core_user_create_users` or `core_user_update_users`); **Progress** (`core_enrol_get_users_courses`, `core_completion_get_course_completion_status`). With the capabilities each function declares (§1.5), IP restriction and expiry if available | L1 tests on staging, L2, L3, L6 |
| X3 | A **staging copy** of the LMS on the same Moodle version, with test courses, dedicated test learner accounts (invented details) and a way to reset them; debugging off for the service accounts | All live tests |
| X4 | Confirmation of the exact Moodle version and the upgrade plan (L-02); whether several accounts may share one email (B-9); email case handling | L2, risk sign-off |
| X5 | The **student role id**, and confirmation that each course the platform sells has an enabled manual enrolment method; the Moodle course ids for mapping | L2 |
| X6 | Completion tracking enabled, with completion criteria, in every course to be reported | L3, L6 |
| X7 | **Report builder custom reports** for the metric definitions in §4.5 (aggregated; audience = reporting service account only), with their ids; confirmation of which report sources and aggregations the site offers | L3 |
| X8 | Optional, recommended long-term: an aggregate-only function in a TST local plugin (e.g. `local_tstreports_get_summary(from, to)`) with exact definitions, including average course grade | Course performance; stable KPI contract |
| X9 | Expected request volume limits or maintenance windows | Scheduler settings |
| X10 | Optional: event observers in a TST local plugin (`\core\event\user_created`, `user_enrolment_created`, `course_completed`) sending signed webhooks | Near-real-time updates (a later stage; needs a public receiving route with signature and replay checks) |

---

## 13. Implementation stages

Each stage is separately approved, backed up, tested on an isolated database, and reported. Each one ends with every
capability off and is never deployed.

| Stage | Content | Needs before it starts | Exit criteria |
|---|---|---|---|
| **L0** (no code) | Owner decisions C1–C10; X1–X7 requested from the TST LMS administrator; Git (R6) recommended | This plan approved | Decisions recorded; requests sent |
| **L1 Foundation** | Migration 033 (additive); `LmsHttp::postForm()`; `MoodleRestClient` with error mapping; `LmsCapabilityService`; `LMS_INTEGRATION_ALLOWED`; `origin` rule in `reconcile()` (G-4); `conflict`/`blocked_course_config` states; health job; log columns and retention; Capabilities tab; synthetic `MockMoodle` fixtures | C1, C7, C9 | New unit tests (form encoding, token never in URL or logs, every §7.4 row, `null` success, two-lock refusal, `found_existing` never changed, conflict detection); existing 85 unit tests and LMS, security and browser suites unchanged; no outbound request in any test |
| **L2 Identity, courses, enrolment** | `MoodleLmsProvider` (find-only identity, course mapping, pre-checks, enrol, confirm) | L1; X2, X3, X5; C2, C3 | Mock tests for every §4.3 branch; on **staging only**, with test accounts: new enrolment, already-active, suspended (must become `conflict`, unchanged in Moodle), time-limited (unchanged), duplicate email, wrong token, timeout, retry. Moodle enrolments checked unchanged by the administrator |
| **L3 Reporting** | `MoodleReportAdapter` (R1), definitions, snapshots, `GET /api/lms/metrics`, `lms_reports.view`, separate "TST LMS (Moodle)" section in React Analytics (Super Admin) | L1; X2, X7; C4, C5, C6 | Mock tests (numeric validation, stale handling, `not_available`); staging figures agreed with the administrator against Moodle's own report screens; platform KPIs unchanged (1.3.6 KPI suites unchanged) |
| **L4 KPI module and WeSafety display** | Read-only "TST LMS" panels; platform metric source labels | L3; A1 (K-01); H2 and H7 for WeSafety | KPI and WeSafety suites unchanged except approved additions; no LMS data in browser storage |
| **L5 Contact subscription** | Queue, worker, consent gate (endpoint assessment §3) | L1; X1; O1, O2, privacy notice | Mock tests; staging tests with one agreed test contact: auth failure, duplicate, timeout, retry |
| **L6 Learner progress** | Per-learner progress on enrolment pages (§4.4) | L2; X6; G9 | Learner sees only their own; agents refused; "not available" when Moodle withholds |
| **L7 Production enablement** | Switch on capability by capability | All gates (G-series), Moodle version decision (L-02), D4/H1, owner's explicit approval per capability | Health green on production host; first-week review of logs |

---

## 14. Testing evidence for this stage (actual results)

| Check | Result |
|---|---|
| Preflight: git status | No repository (unchanged; H-03) |
| Preflight: files modified since the endpoint assessment closed (23 Dec 2026 15:10:50 +05:00) | None |
| Preflight: protected files | Migration 029 `a96615898f58a01a`, 031 `cfb8443ae6fef74f`, `tst-kpi-module.js` `b3ffa23c41f7f533`, `wesafety-platform-integrated.js` `4aacd723f761253d`: all unchanged (SHA-256 prefixes) |
| Preflight: migrations | 32 files, latest 032 (unchanged) |
| Preflight: shared databases (read-only `SELECT`) | `tst_partner_platform` 39 migrations, last 2026-12-21 11:26:47; `tst_partner_platform_test` 35, last 2026-11-15 20:00:19: unchanged, so database safety established |
| LMS unit tests (`node --test tests/lms-*.test.cjs`) | **8/8 pass** |
| All platform unit tests (`node --test tests/*.test.cjs`) | **85/85 pass** |
| Moodle 5.0 source verification | 16 core functions + 2 manual-enrolment functions + grade report functions present; behaviours B-1…B-8 read in the source files named in §1.6 |
| Requests to `tst.edu.vn` in this stage | **None** |
| Not tested (and why) | Any Moodle call with a token, enrolment, reporting, subscription, timeouts and retries against a real LMS: no staging LMS, no tokens, no test accounts (X2, X3). No code was written, so there is nothing new to test |

---

## 15. Status and decisions requested

**Status: PARTIALLY SUPPORTED.**
- Verified Moodle 5.0 interfaces exist for 7 of the 10 capabilities in §2: all except aggregated course performance,
  contact subscription (a custom plugin whose behaviour is unknown) and event-driven updates. Account creation is one
  of the 7, but it is not planned (C2).
- None of them is verified on `tst.edu.vn` yet.
- Contact subscription is blocked.
- The foundation (L1) can be built and tested with mocks now, with every capability off.

| ID | Decision | Recommendation |
|---|---|---|
| C1 | Architecture and principles (§3): PHP API as the single integration point, one adapter per capability, two locks, read-before-write, never change pre-existing Moodle records | Approve |
| C2 | May the platform create Moodle accounts when no match exists? | **No** for now: find-only; staff have accounts created in Moodle |
| C3 | What happens in Moodle when a platform enrolment is suspended or cancelled? | **Nothing automatic**; staff act in Moodle. (Alternatives: suspend `created` rows via API; unenrol: not recommended) |
| C4 | Reporting route | **R1** (report builder) now; ask for **R2** long-term |
| C5 | Where Moodle metrics appear first | Separate Super Admin section of React Analytics; KPI module after A1; WeSafety after H2 and H7 |
| C6 | Who sees Moodle metrics | Super Admin only (`lms_reports.view`, no portal scope); widen later by decision |
| C7 | Token storage | Encrypted in the database per capability (existing pattern) + environment master switch `LMS_INTEGRATION_ALLOWED`. This supersedes the endpoint assessment's environment-variable token proposal |
| C8 | Subscription | Unchanged: O1, O2 open; O3 reduced as in §1.7 |
| C9 | Retention | Sync log 365 days, health checks 90 days, metric snapshots kept (with the pending retention policy) |
| C10 | Dormant website Moodle client | Keep dormant, never wire; removal only in an approved clean-up |

**Next step proposed:** owner approval of this plan and C1–C10, the requests X1–X7 to the TST LMS administrator, and
then stage L1 (foundation with mocks, all capabilities off, no live requests).
