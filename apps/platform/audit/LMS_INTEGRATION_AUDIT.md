# LMS integration — source audit, changes and staging checklist

Date: 10 October 2026. Scope: the external-LMS integration of the TST Partner Platform (migration
016/017, `api/app/Services/Lms/*`, `LmsIntegrationService`, `LmsController`, `src/api/lms.ts`,
`src/hooks/useLms.ts`, `src/components/admin/lms/*`, course and enrollment services, learner portal).
No database was connected to for this audit; the local working-database facts come from the redacted
snapshot `audit/database-records.json`.

## Phase A — read-only audit

### Provider documentation and configuration

- **No LMS vendor API documentation exists** in the repository or next to it. The root `README.md`
  says twice that the provider adapter waits for that documentation, and `api/README.md` describes
  the `custom` provider as storing credentials with “no adapter until its API documentation is
  available”.
- `api/.env` holds only `LMS_ENCRYPTION_KEY` and `LMS_TIMEOUT_SECONDS` (key names checked; values
  not read). The address and API key are entered by the Super Admin and stored encrypted in `lms_settings`.
- The local working database has **no** LMS settings, course mappings, user mappings, LMS enrollments
  or sync-log rows (all five tables empty in the snapshot). The 13 local courses are the
  development catalogue.

### Flow as implemented

```
Staff create a course in TST (CourseService, local `courses` row: title, price, commission…)
        │  optional, Admin → LMS → Course mapping: GET /api/lms/courses (live list from the adapter)
        ▼  PUT /api/lms/courses/{course}/mapping  → lms_course_map (verified with getCourse)
Order placed (staff / sales agent)  ── sales orders reserve the seat as a PENDING enrollment
        │  payment recorded and confirmed (OrderService)  — unpaid: nothing reaches the LMS
        ▼  EnrollmentService::activateForOrder → enrollment ACTIVE → ActivityLog row
ActivityLog::insert → LmsIntegrationService::fromActivity (enrollment lifecycle actions only)
        │  DB::afterCommit — never inside the business transaction
        ▼  reconcile(enrollment):
   lms_enrollments row (unique per enrollment, ref tst-enrollment-{id}) claimed atomically
   course mapped?  no → status not_mapped
   ensureUser: lms_user_map → else findUserByEmail → else createUser (externalRef tst-student-{id})
   getEnrollment (lookup) → else enrollUser(user, course, ref)
   success → status enrolled + lms ids; LmsException → status failed + safe message
Suspended / cancelled → unenrollUser when supported; completed → LMS keeps its record
Learner portal → learnerAccess(): locked / unavailable / setting_up / ready (URL from the mapping)
Staff: Admin → LMS (overview, mappings, problems list, Retry, Sync all, sync log); Super Admin settings
```

### Classification

| Area | Status |
| --- | --- |
| Provider abstraction (`LmsProvider`, `supports()`), HTTP client with TLS verification and timeouts, secret redaction, encrypted API key | **Implemented**; real contracts **not connected**. |
| `custom` (TST LMS) adapter | **Missing by design**: no documentation. It cannot be enabled (`saveSettings` refuses). |
| `mock` adapter + fake LMS server | **Test-only**, refused when `APP_ENV=production`. It is TST's own fixture protocol, not a real LMS. |
| LMS course list for mapping, mapping with live verification, mapping-metadata sync, conflict and in-use protections | **Implemented** against the adapter interface; works with the mock only. |
| Course catalogue authority | **Incomplete for the stated goal.** The sellable catalogue is the local `courses` table, created by staff. The LMS is only consulted to *map* an existing TST course. The LMS title and status are stored in `lms_course_map` but not shown as authoritative in course screens. Unmapped courses can still be sold. |
| Paid-only LMS enrollment, after commit, idempotent claim, deterministic reference, lookup before enroll, honest failed / not_mapped states, staff retry and bulk sync, sync log | **Implemented**; exercised by `apilms.mjs` (76 checks) against the fake LMS. |
| Separation of commercial and LMS status | **Implemented**: `enrollments.status` (commercial) vs `lms_enrollments.status` (LMS); learner access requires `enrolled`. |
| Learning progress, quizzes, certificates from the LMS | **Not implemented** (no documented endpoints); local module progress was retired (017). The learner portal shows LMS access state only; certificates/progress come from TST's own completion status set by staff. |
| Mock data in course or enrollment flows | **None found.** No fallback to mock data when the LMS is unavailable: staff tools return 409 / 502 with the safe LMS error. |

### Defects found (not dependent on provider documentation)

| ID | Location | Defect |
| --- | --- | --- |
| L1 | `LmsIntegrationService::ensureUser()` | If the LMS account found by email is already linked to *another* TST learner, `INSERT IGNORE` silently skips (unique `lms_provider, lms_user_id`). The follow-up `SELECT` then returns nothing and the function returns `''`, so the enrollment is sent with an **empty LMS user id**. This is possible when a learner's email changes and another learner later uses the old address. |
| L2 | `reconcile()` + `MockLmsProvider::enrollUser()` / `getEnrollment()` | Success is not validated: any array returned by the adapter marks the counterpart `enrolled`. The mock even reports `status: 'active'` when the LMS response contains no enrollment. An existing LMS enrollment found by lookup is also accepted whatever its state. |
| L3 | `LmsHttp` + `reconcile()` (+ stale `processing` reclaim) | Timeouts and 5xx answers after an enroll request was sent are treated like definite failures. A Retry, Sync all or the 5-minute stale reclaim then calls `enrollUser` again. With a provider that has no reliable lookup (`getEnrollment`), that can create **duplicate LMS enrollments**. |

## Phase B — changes (contract-independent only)

No provider endpoint was implemented or invented: there is no documentation. Everything below works
through the existing internal `LmsProvider` interface and applies to any future adapter.

| Fix | Change |
| --- | --- |
| L1 identity conflict | `ensureUser()` rejects an LMS account without a usable id. It then re-reads the learner's mapping; if the account is already linked to another learner, it fails with an explicit, safe message naming that learner's code. It never enrolls under an empty or foreign account and never creates a second mapping. |
| L2 confirmation | `reconcile()` records `enrolled` only when the adapter reports a confirmed state (`active` / `enrolled`); the LMS enrollment id is stored when given. A lookup result that isn't confirmed (removed, cancelled) is ignored and a fresh enrollment is requested. `MockLmsProvider::enrollUser()` no longer assumes `active`; it returns only what the LMS said. |
| L3 ambiguity | `LmsException::$ambiguous`. `LmsHttp` sets it for state-changing requests (anything but GET) after a transport failure once the request was ready to send, on any 5xx, and on a non-JSON reply. Failures before sending, 4xx and 429 stay definite. |
| L3 handling | On an ambiguous enroll failure, an adapter **with** a reliable lookup → `failed` (every retry looks up before enrolling). **Without** a lookup → new status **`unknown`**, never resent automatically: events and *Sync all* skip it. An interrupted (stale `processing`) attempt without lookup is also parked as `unknown`. *Retry* on an `unknown` row returns 409 `lms_verification_required` unless staff confirm, after checking the LMS, that the learner is not enrolled. That confirmation is recorded in the activity log. |
| UI | Status “Needs verification”, a filter for it, and a confirmation dialog on both Retry buttons (Admin → LMS, enrollment page). The enrollment card's promise was corrected from “retrying never enrolls twice” to “automatic retries never resend an enrollment the LMS may already have”. |

**Migration `022_lms_unknown_status.sql`** (new; not applied anywhere) adds `unknown` to the end of
the `lms_enrollments.status` ENUM. It is non-destructive and the demonstrated requirement is
persisting the “do not resend” state. It **must be applied before the integration is switched on.**
Applied migrations were not edited.

Not changed: orders, payments, commissions, wallets, payouts, the paid-only trigger, after-commit
isolation, the claim and `tst-enrollment-{id}` reference, encryption, permissions, routes.

**Course authority — not implemented, decision needed.** Making the LMS the origin of the
sellable catalogue changes how staff create courses and what can be sold. Without a working
adapter it cannot be exercised either. Proposed, once the TST LMS API is documented:

1. With the integration on, new TST courses are created from an LMS course (“Import from LMS”). TST
   keeps price, commission and product settings; title, description and availability show from
   `lms_course_map`, with a stale-data note based on `last_synced_at`.
2. Unmapped courses, and courses the LMS reports missing or unavailable, cannot be sold or
   activated. This changes order behaviour and needs its own tests.
3. Progress, completion and certificates are read from the LMS when it documents such endpoints.

## Phase C — tests

| Test | Kind | Result |
| --- | --- | --- |
| `tests/lms-reconcile.test.php` (via `tests/lms-reconcile.test.cjs`) | Mocked, isolated: the real `reconcile()` against an in-memory database stand-in with migration 016's unique keys, plus an injected fake provider | **17/17**: confirmed success; unpaid never sent; not mapped; unconfirmed reply (with and without lookup); ambiguous timeout (unknown, no automatic resend, verified retry); ambiguous with lookup (no duplicate); definite failure and retry; removed LMS enrollment ignored; repeated events; in-flight claim; stale claim with and without lookup; link by email; identity conflict; account without id; no secrets in the log |
| Mutation check (scratch) | Each fix reverted in a scratch copy | **5/5 mutants caught** (L1, L2 response, L2 lookup, L3 unknown, L3 stale) |
| `tests/lms-http.test.cjs` + `tests/lms-http-fixture.php` | Mocked integration: the real `LmsHttp` against a loopback fake HTTP server | **6/6**: POST timeout ambiguous / GET not; 5xx ambiguous on POST only; 4xx and 429 definite; refused connection definite; non-JSON ambiguous on POST only; API key redacted |
| `apilms.mjs` section 9b (outside the repo; 10 checks added; fake LMS gained `noConfirm` / `apply` failure modes) | Mocked end-to-end with the database and the fake LMS server | **Written, not run**: it needs the approved reset of `tst_partner_platform_test` |

**No test ran against a real LMS.** There is no real adapter, credentials or documentation.

## Phase D — staging checklist (approved LMS credentials)

Preconditions, none of which exist yet:

- TST LMS API documentation;
- a non-production LMS tenant with test courses;
- approved test learner accounts;
- a staging TST with migrations through 022 applied;
- written approval to create enrollments for those test learners only.

| # | Check | Pass when | Result | Evidence |
| --- | --- | --- | --- | --- |
| S1 | Documentation reviewed | Base URL, auth, course list (pagination, search, availability), course detail, user lookup / creation, enrollment create / lookup / remove, idempotency key support, error and rate-limit format are all documented | ☐ | doc version |
| S2 | `custom` adapter | Implements only documented operations (`supports()` false otherwise); unit tests use recorded sandbox responses | ☐ | |
| S3 | Settings | https address, key stored encrypted, test connection passes; key in no response or log | ☐ | |
| S4 | Courses | Live list incl. empty catalogue and pagination; outage shows an error, never cached or mock data | ☐ | |
| S5 | Mapping | Map, refresh, missing course flagged; duplicate mapping refused | ☐ | |
| S6 | Learner identity | Existing test learner linked by email; new one created once; email conflict → explicit failure | ☐ | |
| S7 | Paid enrollment | Payment confirmed → LMS confirms → `enrolled` with LMS id; visible in the LMS UI | ☐ | LMS screenshot / id |
| S8 | Unpaid | Pending order → nothing in the LMS | ☐ | |
| S9 | Failures | Definite error → `failed`, retry works; ambiguous → `failed` + lookup, or `unknown` without lookup; never a duplicate in the LMS | ☐ | |
| S10 | Suspend / cancel | Removed in the LMS when supported, otherwise logged for manual action | ☐ | |
| S11 | Bulk sync | Run only on test learners; skips `unknown` | ☐ | |
| S12 | Finances untouched | Ledger checksum identical before and after the LMS operations | ☐ | |
| S13 | Secrets | API key absent from responses, activity log, sync log, PHP log | ☐ | |
| S14 | Course authority | Decision above implemented and tested, or explicitly deferred | ☐ | |

**Unverified provider details (all of them):**

- `testConnection`, `listCourses` (pagination, filters, availability), `getCourse`, `getCourseUrl`;
- `findUserByEmail`, `createUser`;
- `enrollUser` (and whether `externalRef` makes it idempotent), `getEnrollment`, `unenrollUser`;
- progress, completion, quiz and certificate endpoints (not in the interface yet);
- the authentication scheme, rate limits and error format.
