# Stage 1.3.11 — Email Notifications & Enquiry Workflow: Implementation Report

**Date:** 21 December 2026
**Scope:** website enquiries (Stages 1.3.8–1.3.10) now notify the right staff in the platform and by email, through the platform's existing notification and email pipeline.
**Final status:** PASS WITH WARNINGS (see §7 and §10)

## 1. Summary

New website enquiries, assignments and status changes now notify the people who handle them. A new enquiry notifies the Super Admins. An assignment notifies the sales agent who owns the lead. Closing or reopening notifies the other Super Admins. Each event creates an in-app notification and, where email is on, an email.

Nothing new was built for sending. The events use the existing chain: audit event → `NotificationService` → `EmailNotifier` → `mail_outbox` → `api/database/send-mail.php`. Queueing, retries, backoff, failure logging, the delivery log and manual retry all come from that existing code.

No visitor data appears in any notification or email: no name, email, phone, organisation, course or message. They carry only platform data: the enquiry and lead numbers, type, office, currency, time and staff names. The recipient opens the enquiry or lead in the platform, where permissions are checked again.

Before an email is sent, the platform checks again that the recipient still handles that enquiry.

Every new automated check passed. All regression results are reported in §6.3. No real email was sent: every delivery went to a fake mail server on 127.0.0.1, and every account used a reserved `.invalid` address.

Nothing was deployed. The public intake stays switched off. No production database or credential was touched.

## 2. The workflow

| Event | Who is notified (in-app) | Email (if email is on and the person's switch allows it) | Template |
|---|---|---|---|
| New website enquiry stored | The office's enquiry team: active Super Admins. The team is narrowed by `ENQUIRY_NOTIFY_VN` / `ENQUIRY_NOTIFY_PK` if those are set. | Super Admin switch "Affiliates & agents" (on by default), capped at 30 per person per hour | `enquiry_received` |
| Enquiry assigned (new lead) | The sales agent who now owns the lead, and only that agent | Agent switch "Transactional emails" (**off by default**) | `enquiry_assigned` |
| Enquiry linked to an existing lead | The agent who owns that lead | Same | `enquiry_linked` |
| Enquiry closed | The office's enquiry team, except the person who closed it | Super Admin switch "Affiliates & agents" | `enquiry_closed` |
| Enquiry reopened | The office's enquiry team, except the person who reopened it (shown as a warning) | Same | `enquiry_reopened` |
| Marked as spam | Nobody | — | — |
| Duplicate, repeated submission, honeypot hit | Nobody (no new enquiry) | — | — |

- **Who is never told.** Admin, Support, Finance, Marketing, affiliates, learners and other sales agents. The enquiry permissions are Super-Admin-only, so only Super Admins and the owning agent are told.
- **Close and reopen do not reach agents.** Only unassigned enquiries can be closed or reopened (Stage 1.3.9 rule), so no agent is involved in those events.
- **Where notifications appear.**
  - Super Admins: the "Partner Network" tab, opening `/enquiries?enquiry=<id>`.
  - Agents: the "Leads" tab, opening `/sales-agent/leads?lead=LD-…`. The enquiry page itself remains Super Admin only.
- **Checked again before sending.** If a Super Admin loses the role or is deactivated, or a lead is moved to another agent, a queued email is skipped with the reason `not_entitled`. It is not sent and not retried.
- **Notification status in the enquiry drawer.** The Super Admin's enquiry drawer has a new **Notifications** section (from `GET /api/enquiries/{id}`). For each recipient it shows:
  - the event, recipient name and role (never an address);
  - in-app status: delivered or read, with times;
  - email status: queued, retrying, sent, failed, skipped, scheduled or digest, with attempts, next attempt, sent time and reason.

## 3. Requirements traceability

| # | Requirement | How it is met | Evidence (§6) |
|---|---|---|---|
| 1 | Notify Super Admin of a new website enquiry | `EnquiryIntakeService::submit` → `EnquiryNotifications::received()` (audit event `enquiries.received`, no IP or user agent) → in-app and email | Suite B, C |
| 2 | Notify the assigned Sales Agent | `enquiries.assigned` audit event → owning agent only; separate wording for a new lead and for a linked existing lead | Suite D |
| 3 | Notify relevant staff on close / reopen | `enquiries.status` → the office team, except the actor; spam notifies nobody; every status change is reported | Suite E |
| 4 | Use the existing PHP email infrastructure | Same pipeline and same `mail_outbox`, worker, SMTP transport, delivery log and retry endpoint; no new service, table, endpoint or permission | Suite C, F, G |
| 5 | Queue, retries, failure logging | Existing `MailOutbox`: retries after 1, 5, 15 and 60 minutes, at most 5 attempts. Permanent failures stop. Unconfirmed deliveries are never resent. Failures are logged with masked addresses. Manual retry adds up to 3 more attempts. | Suite F, G |
| 6 | Prevent duplicate notifications | Unique in-app key per recipient and event; unique email key per recipient and event; atomic claim in the worker; intake de-duplication; concurrent assignment protected by a row lock | Suite H |
| 7 | Configurable email templates | `api/config/enquiry_mail.php`: wording per language (English and Vietnamese) and per-office overrides. Checked by `EnquiryMailTemplates::problems()`, with a built-in English fallback. | Unit test, Suite J |
| 8 | Vietnam and Pakistan workflows | Per-office team (`ENQUIRY_NOTIFY_VN` / `_PK`), email language (`ENQUIRY_EMAIL_LANGUAGE_VN` / `_PK`), local time zone (Asia/Ho_Chi_Minh, Asia/Karachi) and currency | Suite J |
| 9 | Record notification status and timestamps | Existing tables (`notifications`, `mail_outbox`, `notification_email_events`) record status and times. Shown per enquiry in the API and the drawer. | Suite M, browser |
| 10 | Permissions and privacy | Platform data only. Recipients come from roles and lead ownership, checked again before sending. The status list shows names only. Enquiry details stay Super Admin only (403 for everyone else). | Suite B–D, I, M |

## 4. Changes

### 4.1 New files

| File | Purpose |
|---|---|
| `apps/platform/api/app/Services/Enquiries/EnquiryNotifications.php` | Recipients per event, office team, the email events and hourly cap, the send-time recipient check (`entitled()`) and the per-enquiry status list (`statusFor()`) |
| `apps/platform/api/app/Services/Mail/EnquiryMailTemplates.php` | Builds the five enquiry emails from the config: language, office time zone, placeholder whitelist, validation and built-in English fallback |
| `apps/platform/api/config/enquiry_mail.php` | Editable wording: English and Vietnamese, type and office labels, date formats, per-office overrides |
| `apps/platform/tests/enquiry-notifications.test.php` + `.cjs` | Unit checks for the templates (18) |
| `scripts/test-enquiry-notifications-phase1311.cjs` | End-to-end suite: real API servers, real mail worker, fake SMTP and siteverify (111 checks) |

### 4.2 Changed files (all backed up first; see §8)

| File | Change |
|---|---|
| `api/app/Services/NotificationService.php` | Routes the three enquiry audit events to `EnquiryNotifications`; new `enquiry` group (Super Admin "Partner Network" tab, agent "Leads" tab); links for both portals |
| `api/app/Services/Mail/EmailNotifier.php` | Enquiry notifications use their own templates. Emails are queued only for Super Admins and agents, only for configured events, and only if the person's email switch is on. Each email carries its recipient rule. |
| `api/app/Services/Mail/MailOutbox.php` | Just before sending, an enquiry email whose recipient no longer qualifies is skipped (`not_entitled`, permanent, its data wiped). `not_entitled` counts as skipped; the SMTP category `recipient` still counts as failed. |
| `api/app/Services/Mail/NotificationEmailSchedule.php` | The same recipient check for emails held for digests or quiet hours |
| `api/app/Services/Mail/MailTemplates.php` | Hands the five enquiry templates to `EnquiryMailTemplates`; the email frame can be shown in Vietnamese. Output of every existing template is byte-identical (Suite N). |
| `api/app/Services/Enquiries/EnquiryIntakeService.php` | `store()` returns the new id (null for duplicates and repeats); `submit()` notifies only for a newly stored enquiry. A notification failure never changes the visitor's answer. |
| `api/app/Services/Enquiries/EnquiryService.php` | `show()` adds the `notifications` field (additive; the existing response structure is unchanged) |
| `api/app/Services/Enquiries/EnquirySettings.php` | Documentation only |
| `api/config/app.php` | Per office: `timezone`, `email_language`, `notify`; new `enquiries.notifications` (`email_events`, `max_received_emails_per_hour`). The public website config still exposes only its earlier fields. |
| `api/.env.example` | Documents the six new settings; drops the old "no email is sent" note |
| `src/api/enquiries.ts`, `src/components/super-admin/enquiries/EnquiryDrawer.tsx` | Type and drawer section for the notification status |
| `src/components/super-admin/enquiries/AssignEnquiryDialog.tsx` | Wording: the dialog said no email is sent; it now says the agent is notified according to their settings |
| `scripts/test-enquiries-phase138.cjs`, `scripts/test-enquiry-admin-phase139.cjs`, `scripts/test-enquiry-admin-browser.cjs` | Three old checks asserted "nobody is notified" or "No email". They now assert the new rule: only Super Admins and the owning agent are told, and no visitor data is included. The browser suite also checks the drawer's Notifications section. |

No database schema change, migration, endpoint, permission or dependency was added.

### 4.3 Security-related changes

1. **Recipient restriction.** Recipients come only from role, status and lead ownership in the database, never from the request. Staff without enquiry permissions are never recipients.
2. **Check before sending.** The recipient is checked at queue time, when a held email is scheduled, and just before sending. A recipient who lost the role, was deactivated or no longer owns the lead is skipped, and the stored email data is wiped.
3. **Data minimisation.** Notifications, emails, queued parameters and the audit event contain platform data only.
   - The `enquiries.received` audit event stores no IP address or user agent.
   - The staff member's closing reason is not copied into notifications.
   - The status list shows names and roles, never addresses.
   - Every case is tested, including a phishing-style message.
4. **Anti-phishing.** Email links are built only from the configured platform address (`APP_FRONTEND_URL`) and a path the platform chooses. Visitor text never reaches an email, so no visitor-supplied link can.
5. **Injection safety.** Template values are HTML-escaped, line breaks are removed from subjects (no header injection), and values are limited in length. Placeholders are whitelisted; an unknown placeholder is reported and falls back to safe built-in wording.
6. **Flood limit.** At most 30 "new enquiry" emails per Super Admin per hour (configurable). Past the limit, the in-app notification still arrives. The limit is logged once per person per hour, without addresses.
7. **Failure isolation.** A failing notification or email never changes the visitor's 202 answer and never rolls back an assignment or status change. Failures are logged without visitor data.

## 5. Configuration (defaults; nothing to set for the current behaviour)

| Setting | Default | Meaning |
|---|---|---|
| `ENQUIRY_EMAIL_EVENTS` | `received,assigned,closed,reopened` | Which events also send email (in-app is unaffected) |
| `ENQUIRY_EMAIL_MAX_PER_HOUR` | `30` | "New enquiry" emails per Super Admin per hour |
| `ENQUIRY_EMAIL_LANGUAGE_VN` / `_PK` | `en` / `en` | Email language per office (`en` or `vi`; a Vietnamese text set is included) |
| `ENQUIRY_NOTIFY_VN` / `_PK` | empty | Super Admin account emails for that office's team. Empty, or no active Super Admin listed, means every active Super Admin. |
| `api/config/enquiry_mail.php` | shipped wording | Subjects, lines and notes per language; per-office overrides |

Email is sent only while email delivery is on in Settings → Email. The public intake (`PUBLIC_ENQUIRIES_ENABLED`) stays `false`.

## 6. Tests (actual results)

### 6.1 Unit

| Test | Result |
|---|---|
| `apps/platform/tests/enquiry-notifications.test.php`, run directly with XAMPP PHP | **18 passed, 0 failed** |
| Platform unit runner (`node --test tests/*.test.cjs`) | **83 passed, 0 failed** (82 from Stage 1.3.10, plus the new wrapper test for the file above) |
| TypeScript (`tsc --noEmit`) | **OK** |

The 18 template checks cover:
- **Validation:** the shipped template file passes `problems()`.
- **Rendering:** all 5 templates, in English and Vietnamese, for both offices.
- **Local time:** 07:05 UTC is shown as 14:05 in Vietnam and 12:05 in Pakistan.
- **Links:** built only from the platform address; an outside path is refused.
- **Safety:** HTML is escaped; subjects cannot inject mail headers; visitor data never appears.
- **Configuration:** a per-office override and a wording edit both take effect.
- **Error detection:** `problems()` reports a missing template, an unknown placeholder, a bad language and a bad time zone.
- **Fallback:** built-in English is used for a missing template, an unsupported language and an empty file.
- **Existing frame:** the English email frame is unchanged.

### 6.2 New end-to-end suite — `scripts/test-enquiry-notifications-phase1311.cjs`

**Setup.** Everything ran on loopback against one throwaway `tst_*` database with `APP_ENV=testing`:
- six local PHP API servers, configured as main, extra, regional, hourly cap, email events and team fallback;
- the real mail worker `send-mail.php`;
- a fake SMTP server on 127.0.0.1. Per recipient it can accept, defer (451 after the message), refuse (550, or 450 at the recipient stage) or drop the connection;
- a closed local port, for the outage test;
- a fake Turnstile siteverify.

Every account and visitor used a reserved `.invalid` address. The suite refuses to run unless the database name starts with `tst_` and the host is loopback.

| Section | Checks | Result | What it shows |
|---|---|---|---|
| A. Setup | 4 | 4 / 4 | Only `.invalid` addresses; mail points at 127.0.0.1 only |
| B. New website enquiry | 12 | 12 / 12 | One in-app notification and one queued email per active Super Admin; platform data only; the audit event stores no IP address or browser; Admin, agent and affiliate get nothing |
| C. Delivery | 9 | 9 / 9 | Sent once per Super Admin, to the right address. Message-ID is recorded and unique. Parameters are wiped after sending. Content and link are correct, with no visitor data. Running the worker again sends nothing. |
| D. Assignment | 10 | 10 / 10 | Only the assigned agent is told, in the Leads tab, with a link to their own lead. Email is off by default; with it on, one email is sent. A linked second enquiry is reported as such. |
| E. Close / reopen / spam | 11 | 11 / 11 | The team is told, except the person who acted. The closing reason is not copied. A repeat close is refused. Reopening is a warning. Spam notifies nobody. Agents are never told. |
| F. Temporary failures | 9 | 9 / 9 | Backoff of 1, 5, 15 and 60 minutes; failed after 5 attempts; the same Message-ID every time; masked logging; delivery log and manual retry are Super Admin only (others get 403); delivered once after a manual retry |
| G. Permanent failures | 7 | 7 / 7 | A 550 fails at once. A lost reply is "delivery unknown" and never resent. If the server is unreachable everything stays queued, then is delivered once. |
| H. Duplicates | 8 | 8 / 8 | Repeated submission, duplicate and honeypot: nothing new, and the visitor gets the same answer. Reprocessing the same event adds nothing. Concurrent intake, concurrent assignment (one wins, the other gets 409) and two workers at once (16 emails, each sent exactly once). |
| I. Permissions and privacy | 10 | 10 / 10 | Never Admin, Support, Finance, Marketing, affiliates, learners or other agents. A Super Admin who lost the role, or a lead moved to another agent: skipped at send time (`not_entitled`). A suspended Super Admin is excluded. Enquiry details return 403 to everyone but Super Admins. |
| J. Vietnam and Pakistan | 7 | 7 / 7 | Each office's team list is respected; a listed non-Super-Admin is ignored; falls back to all Super Admins; Vietnamese email with UTC+7 time; English with UTC+5 time |
| K. Preferences and limits | 8 | 8 / 8 | Email switch off: in-app only. Switched off after queueing: skipped. Quiet hours hold the email. The in-app and email switches are independent. `ENQUIRY_EMAIL_EVENTS` works. Hourly cap of 2: the third email is not queued, and the cap is logged once. Email delivery off: nothing queued. |
| L. Failure isolation | 4 | 4 / 4 | With notifications forced to fail (a test-only database trigger), the visitor still gets 202 and the assignment still succeeds. The failure is logged without visitor data. |
| M. Status in enquiry details | 8 | 8 / 8 | Sent, retrying, failed, delivery unknown, scheduled and read, each with its time; names and roles only, no addresses |
| N. Existing templates | 1 | 1 / 1 | All 8 existing email renderings are byte-identical to the pre-stage code |
| Cleanup | 3 | 3 / 3 | Data exported, then removed; mail settings restored; the only mail host used was 127.0.0.1 |
| **Total** | **111** | **111 / 111** | 1 observation (below) |

**Runs (all reported):**
- **Run 1:** 110 passed, 1 failed. The failure was a bug in the test, not the code: the read-status check picked the agent's "linked" notification on the same lead. The test now selects the notification by enquiry number. No product code changed.
- **Run 2:** 111 passed, 0 failed, 1 observation.
- **Final run** (inside the regression batch): **111 passed, 0 failed, 1 observation.** Evidence: `docs/architecture/phase-1-3-11-test-results.json`.

**Observation (existing behaviour, not changed).** A temporary 450 refusal at the recipient stage is marked failed (category `recipient`) after one attempt, not retried. See W7.

**Browser.** `scripts/test-enquiry-admin-browser.cjs` has two new checks and one updated check. All three passed in both runs:
- new: the drawer's Notifications section is present and says nobody has been notified yet;
- updated: the assign dialog now says the agent is notified according to their settings (it used to say "No email");
- new: after assignment, the section shows the agent was told in the platform, "not read yet", "No email" while their email is off, and no addresses.

### 6.3 Regression (all earlier suites, isolated test stacks)

All earlier suites were run against the workspace as it stands, including the outside changes in W1. They used throwaway stacks with their own `tst_*_p1311` databases and local ports 3151, 5151, 8151, 8153 and 8181.

| Suite | Result | Notes |
|---|---|---|
| Portal (1.3.5) | 65 / 0 | |
| Portal browser (1.3.5) | Run 1: 14 passed, 2 failed. Run 2: **19 / 0** | Run 1: the affiliate cross-portal step timed out. The dev server logged a front-end error (`display.theme` undefined). Rerun unchanged and passed; see W12 and W13. |
| Auth (1.3.4) / browser | 102 / 0; 27 / 0 | |
| Auth (1.3.3) / browser / migration | 74 / 0; 14 / 0; 13 / 0 | |
| Auth (1.3.2) / browser | 76 / 0; 9 / 0 | |
| Auth (1.3.1) / browser | 114 / 0; 35 / 0 | |
| Security | 124 / 0 | |
| Security phase 1 (with temporary Apache) | 255 passed, 0 failed, 4 warnings | Same 4 warnings as Stage 1.3.10 (W15) |
| Platform unit / TypeScript | 83 / 0; OK | |
| Website enquiries (1.3.8) | **128 / 0** | One check updated for the new notification rule (§4.2) |
| Enquiry administration (1.3.9) | **105 / 0** | One check updated (§4.2) |
| Enquiry administration browser (1.3.9) | Run 1: 61 passed, 1 failed. Run 2: **62 / 0** | Run 1: an unexpected 404 for `/api/culture/workspace`. This timing failure has been seen in earlier stages. Rerun unchanged and passed. The 2 new 1.3.11 checks and the updated assign-wording check passed in both runs. |
| Website forms (1.3.10) | **166 / 0** | |
| KPI module (1.3.6) | **47 passed, 2 failed** | Caused by the outside change to the KPI module (W1, W2). Passed 49 / 0 in Stage 1.3.10. |
| KPI module browser (1.3.6) | **70 passed, 4 failed** | Same cause. Passed 74 / 0 in Stage 1.3.10. |
| Website self-checks (14 scripts) | 10 pass; 4 fail as before | `verify.cjs`, `verify-seo.cjs`, `verify-i18n.cjs` and `verify-registration.cjs`, recorded as W2 in Stage 1.3.10. Exit codes are identical to 1.3.10. No website file changed in this stage. |

Before the runs, the earlier stages' evidence files in `docs/` were copied aside; afterwards they were restored byte-identical (296 files and 4 earlier backup exports). This stage's results are saved as `docs/architecture/phase-1-3-11-regression-<suite>.json`. First runs that were repeated carry the suffix `-run1`, and their reruns `-run2`.

## 7. Warnings, findings and owner decisions

**Needs attention before release**

- **W1. Changes by someone else, made while this stage was in progress (not part of this stage; origin unknown).** I did not modify these files.
  - **`apps/wesafety/public/tst-kpi-module.js`** (changed 21 Dec, 11:32 local time). The KPI module now writes data:
    - Employees: Add team member, Edit, Suspend / Activate, Reset password and Delete.
    - Affiliates: create, edit and status actions.
    - The approved Stage 1.3.6 design made the module read-only, apart from the monthly target.
    - The new actions call existing endpoints that are still gated on the server: `/api/team` (Super Admin plus `team.*`) and `/api/affiliates` (`affiliates.*` permissions). So this is a scope change, not an authorization bypass.
  - **`api/database/migrations/029_application_access.sql`** was edited twice (11:14 and 11:26), although it had already been applied in earlier stages.
    - Databases that already ran 029 will not run it again, so their schema can differ from a fresh install.
    - The 11:14 version broke fresh installs (`migrate.php` error 2014). The 11:26 version fixed that.
  - **`api/database/migrations/031_integrated_portal_catalogue.sql`** was added at 11:26. It adds `app_key`, `uuid` and scope columns to `applications` and inserts or updates the portal catalogue. It was not reviewed in this stage; it applied without error to every test database.
  - **Owner decision:** confirm who made these changes, then approve or revert them.
- **W2. KPI regression failures: 6 checks, all caused by W1.** The same suites passed 49 / 0 and 74 / 0 in Stage 1.3.10.
  - API suite (2 checks): the module writes to `/api/team` and `/api/affiliates`, beyond the monthly target.
  - Browser suite (4 checks):
    - the sidebar order of the eight modules changed;
    - the Employees summary tiles no longer read as the API totals;
    - the employee directory rows no longer read as the API rows;
    - create, edit, suspend, delete and reset controls now appear on Employees.

  These need an owner decision under W1. Either the change is reverted, or it is approved and the KPI suites are updated. This stage did not change the KPI module or its tests.

**Behaviour to confirm (owner decisions)**

- **W3. Agents' enquiry emails are off by default.** An agent's enquiry email follows their "Transactional emails" switch, which is off by default. Until an agent turns it on, they are told in the platform only. Changing the default would also affect the agent's other transactional emails.
- **W4. Super Admins have no dedicated switch for enquiry emails.** Enquiry emails follow the existing "Affiliates & agents" switch. Turning that off also stops affiliate and agent emails. A separate switch needs a small settings change in a later stage.
- **W5. Two scheduled jobs are missing from `api/deploy/crontab.txt` (pre-existing).**
  - `schedule-notifications.php` releases emails held for quiet hours or digests. Without it they are never sent. The in-app notification still arrives.
  - `purge-enquiries.php` enforces the Stage 1.3.8 retention period. Without it, retention never runs.
  - Both need adding to the server's scheduled jobs when deployment is approved.
- **W6. Quiet hours always use Pakistan time (pre-existing).** `NotificationSchedulePolicy` works out quiet hours in Asia/Karachi for every user, so Vietnam staff's quiet hours are 2 hours off. The times inside enquiry emails use each office's own time zone.
- **W7. A temporary refusal at the recipient stage is treated as permanent (pre-existing; seen in suite G).** A 4xx reply at RCPT, such as 450, marks the email failed after one attempt. The Super Admin can retry it from the delivery log. Changing this would mean changing the shared SMTP transport, which was out of scope.
- **W8. The Vietnamese text is a draft.** It needs review by a native speaker before `ENQUIRY_EMAIL_LANGUAGE_VN=vi` is set. The default stays English.
- **W9. Two delivery limits (existing design, kept).**
  - An email whose delivery cannot be confirmed (the connection was lost after sending) is never resent automatically, so it cannot arrive twice. It can be retried by hand.
  - If the process stops between saving the event and queueing the email, that email copy is lost. The in-app notification remains.
- **W10. Past the hourly cap, new-enquiry alerts are in-app only.** After 30 "new enquiry" emails per Super Admin per hour, the rest are in-app only, with no catch-up digest. Hitting the limit is logged once per person per hour.
- **W11. Templates are edited in a file, not an admin screen.** They live in `api/config/enquiry_mail.php`, so a wording change needs a deployment. The mail worker builds each email when it sends it, so the web server and the scheduled worker must use the same configuration files.

**Test-run notes (no action needed for this stage)**

- **W12. An existing front-end crash was seen once.** In the first portal-browser run, the dev server logged `Cannot read properties of undefined (reading 'theme')`. It came from the sales-agent shell (`src/routes/sales-agent._shell.tsx:13`, `src/components/sales-agent/useSalesPreferences.ts:72`). Neither file has changed since 1 November 2026. The likely cause is settings data without a `display` block. Recommend a small fix in a later stage.
- **W13. Timing flakes.** The first portal-browser run and the first enquiry-administration browser run (an unexpected 404 for `/api/culture/workspace`) failed. Both passed when rerun unchanged. Both runs are reported in §6.3.
- **W14. Website self-checks.** The same 4 scripts fail as in Stage 1.3.10 (W2 there).
- **W15. Security phase 1 has 4 warnings, the same as Stage 1.3.10.** They are local-only: the session cookie has no Secure flag over local HTTP, and Apache serves `/start-dev.cjs`, `/apps/website/local-server.cjs` and `/package.json` in the local folder layout.
- **W16. Measures taken only inside the tests.**
  - Public intake was switched on only inside throwaway local test servers.
  - Mail settings pointed at the fake SMTP server only in the test databases, and were restored before those databases were dropped.
  - The test runs added lines to the shared development log `api/storage/logs/php-error.log`. These lines hold masked addresses only and no visitor data.

**Owner decisions in one place.**
1. The outside changes (W1, W2).
2. The agent email default (W3).
3. A dedicated Super Admin enquiry-email switch (W4).
4. Adding the two scheduled jobs on deployment (W5).
5. Vietnamese wording review (W8).
6. Who is on each office's team (`ENQUIRY_NOTIFY_VN` / `_PK`; empty means every active Super Admin).

## 8. Backups

- **Changed files:** `backups/phase-1.3.11-enquiry-notifications-2026-12-21/files/`, with `MANIFEST.sha256`. It holds 16 files, all verified OK. To restore, copy them back over the workspace.
- **New files** (§4.1) can be removed to roll back. No schema change, so there is no database rollback.
- **Test data export:** `backups/phase-1.3.11-enquiry-notifications-2026-12-21/test-data-export.json` (synthetic data from the end-to-end suite).
- **Regression exports:** `backups/phase-1.3.11-enquiry-notifications-2026-12-21/regression-exports/`. The earlier stages' own exports and evidence were restored byte-identical after the regression runs.

## 9. Restrictions

| Restriction | Status |
|---|---|
| Do not create another email service | Kept: existing pipeline only |
| Do not expose enquiry details to unauthorised recipients | Kept: Super Admins and the owning agent only, platform data only, checked again before sending (Suites B, I) |
| Do not send real emails during testing | Kept: a fake SMTP server on 127.0.0.1, `.invalid` addresses only |
| Do not enable public intake | Kept: `PUBLIC_ENQUIRIES_ENABLED=false`; it was switched on only inside throwaway local test servers, as in Stage 1.3.8 |
| Do not deploy to production | Kept: nothing deployed; no production database or credential touched; `apps/platform/api/.env` not modified |
| Back up changed files | Done (§8) |

## 10. Final status

**PASS WITH WARNINGS.**

**What passed:**
- All 10 requirements are implemented on the existing notification and email pipeline, with no new email service, schema, endpoint, permission or dependency.
- Every new automated check passed: 18 template checks, 111 end-to-end checks and 3 browser checks.
- All earlier suites pass, with three exceptions:
  - the 6 KPI checks broken by the outside change in W1 (not caused by this stage);
  - the 4 website self-checks that already failed before this stage;
  - two first-run timing failures, which passed when rerun unchanged.

**What was kept to:**
- No real email was sent.
- The public intake stays off.
- Nothing was deployed.
- No production database, credential or `.env` file was touched.

**Before production:**
- resolve W1 and W2;
- decide W3–W5 and W8;
- add the two scheduled jobs (W5) when deployment is approved.

**Test environment cleaned up:**
- every test server started for this stage was stopped;
- the five test databases and their accounts were dropped;
- the temporary secrets files were deleted.

The backup manifest re-verified OK (16 files).

Work stops here, pending approval of this stage.
