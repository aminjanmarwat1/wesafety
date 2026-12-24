# Implementation progress report

Snapshot 2026-10-12T05:50:08.278Z; main, 654725a5df9393cfcef7e4c37a3efdddaf2fb781. Ongoing implementation, not a completed release.

Implemented: certificate endpoint refuses local issuance claims with explicit unavailable response and ownership checks; actual certificate unavailable/retry regression; DataTable mode-transition fix with reproduced original failure; announcement management and role-specific recipient feeds; owner-scoped affiliate campaigns over existing campaign/link records with actual grouped metrics; persistent maintenance API policy and private Super Admin recovery; protected immutable marketing-material uploads, publishing, archive withdrawal and attachment downloads; opt-in MFA with 45 API checks including six independent-PDO races and 12 browser checks; digest/quiet-hour consumer with 32 API/service and nine browser checks plus eight separately recorded scheduling scenarios; installed mandatory staff policy with 25 API checks plus six recovery checks and two independent policy races; 10 browser checks PASS after the confirmed SSR hydration defect was repaired and covered by an actual-component regression. Acceptance is limited to the current completed suite rows below. An active rerun does not erase a failed completed result until it finishes.

| Check | Current result | Evidence |
| --- | --- | --- |
| Isolated unit/component/service | 58 PASS, zero failures/skips | implementation-staff-mfa-unit-final.log |
| Current TypeScript / production build | PASS / PASS | implementation-staff-mfa-types-final.log; implementation-staff-mfa-build-final.log |
| PHP syntax | 181 files; 0 failures | implementation-staff-mfa-php-lint.json |
| New materials focused lint | PASS | implementation-materials-focused-lint.log |
| Current whole-tree lint comparison | 489 legacy errors/14 warnings; zero new versus actual HEAD | implementation-staff-mfa-eslint-comparison.log |
| Additional guarded scheduling | Five mixed-digest checks, one CLI boundary and two independent producer races PASS; repeated base 32 excluded | implementation-batch16-api.log; schedule-race result.json files |
| Additional guarded staff recovery and policy races | Six recovery checks and two independent races PASS; repeated base 25 excluded | implementation-batch22-api.log; staff-policy-race result.json files |
| Pinned installed TOTP primitive review | Six RFC vectors and invalid-code rejection PASS; API/browser acceptance remains separately counted | implementation-totp-upstream-review.log |
| Pure harness regressions | Five PASS, no database | implementation-runner-localonly-test.log |

| Current integration suite | Latest completed result | Passed | Failed | Evidence |
| --- | --- | ---: | ---: | --- |
| apilearnerportal | PASS | 91 | 0 | implementation-batch1-api.log |
| apisecurity | PASS | 115 | 0 | implementation-batch9-api.log |
| apiannouncements | PASS | 23 | 0 | implementation-batch6-api.log |
| apicampaigns | PASS | 22 | 0 | implementation-batch4-api.log |
| apimaintenance | PASS | 24 | 0 | implementation-batch17-api.log |
| apitest | PASS | 115 | 0 | implementation-batch9-api.log |
| apimaterials | PASS | 28 | 0 | implementation-batch7-integration.log |
| apimfa | PASS | 45 | 0 | implementation-batch17-api.log |
| apimfastaff | PASS | 25 | 0 | implementation-batch18-api.log |
| apisettings | PASS | 94 | 0 | implementation-batch10-api.log |
| apischedule | PASS | 32 | 0 | implementation-batch15-integration.log |
| apimail | PASS | 86 | 0 | implementation-batch14-api.log |
| apinotifications | PASS | 96 | 0 | implementation-batch16-api.log |
| stannouncements-db | PASS | 13 | 0 | implementation-batch5-integration.log |
| stmaterials-db | PASS | 12 | 0 | implementation-batch7-integration.log |
| stcampaigns-db | PASS | 12 | 0 | implementation-batch7-integration.log |
| stmaintenance-db | PASS | 9 | 0 | implementation-batch7-integration.log |
| stmfa-db | PASS | 12 | 0 | implementation-batch13-browser.log |
| stschedule-db | PASS | 9 | 0 | implementation-batch15-integration.log |
| stmfastaff-db | PASS | 10 | 0 | implementation-batch24-browser.log |

Latest fully passing current API suites contain 796 counted assertions, counted once per suite. Browser assertions are not deduplicated unique controls. Older COMPLETE_APPLICATION_AUDIT.md results are separate historical evidence.

Original failures retained: DataTable original regression; old security certificate-200 contract; old 112-permission assertions after announcement permissions (corrected checks prove new slugs as well as count); first announcement inaccessible exact label (application label corrected and browser PASS); guarded runner local-only lookup; initial unapplied campaign migration collided with existing scaffold (corrected forward migration reuses it); maintenance fixture assumed a nonexistent card ID (semantic region corrected; nine browser checks PASS); materials fixture reached 26 passing checks then queried wrong audit/migration table names (corrected fixture: 28 API and 12 browser checks PASS); initial MFA credential recheck used a lookup without password hashes (verification-only lookup repaired; core login and permission suites each 115 PASS); MFA helper environment lacked the reset-only database name (explicit approved child target restored); settings fixture expected permanent 2FA unavailability (real key/unenrolled state now 94 PASS); MFA concurrency attempts timed out before all lock waits were established (partial results retained; the later complete six-scenario run passes with actual lock waits). The staff-enrollment boundary initially mismatched server/client HTML; actual browser stacks established the defect, matching first-render placeholders repaired it, the focused real-component regression passes and the latest staff browser run has no page exceptions. Original logs and prebatch archives remain available. No application rule was weakened to satisfy a fixture.

Remaining required implementation and acceptance: operational MFA key custody and staging recovery; digest/quiet-hour worker deployment; remaining unsupported preference/catalog actions; authoritative LMS sellability/catalog/schedule/progress/completion/certificates; current incomplete or failed browser scenarios; exhaustive control-level negative/error/export/mobile acceptance; remaining lint and financial/deployed-worker boundaries. All seven features remain required. Real LMS documentation/nonproduction tenant, approved SMTP mailbox and deployed staging workers remain external dependencies. Review documents are not implemented features.

Only the approved tst_partner_platform_test database at 127.0.0.1:3306 is reset. Every integration batch uses a fresh retained temporary MariaDB data directory, verifies listener ownership and @@datadir/port, refuses occupied/unknown ports, and shuts down its own servers. Never connect to C:/xampp/mysql/data. No real money/mail/LMS call, scheduler installation, application .env edit, commit, push or history rewrite. Uploaded fixture files remain retained; database isolation does not mean filesystem storage is unchanged. Prior proofs/output are archived before runner reuse. Production migration history is preserved.

Changed application/test/migration files since implementation baseline; existing dirty work preserved:

- api/app/Controllers/AnnouncementController.php
- api/app/Controllers/CampaignController.php
- api/app/Controllers/MaterialController.php
- api/app/Controllers/MfaController.php
- api/app/Services/AnnouncementService.php
- api/app/Services/CampaignService.php
- api/app/Services/Mail/MailOutbox.php
- api/app/Services/Mail/MailTemplates.php
- api/app/Services/Mail/NotificationEmailSchedule.php
- api/app/Services/Mail/NotificationSchedulePolicy.php
- api/app/Services/MaintenanceMode.php
- api/app/Services/MaterialService.php
- api/app/Services/MfaCrypto.php
- api/app/Services/MfaPolicy.php
- api/app/Services/MfaService.php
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
- src/components/materials/MaterialsPage.tsx
- src/components/super-admin/settings/PlatformMfaSettings.tsx
- src/routes/_shell.materials.tsx
- src/routes/affiliate._shell.announcements.tsx
- src/routes/affiliate._shell.materials.tsx
- src/routes/sales-agent._shell.announcements.tsx
- src/routes/student._shell.announcements.tsx
- tests/data-table-mode.test.cjs
- tests/learner-certificate-authority.test.cjs
- tests/learner-certificate-authority.test.php
- tests/mail-hardening.test.php
- tests/maintenance-policy.test.cjs
- tests/maintenance-policy.test.php
- tests/material-validation.test.cjs
- tests/material-validation.test.php
- tests/mfa-boundary-hydration.test.cjs
- tests/mfa-encryption.test.cjs
- tests/mfa-encryption.test.php
- tests/notification-preferences.test.php
- tests/notification-schedule-policy.test.cjs
- tests/notification-schedule-policy.test.php
- tests/partner-learner-regressions.test.cjs
- api/app/Middleware/AuthMiddleware.php
- api/app/Models/User.php
- api/app/Services/AccountService.php
- api/app/Services/AffiliateService.php
- api/app/Services/AuthService.php
- api/app/Services/LearnerPortalService.php
- api/app/Services/NotificationService.php
- api/app/Services/PlatformSettingsService.php
- api/bootstrap.php
- api/config/app.php
- api/database/seeds/DatabaseSeeder.php
- api/routes/api.php
- src/api/auth.ts
- src/api/client.ts
- src/api/settings.ts
- src/components/account/AccountSecurity.tsx
- src/components/admin/profile/ProfilePage.tsx
- src/components/admin/profile/SecuritySection.tsx
- src/components/admin/settings/NotificationSettings.tsx
- src/components/auth/SecureAdminLogin.tsx
- src/components/auth/common/CommonLoginForm.tsx
- src/components/common/DataTable.tsx
- src/components/courses/CourseForm.tsx
- src/components/sales-agent/profile/ProfileSecurity.tsx
- src/components/student/certificates/CertificatesPage.tsx
- src/components/super-admin/settings/PlatformSettingsForms.tsx
- src/config/affiliateNavigation.ts
- src/config/navigation.ts
- src/config/salesAgentNavigation.ts
- src/config/studentNavigation.ts
- src/hooks/useStudentPortal.ts
- src/lib/portalAuth.ts
- src/lib/superAdminAuth.ts
- src/routeTree.gen.ts
- src/routes/__root.tsx
- src/routes/_shell.announcements.index.tsx
- src/routes/_shell.settings.index.tsx
- src/routes/admin._shell.affiliates.materials.tsx
- src/routes/admin._shell.announcements.index.tsx
- src/routes/affiliate._shell.campaigns.$id.tsx
- src/routes/affiliate._shell.campaigns.index.tsx
- src/services/adminProfileApi.ts
- src/services/adminSettingsApi.ts
