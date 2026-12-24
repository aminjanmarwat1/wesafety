# Stage 1.3.10: Public Website Forms Integration — Implementation Report

| | |
|---|---|
| Date | 2026-12-21 |
| Scope | Connect the eight existing public website forms to the central enquiry intake built in Stage 1.3.8 (`POST /api/public/enquiries`), with Cloudflare Turnstile, the honeypot, consent and the approved privacy notice, without enabling the intake anywhere real. |
| Environment | Local, throwaway test stacks only: MariaDB databases `tst_web_p1310`, `tst_auth_p1310`, `tst_kpi_p1310`, `tst_enq_p1310`; PHP built-in servers; Vite; the website's dev gateway; a temporary Apache on 8181; headless Microsoft Edge. Nothing was deployed, no production data or credentials were touched, no email was sent. |
| Status | **PASS WITH WARNINGS** (§11) |

## 1. Summary

1. **All eight forms can now send to the central enquiry inbox:** Contact, Course interest, Course registration / quotation, Become a Consultant, Become a Partner, and the three HSE Careers forms (candidates, experts, employers). Every enquiry arrives as **new and unassigned**. The website never creates a CRM lead, a learner account or an email.
2. **Off until the owner switches the intake on.** The forms ask the server for their settings (new read-only `GET /api/public/enquiries/config`). They switch to online sending **only** when the server reports that the intake is switched on, fully configured and has a Turnstile site key. In every other case they keep today's email-draft behaviour, unchanged. The intake stays **off** by default (`PUBLIC_ENQUIRIES_ENABLED` unset), so the live website is unchanged until the blockers in §10 are cleared.
3. **One shared module, existing pages untouched.** A new script, `dist/enquiry-forms.js` (with `enquiry-forms.css`), adds the online parts to each form when the page renders: consent, privacy notice, TST office (market), honeypot, Turnstile widget, sending, success and error states. The forms' own scripts (`careers.js`, `community.js`, `network.js`) are **byte-identical**. `course-checkout.js` and `app.js` received two small fixes (§8).
4. **Spam protection:** Cloudflare Turnstile on every form, verified **only on the server** (the secret never reaches the browser; the page receives the public site key from the server). Honeypot field `website` on every form. Per-IP, per-contact and site-wide rate limits (Stage 1.3.8) with a clear "try again after hh:mm" message.
5. **Privacy:** the draft privacy notice with its version, a required enquiry consent and a separate, optional, unticked marketing consent. CV and profile links are no longer collected online (owner decision D7 is still open). Requests carry no cookies. Answers contain no submitted data. Nothing is kept in browser storage.
6. **Tests, all actually executed:**
   - New browser and API suite: **166/166** (final run, on the final code). §7.1 lists all seven runs, including three that failed:
     - run 1: a mistake in the test script;
     - run 3: a real layout defect, found by the suite and fixed;
     - run 4: stopped by machine load.
   - New website self-check: **400/400**.
   - New PHP unit test: **16/16**.
   - Earlier-stage regression suites: **all pass on their final runs: 1,425 checks** plus a clean TypeScript build. Two suites failed once under heavy machine load and passed when re-run unchanged (§7.3, W1).
   - Website self-checks, re-run on the final code: unchanged at 9 of 13 pre-existing, with the same 4 stale failures. The new self-check passes, so 10 of 14.

## 2. Forms integrated

| # | Form (page) | Form element | Enquiry type | Market (TST office) | Currency |
|---|---|---|---|---|---|
| 1 | Contact enquiry (`/contact/`, `/en/contact/`) | `#enquiry-form` | `contact` | "TST office" select, suggested from the country (Pakistan → `pk`, otherwise `vn`) | market default (VND / PKR) |
| 2 | Course interest (`/course-calendar/`) | `#tst-course-interest` | `course_interest` | select, suggested from the location (Pakistani city names → `pk`) | market default |
| 3 | Course registration / quotation (dialog on course pages, e.g. `/global-courses/…`) | `#co-form` | `quotation` | follows the chosen currency: PKR → `pk`; VND / USD → `vn` | VND, USD or PKR (PKR added online) |
| 4 | Become a Consultant (`/consultants/`) | `#network-application` (`data-network-type=consultant`) | `consultant` | select, suggested from the location | market default |
| 5 | Become a Partner (`/partners/`) | `#network-application` (`partner`) | `partner` | select, suggested from the location | market default |
| 6 | HSE Careers form 1 — candidates (`/hse-careers-candidates/`) | `#ca-enquiry` (`data-kind=candidates`) | `careers_candidate` | select, suggested from the location | market default |
| 7 | HSE Careers form 2 — experts (`/hse-careers-experts/`) | `#ca-enquiry` (`experts`) | `careers_expert` | select, suggested from the location | market default |
| 8 | HSE Careers form 3 — employers (`/hse-careers-employers/`) | `#ca-enquiry` (`employers`) | `careers_employer` | select, suggested from the location | market default |

Notes:
- All eight forms exist in Vietnamese and English (`/en/…`); the enquiry's `language` follows the page.
- The suggested office can be changed by the visitor. Once changed by hand, it is no longer overwritten. A test changes Hanoi → Pakistan and confirms `pk` is stored.
- **PKR has no published fees.** The quotation dialog therefore shows **"Contact for quotation"** instead of a price in PKR (VI: "Liên hệ báo giá") and describes bank-transfer payment. No online payment exists for PKR, so a PKR registration is stored as a company bank transfer, as the email draft already said.
- VND and USD prices are unchanged.

## 3. Field mappings (website → API schema of Stage 1.3.8)

Every form also sends:
- `enquiry_type` and `market`;
- `language` (`vi` / `en`, from the page) and `source_page` (the page path);
- `full_name` and `email`;
- `consent` (`true` only when ticked) and `marketing_consent` (separate box);
- `website` (honeypot, empty);
- `turnstile_token`;
- `submission_id`: one UUID v4 per enquiry, kept across retries and renewed after success.

Text is trimmed. `details` values are cut at 120 characters, and only the keys the server keeps for that form are sent.

| Form | Website field → API field |
|---|---|
| Contact | `organisation` → `organisation`; `country` (ISO code) → `country`; `phone` → `phone`; `message` → `message` (required); `role`, `service` → `details.role`, `details.service` |
| Course interest | `course` → `course_interest` (required); `notes` → `message`; `month`, `location` → `details.month`, `details.location`; `details.format` = "Classroom" |
| Quotation | course title (from the dialog) → `course_interest`; `currency` → `currency`; `country`, `phone` → `country`, `phone`; learning format → `details.format`; `date` → `details.preferred_date`; `payment` → `details.payment_method` ("Online payment" / "Company bank transfer"; always "Company bank transfer" in PKR); with company invoice: `company` → `organisation`; `message` = listed fee (when there is one) + "Company invoice requested." + tax code, billing address, invoice email + WINDA ID (GWO) + order note |
| Consultant | `organisation` → `organisation`; `message` → `message`; `location`, `specialism`, `experience`, `availability` → `details.*` |
| Partner | `organisation` → `organisation`; `message` → `message`; `location`, `audience`, `market` (the partner's target market, free text) → `details.*`; partnership model (`specialism` select) → `details.role` |
| Careers — candidates | `phone` → `phone` (optional); `role`, `location`, `experience` → `details.*`; `message` = work arrangement + key skills / qualifications + availability and career interests |
| Careers — experts | as candidates, but "Main expertise" (`role`) → `details.specialism` |
| Careers — employers | `company` → `organisation`; `role` (position), `location` → `details.*`; `message` = work arrangement, pay range, application deadline + responsibilities and requirements |

**Not collected online:**
- the CV / professional profile URL fields (careers candidates and experts, consultant, partner), removed in online mode until owner decision D7;
- the visitor's IP. The server stores only a keyed hash of the IP (Stage 1.3.8).

**Limits:** the website enforces the server's limits (name 120, email 190, organisation 150, details 120, message 2,000 characters). Message-type textareas are capped so a composed message stays within 2,000 characters, and a longer message is stopped in the browser with a clear error.

The self-check `apps/website/verify-enquiry-forms.cjs` maps all eight forms with sample values. It confirms every field and `details` key against the server's own list (read from `EnquiryValidator::DETAILS`).

## 4. API integration

### 4.1 How a form decides to send online

1. The page loads `enquiry-forms.js` (added to the site template, so every one of the 501 site pages has it).
2. When an enquiry form appears, the module reads `GET /api/public/enquiries/config` (8-second timeout, no cookies). Course pages read it in advance, so the registration dialog is ready when opened.
3. If `accepting` is `true` and a site key is present, the form switches to online mode (`data-enquiry-mode="online"`). Any other answer, an error or a timeout leaves the form untouched, and its existing email-draft handler runs as before.
4. On submit, the module's handler runs first and handles the form itself:
   - Validation: the browser's required fields, then consent, then the message length.
   - Turnstile: a token must be present.
   - One `POST /api/public/enquiries` (JSON, `credentials: "omit"`, 20-second timeout); the button is disabled with "Sending…" while it runs.

### 4.2 New endpoint `GET /api/public/enquiries/config`

Public and read-only. It replaced the idea of hardcoding the site key in the website.

```json
{ "success": true, "message": "Enquiry form settings retrieved.",
  "data": { "accepting": true,
            "markets": { "vn": { "label": "Vietnam", "currencies": ["VND","USD"], "defaultCurrency": "VND", "defaultLanguage": "vi" },
                         "pk": { "label": "Pakistan", "currencies": ["PKR"], "defaultCurrency": "PKR", "defaultLanguage": "en" } },
            "turnstile": { "siteKey": "<public site key>", "action": "enquiry" },
            "privacyNoticeVersion": "<version>", "maxMessage": 2000 } }
```

- `turnstile`, `privacyNoticeVersion` and `maxMessage` appear **only while accepting**. When not accepting, the answer is `accepting: false` plus the market list.
- No secret, hash key, verify URL, hostname list or stored data is ever included.
- `accepting` = switched on **and** `EnquirySettings::problems()` is empty **and** a well-formed `TURNSTILE_SITE_KEY` is set.
- `Cache-Control: no-store`; no cookie.
- CORS: the website's own origins (`ENQUIRY_ALLOWED_ORIGINS`) may read it cross-origin with **GET only**, without credentials. The preflight answers `GET, OPTIONS`; other origins get no CORS header; POST is refused.
- Added to the reviewed public-route list of the Phase 1.1 security suite (`scripts/test-security-phase1.cjs`, `PUBLIC_EXPECTED`).

### 4.3 What the visitor sees for each API answer

| API answer | Visitor sees | Form state |
|---|---|---|
| 202 (stored, duplicate or honeypot: the same answer) | "Thank you. We have received your enquiry." and what happens next. Quotation: "No payment has been taken and no course place is confirmed yet…", with Close. Other forms: "Send another enquiry". | form cleared, new submission id, widget reset; the confirmation is brought to the middle of the screen |
| 422 validation | the server's message under each field (translated on Vietnamese pages), field marked `aria-invalid` and focused; quotation returns to step 1 when the field is there | details kept; same token and submission id (validation runs before Turnstile on the server) |
| 403 `verification_failed` | "We could not confirm that this form was sent by a person. Please complete the security check again." | widget reset |
| 429 | "Too many enquiries have been sent from your connection…" + "You can try again after hh:mm" (from `Retry-After`) | details kept |
| 413 | "The message is too long…" | details kept |
| 503 `verification_unavailable` | "The security check is temporarily unavailable. Please try again in a minute." | details kept |
| 503 `enquiries_unavailable`, other errors (e.g. 403 origin refused), network failure or timeout | a clear message + **"Prepare an email instead"**: the form's original email draft, without the online-only fields | details kept; **same submission id**, so a retry after a lost answer is never stored twice |
| Turnstile script cannot load | "The security check could not be loaded. You can prepare an email to TST instead." + email option | — |

Every message has a Vietnamese translation: 58 strings added to `content/vi.tsv`, including all server validation messages.

## 5. Security and privacy checks

| Requirement | How it is met | Verified by |
|---|---|---|
| Submit through `POST /api/public/enquiries` | only endpoint used for sending; module constants checked | web suite C; self-check |
| Correct type and market; VND/USD and PKR | §2/§3 mapping; server validates currency per market | web suite C (13 valid submissions across 8 forms, both markets, all 3 quotation currencies) |
| Stored unassigned; no CRM lead from the website | rows `status = new`, `assigned_agent_id`, `lead_id` NULL; `sales_leads` count unchanged | web suite C, N |
| Turnstile on every form; server-side verification never bypassed | widget rendered with the configured site key and action on all 8 forms. Fake siteverify saw the server's secret on every call; invalid, missing and unavailable verification all refused. With the intake off nothing is posted and Turnstile is not loaded. | web suite A, C, G, N |
| No secret keys in frontend code | the page only receives the public site key from the server; self-check scans the module for secret names / values; config answer checked for the secret and hash key | self-check; web suite A |
| Honeypot | hidden `website` field (off-screen, `aria-hidden`, `tabindex=-1`); filled → same 202, nothing stored, Turnstile not called | web suite D, H |
| Rate limits and validation errors handled | real 429 from a server limited to 2 per hour: message with retry time; 422 messages under fields | web suite E, K |
| Loading, success and error states; no repeated submissions | "Sending…" and disabled button; triple click → one request; duplicate content → one row with `duplicate_count = 1`; lost answer → retry not stored twice | web suite I, J |
| Replace `mailto:` with API submissions | online mode replaces the email draft (button "Send enquiry" / "Send application" / "Send registration enquiry" / "Send to TST"); email draft remains only as the fallback | web suite B, C, J |
| Preserve design and responsive behaviour | site variables and type scale. Phone (390 × 844) checked on all 8 forms: no horizontal overflow, consent, notice, widget and button fit, checkboxes beside their text; confirmation on screen. Screenshots reviewed (§7.4). | web suite M |
| Approved privacy notice; consent required; marketing consent optional and separate | notice text + link to the privacy policy (EN / VI) + notice version from the server; enquiry consent required (server also requires `true`); marketing consent unticked and stored separately | web suite C, D, F |
| No unnecessary personal information | CV / profile links removed online (D7); no IP stored by the website; only fields of the existing forms are sent | web suite C; self-check |
| No submitted data in browser responses | every 202 / 422 answer checked: `data: null`, no name, email or phone, no cookie | web suite C, E |
| No cookies, no browser storage | a site cookie was set in the tests: never sent to the intake (`credentials: "omit"`); localStorage, sessionStorage and cookies hold nothing of the enquiry | web suite C |
| Origin control | a website origin missing from `ENQUIRY_ALLOWED_ORIGINS` / `FRONTEND_ORIGINS` is refused (403); the visitor is offered the email draft | web suite L |
| No JavaScript errors | page errors collected on every page visited: none | web suite N |

**Code safety notes:**
- The module builds every element with `textContent` / `createTextNode` and never `innerHTML`, so server messages and settings cannot inject markup.
- The retry time and the notice version are marked `data-no-translate`.
- No dependency was added. Turnstile is loaded from `https://challenges.cloudflare.com/turnstile/v0/api.js` only in online mode, and only once a form is on screen.

## 6. Registration handling

- The learner account system on `tst.edu.vn` stays authoritative. The forms create **enquiries only**: no account, no login, no learner record. The `users` count is checked unchanged (apart from the suite's own temporary Super Admin).
- The existing learner registration and login flows are not changed. NEBOSH courses still go to the existing `/nebosh-registration/` page, which is not one of the eight forms and was not modified.
- Course registration enquiries from the course dialog are stored as `quotation` enquiries with the course, format, currency, preferred date, payment method and invoice details. Sales staff take them from the Super Admin inbox (Stage 1.3.9). The confirmation states that no payment was taken and no place is confirmed.

## 7. Test results

All results below come from runs actually executed on 2026-12-21.

### 7.1 New suite: `scripts/test-website-forms-phase1310.cjs` (real pages in headless Edge)

**Setup.**
- Infrastructure: the suite starts a fake Cloudflare siteverify server and four PHP servers on the test database `tst_web_p1310`:

  | PHP server | Configuration |
  |---|---|
  | intake on | normal test settings |
  | intake off | `PUBLIC_ENQUIRIES_ENABLED` unset |
  | rate test | limited to 2 enquiries per IP per hour |
  | no site key | `TURNSTILE_SITE_KEY` empty |

  It also starts four website gateways, one of them on an origin the API does not list.
- Fake widget: Playwright serves a fake Turnstile widget in place of `challenges.cloudflare.com`. It can issue valid, invalid, never-completed and outage tokens, or fail to load.
- Cleanup: the test enquiries are exported to the stage backup folder, then removed.

| Section | Checks |
|---|---|
| A. Settings endpoint: on / off / no site key, markets, no secrets, no-store, CORS GET only, read-only | 9 |
| B. Intake off: all 8 forms untouched (original buttons and email drafts, no POST, no Turnstile) | 10 |
| C. Valid submissions on all 8 forms (13 runs: EN / VI, Vietnam / Pakistan, VND / USD / PKR, invoice, manual office change): stored once, type, market, currency, language, status new, unassigned, no lead; consent + notice version; marketing consent; details; request and response privacy; Turnstile; storage; VI confirmation, quotation content and Close, PKR fee, PKR stored as bank transfer, CV field removed | 97 |
| D. Privacy notice, consent wording, honeypot, Vietnamese / English links | 6 |
| E. Missing fields, server 422 (shown, focused, nothing stored), correction with the same token, message over 2,000, quotation back to step 1 | 7 |
| F. Consent validation (contact, course interest, quotation); Enter on step 1 never sends | 4 |
| G. Invalid token, security check not completed, verification outage, Turnstile script blocked | 5 |
| H. Honeypot | 1 |
| I. Triple click, same enquiry twice | 2 |
| J. Connection lost, answer lost after storing, intake unavailable + email-draft fallback | 5 |
| K. Real rate limit (429 + Retry-After + retry time) | 2 |
| L. Website origin not configured on the API | 1 |
| M. Phone layout on all 8 forms + two submissions from a phone | 10 |
| N. Central inbox (every accepted enquiry under "unassigned", status new, no agent, no lead), row count = accepted submissions, no lead / account / email, siteverify secret, no JS errors, cleanup | 7 |
| **Total** | **166** |

| Run | Result | Notes |
|---|---|---|
| 1 | 164/165 | test-script mistake: the PKR fee check read the review list, but the fee is shown in the summary box. Check corrected. |
| 2 | 165/165 | |
| 3 | 164/165 | **real defect found** — the new check requiring the confirmation to be *on screen* failed on a phone. Two layout faults, both fixed (§8): (a) the confirmation scrolled smoothly and was still off screen after the form above it collapsed; (b) in the registration dialog the dialog's label style stacked each consent checkbox above its text. The checkbox-layout check was added at the same time. |
| 4 | 136/137, stopped | stopped in section G: Playwright waited 30 s for a checkbox that kept moving ("element is not stable") while the machine was heavily loaded (the run took about 17 minutes instead of 2.5). Not reproduced. |
| 5 | 165/165 | 156 s |
| 6 | 165/165 | after adding fallbacks for older browsers (sending without `requestSubmit`; scrolling without `behavior: "instant"`) and desktop screenshots. Took 4,096 s because the machine was heavily loaded. |
| 7 | **166/166** | **final code**, 167 s. Adds a fix found while reviewing run 6: a PKR registration would have been stored as "Online payment", which does not exist for PKR. It is now stored as "Company bank transfer" (§3), with a new check. The 22 test enquiries were exported to the backup folder, then removed. |

### 7.2 Other new checks

| Check | Result |
|---|---|
| `apps/platform/tests/enquiry-website-config.test.cjs` (PHP: `publicConfig()` on / off / not configured / bad site key, no secrets, markets, CORS constants) | 16/16 |
| `apps/website/verify-enquiry-forms.cjs` (mapping of all 8 forms against the server's rules, answers → states, no secret / cookie / storage, 501 pages wired, every text translated incl. server messages), final code | 400/400 |
| Website rebuild (`node build-seo.cjs`): diff against the pre-change build | 817 HTML pages differ **only** by the two new tags (501 site pages) or blank lines (316 brochure pages); `i18n-data.js` +58 entries (none removed or changed); `brochure-web.css` gains the new stylesheet; `app.js`, `course-checkout.js` changed as intended |

### 7.3 Existing suites (regression)

**Setup.**
- Development stack on throwaway databases, with this stage's code in place: PHP API, Vite, website gateway, a second API without the staff portal (1.3.1), and a temporary Apache (1.1 / 1.3.5).
- Testing-mode demo-data database `tst_kpi_p1310` for the Stage 1.3.6 KPI suites; separate database `tst_enq_p1310` for the Stage 1.3.8 suite.
- Earlier evidence (275 files under `docs/`) and the three earlier backup exports of Stages 1.3.8 / 1.3.9 were snapshotted first. Afterwards both were restored and checked **byte-identical**. No suite left extra files. This stage's copies of the results are `docs/architecture/phase-1-3-10-regression-*.json`.

| Suite | Stage 1.3.10 result | Baseline (1.3.9) |
|---|---|---|
| `test-portal-integration.cjs` (1.3.5) | 65/65 | 65 |
| `test-portal-integration-browser.cjs` (1.3.5) | 19/19 | 19 |
| `test-auth-phase134.cjs` (1.3.4), **run 1** | **stalled, stopped by me after 65 min: 96 PASS, 1 FAIL** (below) | 102 |
| `test-auth-phase134.cjs`, **run 2** (unchanged, run alone) | **102/102** (1,621 s) | 102 |
| `test-permissions-browser.cjs` (1.3.4) | 27/27 | 27 |
| `test-auth-phase133.cjs` (1.3.3) | 74/74 | 74 |
| `test-app-access-browser.cjs` (1.3.3) | 14/14 | 14 |
| `test-app-access-migration.cjs` (1.3.3, fresh migrations) | 13/13 | 13 |
| `test-auth-phase132.cjs` (1.3.2) | 76/76 | 76 |
| `test-team-roles-browser.cjs` (1.3.2) | 9/9 | 9 |
| `test-auth-phase131.cjs` (1.3.1) | 114/114 | 114 |
| `test-admin-portal-browser.cjs` (1.3.1) | 35/35 | 35 |
| `test-security.cjs` | 124/124 | 124 |
| `test-security-phase1.cjs` (Phase 1.1): "no route is public except the **13** reviewed public endpoints" (12 + the new config endpoint) | 255/255, 4 warnings | 255, the same 4 warnings |
| `test-kpi-migration.cjs` (1.3.6) | 49/49 | 49 |
| `test-kpi-migration-browser.cjs` (1.3.6) | 74/74 | 74 |
| `test-enquiries-phase138.cjs` (1.3.8) | 128/128 | 128 |
| `test-enquiry-admin-phase139.cjs` (1.3.9, API) | 105/105 | 105 |
| `test-enquiry-admin-browser.cjs` (1.3.9), **run 1** | **59/60: 1 FAIL** (below) | 60 |
| `test-enquiry-admin-browser.cjs`, **run 2** (unchanged) | **60/60** | 60 |
| Unit tests (`node --test tests/*.test.cjs`) | 82/82 (81 + the new test) | 81 |
| TypeScript (`tsc --noEmit`) | OK | OK |

**Total: 1,425 regression checks passed on the final runs:**
- 1,050 earlier-suite checks, the same as the Stage 1.3.9 baseline;
- 128 Stage 1.3.8 checks and 165 Stage 1.3.9 checks;
- 82 unit tests.

The 4 Phase 1.1 warnings are unchanged from Stage 1.3.9: the session cookie has no `Secure` flag on local HTTP (production forces it), and the local Apache serves three source files outside the proxy gate.

**The two failed first runs (no code change behind either; both passed when re-run unchanged):**
- **`test-auth-phase134.cjs` run 1.**
  - The run stopped making progress: the API log shows no requests for about 65 minutes. The likely cause is very slow PHP process start-up while the machine was heavily loaded (CPU 57–96 % from other applications). I stopped the run.
  - One check had failed by then: "a session created before this change keeps working" got 401. That check uses a session the suite creates at the start, which expires after one hour, so the stall itself made it fail.
  - Run 2, unchanged and run alone, passed 102/102. Its results are the ones kept in `docs/`.
- **`test-enquiry-admin-browser.cjs` run 1.**
  - The check "no missing files (404) other than expected" saw a 404 for `/api/culture/workspace`.
  - That request comes from the WeSafety app's culture module (`apps/wesafety/public/culture-connected-workspace.js`, last changed 2026-11-01). The platform API has no such route, before or after this stage. Whether the request is made before the test leaves the page depends on timing.
  - This stage did not touch either file. Run 2, unchanged, passed 60/60.
  - The run-1 result is kept as `phase-1-3-10-regression-enquiryadminbrowser139.json`, run 2 as `…-run2.json`.

### 7.4 Screenshots reviewed

- Phone (VI contact form; registration dialog) before sending and after sending, plus desktop screenshots of the forms before sending (scratchpad, not committed).
- Run 3's screenshots showed the two layout faults. The fixed version was reviewed in runs 5 (phone) and 6:
  - phone: VI contact form and registration dialog, before and after sending;
  - desktop: careers employers (VI), partner (EN), course interest (EN), registration dialog in PKR (VI, "Liên hệ báo giá").
- Run 7 changed only the stored payment wording, not the layout.

## 8. Files changed

Before hashes = backup manifest; after = final state (first 12 hex characters of SHA-256).

| File | Change | Before → after |
|---|---|---|
| `apps/platform/api/app/Services/Enquiries/EnquirySettings.php` | `publicConfig()`: public form settings, site key only while accepting | `ea1ba9bd94d5` → `6890feea8dc1` |
| `apps/platform/api/app/Controllers/PublicEnquiryController.php` | `config()` action | `bf6ffcc7670a` → `b2ffc380b735` |
| `apps/platform/api/routes/api.php` | `GET /api/public/enquiries/config` (public, read-only) | `c8ad53118fb6` → `ee8783208255` |
| `apps/platform/api/app/Middleware/CorsMiddleware.php` | the website origins' credential-less CORS also covers the config endpoint, **GET only** (the POST rule for the intake is unchanged) | `08ed270afa9c` → `3126dbfcf722` |
| `apps/platform/api/.env.example` | comment: the website reads the site key from the config endpoint; email draft otherwise | `7101c00987c0` → `f0908005ddc5` |
| `scripts/test-security-phase1.cjs` | the new public route added to the reviewed list (with a Stage 1.3.10 comment) | `d2459f5969d1` → `71bcf5e2059f` |
| `apps/website/site-template.html` | loads `enquiry-forms.css` and `enquiry-forms.js` | `0031a07e9f3f` → `5fd39cf3f973` |
| `apps/website/dist/app.js` | **F1 fix** (Stage 1.3.7 finding): the contact page's first render ran before `coPhoneFields` existed and threw a ReferenceError; now guarded | `19d13bab6787` → `cf8b0bafdb68` |
| `apps/website/dist/course-checkout.js` | PKR: no fee is invented ("Contact for quotation"), bank transfer wording | `d6cbc00ef50a` → `ee6022ca7f23` |
| `apps/website/content/vi.tsv` | 58 Vietnamese translations (module texts and server messages) | `8161ce042953` → `6927a578833a` |
| `apps/website/dist/careers.js`, `community.js`, `network.js` | **unchanged** (backed up as a precaution) | identical |
| Generated by `node build-seo.cjs` | 501 site pages + 316 brochure pages, `dist/i18n-data.js`, `dist/brochure-web.css` | — |
| **New** `apps/website/dist/enquiry-forms.js` | the shared online-sending module (644 lines) | `6bc8e4b00259` |
| **New** `apps/website/dist/enquiry-forms.css` | its styles (site variables only) | `c1ae1bea6466` |
| **New** `apps/website/verify-enquiry-forms.cjs` | website self-check | `d84c04ab27b6` |
| **New** `apps/platform/tests/enquiry-website-config.test.php` + `.cjs` | PHP unit test for `publicConfig()` and the CORS constants | `688234431a17` / `596db2e5d892` |
| **New** `scripts/test-website-forms-phase1310.cjs` | browser + API suite | `eee1a10597be` |
| **New** `docs/architecture/phase-1-3-10-test-results.json`, `phase-1-3-10-regression-*.json` | results of the runs reported here | — |

No database schema change, no migration, no new dependency, no new permission.

## 9. Backup location

`backups/phase-1.3.10-website-forms-2026-12-21/`:
- `files/…` + `MANIFEST.sha256`: the 13 files above as they were before the stage. Re-checked at the end: 13/13 OK (run `sha256sum -c ../MANIFEST.sha256` from inside `files/`).
- `website-dist-before.tar.gz` + `website-dist-before.sha256`: the complete website build (`dist` without images, plus `config`) before the stage, 1,058 files. Re-checked at the end by unpacking to a scratch folder: 1,058/1,058 OK.
- `test-data-export.json`: the 22 synthetic enquiries of the final website-suite run (run 7), exported before cleanup.
- `regression-exports/`: what the re-run Stage 1.3.8 / 1.3.9 suites exported:
  - `enquiries138-test-data-export.json`;
  - `enquiryadmin139-api-test-data-export.json`;
  - `enquiryadminbrowser139-browser-test-data-export.json` (run 1) and `enquiryadminbrowser139-run2-browser-test-data-export.json`.

  Three exact duplicates (same SHA-256) were removed. Those suites overwrite their own stage's backup exports, so the originals were snapshotted and restored byte-identical (see §10, finding F2).

**Clean-up after testing:**
- The four test databases and their users were dropped by name.
- The test secrets file was deleted.
- Only the servers started for this stage were stopped, by process id; the owner's own development servers kept running.
- The local MariaDB started for testing was shut down.

## 10. Findings, warnings and remaining blockers

### Findings

| # | Finding | Action |
|---|---|---|
| F1 | (Stage 1.3.7) Contact page threw `ReferenceError: coPhoneFields is not defined` on first render | **fixed** (`app.js` guard). `verify.cjs` now runs past it and stops at an older, unrelated stale count (28 courses expected, 32 present) |
| F2 | During the Stage 1.3.9 regression, re-running the 1.3.8 suite overwrote `backups/phase-1.3.8-enquiries-2026-12-20/test-data-export.json` (synthetic test data). Its `DATA.sha256` no longer matches; no copy of the original survives. The stage's results files in `docs/` were restored correctly then and are unaffected. | Reported, not repairable. This stage's runner snapshots and restores those exports and keeps re-run exports separately. Owner may wish to annotate `DATA.sha256`. |
| F3 | PKR quotations: the website has no PKR price list | PKR shows "Contact for quotation" (no invented fee). A PKR price list would need an owner decision. |

### Warnings

| # | Warning |
|---|---|
| W1 | **Machine load made some runs slow or unstable.** CPU was at 57–96 % from other applications. Three runs failed with no code change behind them, and each passed when re-run: web suite run 4 ("element is not stable"); `test-auth-phase134.cjs` run 1 (stalled about 65 min, then its one-hour test session expired); and `test-enquiry-admin-browser.cjs` run 1 (timing-dependent 404 from the WeSafety culture module). Details are in §7.1 and §7.3. Re-running the suites on a quieter machine before switch-on is advisable. |
| W2 | The website self-checks `verify.cjs`, `verify-seo.cjs`, `verify-i18n.cjs` and `verify-registration.cjs` fail as before this stage (stale expectations; identical failures on the pre-change copy). |
| W3 | The privacy notice shown in online mode is a **draft** (text in §5 and `enquiry-forms.js`). It needs owner / legal approval before the intake is switched on. Its version comes from `ENQUIRY_PRIVACY_NOTICE_VERSION`. |
| W4 | The fallback email draft no longer includes the CV / profile link field (removed online until D7). A candidate can still add a link in their own email. |

### Blockers before the intake can be switched on (unchanged rule: keep it off until all are confirmed)

1. **Real Turnstile credentials** for the production hostnames: `TURNSTILE_SITE_KEY` and `TURNSTILE_SECRET_KEY`, set in the server `.env` (never in website code), plus `TURNSTILE_ALLOWED_HOSTNAMES`.
2. **Hostinger proxy configuration:**
   - `TRUSTED_PROXY`, so per-IP rate limits see the visitor's IP.
   - The website's origin must be listed in `ENQUIRY_ALLOWED_ORIGINS` (or `FRONTEND_ORIGINS`), or every submission is refused (proven by web suite L).
   - `/api/public/enquiries*` must reach the PHP API from the website's domain.
3. **Privacy notice approval** (W3) and its version in `ENQUIRY_PRIVACY_NOTICE_VERSION`.
4. `ENQUIRY_HASH_KEY` (32+ random characters) on the server.
5. If a Content-Security-Policy is added to the website later (none exists in the repository today), it must allow `https://challenges.cloudflare.com` for `script-src` and `frame-src`.
6. Owner decision D7 (CV / profile links).

Then set `PUBLIC_ENQUIRIES_ENABLED=true`. The forms switch to online sending by themselves; no website rebuild is needed.

## 11. Final status

**PASS WITH WARNINGS.**

**Done:**
- All eight forms are connected to `POST /api/public/enquiries`. They send the right enquiry type and market, VND / USD for Vietnam and PKR for Pakistan.
- Every enquiry is stored new and unassigned. No CRM lead and no learner account is created from the website.
- Turnstile is verified only on the server; the honeypot, consent, the separate marketing consent and the privacy notice are on every form.
- The forms show sending, success and error states, block repeated submissions, and fall back to the existing email draft.
- The intake stays **off**, and while it is off the live forms behave exactly as before.

**Tests (all actually executed):**
- final website suite 166/166;
- self-check 400/400;
- PHP unit test 16/16;
- all regression suites pass on their final runs (1,425 checks, TypeScript clean).

No schema change, no migration, no new dependency, nothing deployed, no email sent, no Base.vn integration.

**Why "with warnings":**
- W1: three runs failed under machine load and passed when re-run unchanged.
- W2: four pre-existing website self-checks still fail on stale expectations.
- W3: the privacy notice is a draft awaiting approval.
- W4: CV links are not collected online, pending D7.
- F2: a Stage 1.3.8 backup export, overwritten during Stage 1.3.9, cannot be recovered.

The intake must stay off until blockers 1–6 above are cleared and the owner approves switching it on.
