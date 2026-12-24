# Stage 1.3.7 — Public Website Integration Audit: Audit Report

| | |
|---|---|
| Stage | 1.3.7 Public Website Integration Audit |
| Date | 2026-12-20 |
| Type | **Audit only.** No application code, configuration or data was changed. |
| Environment | Code review of `apps/website` and `apps/platform`, plus live checks on a local, throwaway stack: MariaDB database `tst_audit_p137`, the PHP API, Vite and the Node gateway, with the website served from its current build. Nothing deployed; no production system, database or credential touched. Test data was backed up and the stack removed (section 12). |
| Final status | **READY WITH WARNINGS** (section 13) |

## 1. Summary

1. **No website form reaches a backend today.** All eight forms are frontend-only. Each one builds an email draft for the visitor's own mail program, addressed to `sales@tst.edu.vn` or `support@tst.edu.vn`. Nothing is sent, stored, or passed to a CRM. The pages say so ("No message has been sent"). This was confirmed in Microsoft Edge: each form was submitted, no API or off-site request was made, and no database row changed.
2. **Account creation happens in two separate systems:**
   - The website's **Log in** button opens the platform's common `/login`. That page offers platform learner and affiliate sign-up.
   - The NEBOSH registration page and certificate check send visitors to TST's existing **Moodle site at `tst.edu.vn`**. Its own account sign-up requires email confirmation.
   - Neither path is connected to the website.
3. **The platform already has most building blocks:**
   - a staff CRM (leads, follow-ups, activities, conversion to learners);
   - learner and affiliate self-registration with a sign-up limit;
   - an email outbox with retries;
   - Origin checks, CSRF protection and server-side permissions.
4. **What it lacks is a public intake.** There is no anonymous enquiry endpoint and no table for website submissions. There is no way to create an unassigned lead: even a Super Admin gets 403, because only sales agents can create leads. Duplicate checks run only within one agent's open leads. There is also no bot protection.
5. **Business decisions are needed first** (section 9):
   - The website footer links to an external CRM (**Base.vn**) as TST's internal CRM. Which CRM is the system of record must be decided before leads are routed anywhere, or TST will run two CRMs with duplicate records.
   - The platform is set up for Pakistan (PKR, Asia/Karachi, and "Pakistan" stored for every web sign-up). The website serves TST Vietnam, with VND and USD prices.
6. **Status: READY WITH WARNINGS.** There is no technical blocker. Implementation can start with storage, security and spam controls. Routing to a CRM, quotations and go-live wait for the owner decisions and for the production hosting configuration, which earlier stages already recorded as blocked.

## 2. Scope, method and restrictions honoured

**The brief's eight audit areas, and where each is covered:**

| Area | Section |
|---|---|
| Registration and account creation | 4.2, 5.1, 6 |
| Course enquiry and quotation | 4.1 |
| Contact and callback | 4.1, 7 |
| Lead storage and CRM | 5.2, 8 |
| Email notifications | 5.3 |
| API endpoints, tables, validation | 5 |
| Spam, rate limits, input security | 6 |
| Existing functionality and integrations | 3, 6 (F-items) |

**Method:**

- **Code tracing:** every form handler in `apps/website/dist/*.js`, every form in the 970 built HTML pages, the gateway `apps/website/local-server.cjs`, and the platform routes, services and migrations.
- **Live checks on the throwaway stack:**
  - an **API probe** with 30 checks, all confirmed;
  - a **browser probe** that submitted all eight forms in Edge;
  - the website's own self-checks (`verify*.cjs`).

**Restrictions honoured:**

- Audit only.
- No production data touched; nothing deployed.
- No form deleted or replaced; no service created.
- Test data backed up, then the environment cleaned up.
- No internal API detail, credential or personal data is exposed in this report. The mailboxes named are the ones already published on the website.

## 3. Existing website architecture

### 3.1 Build

`apps/website` is a **static, bilingual site**, Vietnamese by default with English under `/en/`. It is built by Node scripts (`build-seo.cjs`, `build-i18n.cjs`, …) into `dist/`:

- 970 HTML pages;
- 55 local JavaScript files;
- no third-party scripts and no analytics or trackers.

Page content is rendered in the browser by `app.js` and section scripts such as `community.js`, `network.js`, `careers.js` and `course-checkout.js`. Browser storage holds only grid/list view preferences.

### 3.2 Serving (one origin)

The local gateway serves everything from **one origin**:

- `/api/*` goes to the PHP API;
- the WeSafety shell (`/dashboard` and related routes) is served to a verified Super Admin only;
- the React portal pages (`/login`, `/student/*`, `/affiliate/*`, `/admin/*`, …) go to Vite;
- everything else is the static website.

So website pages could call the API **same-origin**, with no CORS and with shared cookies. **Production hosting is not defined in the repository** (an open item from Stage 1.3.5). Whether the website and platform will share an origin in production is unknown (D4).

### 3.3 Systems the website links to

| Target | Where | Purpose |
|---|---|---|
| `/login` (platform) | Header on every page (1,002 links) | Common sign-in. `/login` offers `/student/register` and `/affiliate/register`. |
| `https://tst.edu.vn/...` (**Moodle**: `/login/signup.php`, `/courseregistration.php`, `/login/forgot_password.php`, `/mod/customcert/verify_certificate.php`) | NEBOSH registration page, certificate check | Existing learner accounts, course registration and certificates. |
| `https://login.base.vn/...` ("CRM ↗"), `https://xspace.base.vn/` ("XSpace ↗") | Footer, "Internal platforms" | Staff tools: Base.vn appears to be TST's current CRM. |
| `mailto:sales@tst.edu.vn`, `support@tst.edu.vn`, country mailboxes | Forms, contact blocks | Where all form drafts go. |
| WhatsApp / Zalo (`wa.me/…`, `zalo.me/…`) | Contact blocks | Chat; no form. |
| `/dashboard` (WeSafety shell) | "Client access" dialog, safety-culture demo link | Opens only for a Super Admin (F4). |

### 3.4 Prepared but not connected

| Item | State |
|---|---|
| `apps/website/server/moodle-client.mjs` | A server-side Moodle REST client. It is not part of `dist/`, not used anywhere, and not deployed. It overlaps the platform's LMS integration (F9). |
| NEBOSH eight-step draft form (`nrForm()` in `nebosh-registration.js`) | The code is present and covered by `verify-registration.cjs`, but the page no longer renders it. The live page is a three-step guide to the Moodle site (F5). |
| Course checkout payments (OnePAY, PayPal, bank transfer) | Labels only. Per `PLATFORM_INTEGRATION.md` there is no merchant configuration, no order API and no payment capture. The checkout ends in an email draft. |

## 4. Form-by-form integration status

### 4.1 Website forms

All rows were verified in Edge with the browser probe (`website-forms-results.json`):

- The "Requests sent on submit" column counts real HTTP requests only; a `mailto:` hand-off to the visitor's mail program is not counted.
- Database row counts were identical before and after all submissions, for `users`, `students`, `sales_leads`, `customers`, `support_requests`, `mail_outbox`, `user_activity_logs` and `orders`.

| # | Form | Pages (VI + EN) | Fields | On submit | Destination | Requests sent on submit | Stored? | Status |
|---|---|---|---|---|---|---|---|---|
| 1 | Contact / enquiry (`#enquiry-form`, `app.js`) | `/contact/` | Name, work email, organisation, role, country + phone, service, message, consent | Shows the email text with **"No message has been sent"**, an "Open email application" link and a copy button | `sales@tst.edu.vn` | **0** | No | Frontend-only |
| 2 | Classroom course interest (`#tst-course-interest`, `community.js`) | `/course-calendar/` | Course, month, location, name, email, notes | Opens a `mailto:` draft straight away | `sales@tst.edu.vn` | **0** | No | Frontend-only |
| 3 | Course registration / **quotation** (checkout dialog `#co-form`, `course-checkout.js`, on 501 pages) | Course pages | Course, format, currency, displayed fee, name, email, country + phone, preferred date, payment method, optional company invoice (company, tax code, address, invoice email), GWO WINDA ID, note | Two steps, then a `mailto:` draft. No payment, order or invoice. NEBOSH courses go to the NEBOSH page instead. | `sales@tst.edu.vn` | **0** | No | Frontend-only |
| 4 | Become a consultant (`#network-application`, `network.js`) | `/consultants/` | Name, email, organisation/role, location, specialism, experience, availability, profile URL, message | Shows the email text with "No application has been sent" | `support@tst.edu.vn` | **0** | No | Frontend-only |
| 5 | Become a partner (same form) | `/partners/` | as 4, with audience and market | as 4 | `support@tst.edu.vn` | **0** | No | Frontend-only |
| 6–8 | HSE careers: candidates, employers, experts (`#ca-enquiry`, `careers.js`) | `/hse-careers-candidates/`, `-employers/`, `-experts/` | Name, email, phone, location, role, experience or company, profile/CV **URL**, arrangement, skills, pay, deadline (no file upload) | `mailto:` draft, plus the status "Email draft prepared" | `support@tst.edu.vn` | **0** | No | Frontend-only |
| — | NEBOSH registration | `/nebosh-registration/` | **No form rendered** | Guide with links: create an account on `tst.edu.vn` (email confirmation), log in, register | Moodle (`tst.edu.vn`) | — | Not by the website | Handoff to the existing system |
| — | Callback request | — | **Does not exist** | Phone contact is only via WhatsApp/Zalo links; there are no `tel:` links | — | — | — | Missing (M9) |
| — | Filters (course calendar, directories, careers) | several | Search filters | Filter the page in the browser | — | 0 | No | Not a submission |
| — | WeSafety product demo (`#pd-form`, `product-demos.js`) | software pages | Sample register | In-memory demo record | — | 0 | No | Not a lead form |

### 4.2 Registration and account creation

| Path | System | Verification | Notes |
|---|---|---|---|
| Website **Log in** → `/login` → **`/student/register`** | Platform (`POST /api/auth/register`) | **None**: the account is active and signed in at once (verified) | Sends a welcome email only if mail delivery is on. Stores country "Pakistan" for everyone (verified). Duplicate email → "An account with this email already exists." |
| `/login` → **`/affiliate/register`** | Platform (`POST /api/affiliates/register`) | Account starts **pending** until staff approve | Shares the sign-up limit with learners. |
| NEBOSH page → `tst.edu.vn/login/signup.php` | **Moodle** (external, existing) | Email confirmation (as the website describes it; the external site was not contacted from the test machine) | A separate account database. |
| Staff create learners (`POST /api/students`) and sales conversion | Platform | Staff-controlled | Always creates the login account too. Conversion matches an existing learner by email or phone first. |

There is no website-specific registration. A visitor can end up with **two TST accounts**, one on the platform and one on Moodle. The platform's LMS sync matches Moodle users **by email** before creating one (`LmsIntegrationService`). However, the platform has **no Moodle adapter yet**: its only real provider, "custom", is waiting for API documentation (F9).

## 5. API and database dependencies

### 5.1 Public platform endpoints (no sign-in)

| Endpoint | Purpose | Protection | Verified |
|---|---|---|---|
| `GET /api/health` | Health | Returns `status` and `database` only | Yes |
| `GET /api/settings/public` | Public settings | Returns platform name, organisation name, registration switches, maintenance flag and reset availability only | Yes |
| `GET /api/auth/password-policy` | Password rules | — | Yes |
| `POST /api/auth/login` | Sign-in | Throttles: 5 failures per email, 20 per IP, per 15 minutes | Earlier stages |
| `POST /api/auth/register` | Learner sign-up | Origin allow-list; validation; `signupThrottle` (20 sign-ups per IP per hour, shared with affiliates); registration switch; maintenance mode | Yes |
| `POST /api/affiliates/register` | Affiliate application | as above; starts pending; terms required | Yes (limit shared) |
| `POST /api/auth/forgot-password`, `/reset-password` | Password reset | Same answer whether or not the account exists; single-use token | Yes |
| `POST /api/referrals/track`, `GET /api/referrals/lookup` | Affiliate link clicks | De-duplicated per visitor cookie and capped per IP hash; unknown codes store nothing | Yes |

**Not present:** any endpoint for enquiries, contact, quotations, callbacks or applications. `POST` to `/api/leads`, `/api/enquiries`, `/api/contact`, `/api/quotes`, `/api/public/leads` and `/api/website/enquiry` → **404** (verified).

### 5.2 CRM, learners and support (staff side)

| Item | What exists | Relevance to website intake |
|---|---|---|
| `sales_leads` (migrations 002, 012) | uuid, owning agent (nullable), course (nullable column), name, email, phone, `phone_key` (last 10 digits), source, status pipeline, expected value (PKR), follow-ups, assignment fields, soft delete. Source list already includes **`Website`**. | The natural destination for sales enquiries. |
| `POST /api/sales/leads` | Requires `leads.create` **and** the sales-agent role (`SalesService::agentId`). A Super Admin gets **403** "Only sales agents can use the Sales portal." (verified). A course is required. | Cannot take website leads: there is no unassigned creation and no public route. |
| Duplicate rule (`SalesLeadService::rejectDuplicate`) | Refuses only when **the same agent** has an **open** lead with the same `phone_key`. | Too narrow for website leads: no email match, no cross-agent match, no match to learners. |
| Staff assignment (`POST /api/sales-leads/{id}/assign`, `leads.assign`) | Reassigns an existing lead, including an unassigned one. | Reusable for a website-enquiry inbox. |
| Lead conversion (`SalesLeadService::convert`) | Matches an existing learner by email, then by phone; otherwise creates the learner with an account. | Already avoids duplicate learners. |
| `students` | Unique email; always linked to a user account in current code. | Learner records stay unique. |
| `customers` (002) | Legacy table; not involved in website flows. | — |
| `support_requests` (018) | Needs a signed-in requester (`requester_user_id NOT NULL`, `auth` + `csrf`). | Not usable for anonymous contact. |

### 5.3 Email

- **Infrastructure:**
  - `mail_settings`: a single row; SMTP password stored encrypted; off by default.
  - `mail_outbox`: idempotent `event_key`, retries, failure categories.
  - `database/send-mail.php` worker and `database/mail-readiness.php` check.
- **Templates:** `password_reset`, `welcome`, `invitation`, `support_confirmation`, `notification_digest`, `notification`, `test`. There are **no templates** for an enquiry acknowledgement or a staff alert for a new website enquiry.
- **While delivery is off, emails are dropped, not held** (`MailOutbox::queue` returns early). Verified: no welcome email and no password-reset email were queued. The forgot-password answer still says a link may be emailed.

### 5.4 Required additions (for the implementation stage; nothing created now)

| Addition | Purpose |
|---|---|
| **One** public endpoint, e.g. `POST /api/public/enquiries`, with a `formType` field (contact, course interest, quote, consultant, partner, careers ×3) | One intake service in the existing API, not a new backend. Validation per form type mirrors the website fields. |
| Table `website_enquiries` | The durable record of every submission, whatever CRM is chosen. Columns: uuid, form type, language, page, name, email, phone, `phone_key`, organisation, country, website course reference, optional platform `course_id`, validated payload, consent time and text version, status (new, linked, spam, closed), `lead_id`, `student_id`, IP hash, user agent, processed by/at. |
| `SalesLeadService::createFromWebsite` (or similar) | Creates an **unassigned** lead with source `Website`. Matches by email and `phone_key` across **all** open leads and learners. Appends an activity to an existing lead instead of creating a duplicate. |
| Website course mapping (`website_course_map`, or the existing `config/course-platform-map.example.json` moved into the database) | Maps about 160 website catalogue items to platform courses. The lead course becomes optional when no mapping exists. |
| Public-submission rate limiter | Counts per IP and per email (pattern of `login_attempts`). |
| Permissions such as `enquiries.view` / `enquiries.manage`, or reuse of `leads.view` / `leads.assign` | Staff inbox access under the Stage 1.3.4 model. |
| Mail templates `enquiry_acknowledgement`, `enquiry_staff_alert` | Visitor confirmation (short, without echoing the message) and staff alert. |

## 6. Security findings

Severity is for **opening a public intake**. Today's website sends nothing, so it is not exposed to these risks yet.

| # | Severity | Finding | Evidence | Recommendation |
|---|---|---|---|---|
| S1 | **High** | **No bot protection anywhere.** No CAPTCHA, honeypot or minimum fill time, in the platform or the website. A sign-up **without an Origin header** (a script) is accepted. | Code search; API probe | Before any public intake: honeypot field, minimum fill time, per-IP and per-email limits. Optionally a CAPTCHA, which is an owner decision (D5): third party and privacy notice. |
| S2 | **High** (deployment) | **All visitors share one client IP.** `TRUSTED_PROXY` is unset, so the API records the gateway's address for every request. Per-IP limits then become site-wide: after **20 sign-ups in an hour from anyone, everyone gets 429** (verified). One bot could block all sign-ups, and later all enquiries. A forged `X-Forwarded-For` is correctly ignored, because the gateway overwrites it (verified). | API probe | Define the production topology (D4). Set `TRUSTED_PROXY` to the real proxy. Keep the "overwrite, don't append" behaviour. This is open item D13 from Stage 1.2. |
| S3 | Medium | **Account enumeration.** Learner sign-up and the affiliate application reply "An account with this email already exists." Forgot-password is uniform (good). | API probe | Return a neutral answer, and email the address owner instead. Weigh this against usability. |
| S4 | Medium | **No email verification for learner self-registration.** The account is active and signed in at once (verified), so typos and fake addresses become accounts. The Moodle site asks for email confirmation. | API probe | Add verification before marketing or transactional email is relied on. |
| S5 | Medium | **Email is silently dropped while delivery is off.** Acknowledgements and staff alerts would be lost. | API probe; `MailOutbox::queue` | Store every enquiry in the database first. Configure and monitor SMTP before go-live. Alert staff in-app, not only by email. |
| S6 | Low | **Markup in names is stored as typed** (`<b>x</b>` accepted). Safe today because the React screens escape output. | API probe | Escape in every email template and export, with the CSV formula guard (missing in the React audit-log export, Stage 1.3.6 W6). Optionally reject `<` and `>` in public name fields. |
| S7 | Low | **Personal data handling.** The email drafts keep data out of TST systems, but there is no consent record and no retention control. The privacy policy is generic ("retained as necessary"). | Code; privacy page | When intake goes live: consent timestamp and text version, retention periods, a privacy-notice update, and handling of CV links (D7). |
| S8 | Low | **The public footer advertises staff tools** (Base.vn CRM login and XSpace under "Internal platforms"). | Built pages | Move staff links into the staff portal. |
| S9 | Info (good) | Unsafe cross-origin requests are refused (403, verified). Staff writes need CSRF. CRM endpoints need sign-in and permissions (anonymous → 401, verified). Public settings and health expose no secrets. Referral tracking stores nothing for unknown codes. Over-long fields are rejected (verified). | API probe | Keep these when adding the intake. |
| S10 | Info | The local gateway serves website pages without a CSP or other security headers; the API sets strict ones. | Gateway code | Part of the production web-server configuration (blocked since Stage 1.3.5). |

**Existing-functionality findings (not security):**

| # | Finding | Evidence |
|---|---|---|
| F1 | **The contact page throws `coPhoneFields is not defined` 10 times on load.** `app.js` renders it before `course-checkout.js` defines the function. A later re-render makes the form work, but the site's own `verify.cjs` fails on the same error. | Browser probe; `website-verify-baseline.txt` |
| F2 | **4 of the website's 14 self-checks fail** (stale): `verify.cjs` (F1), `verify-seo.cjs` (expects 144 routes, finds 252), `verify-i18n.cjs` (hreflang expectation) and `verify-registration.cjs` (stub predates the NEBOSH script). 10 pass. | `website-verify-baseline.txt` |
| F3 | **Canonical, `og:url` and hreflang URLs point to a preview host** (`…chatgpt.site`), 6,794 times. A go-live SEO item. | Built pages |
| F4 | **Dead ends for clients:** "Client access → Open WeSafety" and the safety-culture demo link open `/dashboard`. Anonymous visitors are sent to `/login`, and only a Super Admin can open it (verified: 302 → `/login`). | Gateway; curl |
| F5 | The NEBOSH eight-step draft is dead code, and `PLATFORM_INTEGRATION.md` still describes it as the public preview. | Code; browser |
| F6 | **Two learner-account systems** (platform and Moodle) are offered to visitors without explanation. | Section 4.2 |
| F7 | **Regional mismatch.** The platform defaults to PKR (courses, orders, payments, wallets), the Asia/Karachi timezone and country "Pakistan" on sign-up. The website serves Vietnam, with VND/USD prices and Vietnamese by default. | Migrations; config; API probe |
| F8 | **No catalogue mapping.** The website lists about 160 catalogue items (59 global courses, 67 short courses, 25 catalogue entries, plus programmes); a production platform starts with an **empty** catalogue. | Data files; seeder |
| F9 | **Duplicate LMS service risk.** `apps/website/server/moodle-client.mjs` would duplicate the platform's LMS integration, and the platform has no Moodle adapter yet. | Code |

## 7. Missing functionality

| # | Missing | Needed for |
|---|---|---|
| M1 | A public intake endpoint | All eight forms |
| M2 | Storage for submissions, with consent and status | All forms; audit trail |
| M3 | Unassigned lead creation and duplicate matching across agents and learners | Contact, course interest and quotation into the CRM |
| M4 | A staff inbox for website enquiries, with assignment | Sales and support follow-up |
| M5 | Email: SMTP configuration (owner), acknowledgement and staff-alert templates | Confirmations |
| M6 | Abuse controls for anonymous submissions, plus correct client IP | Any public form |
| M7 | Website → platform course mapping | Leads with a course; quotations |
| M8 | Learner email verification; country from input, not hard-coded; neutral duplicate message | Registration |
| M9 | Callback requests: none exist | Optional; adding fields changes the design (owner decision) |
| M10 | Quotation persistence, with authoritative pricing in the chosen currency | Quotations (payments stay out of scope until merchant configuration exists) |
| M11 | Consent records, retention and deletion | Privacy compliance |

## 8. Avoiding duplicate leads and customers (rules for implementation)

1. **One intake, one record.** Every submission is stored once in `website_enquiries`, idempotent on a client-generated submission id, so a double click or retry does not create two records.
2. **Match before create.** Normalise the email (lower case, trimmed) and the phone (`phone_key`, as the CRM already does). Then:
   - an **open lead** with the same email or phone, for any agent → link the enquiry and add an activity;
   - an **existing learner** → set `student_id` and create a lead only for a new course interest;
   - otherwise create **one unassigned** lead with source `Website`.
3. **One CRM of record (D1).** If Base.vn stays the sales CRM, the platform must not also become a second lead list. It would store enquiries and forward them (export or API), or the owner moves sales to the platform CRM.
4. **One learner identity.** Keep the platform's email-unique learner rule and the LMS sync's "match by email before creating". Do not deploy the website's separate Moodle client (F9).
5. **Non-sales forms are not leads.** Consultant and partner applications and careers posts are stored as enquiries of their own type for support or HR. They are never turned into CRM leads or affiliate accounts. "Become a partner" is a business partnership, not the affiliate programme (D6).

## 9. Decisions needed from the owner

| # | Decision | Blocks |
|---|---|---|
| **D1** | **CRM system of record:** the platform CRM (`sales_leads`) or Base.vn (linked from the website as TST's CRM), and how the other one is fed | Step 3 |
| **D2** | **Learner accounts:** where the website sends new learners (platform portal or Moodle at `tst.edu.vn`), and how the two relate | Step 7 |
| **D3** | **Region and currency:** platform PKR / Karachi / "Pakistan" versus Vietnam with VND/USD (quotes, expected value, sign-up country) | Steps 6–7 |
| **D4** | **Production domains and hosting:** website domain, platform domain, same origin or not, reverse proxy address (for `TRUSTED_PROXY`, CORS, cookies) | Step 1 and go-live |
| **D5** | **Spam protection:** self-contained (honeypot, timing, limits) or a third-party CAPTCHA | Step 1 |
| **D6** | **Routing per form:** sales, support or HR mailboxes and inboxes; whether applications and careers posts are stored in the platform (personal data, CV links) or stay email-only | Steps 2–4 |
| **D7** | **Privacy:** consent wording, retention periods, privacy-policy update | Go-live |

## 10. Recommended implementation sequence and effort

Effort is engineering days for one developer familiar with the codebase. Each step is a separate, approved stage with backups, tests and a report, as in Stages 1.3.1–1.3.6.

| Step | Work | Depends on | Effort |
|---|---|---|---|
| 0 | Owner decisions D1–D7 | — | (owner) |
| 1 | **Abuse groundwork:** production topology plan and `TRUSTED_PROXY`; public-submission rate limiter (per IP and per email); honeypot and minimum fill time; request size limits | D4, D5 | 1.5–2 |
| 2 | **Intake storage and API:** `website_enquiries` migration (created, not applied to production); `POST /api/public/enquiries` with per-form validation, consent and audit log; Origin allow-list kept | D6 | 3–4 |
| 3 | **CRM linking without duplicates:** unassigned `Website` leads; email and phone matching across all open leads and learners; activity instead of duplicate; staff "Website enquiries" inbox in the React admin with assignment (existing `leads.assign`) and permissions | D1 | 4–6 |
| 4 | **Website wiring:** the eight forms post to the endpoint with the same fields and design. The email draft stays as a fallback if the API is unavailable. Bilingual success and error messages. Fix the contact-page script order (F1) and the stale self-checks (F2). | Steps 2–3 | 2–3 |
| 5 | **Email:** SMTP set up by the owner; acknowledgement and staff-alert templates; in-app staff notification; tests | Step 2 | 1.5–2 |
| 6 | **Course mapping and quotation requests:** mapping table and staff screen; quotation enquiries with course, format and currency (no payment) | D3 | 2–3 (plus staff data entry) |
| 7 | **Registration alignment:** country from input; email verification; neutral duplicate message; the website's account links per D2 | D2, D3 | 2–5 |
| 8 | **Testing and security review:** API, browser, abuse and regression suites, as in earlier stages | all | 3–4 |
| | **Total** | | **about 19–29 days** (4–6 weeks for one developer) |

**Not included:**

- payment gateway integration (no merchant configuration exists);
- a Moodle adapter for the platform (needs Moodle API access and a token);
- a Base.vn integration, if D1 chooses it (needs Base.vn's API documentation and credentials);
- SEO and content fixes (F3);
- production web-server configuration (blocked since Stage 1.3.5).

## 11. Blockers and warnings

| # | Type | Item |
|---|---|---|
| B1 | Blocker for **go-live** (not for starting) | Production hosting and domains are undefined (D4; carried over from Stage 1.3.5). Rate limiting is not effective until `TRUSTED_PROXY` matches the real proxy (S2). |
| B2 | Blocker for **CRM routing** (step 3) | D1: which CRM is the system of record. |
| W1 | Warning | No bot protection exists (S1). The intake must not be opened without step 1. |
| W2 | Warning | Mail delivery is off by default, and messages are dropped while it is off (S5). |
| W3 | Warning | Regional defaults (F7) and the missing catalogue mapping (F8) affect quotes, leads and sign-ups. |
| W4 | Warning | Two learner-account systems (F6) and a duplicate Moodle client (F9). |
| W5 | Note | Existing website defects F1–F5 were recorded and left unchanged (audit only). |

## 12. Evidence, test-data backup and clean-up

**Evidence** is in `docs/architecture/phase-1-3-7-audit-evidence/`:

| File | Content |
|---|---|
| `api-probe-results.json` | 30 checks, all confirmed |
| `website-forms-results.json` | 8 forms submitted in Edge, the NEBOSH page, the home and `/login` links, database counts before and after |
| `website-verify-baseline.txt` | The website's own self-checks: 10 of 14 pass |
| `screenshots/` | Contact result, checkout, consultant form, NEBOSH page |
| `p137-api-probe.cjs`, `p137-browser-probe.cjs` | The probes. They refuse non-loopback addresses and any database other than the throwaway one. |

**What happened during the live checks:**

- The first API run had two checks that did not match my expectation: I had expected welcome and password-reset emails to be queued.
- The code shows that the outbox drops them while delivery is off, so the checks were corrected to the real behaviour.
- The database was then reset and the probe re-run from a clean state.
- The browser probe was also corrected twice before its final run: once to stop counting a `mailto:` hand-off as a network request, and once for the NEBOSH page, which no longer renders a form.

**Test data backup:** `backups/phase-1.3.7-audit-2026-12-20/test-data-export.json` (SHA-256 `576c94c81e38…`, recorded in `MANIFEST.sha256`).

- It holds the records the audit created in the throwaway database: 21 user accounts, 20 learner records, sign-up activity, and confirmation that no lead, outbox or referral rows exist.
- It was exported with safe columns only: no password hashes, tokens or session data.

**Clean-up:**

- PHP, Vite and the gateway stopped.
- The throwaway database and its user dropped.
- MariaDB stopped.
- The temporary secrets file deleted.
- The scan for secret values, password hashes and session tokens across the evidence and the backup found none.

**Files changed:** no application file. New files: this report, the evidence folder and the backup folder.

## 13. Final status

**READY WITH WARNINGS.**

- **Technically**, the platform can host the website integration without a new service. It already has authentication, permissions, a CRM, learner records, an email outbox and throttling patterns. The missing parts are well defined (sections 5.4 and 7).
- **Before implementation:** the intake must not go live before the abuse controls (step 1) and the production topology (D4).
- **Before routing leads to a CRM:** the owner must choose the CRM of record (D1).

The audit stops here and awaits approval.
