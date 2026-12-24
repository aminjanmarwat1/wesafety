# Dashboard static-content and functionality audit

Date: 9 October 2026 (Asia/Karachi)

## Result

Static and unfinished parts exist. However, the five main dashboard implementations use backend APIs for their business statistics, tables and charts. No hardcoded sample KPI/chart dataset was identified in those implementations during this source review.

Admin and Manager are the same portal in this project, not separate dashboard implementations. `src/api/team.ts:14` names the role “Admin / Manager”; `src/lib/portalAuth.ts:49` maps the API admin role to the admin portal. Support, Finance and Marketing appear in the team role catalog, but `portalOf()` has no dedicated portal mapping for those roles. This is a portal coverage limitation, not evidence of static dashboard data.

## Scope and limitations

Reviewed dashboard route components, their widgets, data hooks, API clients, corresponding backend routes/services, and searched dashboard-related portal pages for sample data, unfinished features, disabled/no-op controls and coming-soon actions.

This is a source-code audit of the current working tree, including existing uncommitted changes. No authenticated browser session, production database, deployed build or end-to-end workflow was tested. “API-backed” means the code calls a corresponding backend implementation; it does not certify deployment availability, database contents or calculation accuracy. The inventory below records confirmed findings, not a guarantee that every possible UI defect has been found.

Application source was not modified. Only this report was added. Existing working-tree changes were preserved.

## Main dashboard data-source inventory

| Portal / route | Data and widgets | Source evidence | Assessment |
| --- | --- | --- | --- |
| Admin / Manager: `/admin/dashboard` | Student/course/order KPIs, registration/enrollment/sales/referral charts, today's summary, pending tasks, recent orders/enrollments/activity, top courses/affiliates | `src/components/admin/dashboard/AdminDashboardPage.tsx:100`; `src/hooks/useAnalytics.ts:46`; `src/api/analytics.ts:330`; `api/app/Services/DashboardService.php` | API-backed via `/api/analytics/dashboard`; PHP computes data from database queries and permission-scoped modules. |
| Super Admin: `/dashboard` | Revenue/order/affiliate summary, channel mix, revenue trend, commission chart, wallet transactions, recent orders and top performers | `src/routes/_shell.dashboard.index.tsx:102`; `src/hooks/useAnalytics.ts:60`; `src/api/analytics.ts:336`; `api/app/Services/DashboardService.php` | API-backed overview plus separate commission, wallet and payout statistics. Some controls remain incomplete; see findings. |
| Affiliate: `/affiliate/dashboard` | Clicks, referrals, conversions, revenue, commissions, wallet, chart series, referral links and recent referrals | `src/components/affiliate/dashboard/AffiliateDashboardPage.tsx:78`; `src/api/affiliates.ts:342`; `api/app/Services/AffiliateService.php:587` | API-backed via own affiliate performance/profile/wallet hooks. |
| Sales Agent: `/sales-agent/dashboard` | Leads, customers, sales, commissions, targets, funnel, recent leads/sales and follow-ups | `src/components/sales-agent/dashboard/SalesDashboardPage.tsx:96`; `src/api/sales.ts:896`; `api/app/Services/SalesInsightsService.php` | API-backed via `/api/sales/dashboard`. Quick actions and completing follow-ups call mutations. |
| Student / Learner: `/student/dashboard` | Enrolled/active/completed courses, certificates, LMS access, featured course, activity and loyalty balance | `src/components/student/dashboard/StudentDashboardPage.tsx`; `src/hooks/useStudentPortal.ts:49`; `src/api/learner.ts:272`; `api/app/Services/LearnerPortalService.php:59` | API-backed via learner dashboard and own loyalty API. LMS launch uses a server-provided link. |

Backend registrations: `api/routes/api.php:188` (affiliate performance), `:317` (sales dashboard), `:386` (Super Admin overview), `:388` (Admin dashboard), `:410` (learner dashboard).

## Confirmed findings

Priority: **P1** = misleading or broken interaction; **P2** = unavailable advertised feature; **P3** = persistence/personalization improvement. These are functional priorities, not security severity ratings.

| ID | Priority | Portal / affected area | Static or incomplete behavior | Evidence | Recommended change |
| --- | --- | --- | --- | --- | --- |
| F01 | P1 | Super Admin dashboard date selector | “Last 30 days” is a button with no click handler or range state. Overview queries and sales export use a fixed period. It does not open a picker. | `src/routes/_shell.dashboard.index.tsx:141`; `src/hooks/useAnalytics.ts:60`; export filters at route `:115` | Implement shared date-range state, pass it to supported API queries and export, and label any widgets with independent periods. Alternatively display the fixed period as text. |
| F02 | P1 | Super Admin dashboard Activity tab | “Custom Range” can be selected, but the range lookup has no custom mapping or date inputs. It falls back to `30d`. | `src/routes/_shell.dashboard.index.tsx:514`, `:529`, `:572` | Add start/end dates and send them to the activity API; otherwise remove the unsupported option. |
| F03 | P3 | Super Admin dashboard Quick Actions | Favorites, last-used labels and recent action history live only in React state. Reloading/remounting resets them to initial values. The activity list starts empty; it is not fabricated history. | `src/routes/_shell.dashboard.index.tsx:690`, `:701`, `:721`, `:734`; `src/data/quickActions.ts` | Persist preferences/history consistently. Admin's `useQuickActionPrefs()` already provides browser-local persistence and can guide the approach; server storage would support multiple devices. |
| F04 | P2 | Admin and Super Admin Announcements | Entire module is an explicit “Not available yet” page. Publishing, listing and announcement details are unavailable. Admin create/detail routes redirect to the placeholder landing page. | `src/routes/admin._shell.announcements.index.tsx:12`; `src/routes/_shell.announcements.index.tsx:12`; `src/routes/admin._shell.announcements.create.tsx`; `src/routes/admin._shell.announcements.$id.tsx` | Implement announcement CRUD, audience selection and delivery, or remove unavailable navigation until ready. Existing event notifications are a different working feature. |
| F05 | P2 | Admin affiliate marketing materials | Static unavailable page; no managed banners, posts, templates or material downloads. | `src/routes/admin._shell.affiliates.materials.tsx:12` | Implement asset upload/storage, metadata and affiliate access, or hide the entry until supported. |
| F06 | P2 | Affiliate Campaigns | Static unavailable page with a link to referral links. Campaign details redirect to the landing page. No campaign grouping/management or campaign-level results UI. | `src/routes/affiliate._shell.campaigns.index.tsx:17`; `src/routes/affiliate._shell.campaigns.$id.tsx` | Implement campaign entities linked to referral links and aggregate actual performance, or remove the entry. Referral Links and Performance already use actual data. |
| F07 | P2 | Learner My Courses / Browse Courses | Both Browse Courses buttons only show a coming-soon toast. No catalog opens. | `src/components/student/courses/MyCoursesPage.tsx:232`, `:327`; `src/components/student/studentMeta.ts:131` | Build the learner catalog and enrollment/request flow, or replace the buttons with a useful existing destination. |
| F08 | P1 | Super Admin Enrollments / Send Study Nudge | Dialog permits drafting a message and clicking “Dispatch Nudge”, but handler only reports that messaging is not connected. Nothing is sent. | `src/routes/_shell.enrollments.index.tsx:992`; dialog at `:1378`; dispatch control around `:1432` | Connect an authorized messaging endpoint and report actual delivery/queue status, or disable dispatch and clearly label the dialog as draft-only. |
| F09 | P2 | Admin / Manager settings: commission preferences | Default rate inputs are disabled displays of platform values. Large-commission flag threshold is fixed at zero; personal commission notification toggle is fixed off. Handlers are no-ops and these preferences are not saved. | `src/components/admin/settings/ProgrammeSettings.tsx:19`, `:49`, `:77` | Keep true platform values as read-only policy text. Implement personal defaults/thresholds/alerts with stored settings and consumers before enabling controls. |
| F10 | P2 | Admin / Manager settings: referral preferences | Queue order is fixed to newest, reminders to off, self-referral flag and conversion alert toggles to false. Disabled with no-op handlers. | `src/components/admin/settings/ProgrammeSettings.tsx:140` | Implement stored preferences and wire queue ordering, reminder scheduling and flags/alerts to them. |
| F11 | P2 | Admin / Manager settings: loyalty preferences | Adjustment warning threshold fixed at zero, show-PKR-value toggle off, redemption view fixed to all, pending-redemption alerts off. Disabled and not saved. Actual programme limits below these controls come from the API. | `src/components/admin/settings/ProgrammeSettings.tsx:216` | Implement stored preferences and their actual behavior; display server limits separately as policy information. |
| F12 | P2 | Admin notification settings | Email digest selector is disabled. Summary/digest email scheduling is unsupported; individual event emails are separate. | `src/components/admin/settings/NotificationSettings.tsx:116` | Implement digest aggregation and scheduling before enabling the setting. |
| F13 | P2 | Admin profile and Super Admin settings | Two-factor authentication is unavailable. Super Admin settings also show maintenance lock-out as unavailable. | `src/components/admin/profile/SecuritySection.tsx:263`; `src/routes/_shell.settings.index.tsx:168`, `:176`, `:254`, `:262` | Implement the underlying authentication/maintenance workflows before enabling controls. |
| F14 | P2 | Super Admin programme settings | Two-tier affiliate royalties and student-to-student referral incentives are fixed-off unsupported options. | `src/routes/_shell.settings.index.tsx:363`, `:401` | Add the corresponding attribution/reward/commission rules and ledgers before enabling. Existing single-level affiliate referral and commission features are API-backed. |
| F15 | P2 | Super Admin notifications / verification settings | SMS OTP, outgoing webhooks, and SMS/WhatsApp alerts are disabled unsupported options. | `src/routes/_shell.settings.index.tsx:415`, `:520`, `:530` | Add providers, event delivery and verification handling, then enable configuration. Manually opening WhatsApp links in Sales is a different feature. |
| F16 | P2 | Super Admin payout settings | Automatic bank/mobile-wallet transfer and automatic tax withholding toggles are fixed false and disabled. | `src/routes/_shell.settings.index.tsx:474` | Integrate transfer/tax processing before enabling. Current payout processing records payments performed outside the platform; payout records and statistics remain API-backed. |
| F17 | P2 | Sales Agent settings | Follow-up reminder timing is hardcoded to `60` minutes; selector is disabled with an empty change handler. Notification generation also uses a one-hour window. | `src/components/sales-agent/settings/SettingsPage.tsx:228`; `api/app/Services/NotificationService.php:128` | Keep the shared policy as plain read-only text, or implement per-agent reminder preferences and consume them in scheduling. |

## Static content that is expected, not missing integration

- Navigation labels, route destinations, icons, chart colors/legends, status maps, button labels and help article text are ordinary static UI configuration. Examples include dashboard action arrays and `src/content/help/*.ts`.
- `src/data/quickActions.ts` contains an action catalog, default favorites and null last-used values. `INITIAL_RECENT_ACTIVITY` is empty. It is not a fake business-activity dataset.
- `src/data/students.ts` contains student types in the reviewed file, not a hardcoded student-record dataset.
- Some policy labels are fixed because the implementation uses a single policy: last valid click attribution, on-request payouts and one-level commission. Values read from platform configuration are not mock operational statistics.
- Disabled controls can be correct permissions/loading/eligibility behavior. For example, the Sales lead Email button is disabled when the lead has no email (`src/components/sales-agent/leads/LeadDrawer.tsx:414`). That is not an unfinished Email feature.
- `Math.random()` in affiliate code suggestions and sidebar skeleton widths does not generate fake dashboard KPIs.

## Development-only sample / preview functionality

| Location | Behavior | Production assessment |
| --- | --- | --- |
| `src/lib/adminSearch.ts:23` | Parses `?mock=empty` / `?mock=error` only when `import.meta.env.DEV` is true | Explicit production guard returns undefined. These preview states are not evidence of fabricated live data. |
| `src/components/admin/students/ImportStudentsPage.tsx:387` | Sample CSV import shortcut | Rendered only in development; sample module is dynamically imported. |
| `src/components/students/ImportStudentsWizard.tsx:267` | Equivalent sample CSV shortcut in shared/Super Admin flow | Rendered only in development. |

A development build intentionally exposes these tools. Deploy a production build to obtain the production guards. This audit did not inspect a deployed bundle.

## Data-display limitations worth testing

1. **Fallback zero values:** Super Admin KPI cards use `summary?.… ?? 0` and `payoutStats.data?.… ?? 0`. Loading is handled, but KPI cards do not independently replace those fallbacks with an error state. A failed request can therefore leave zero-looking KPIs while other widgets show errors. Learner loyalty also falls back to zero when its separate loyalty request has no data. These are fallback values, not sample datasets. Prefer an unavailable indicator after a failed request.
2. **Incomplete per-widget error handling:** Super Admin top-course/top-affiliate lists do not have the same explicit overview error branch as the revenue and recent-orders sections. Test request failure to ensure they do not imply genuinely empty results.
3. **Refresh semantics:** API-backed does not mean continuously updating. Admin and Super Admin dashboard queries set `staleTime: 60_000` and do not configure periodic refetch in `useAnalytics.ts`. Add polling or explicit refresh only if continuously updated figures are required.
4. **External LMS scope:** The learner dashboard reports course/access/certificate data from the platform and launches the external LMS. Its copy explicitly places lessons and learning progress in that LMS. Confirm deployed LMS setup before treating launch availability as verified.
5. **Other staff roles:** Support, Finance and Marketing have no dedicated portal mapping in `src/lib/portalAuth.ts:49`. Verify the intended sign-in experience for these role slugs before promising separate dashboards.

## Recommended order of work

1. Correct the Super Admin date button, unsupported Activity custom range and non-delivering Study Nudge interaction (F01, F02, F08).
2. Make failed API requests show unavailable values instead of apparent zeros/empty results.
3. Decide which unavailable modules belong in the product, then implement or remove their navigation (F04–F07).
4. Implement the settings users actually need, including persistence and the behavior that consumes each setting (F09–F17).
5. Persist Super Admin quick-action preferences/history consistently (F03), and confirm the intended portal behavior for other staff roles.

## Suggested acceptance checks after implementation

- Sign in as Super Admin, Admin/Manager, Affiliate, Sales Agent and Learner; confirm only permitted records appear.
- Change a database-backed order/payment/referral/enrollment and confirm the corresponding dashboard updates after refresh.
- Change each supported date range; compare chart/KPI periods and exported rows with the requested dates.
- Verify Custom Range sends explicit start/end dates rather than silently selecting 30 days.
- Fail each dashboard API request and verify no KPI or empty-list state implies a valid zero result.
- Refresh after updating preferences and confirm the intended persistence scope.
- Confirm a dispatched nudge creates an actual queued/delivered message with truthful status.
- Verify unavailable controls are clearly labeled, and development import/preview shortcuts are absent from production UI.

These checks are recommendations for follow-up validation; they were not executed as part of this report-only source audit.
