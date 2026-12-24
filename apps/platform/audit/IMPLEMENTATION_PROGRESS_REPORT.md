# Implementation progress report

Snapshot 2026-10-12T21:11:11.454Z; main, 654725a5df9393cfcef7e4c37a3efdddaf2fb781. Ongoing implementation, not a completed release.

Implemented: certificate endpoint refuses local issuance claims with explicit unavailable response and ownership checks; actual certificate unavailable/retry regression; DataTable mode-transition fix with reproduced original failure; announcement management and role-specific recipient feeds; owner-scoped affiliate campaigns over existing campaign/link records with actual grouped metrics; persistent maintenance API policy and private Super Admin recovery; protected immutable marketing-material uploads, publishing, archive withdrawal and attachment downloads; opt-in MFA with 45 API checks including six independent-PDO races and 12 browser checks; digest/quiet-hour consumer with 32 API/service and nine browser checks plus eight separately recorded scheduling scenarios; installed mandatory staff policy with 25 API checks plus six recovery checks and two independent policy races; 10 browser checks PASS after the confirmed SSR hydration defect was repaired and covered by an actual-component regression. Claude continuation (12 October): two scheduling retention defects fixed (payload expiry now measured from due time with a 15-day capture bound; the retention reason is recorded); staff notification sound consumer implemented with consent marker, server-time cursor, gesture-unlocked audio, API, service and browser acceptance; public referral tracking now blocked during maintenance; the test-only LMS provider restricted to testing/local environments; stale Super Admin materials placeholder and two-factor help text replaced; MFA boundary keeps one element identity across sign-out/session/role changes (Super Admin sign-out returns to /secure-admin-login) and the forced-password-change page resolves the staff gate before navigating so its confirmation is shown. Dummy-data removal (batches 38–39; audit/DUMMY_DATA_REMOVAL_REPORT.md): learner and sales-agent views no longer present staff-recorded progress, estimated learning hours or local certificate numbers as LMS data; Admin/Super Admin progress is labelled staff-recorded; sales start dates are labelled proposals; 206 KPI cards now show 'Unavailable' instead of 0 when their request fails; demo seeding restricted to local/testing. Acceptance is limited to the current completed suite rows below. An active rerun does not erase a failed completed result until it finishes.

| Check | Current result | Evidence |
| --- | --- | --- |
| Isolated unit/component/service | 68 PASS, 0 failures | claude-unit-final.log |
| TypeScript / production build | PASS / PASS | claude-types-final.log; claude-build-final.log |
| PHP syntax | 183 files; 0 failures | claude-php-lint.json |
| Whole-tree ESLint versus actual HEAD | FAIL (legacy): HEAD 497 errors/17 warnings, current 487/14; 0 new findings | application-eslint-comparison.json |
| Order/payment independent-PDO races | 6 real-PDO concurrency scenarios passed; persisted order/payment state read back. | implementation-batch35-browser-final.log; order-concurrency-db-results.json |
| Forward-only migration rehearsal (local) | 020 schema populated by the seeder, ordinary non-fresh migrate.php applies 021–027; counts, financial totals and credential hashes unchanged; second run no-op; live API on upgraded data — 27 PASS (first run's own fixture used the affiliate materials feed for staff; corrected to ?manage=1) | implementation-batch37-migration.log; implementation-batch36-migration.log |
| Scheduling extras | Five mixed-digest checks, CLI dry run/invalid limits and both producer-race launch orders PASS on final code; repeated base suite counted once | implementation-batch28-api.log |
| Staff MFA recovery and policy races | Six recovery checks and two independent races PASS; repeated base 25 counted once | implementation-batch29-integration.log |
| Pinned installed TOTP primitive review | Six RFC vectors and invalid-code rejection PASS; API/browser acceptance counted separately | implementation-totp-upstream-review.log |
| Pure harness regressions | Five PASS, no database | implementation-runner-localonly-test.log |

| Current integration suite | Latest completed result | Passed | Failed | Evidence |
| --- | --- | ---: | ---: | --- |
| apilearnerportal | PASS | 97 | 0 | implementation-batch38-dummydata.log |
| apisecurity | PASS | 115 | 0 | implementation-batch29-integration.log |
| apiannouncements | PASS | 23 | 0 | implementation-batch29-integration.log |
| apicampaigns | PASS | 22 | 0 | implementation-batch29-integration.log |
| apimaintenance | PASS | 26 | 0 | implementation-batch29-integration.log |
| apitest | PASS | 115 | 0 | implementation-batch45-courses-staff.log |
| apimaterials | PASS | 28 | 0 | implementation-batch29-integration.log |
| apimfa | PASS | 45 | 0 | implementation-batch29-integration.log |
| apimfastaff | PASS | 25 | 0 | implementation-batch29-integration.log |
| apisettings | PASS | 94 | 0 | implementation-batch29-integration.log |
| apischedule | PASS | 34 | 0 | implementation-batch28-api.log |
| apimail | PASS | 86 | 0 | implementation-batch28-api.log |
| apinotifications | PASS | 96 | 0 | implementation-batch28-api.log |
| stannouncements-db | PASS | 13 | 0 | implementation-batch38-dummydata.log |
| stmaterials-db | PASS | 12 | 0 | implementation-batch38-dummydata.log |
| stcampaigns-db | PASS | 12 | 0 | implementation-batch38-dummydata.log |
| stmaintenance-db | PASS | 9 | 0 | implementation-batch38-dummydata.log |
| stmfa-db | PASS | 12 | 0 | implementation-batch38-dummydata.log |
| stschedule-db | PASS | 9 | 0 | implementation-batch38-dummydata.log |
| stmfastaff-db | PASS | 10 | 0 | implementation-batch38-dummydata.log |
| apiescalations | PASS | 17 | 0 | implementation-batch28-api.log |
| apischedule-races | PASS | 34 | 0 | implementation-batch28-api.log |
| apisound | PASS | 15 | 0 | implementation-batch28-api.log |
| apimfastaffextra | PASS | 25 | 0 | implementation-batch29-integration.log |
| apimfastaffraces | PASS | 25 | 0 | implementation-batch29-integration.log |
| apireferrals | PASS | 94 | 0 | implementation-batch29-integration.log |
| apilms | PASS | 96 | 0 | implementation-batch38-dummydata.log |
| apistudents | PASS | 113 | 0 | implementation-batch38-dummydata.log |
| apicourses | PASS | 120 | 0 | implementation-batch30-regression.log |
| apienrollments | PASS | 119 | 0 | implementation-batch38-dummydata.log |
| apiorders | PASS | 138 | 0 | implementation-batch30-regression.log |
| apiaffiliates | PASS | 165 | 0 | implementation-batch30-regression.log |
| apicommissions | PASS | 122 | 0 | implementation-batch30-regression.log |
| apiwallet | PASS | 142 | 0 | implementation-batch30-regression.log |
| apipayouts | PASS | 105 | 0 | implementation-batch30-regression.log |
| apiloyalty | PASS | 106 | 0 | implementation-batch31-integration.log |
| apisales | PASS | 131 | 0 | implementation-batch38-dummydata.log |
| apireports | PASS | 126 | 0 | implementation-batch30-regression.log |
| apianalytics | PASS | 55 | 0 | implementation-batch30-regression.log |
| apiactivity | PASS | 27 | 0 | implementation-batch30-regression.log |
| apitransactions | PASS | 132 | 0 | implementation-batch30-regression.log |
| apihelp | PASS | 93 | 0 | implementation-batch30-regression.log |
| apiplatform | PASS | 83 | 0 | implementation-batch31-integration.log |
| stsound-db | PASS | 12 | 0 | implementation-batch38-dummydata.log |
| stsettings-db | PASS | 40 | 0 | implementation-batch38-dummydata.log |
| stnotifications-db | PASS | 25 | 0 | implementation-batch38-dummydata.log |
| stlms-db | PASS | 21 | 0 | implementation-batch38-dummydata.log |
| stauth | PASS | uncounted | uncounted | implementation-batch38-dummydata.log |
| stteam | PASS | uncounted | uncounted | implementation-batch45-courses-staff.log |
| stpassword | PASS | 55 | 0 | implementation-batch38-dummydata.log |
| ststudents | PASS | 47 | 0 | implementation-batch45-courses-staff.log |
| stcourses-db | PASS | 58 | 0 | implementation-batch45-courses-staff.log |
| stenrollments | PASS | 53 | 0 | implementation-batch39-dummydata.log |
| storders-db | PASS | 64 | 0 | implementation-batch38-dummydata.log |
| staffiliates-db | PASS | 60 | 0 | implementation-batch38-dummydata.log |
| stcommissions-db | PASS | 36 | 0 | implementation-batch38-dummydata.log |
| stwallet-db | PASS | 61 | 0 | implementation-batch38-dummydata.log |
| stpayouts-db | PASS | 73 | 0 | implementation-batch38-dummydata.log |
| stloyalty-db | PASS | 50 | 0 | implementation-batch38-dummydata.log |
| stsales-db | PASS | 37 | 0 | implementation-batch38-dummydata.log |
| streports-db | PASS | 29 | 0 | implementation-batch38-dummydata.log |
| stanalytics-db | PASS | 25 | 0 | implementation-batch38-dummydata.log |
| stactivity-db | PASS | 17 | 0 | implementation-batch38-dummydata.log |
| sttransactions-db | PASS | 27 | 0 | implementation-batch38-dummydata.log |
| stlearnerportal-db | PASS | 36 | 0 | implementation-batch38-dummydata.log |
| streferrals-db | PASS | 28 | 0 | implementation-batch38-dummydata.log |
| sthelp-db | PASS | 28 | 0 | implementation-batch38-dummydata.log |
| stplatform-db | PASS | 32 | 0 | implementation-batch38-dummydata.log |
| stempty-db | PASS | 105 | 0 | implementation-batch45-courses-staff.log |
| stmail-db | PASS | 51 | 0 | implementation-batch38-dummydata.log |
| stportals | PASS | uncounted | uncounted | implementation-batch38-dummydata.log |
| stregister | PASS | uncounted | uncounted | implementation-batch38-dummydata.log |
| apimigration | PASS | 27 | 0 | implementation-batch37-migration.log |
| apidemocleanup | PASS | 36 | 0 | implementation-batch44-democleanup.log |

Latest fully passing current API suites contain 2868 counted assertions, counted once per suite. Browser assertions are not deduplicated unique controls. Older COMPLETE_APPLICATION_AUDIT.md results are separate historical evidence.

Original failures retained: DataTable original regression; old security certificate-200 contract; old 112-permission assertions after announcement permissions (corrected checks prove new slugs as well as count); first announcement inaccessible exact label (application label corrected and browser PASS); guarded runner local-only lookup; initial unapplied campaign migration collided with existing scaffold (corrected forward migration reuses it); maintenance fixture assumed a nonexistent card ID (semantic region corrected; nine browser checks PASS); materials fixture reached 26 passing checks then queried wrong audit/migration table names (corrected fixture: 28 API and 12 browser checks PASS); initial MFA credential recheck used a lookup without password hashes (verification-only lookup repaired; core login and permission suites each 115 PASS); MFA helper environment lacked the reset-only database name (explicit approved child target restored); settings fixture expected permanent 2FA unavailability (real key/unenrolled state now 94 PASS); MFA concurrency attempts timed out before all lock waits were established (partial results retained; the later complete six-scenario run passes with actual lock waits). The staff-enrollment boundary initially mismatched server/client HTML; actual browser stacks established the defect, matching first-render placeholders repaired it, the focused real-component regression passes and the latest staff browser run has no page exceptions. Claude continuation: batch 25 apischedule FAIL was an application defect (a weekly event captured just after Monday's cutoff was retention-expired before a late producer run; reproduced because the run happened on a Monday); batch 26 notification/mail/schedule results are mixed-version (NotificationService edited mid-run) and are superseded by batch 28; batch 27 exposed a second defect (SET-order left the retention reason empty); batch 29 stsettings-db FAIL was a stale assertion that two-factor is unavailable, now asserting the implemented unenrolled state; three drive suites (staffiliates-db, stmail-db, stplatform-db) asserted pre-feature placeholders and run as reviewed overrides asserting the implemented behavior. Batch 30 full regression: 35 PASS, 7 FAIL — four stale expectations (apiloyalty permission total before migrations 023/025; apiplatform public keys before the maintenance flag; stlearnerportal-db and stempty-db treating the documented certificate 503 as an error), now reviewed overrides that assert the implemented state; two application defects in the new MFA boundary, fixed and covered by actual-boundary regressions: (1) a signing-out Super Admin landed on /login instead of /secure-admin-login — the first fix (stable identity on protected pages) was necessary but insufficient (batch 31 still FAIL); an instrumented diagnostic (batches 32–33) recorded a single history push to /login and showed that the boundary changed element type when the pathname became public before the router committed, remounting the old portal whose guard replaced the navigation; the boundary now keeps one element identity on every path and stauth PASSES; (2) staff lost the forced-password-change confirmation while the enrollment check loaded — the change page now resolves the gate status first (stpassword PASS). ststudents: the Playwright call log (batch 34) shows the top-right toast stack intercepting the Reactivate click while hovered (Sonner pauses dismissal under the pointer); toast configuration and page are unchanged since HEAD, so this is a pre-existing low-severity UX observation; the reviewed override moves the pointer away and waits for toasts to clear without changing assertions. Original logs and prebatch archives remain available. No application rule was weakened to satisfy a fixture.

Remaining required work and acceptance: operational MFA key custody and staging recovery; digest/quiet-hour worker deployment on approved staging; authoritative LMS sellability/catalog/schedule/progress/completion/certificates (BLOCKED: no vendor documentation or nonproduction tenant); generated sales batch dates; exhaustive per-control negative/error/export/mobile acceptance beyond the executed scenarios; legacy lint debt (formatting in 39 files, 9 explicit-any); deployed-worker financial boundaries; real SMTP receipt. All seven features are implemented and accepted locally within the executed scenarios. Programme options that are not on the required feature list (second commission tier, SMS, webhooks, payment gateways, tax) remain honestly disabled pending a product scope decision. Review documents are not implemented features.

Only the approved tst_partner_platform_test database at 127.0.0.1:3306 is reset. Every integration batch uses a fresh retained temporary MariaDB data directory, verifies listener ownership and @@datadir/port, refuses occupied/unknown ports, and shuts down its own servers. Never connect to C:/xampp/mysql/data. No real money/mail/LMS call, scheduler installation, application .env edit, commit, push or history rewrite. Uploaded fixture files remain retained; database isolation does not mean filesystem storage is unchanged. Prior proofs/output are archived before runner reuse. Production migration history is preserved.

Changed application/test/migration files since implementation baseline; existing dirty work preserved:

- api/app/Controllers/AnnouncementController.php
- api/app/Controllers/CampaignController.php
- api/app/Controllers/MaterialController.php
- api/app/Controllers/MfaController.php
- api/app/Services/AnnouncementService.php
- api/app/Services/CampaignService.php
- api/app/Services/Mail/EmailNotifier.php
- api/app/Services/Mail/MailOutbox.php
- api/app/Services/Mail/MailTemplates.php
- api/app/Services/Mail/NotificationEmailSchedule.php
- api/app/Services/Mail/NotificationSchedulePolicy.php
- api/app/Services/MaintenanceMode.php
- api/app/Services/MaterialService.php
- api/app/Services/MfaCrypto.php
- api/app/Services/MfaPolicy.php
- api/app/Services/MfaService.php
- api/database/demo-cleanup.php
- api/database/migrations/023_announcements.sql
- api/database/migrations/024_affiliate_campaigns.sql
- api/database/migrations/025_marketing_materials.sql
- api/database/migrations/026_user_mfa.sql
- api/database/migrations/027_notification_email_events.sql
- api/database/schedule-notifications.php
- api/database/send-mail.php
- api/lib/TwoFactorAuth/lib/Algorithm.php
- api/lib/TwoFactorAuth/lib/Providers/Qr/IQRCodeProvider.php
- api/lib/TwoFactorAuth/lib/Providers/Rng/CSRNGProvider.php
- api/lib/TwoFactorAuth/lib/Providers/Rng/IRNGProvider.php
- api/lib/TwoFactorAuth/lib/Providers/Time/ITimeProvider.php
- api/lib/TwoFactorAuth/lib/Providers/Time/LocalMachineTimeProvider.php
- api/lib/TwoFactorAuth/lib/TwoFactorAuth.php
- api/lib/TwoFactorAuth/lib/TwoFactorAuthException.php
- src/api/announcements.ts
- src/api/campaigns.ts
- src/api/materials.ts
- src/api/mfa.ts
- src/components/account/MfaSettings.tsx
- src/components/affiliate/campaigns/CampaignsPage.tsx
- src/components/announcements/AnnouncementsPage.tsx
- src/components/auth/MaintenanceBoundary.tsx
- src/components/auth/MfaEnrollmentBoundary.tsx
- src/components/common/LmsProgressUnavailable.tsx
- src/components/materials/MaterialsPage.tsx
- src/components/super-admin/settings/PlatformMfaSettings.tsx
- src/hooks/useNotificationSound.ts
- src/lib/mfaEnforcement.ts
- src/lib/notificationAudio.ts
- src/routes/_shell.materials.tsx
- src/routes/affiliate._shell.announcements.tsx
- src/routes/affiliate._shell.materials.tsx
- src/routes/sales-agent._shell.announcements.tsx
- src/routes/student._shell.announcements.tsx
- tests/data-table-mode.test.cjs
- tests/kpi-error-states.test.cjs
- tests/learner-certificate-authority.test.cjs
- tests/learner-certificate-authority.test.php
- tests/lms-provider-environment.test.cjs
- tests/lms-provider-environment.test.php
- tests/mail-hardening.test.php
- tests/maintenance-policy.test.cjs
- tests/maintenance-policy.test.php
- tests/material-validation.test.cjs
- tests/material-validation.test.php
- tests/mfa-boundary-hydration.test.cjs
- tests/mfa-boundary-session-change.test.cjs
- tests/mfa-encryption.test.cjs
- tests/mfa-encryption.test.php
- tests/notification-preferences.test.php
- tests/notification-schedule-policy.test.cjs
- tests/notification-schedule-policy.test.php
- tests/notification-sound.test.cjs
- tests/partner-learner-regressions.test.cjs
- tests/production-seeder.test.cjs
- tests/production-seeder.test.php
- api/app/Middleware/AuthMiddleware.php
- api/app/Models/User.php
- api/app/Services/AccountService.php
- api/app/Services/AffiliateService.php
- api/app/Services/AuthService.php
- api/app/Services/LearnerPortalService.php
- api/app/Services/LearnerProfileService.php
- api/app/Services/Lms/LmsProviders.php
- api/app/Services/NotificationService.php
- api/app/Services/PlatformSettingsService.php
- api/app/Services/ReferralService.php
- api/app/Services/SalesOrderService.php
- api/bootstrap.php
- api/config/app.php
- api/database/seeds/DatabaseSeeder.php
- api/routes/api.php
- src/api/auth.ts
- src/api/client.ts
- src/api/learner.ts
- src/api/notifications.ts
- src/api/sales.ts
- src/api/settings.ts
- src/components/account/AccountSecurity.tsx
- src/components/admin/AdminShell.tsx
- src/components/admin/activity/AdminActivityPage.tsx
- src/components/admin/affiliates/AffiliatesListPage.tsx
- src/components/admin/commissions/CommissionsListPage.tsx
- src/components/admin/courses/CourseProfilePage.tsx
- src/components/admin/courses/CoursesListPage.tsx
- src/components/admin/enrollments/EditEnrollmentDialog.tsx
- src/components/admin/enrollments/EnrollmentDetailPage.tsx
- src/components/admin/enrollments/EnrollmentsListPage.tsx
- src/components/admin/enrollments/EnrollmentsTable.tsx
- src/components/admin/loyalty/PointsOverviewPage.tsx
- src/components/admin/loyalty/RedemptionsPage.tsx
- src/components/admin/loyalty/RewardsListPage.tsx
- src/components/admin/orders/OrdersListPage.tsx
- src/components/admin/payouts/PayoutsListPage.tsx
- src/components/admin/profile/ProfilePage.tsx
- src/components/admin/profile/SecuritySection.tsx
- src/components/admin/referrals/ReferralRewardsPage.tsx
- src/components/admin/referrals/ReferralsListPage.tsx
- src/components/admin/sales-agents/SalesAgentsListPage.tsx
- src/components/admin/sales-agents/SalesCommissionPage.tsx
- src/components/admin/settings/NotificationSettings.tsx
- src/components/admin/students/StudentProfilePage.tsx
- src/components/admin/students/StudentsListPage.tsx
- src/components/admin/transactions/TransactionsPage.tsx
- src/components/affiliate/commissions/CommissionsPage.tsx
- src/components/affiliate/dashboard/AffiliateDashboardPage.tsx
- src/components/affiliate/links/ReferralLinksPage.tsx
- src/components/affiliate/payouts/PayoutsPage.tsx
- src/components/affiliate/performance/PerformancePage.tsx
- src/components/affiliate/referrals/ReferralsPage.tsx
- src/components/affiliate/transactions/TransactionsPage.tsx
- src/components/auth/ChangePasswordPage.tsx
- src/components/auth/SecureAdminLogin.tsx
- src/components/auth/common/CommonLoginForm.tsx
- src/components/common/DataTable.tsx
- src/components/courses/CourseForm.tsx
- src/components/layout/AppShell.tsx
- src/components/sales-agent/commissions/CommissionsPage.tsx
- src/components/sales-agent/customers/CustomerActions.tsx
- src/components/sales-agent/customers/CustomerProfilePage.tsx
- src/components/sales-agent/customers/CustomersPage.tsx
- src/components/sales-agent/dashboard/SalesDashboardPage.tsx
- src/components/sales-agent/enrollments/EnrollmentDrawer.tsx
- src/components/sales-agent/enrollments/EnrollmentProgress.tsx
- src/components/sales-agent/enrollments/EnrollmentsPage.tsx
- src/components/sales-agent/enrollments/enrollmentMeta.ts
- src/components/sales-agent/leads/LeadsPage.tsx
- src/components/sales-agent/orders/OrderDrawer.tsx
- src/components/sales-agent/orders/OrdersPage.tsx
- src/components/sales-agent/payouts/PayoutsPage.tsx
- src/components/sales-agent/performance/PerformancePage.tsx
- src/components/sales-agent/profile/ProfileSecurity.tsx
- src/components/sales-agent/transactions/TransactionsPage.tsx
- src/components/student/certificates/CertificatesPage.tsx
- src/components/student/dashboard/StudentDashboardPage.tsx
- src/components/student/enrollments/StudentEnrollmentDrawer.tsx
- src/components/student/enrollments/StudentEnrollmentsPage.tsx
- src/components/student/orders/StudentOrdersPage.tsx
- src/components/student/player/CoursePlayerPage.tsx
- src/components/student/profile/ProfilePage.tsx
- src/components/students/StudentDetailsDrawer.tsx
- src/components/students/StudentProfileTabs.tsx
- src/components/super-admin/settings/PlatformSettingsForms.tsx
- src/components/super-admin/team/TeamPage.tsx
- src/config/affiliateNavigation.ts
- src/config/navigation.ts
- src/config/salesAgentNavigation.ts
- src/config/studentNavigation.ts
- src/content/help/adminHelp.ts
- src/hooks/useNotifications.ts
- src/hooks/useStudentPortal.ts
- src/lib/portalAuth.ts
- src/lib/superAdminAuth.ts
- src/routeTree.gen.ts
- src/routes/__root.tsx
- src/routes/_shell.affiliates.index.tsx
- src/routes/_shell.announcements.index.tsx
- src/routes/_shell.commissions.index.tsx
- src/routes/_shell.courses.index.tsx
- src/routes/_shell.enrollments.index.tsx
- src/routes/_shell.loyalty.rewards.index.tsx
- src/routes/_shell.orders.index.tsx
- src/routes/_shell.payouts.index.tsx
- src/routes/_shell.sales-agents.index.tsx
- src/routes/_shell.settings.index.tsx
- src/routes/_shell.students.index.tsx
- src/routes/admin._shell.affiliates.materials.tsx
- src/routes/admin._shell.announcements.index.tsx
- src/routes/affiliate._shell.campaigns.$id.tsx
- src/routes/affiliate._shell.campaigns.index.tsx
- src/services/adminProfileApi.ts
- src/services/adminSettingsApi.ts
