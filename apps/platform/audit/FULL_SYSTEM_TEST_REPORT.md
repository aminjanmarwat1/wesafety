# Full system test report — current implementation

Snapshot 2026-10-12T21:11:11.454Z; HEAD 654725a5df9393cfcef7e4c37a3efdddaf2fb781. Historical report retained separately.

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

Original failures retained: DataTable original regression; old security certificate-200 contract; old 112-permission assertions after announcement permissions (corrected checks prove new slugs as well as count); first announcement inaccessible exact label (application label corrected and browser PASS); guarded runner local-only lookup; initial unapplied campaign migration collided with existing scaffold (corrected forward migration reuses it); maintenance fixture assumed a nonexistent card ID (semantic region corrected; nine browser checks PASS); materials fixture reached 26 passing checks then queried wrong audit/migration table names (corrected fixture: 28 API and 12 browser checks PASS); initial MFA credential recheck used a lookup without password hashes (verification-only lookup repaired; core login and permission suites each 115 PASS); MFA helper environment lacked the reset-only database name (explicit approved child target restored); settings fixture expected permanent 2FA unavailability (real key/unenrolled state now 94 PASS); MFA concurrency attempts timed out before all lock waits were established (partial results retained; the later complete six-scenario run passes with actual lock waits). The staff-enrollment boundary initially mismatched server/client HTML; actual browser stacks established the defect, matching first-render placeholders repaired it, the focused real-component regression passes and the latest staff browser run has no page exceptions. Claude continuation: batch 25 apischedule FAIL was an application defect (a weekly event captured just after Monday's cutoff was retention-expired before a late producer run; reproduced because the run happened on a Monday); batch 26 notification/mail/schedule results are mixed-version (NotificationService edited mid-run) and are superseded by batch 28; batch 27 exposed a second defect (SET-order left the retention reason empty); batch 29 stsettings-db FAIL was a stale assertion that two-factor is unavailable, now asserting the implemented unenrolled state; three drive suites (staffiliates-db, stmail-db, stplatform-db) asserted pre-feature placeholders and run as reviewed overrides asserting the implemented behavior. Batch 30 full regression: 35 PASS, 7 FAIL — four stale expectations (apiloyalty permission total before migrations 023/025; apiplatform public keys before the maintenance flag; stlearnerportal-db and stempty-db treating the documented certificate 503 as an error), now reviewed overrides that assert the implemented state; two application defects in the new MFA boundary, fixed and covered by actual-boundary regressions: (1) a signing-out Super Admin landed on /login instead of /secure-admin-login — the first fix (stable identity on protected pages) was necessary but insufficient (batch 31 still FAIL); an instrumented diagnostic (batches 32–33) recorded a single history push to /login and showed that the boundary changed element type when the pathname became public before the router committed, remounting the old portal whose guard replaced the navigation; the boundary now keeps one element identity on every path and stauth PASSES; (2) staff lost the forced-password-change confirmation while the enrollment check loaded — the change page now resolves the gate status first (stpassword PASS). ststudents: the Playwright call log (batch 34) shows the top-right toast stack intercepting the Reactivate click while hovered (Sonner pauses dismissal under the pointer); toast configuration and page are unchanged since HEAD, so this is a pre-existing low-severity UX observation; the reviewed override moves the pointer away and waits for toasts to clear without changing assertions. Original logs and prebatch archives remain available. No application rule was weakened to satisfy a fixture.

Only the approved tst_partner_platform_test database at 127.0.0.1:3306 is reset. Every integration batch uses a fresh retained temporary MariaDB data directory, verifies listener ownership and @@datadir/port, refuses occupied/unknown ports, and shuts down its own servers. Never connect to C:/xampp/mysql/data. No real money/mail/LMS call, scheduler installation, application .env edit, commit, push or history rewrite. Uploaded fixture files remain retained; database isolation does not mean filesystem storage is unchanged. Prior proofs/output are archived before runner reuse. Production migration history is preserved.

No real provider, deployed worker or exhaustive control acceptance is established. The installed library vector review is separate from MFA authentication acceptance. A failed suite stays FAIL until a corrected completed run replaces it. Current completed suite matrix: implementation-suite-results.json.

Release: NOT_READY_FOR_PRODUCTION. Remaining required work and acceptance: operational MFA key custody and staging recovery; digest/quiet-hour worker deployment on approved staging; authoritative LMS sellability/catalog/schedule/progress/completion/certificates (BLOCKED: no vendor documentation or nonproduction tenant); generated sales batch dates; exhaustive per-control negative/error/export/mobile acceptance beyond the executed scenarios; legacy lint debt (formatting in 39 files, 9 explicit-any); deployed-worker financial boundaries; real SMTP receipt. All seven features are implemented and accepted locally within the executed scenarios. Programme options that are not on the required feature list (second commission tier, SMS, webhooks, payment gateways, tax) remain honestly disabled pending a product scope decision. Review documents are not implemented features.
