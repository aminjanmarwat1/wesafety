# Affiliate, Sales Agent and Learner source inventory

Date: 10 October 2026. Phase 1/2 source inspection only. Read the current mail, production, staging, release-readiness and LMS reports before this review. The controlling request makes the external LMS authoritative for catalog availability, learning enrollments, content, progress, completion and certificates. This supersedes the earlier LMS report's wording that catalog authority needs a product decision.

No application, database, worker, provider, scheduler or financial action was executed by this review. No `.env`, secrets or live operational logs were read. This file was added after source inventory; application fixes had not begun. Root-agent testing, if performed separately, must be reported separately. Current working-database provenance comes only from the preserved prior snapshot, not a new connection.

## Counting and status

The three prefixes contain **51 route files**: Affiliate 17, Sales Agent 18 and Student 16. This comprises 43 protected leaf route definitions, 3 shells, 3 retired login redirects and 2 registration pages. Of the 43 protected leaf definitions, 42 render pages and one redirects a retired campaign-detail URL. The protected public paths omit the `_shell` layout segment.

Each row below was inventoried from route declarations, imports, hooks, centralized API calls and backend routing/service source. **PARTIAL** means a source implementation is connected but persistence, rendered controls, permissions and reload behavior were not exercised in this sub-review. **BLOCKED** means the provider or required capability is absent. **FAIL** denotes an established source defect, not a claimed browser reproduction. No row earns end-to-end PASS from inspection. API reads and filters are real implementation paths; they are not evidence that current records are legitimate or that real providers work.

## Route and feature mapping

Shared mappings used below:

- `N`: `src/api/notifications.ts` -> `/api/notifications` (list, unread count, read/read-all, delete/restore, preferences) -> `NotificationController`/`NotificationService` -> `notifications`, `notification_preferences`, session user scope. Writes use CSRF.
- `A`: `src/api/settings.ts`/account hooks -> `/api/account/preferences`, `/security`, `/sessions/revoke`, `/profile`; password changes through `/api/auth/change-password` -> `AccountService`/`AuthService`, `users`, `user_preferences`, `user_sessions`. Optional display preferences have real server persistence; fixed disabled controls do not claim persistence.
- `H`: `src/api/help.ts` -> `/api/help`, `/api/support/requests`, request messages/resolve, support message attachments and downloads -> `HelpService`/`SupportService`, support request/message/attachment tables. Knowledge-base articles are authored static content, not fabricated transactional records.
- `T`: transactions API list/detail/export -> `TransactionController`/`TransactionService`/export service, scoped payment/wallet/commission/payout source records. Source includes download paths; valid export contents and ownership remain untested here.

### Affiliate (17 route files)

All protected rows require an affiliate session; service `AffiliateService::requireOwn()` rejects other roles. The frontend uses `AffiliateShell`. Source scope is session based, not a browser-supplied affiliate id.

| Public route / file suffix | Component / controls inventoried | API -> service/tables | Source result |
| --- | --- | --- | --- |
| `/affiliate` shell, `affiliate._shell.tsx` | `AffiliateShellLayout`; sidebar, header, mobile/collapse, profile/menu/logout | auth session/logout; `/api/affiliates/me`; N unread count | PARTIAL |
| `/affiliate/login`, `affiliate.login.tsx` | retired login redirect | redirect `/login`; no local sign-in operation | PARTIAL |
| `/affiliate/register`, `affiliate.register.tsx` | `AffiliateApplyForm`; application fields/validation/submit | POST `/api/affiliates/register` -> `AffiliateService::register`; `users`, `affiliates` | PARTIAL |
| `/affiliate/dashboard`, `affiliate._shell.dashboard.tsx` | `AffiliateDashboardPage`; period/custom dates, charts, create/copy link, referral/performance/wallet navigation | `/api/affiliates/me/performance`, `/me`, `/affiliate-links`, `/affiliates/me/wallet` -> affiliate/link/wallet services; referrals/orders/payments/commissions/wallets | PARTIAL; overview and wallet errors have explicit states |
| `/affiliate/performance`, `.performance.tsx` | `PerformancePage`; dates, overview/trend/source views | GET `/api/affiliates/me/performance` -> `AffiliateService`; links/referrals/orders/commissions | PARTIAL |
| `/affiliate/referral-links`, `.referral-links.tsx` | `ReferralLinksPage` and drawers; search/date/status, create/edit/activate/deactivate, copy, analytics | GET/POST/PUT/actions `/api/affiliate-links` -> `AffiliateLinkService`; `affiliate_links`, click/referral/order relations, local course options | PARTIAL; local course authority gap applies |
| `/affiliate/referrals`, `.referrals.tsx` | `ReferralsPage`/drawer; filter/search/sort/page/detail | `/api/referrals` list/detail -> `ReferralService`; `referrals`, students/orders/commissions | PARTIAL |
| `/affiliate/commissions`, `.commissions.tsx` | `CommissionsPage`/drawer; status/date/search/sort/page/detail | `/api/affiliates/me/commissions[/{id}]` -> `CommissionService`; `commissions`, orders/referrals | PARTIAL |
| `/affiliate/wallet`, `.wallet.tsx` | `WalletPage`; transaction tabs/filters/page, request payout | `/api/affiliates/me/wallet[/transactions]`, payout request -> wallet/payout services; `wallets`, `wallet_transactions`, `payouts` | PARTIAL |
| `/affiliate/transactions`, `.transactions.tsx` | `TransactionsPage`/drawer; search/filters/date/sort/page, CSV/Excel/PDF export | T -> partner ledger/source tables | PARTIAL |
| `/affiliate/payouts`, `.payouts.tsx` | `PayoutsPage`, request/detail drawers; date/status/method/page, request/cancel | `/api/affiliates/me/payouts[/{id}][/cancel]` -> `PayoutService`; payouts/wallet/ledger | PARTIAL |
| `/affiliate/notifications`, `.notifications.tsx` | `NotificationsPage`; tabs/page/read/unread/delete/undo | N | PARTIAL |
| `/affiliate/profile`, `.profile.tsx` | `ProfilePage`; edit contact/photo, account security | GET/PUT `/api/affiliates/me`; A -> affiliate/user/session records | PARTIAL |
| `/affiliate/settings`, `.settings.tsx` | `AffiliateSettingsPage`; notifications form, security, fixed general/referral/payout controls | N preferences; A security. General/referral/payout unsupported values are disabled with notes | PARTIAL; email description contradicts independent channel policy (P04) |
| `/affiliate/help`, `.help.tsx` | `AffiliateHelpPage`; guides/FAQ/search/contact/request threads/attachments | H | PARTIAL |
| `/affiliate/campaigns`, `.campaigns.index.tsx` | `CampaignsPage`; `FeatureUnavailable`, referral-links link | no campaign endpoint; honest unavailable page | BLOCKED; feature absent, no mock campaigns |
| `/affiliate/campaigns/{id}`, `.campaigns.$id.tsx` | no renderer | redirect `/affiliate/campaigns` | PARTIAL redirect; campaign capability BLOCKED |

### Sales Agent (18 route files)

Protected shell requires a sales-agent session. `SalesService::agentId()` checks exact `sales_agent` role, scopes by session id and ensures a profile. `/api/sales/*` business endpoints additionally use permission middleware; writes use CSRF. Successful persistence is unverified here.

| Public route / file suffix | Component / controls inventoried | API -> service/tables | Source result |
| --- | --- | --- | --- |
| `/sales-agent` shell, `sales-agent._shell.tsx` | `SalesAgentShellLayout`; navigation, mobile/collapse, profile/logout, display preferences | auth/session; account preferences and N | PARTIAL |
| `/sales-agent/login`, `.login.tsx` | retired login redirect | redirect `/login` | PARTIAL |
| `/sales-agent/dashboard`, `._shell.dashboard.tsx` | `SalesDashboardPage`; range, follow-up completion, lead/customer/order/follow-up drawers | `/api/sales/dashboard`, `/meta`, lead/customer/order/follow-up writes -> `SalesInsightsService`, lead/order services; sales leads/orders/follow-ups, commercial source tables | PARTIAL; primary request errors are explicitly gated |
| `/sales-agent/leads`, `.leads.tsx` | `LeadsPage`; search/filter/list/pipeline, drag/move, add/edit/contact/convert/lost/follow-up | `/api/sales/leads` and `/move`, `/contact`, `/convert`, `/lost`; `/follow-ups` -> `SalesLeadService`; `sales_leads`, `sales_lead_activity`, follow-ups/orders/students | PARTIAL |
| `/sales-agent/customers`, `.customers.index.tsx` | `CustomersPage`; search/filter/sort/page/add/detail | `/api/sales/customers`; `/leads/options`, `/meta` -> `SalesLeadService`; leads/students/orders | PARTIAL; metadata failures can become empty options (P06) |
| `/sales-agent/customers/{id}`, `.customers.$id.tsx` | `CustomerProfilePage`/action sheet; overview/orders/enrollments/follow-ups, edit/enroll/order/contact | `/api/sales/customers/{id}`, `/enroll`, `/orders`, `/follow-ups` -> lead/order services; students/leads/orders/local enrollments | PARTIAL; synthetic batch choices P03, local learning status P02 |
| `/sales-agent/orders`, `.orders.tsx` | `OrdersPage`, create/detail drawers; search/status/date/sort/page/create/mark-paid | `/api/sales/orders`, `/parties`, `/{id}/mark-paid`; `/meta` -> `SalesOrderService`/`OrderService`; sales_orders/orders/items/payments/enrollments | PARTIAL; failed party lookup infinite skeleton P07 |
| `/sales-agent/enrollments`, `.enrollments.tsx` | `EnrollmentsPage`/drawer; stage/date/course/search/page, place batch, progress/day indicators | `/api/sales/enrollments[/{id}]`, customer `/enroll` -> `SalesOrderService`; local `enrollments`, orders/students/courses | FAIL against LMS authority requirement (P02); service mapping also mislabels suspended seats (P10) |
| `/sales-agent/performance`, `.performance.tsx` | `PerformancePage`; range, overview/courses/sources | `/api/sales/performance` -> `SalesInsightsService`; sales leads/orders/payments/commissions | PARTIAL |
| `/sales-agent/targets`, `.targets.tsx` | `TargetsPage`; period/metric/target selection | `/api/sales/targets` -> `SalesInsightsService`; `sales_targets`, commercial leads/orders | PARTIAL; no independent fake target array found |
| `/sales-agent/commissions`, `.commissions.tsx` | `CommissionsPage`/drawer; date/status/search/sort/page/detail | `/api/sales/commissions[/{id}]` -> `SalesCommissionService`; `sales_commissions`, orders, wallet ledger | PARTIAL |
| `/sales-agent/wallet`, `.wallet.tsx` | `WalletPage`/request sheet; balances/history, payout request | `/api/sales/wallet`, `/payouts` -> `SalesWalletService`/`PayoutService`; wallets/ledger/payouts/commissions | PARTIAL |
| `/sales-agent/transactions`, `.transactions.tsx` | `TransactionsPage`/drawer; filters/date/sort/page/detail, CSV/Excel export | T, sales-scope API routes -> partner ledger/source tables | PARTIAL |
| `/sales-agent/payouts`, `.payouts.tsx` | `PayoutsPage`/drawer; status/detail/request/cancel | `/api/sales/payouts[/{id}][/cancel]` -> `SalesWalletService`/`PayoutService`; wallets/payouts/ledger | PARTIAL |
| `/sales-agent/notifications`, `.notifications.tsx` | notifications tabs/read/delete/undo | N | PARTIAL; newest 50 fetched per tab, not complete history |
| `/sales-agent/profile`, `.profile.tsx` | `ProfilePage`/security; contact/photo/password/session revoke | `/api/sales/profile`, session revoke; A password/security -> user/sales profile/session records | PARTIAL |
| `/sales-agent/settings`, `.settings.tsx` | `SettingsPage`; notification/sales/display/security forms, fixed general/reminder controls | N; A account preferences/security | FAIL for “Most popular first” sort (P05); channel copy P04; persistence itself implemented |
| `/sales-agent/help`, `.help.tsx` | `SalesHelpPage`; FAQ/guide/search/contact/threads/attachments | H | PARTIAL |

### Student/Learner (16 route files)

`LearnerPortalService::student()` requires the student portal and selects `students.user_id` from the authenticated session. Course lookups are scoped to that student's enrollments; launch rechecks server-side access. These are source safeguards, not executed authorization tests.

| Public route / file suffix | Component / controls inventoried | API -> service/tables | Source result |
| --- | --- | --- | --- |
| `/student` shell, `student._shell.tsx` | `StudentShellLayout`; navigation/mobile/collapse/profile/menu/logout | auth session; learner/profile and N unread | PARTIAL |
| `/student/login`, `.login.tsx` | retired login redirect | redirect `/login` | PARTIAL |
| `/student/register`, `.register.tsx` | `StudentRegisterForm`; signup/referral/required fields | auth register -> auth/student/referral services; users/students/referrals/loyalty account defaults | PARTIAL |
| `/student/dashboard`, `._shell.dashboard.tsx` | `StudentDashboardPage`; course launch/detail, quick links, activity, notifications | `/api/learner/dashboard`, launch, N -> `LearnerPortalService`; local enrollments/courses/orders/loyalty/activity, LMS access mappings | PARTIAL; primary error state present, local completion/certificate KPIs P02 |
| `/student/courses`, `.courses.index.tsx` | `MyCoursesPage`; search/status/category/instructor, persisted grid/list, launch/detail, Browse Courses | `/api/learner/courses` + launch; A courseView -> `LearnerPortalService`; local courses/enrollments + LMS mappings | PARTIAL; Browse Courses placeholder P08; LMS catalog BLOCKED |
| `/student/courses/{courseId}`, `.courses.$courseId.tsx` | `CoursePlayerPage`; Start/Open Course, local outline/about, certificate navigation | `/api/learner/courses/{code}` and `/launch` -> `LearnerPortalService` + `LmsIntegrationService::learnerAccess`; local catalog/mappings | BLOCKED for real learning provider; honest launch gating exists, local completion/certificate claim P02 and failure copy P09 |
| `/student/enrollments`, `.enrollments.tsx` | `StudentEnrollmentsPage`/drawer; status/date/search/filter/detail/progress | `/api/learner/enrollments` -> `LearnerPortalService`; local enrollments/orders/courses, LMS access mappings | FAIL against LMS progress/completion/certificate authority (P02) |
| `/student/certificates`, `.certificates.tsx` | `CertificatesPage`/detail/art; status filter, preview, copy number | `/api/learner/certificates` -> `LearnerPortalService::certificates`; locally completed enrollments/certificate_code | FAIL against LMS authority (P02); no provider certificate retrieval or verification |
| `/student/orders`, `.orders.tsx` | `StudentOrdersPage`/drawer; search/date/status/detail | `/api/learner/orders` -> `LearnerPortalService`; own orders/items/payments/local enrollment relations | PARTIAL |
| `/student/payments`, `.payments.tsx` | `StudentPaymentsPage`/drawer; search/date/status/method/detail, summary | transactions list page1/100 + learner orders -> `TransactionService`/`LearnerPortalService`; payments/refunds/orders | FAIL for misleading lifetime summary beyond 100 rows (P11); list cap is noted only beside table |
| `/student/profile`, `.profile.tsx` | `ProfilePage`/edit sheet; contact/photo, security, history | `/api/learner/profile[/photo]`; A -> `LearnerProfileService`; users/students/activity/local certificate references | PARTIAL; local certificate authority P02 also affects profile summary |
| `/student/settings`, `.settings.tsx` | `StudentSettingsPage`; notifications/security/courseView, fixed locale/privacy controls | N; A learning/account/security; courseView consumed by MyCourses | PARTIAL; email copy P04; disabled locale/privacy are honestly unavailable |
| `/student/notifications`, `.notifications.tsx` | tabs/read/delete/undo/detail | N | PARTIAL; newest 50 per tab, no full-history pagination in learner wrapper |
| `/student/referrals`, `.referrals.tsx` | `ReferralsPage`; own referring partner, partner signup link | `/api/learner/referral` -> `ReferralService`; referrals/affiliate/user | PARTIAL; explicitly says learners have no referral codes or referral points; no fake referral earnings |
| `/student/loyalty`, `.loyalty.tsx` | `LoyaltyPage`/redeem dialog; balance/history/filter/page/catalog/redeem/cancel | `/api/me/loyalty`, `/transactions`, `/redemptions[/cancel]` -> `LoyaltyService`; loyalty_accounts/transactions/redemptions/rewards/settings | PARTIAL; uses an idempotency key for redemption; ledger integrity not tested here |
| `/student/help`, `.help.tsx` | `StudentHelpPage`; guides/FAQ/search/contact/threads/attachments | H | PARTIAL |

## Confirmed source defect register

These reproductions describe inputs to exercise in an isolated environment; they were not performed against live accounts.

| ID | Severity / evidence | Expected vs established source behavior | Smallest safe fix and required regression |
| --- | --- | --- | --- |
| P01 | High; `SalesService::courses()` lines193-200; `OrderService::options()`222 and course validation928; `EnrollmentService::options()`231 / `enroll()`458-463 | LMS catalog/availability authoritative. Active **local** courses are sellable without LMS mapping/availability checks. TST course CRUD supplies title/content metadata. | Vendor contract + sandbox required before authoritative import/availability policy; no invented endpoint. Add provider contract tests and unmapped/unavailable sale/activation tests before changing commercial behavior. |
| P02 | High; `LearnerPortalService`28-35, `course()`337, `certificates()`189-217; `EnrollmentService::update()`649-690 and completed transition791; `SalesOrderService::enrollmentRows()`505; `StudentEnrollmentsPage`380-385; `CoursePlayerPage`89-100 | Actual learning progress/completion/certificates must come from LMS. Local `enrollments.progress`, status/completed_at/certificate_code are used; staff can update progress and complete locally, which produces issued/awaiting certificate UI and synthetic certificate art. | Report authority mismatch; hide or clearly identify legacy commercial records pending documented LMS read capabilities. New authenticated provider progress/completion/certificate contract plus tests needed. Do not call these fields fake records: they are real local data with unsupported authority. |
| P03 | Medium; `SalesService::batches()`215-225 / `meta()`243; `CustomerActions`499,569-572 | Batch availability must be confirmed. Eight future Mondays are generated from today's date; UI calls them batches and adds static `09:00` without schedule query. | Label dates as proposed commercial start dates and remove unverified 09:00/availability claims; documented LMS schedule capability remains BLOCKED. Render regression ensures generated date options never claim confirmed batch availability. |
| P04 | Medium; `affiliate/settings/SettingsSections.tsx`135; `student/settings/StudentSettingsPage.tsx`198; `sales-agent/settings/SettingsPage.tsx` email-description branch | Current mail policy has independent in-app/email settings. Enabled-mail descriptions imply only in-app categories selected below are emailed. Affiliate disabled-mail text also claims notifications always appear despite category opt-out. | Explain in-app categories vs eligible transactional email independently, and security/account exceptions. Render settings with emailDelivery true/false and category off/email on; assert accurate text. |
| P05 | Medium; `sales-agent/settings/SettingsPage.tsx`, SalesSection “Most popular first”; `useSalesPreferences.ts`17-18 | Choosing Popular should rank actual popularity or be unavailable. The implementation explicitly sorts “popular” alphabetically. | Disable/remove unsupported choice while allowing an old saved value to be changed to supported price/name; regression tests verify supported sort order and no popularity claim. |
| P06 | Medium; `sales-agent/useSalesPreferences.ts`15 and47-57 | Meta request failure should be unavailable/error. Helpers drop `meta.error`, substitute courses/batches empty, rate/minimum payout0 and durations7/5. Forms use these outputs. | Carry metadata error/loading status and prevent forms acting on unverified reference data. Inject request errors and verify error/retry rather than valid empty catalogs or numeric terms. Backend remains the authoritative price/limit validator. |
| P07 | Medium; `sales-agent/orders/CreateOrderDrawer.tsx`, `CustomerPicker`70 | Reject `/api/sales/orders/parties`; picker should show error/retry. `if (!parties.data) return Skeleton` ignores failure and stays loading. | Add error-first retry state and disable submit while parties unavailable. Render error/success/empty cases and exercise Retry in an isolated UI test. |
| P08 | Low; `student/courses/MyCoursesPage.tsx`232,327; `student/studentMeta.ts`132-135 | Browse Courses should navigate to an implemented LMS-backed catalog or be clearly unavailable. It only raises a “coming soon” toast. | Disable with “Catalog unavailable” plus honest explanation; no fake catalog. Render both empty/no-filter-match branches and verify no enabled browse action. |
| P09 | Medium; `LmsIntegrationService::learnerAccess()`709-710 | Failed/unknown/not_mapped should be honest failure/verification state. Every non-enrolled outcome becomes setting_up and claims support is notified. Integration source writes sync log; NotificationService has no lms.* failure routing. | Distinguish failed/unknown/not_mapped notes, remove timing/support-dispatch claim. Isolated learnerAccess tests cover pending/processing/failed/unknown/not_mapped/enrolled. No new automatic support messages. |
| P10 | Medium; `SalesOrderService::enrollmentRows()`488-505 | Suspend a locally active seat with starts_at in past; sales portal should not call it In progress/active. `suspended` falls into default in_progress; status has no suspended representation. | Preserve commercial suspended state separately; regression maps suspended/cancelled/active/pending/completed accurately. Align frontend enum/filter safely; independent of provider contract. |
| P11 | Medium; `useStudentPortal::useStudentPayments()`170-188; `StudentPaymentsPage.tsx`57,74-90,121,181 | With >100 own payments, Total Spent and filter results should represent all history or explicitly limited window. Hook always page1/pageSize100; KPI sums subset as Total Spent; filters cannot locate older records. Only table subtitle notes “your latest 100.” | Small fix: label summary and filtering as latest100 when truncated; preferred complete fix: server pagination/filter/aggregate stats. Render total>items.length to verify no lifetime claim; future DB tests read back older filter hits. |

## Static, mock and fallback classification

- **A: Confirmed operational hardcoding:** generated Mondays and `09:00` batch choice hints (P03). No confirmed fabricated transactional KPI/table array was found in these three portals. Local catalog/learning fields are authority defects (P01/P02), not automatically fake records.
- **B: Correctly isolated test data:** `LmsProviders` exposes the mock adapter only outside `production` and has no production custom adapter. The fake provider protocol is internal fixture data, not vendor documentation. Real LMS status is BLOCKED. A non-production mock still must not be promoted as provider verification.
- **C: Legitimate static/empty UI:** authored help articles, navigation/status labels, skeleton arrays, zero/empty responses after successful requests, fixed disabled locale/privacy/reminder controls, the affiliate campaigns unavailable page and honest learner referral explanation. They do not represent fictitious business activity.
- **D: Concealed failures:** dropped sales meta errors/default numeric terms/empty catalogs (P06), indefinitely loading customer picker (P07), and misleading non-enrolled LMS setting-up/support promise (P09). Primary Affiliate/Sales/Learner dashboards already have error branches; their remaining `??0` in success/loading branches alone is not evidence of failed API masking.
- **E: Verification needed:** all real provider calls, authentication/CSRF/owner-boundary runtime enforcement, transaction integrity, valid download contents, record persistence and role-aware browser navigation. No completion percentage based on verified workflows can be inferred from this source inventory.

## LMS implementation boundaries

`LmsProvider::OPERATIONS` covers connection, course list/detail/URL, user lookup/create and enrollment create/lookup/remove. It has **no** progress, completion, lessons, quizzes or certificate retrieval methods. `LmsProviders::make()` returns only a non-production mock; `custom` adapter is absent. `LmsIntegrationService::saveSettings()` refuses enabling an adapter that does not exist. Do not switch on the undocumented integration.

The current reconciliation implementation requires explicit `active`/`enrolled` confirmation and preserves ambiguous enroll attempts as `unknown` without reliable lookup. Current learner launch uses server-side stored `enrolled` confirmation; commercial active alone does not unlock launch. These are useful safeguards, but no real vendor acceptance has been verified. Migration022 for `unknown` is new and must be reviewed/applied only in the approved environment before using that integration.

`learnerAccess()` reads only mapped URL plus local sync status, not current remote availability. A stored LMS course mapping is therefore not a live authoritative catalog. Import, stale-cache policy, availability enforcement, true progress/completion and certificates remain dependent on vendor documentation and approved non-production credentials.

## Validation boundary and next actions

No tests were run by this source-inventory sub-review. All 51 route files were enumerated; component, hook and backend evidence was inspected for the mapped areas. Dynamic repeated controls were not counted as clicks or tested instances. No assertion of end-to-end completeness is made.

Small independent fixes P04/P05/P07/P08/P09/P11 can improve honesty without inventing vendor contracts. P01/P02 require a deliberate provider integration phase, and P03 must not advertise synthetic dates as confirmed vendor batches. P06/P10 need focused cross-component data-state regressions. Test records, test-database reset and provider authorization must follow the main audit's guards. Preserve the working database and all existing uncommitted source.

## Corrections after the findings phase

The root findings phase was recorded in `COMPLETE_APPLICATION_AUDIT.md` before this batch. Initial inventory/status rows above remain historical source findings; the following changes are separate implementation evidence.

- P04: member settings explain independent in-app and eligible transactional-email choices, delivery enablement and security/account exceptions. No preference backend policy was changed.
- P05: new sales preferences offer price/name order only. An existing `popular` value remains visible as “Legacy setting (alphabetical)” so old preferences can round-trip and be changed; no popularity data or ranking was invented.
- P07 and a limited P06 correction: failed customer lookup shows Error/Retry and blocks Create Order submission. Failed/unloaded course/pricing metadata also blocks that drawer, offers Retry and hides a default zero-rate commission claim. `useSalesTerms` now exposes error/refetch to consumers. Other metadata-helper consumers remain P06 follow-up work.
- P08: both learner empty/no-filter-match Browse Courses controls are disabled and labeled “Course catalog unavailable”, with the missing LMS connection stated. No catalog endpoint was added.
- P11: when the payment list is truncated, all four KPI labels and an explicit summary/filter scope note identify shown records; older records are explicitly not searched. Untruncated successful zero history retains “Total Spent” and zero. Complete server pagination/filtering/aggregates remain outstanding.
- P03: generated dates are labeled proposed commercial start dates, with unconfirmed LMS availability. Unsupported 09:00/next-batch claims are removed. Local-seat success says “Commercial seat recorded”, with separate LMS confirmation required. The generated date rule and business data are unchanged.
- P09: failed/unknown/unmapped/unenrolled access uses unavailable notes rather than “setting up”. Pending/processing still awaits confirmation, without time or support-dispatch promises. Only confirmed enrolled access exposes the mapped URL. No adapter or real provider call was added.

Changed application files: `affiliate/settings/SettingsSections.tsx`; `student/settings/StudentSettingsPage.tsx`, `student/courses/MyCoursesPage.tsx`, `student/payments/StudentPaymentsPage.tsx`; `sales-agent/settings/SettingsPage.tsx`, `sales-agent/orders/CreateOrderDrawer.tsx`, `sales-agent/customers/CustomerActions.tsx`, `sales-agent/useSalesPreferences.ts` (all under `src/components`); `api/app/Services/LmsIntegrationService.php`.

Focused tests: new `tests/partner-learner-regressions.test.cjs`; extended `tests/lms-reconcile.test.php` and its Node wrapper. `node --test tests/partner-learner-regressions.test.cjs tests/lms-reconcile.test.cjs` passed **8/8**: seven actual-component rendered/handler cases plus the PHP wrapper now covering **18** isolated scenarios. Tests invoke actual Retry/submit handlers against fake hooks, and actual LMS access/reconcile against in-memory PDO. Syntax-only PHP lint passed for both changed PHP files. Repository/build/browser/database-backed results belong to the main report and must not be inferred from these isolated tests.

Final targeted ESLint passed with zero errors or warnings for the eight changed partner/learner TypeScript files and the two JavaScript regression files. The focused tests were rerun after formatting and passed again. Full-repository lint and build results remain the main report's responsibility.

LMS catalog/availability, progress/completion/certificates, real provider enrollment and P10 suspended commercial-seat display remain blocked/outstanding. No working database, credentials, provider, mail worker or financial job was invoked by this batch. No commit or push was made.
