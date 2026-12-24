# Backend API source audit

Date: 10 October 2026. This is a read-only source review for the complete application audit. No API request, database connection, SMTP/LMS provider request, worker, migration, seeder, financial job or scheduler installer was executed by this review. No deployment `.env`, credentials, personal records or live logs were inspected. Historical results below are identified as historical, not rerun evidence.

Inputs: `STAGING_GATE.md`, `RELEASE_READINESS_REVIEW.md`, `LMS_INTEGRATION_AUDIT.md`, `PRODUCTION_INITIALIZATION.md`, `MAIL_HARDENING_REPORT.md`, source routes/controllers/services/migrations, isolated test sources and deployment definitions. Application fixes require the root audit's findings stage first.

## Inventory and verification boundary

`api/routes/api.php` declares **330 method/path registrations** targeting **29 controllers**. A source check matched all 330 registrations to an existing public controller method. This proves handler presence only; it does not prove response correctness, persistence or browser functionality.

| Controller | Registrations | Main source path and data operations |
| --- | ---: | --- |
| AccountController | 11 | `/api/account/*`, platform/public/programme settings; own account/session/preferences and singleton settings |
| AffiliateController | 14 | `/api/affiliates/*`; affiliates, users, referrals, commissions, performance aggregates |
| AffiliateLinkController | 6 | `/api/affiliate-links/*`; affiliate links, ownership and click aggregates |
| AnalyticsController | 5 | `/api/analytics/*`; DashboardService/AnalyticsService, business aggregates |
| AuthController | 10 | `/api/auth/*`; users, sessions, login attempts, reset tokens and reset outbox |
| CommissionController | 11 | `/api/commissions/*`, affiliate own aliases; commissions/adjustments and wallet synchronization |
| CommissionRuleController | 8 | `/api/commission-rules/*`; rule CRUD, preview and lifecycle |
| CourseController | 19 | `/api/courses/*`, categories/instructors; **local** commercial catalog, images |
| EnrollmentController | 10 | `/api/enrollments/*`; commercial enrollments, lifecycle and LMS after-commit reconciliation |
| LearnerController | 12 | `/api/learner/*`; session-owned student/enrollment/order/profile/activity and LMS access |
| LmsController | 13 | `/api/lms/*`; encrypted settings, course/user maps, counterparts and safe sync log |
| LoyaltyController | 27 | `/api/loyalty/*`, `/api/me/loyalty/*`; rules/settings/rewards/accounts/transactions/redemptions |
| MailController | 6 | `/api/settings/mail/*`; encrypted settings, immediate operator tests, outbox list/retry |
| NotificationController | 12 | `/api/notifications/*`, `/api/activity`; own notifications/preferences and permission-scoped audit activity |
| OrderController | 11 | `/api/orders/*`; orders/items/payments/refunds, commercial enrollment and derived rewards |
| PaymentController | 4 | `/api/payments/{id}/confirm|fail|cancel|refund`; OrderService ledger transitions |
| PayoutController | 16 | `/api/payouts/*`, affiliate own requests; reservations and wallet/payout ledgers |
| ReferralController | 7 | `/api/referrals/*`; tracking, attribution, ownership and review |
| ReportController | 8 | `/api/reports/*`; validated ReportContext, aggregates and exports |
| RoleController | 5 | `/api/roles/*`, `/api/permissions`; roles/permissions/grants |
| SalesAgentController | 13 | `/api/sales-agents/*`, `/api/sales-leads/{id}/assign`; staff agent management and assignments |
| SalesController | 39 | `/api/sales/*`; agent-owned leads/customers/orders/enrollments/commissions/wallet/payouts/profile |
| StudentController | 12 | `/api/students/*`; students/accounts/import and lifecycle |
| StudentGroupController | 7 | `/api/student-groups/*`; groups and membership |
| SupportController | 13 | `/api/help`, `/api/support/*`; own requests or permission-controlled inbox/messages/attachments |
| SystemController | 4 | health/departments and authenticated avatar/course files |
| TeamController | 9 | `/api/team/*`; account lifecycle, roles and administrator password reset |
| TransactionController | 4 | `/api/transactions/*`; derived financial view, owner scope and exports |
| WalletController | 14 | `/api/wallet*`; own/staff wallet reads, adjustments/status, reconciliation |

There are **22 migration files**. They declare **59 CREATE TABLE names**; the runner additionally creates `schema_migrations`. Migration 017 retires `enrollment_module_progress` only when empty, so declaration count is not a live table count. No current database schema, applied migration list, resolved target or records were checked. Migration 022's `unknown` LMS state is a deployment prerequisite described by the LMS audit; its application is not established here.

## Middleware and owner boundaries

- `api/routes/api.php:37` defines `$sa`: `auth:super_admin`, a named permission, and CSRF for writes. Team/roles require the dedicated Super Admin session. Mail/LMS settings use `auth:super_admin` and CSRF on writes.
- `api/routes/api.php:101` defines `$can`: authentication, named permission, and CSRF on writes. Routes using only `auth` delegate permission or ownership checks to services; they are not automatically public.
- `AuthMiddleware::handle()` resolves a live hashed session, checks account activity/idle expiry/forced password change, and verifies both role and dedicated portal for Super Admin access. `PermissionMiddleware::allows()` grants the Super Admin override and otherwise checks assigned permissions. `CsrfMiddleware::handle()` verifies the submitted token against the session's stored hash.
- `ReportContext::for():97–100` derives agent/affiliate ownership from the session and ignores attempted owner overrides. Staff additionally need reporting plus module permissions (`staffMay():157–161`).
- `SalesService::agentId():44–51` refuses other roles. SalesLeadService's `own()` and sales order/enrollment reads constrain the signed-in agent. Generic OrderController/EnrollmentController detail routes explicitly check an agent's ownership.
- `CommissionService::filters():704–710` constrains affiliate own lists or agent beneficiary; `show():538–545` checks owner. These generic lists explicitly target affiliate commissions; the dedicated Sales API serves sales commissions.
- PartnerLedgerService and TransactionService derive own wallet/payment scope from the session. These checks were inspected, not challenged against a real authenticated API.
- No `tenant_id`/organization ownership column or multi-tenant model was identified in the inspected schema/services. The demonstrated model is platform-wide staff permissions plus user/partner ownership. **Multi-tenant isolation is unverified**; do not present the ownership checks as evidence of a separate tenancy model.
- Source SQL uses bound parameters for values and allowlists for major dynamic sort/filter expressions. This review does not establish every query or database constraint works on the deployment engine.

## Confirmed defects and risks

| ID | Severity | Location | Source evidence, reproduction and required regression |
| --- | --- | --- | --- |
| BE-01 | High | `OrderService::changePayment():623–657`; POST payment confirm/fail/cancel | Payment pending status and order eligibility are read before the transaction. Confirmation locks only order totals; every payment update uses only `WHERE id = ?`. Two requests can both pass the pending check: confirm commits `paid`, then a stale fail/cancel overwrites it, or stale confirm revives a canceled payment. Expect exactly one valid transition and fresh order eligibility. Required: transaction-local order/payment locks and conditional pending update; deterministic stale interleaving regressions, then disposable real-DB concurrency/readback. **Source-confirmed race; no live reproduction performed.** |
| BE-02 | High | `OrderService::update():472–549`, `cancel():553–578`, `complete():582–595`, `addPayment():602–616`, `insertPayment():871–889` | Order state/freeze checks occur before their transaction. Cancel/complete update the row unconditionally. `insertPayment` locks totals but does not recheck canceled/refunded status. A cancellation request validated while unpaid can cancel an order after a concurrent confirmation, or a payment validated before cancellation can be appended after it. Item replacement can use a previously validated unfrozen state. Expect fresh locked state checks before mutation. Required: stale-order interleavings and real-DB state/readback tests. |
| BE-03 | Medium | `MailSettingsService::view():89–95` | Outbox counts initialize to zero; a PDOException is silently caught. A failed statistics query therefore renders a valid-looking empty queue. Class **D: concealed API/database failure**, not dummy records. Inject a stats-query failure; expect an unavailable state rather than counts. |
| BE-04 | Medium | `MailSettingsPanel.tsx:168–169,519–522`; `MailSettingsService::view():89–93`; `MailOutbox::list():185–216` | Ambiguous messages are stopped as skipped/delivery_unknown, but there is no review count/filter and no displayed UUID/Message-ID. A Super Admin cannot efficiently perform the recovery prescribed by the report. Required: masked category filter, safe identifiers, review-only guidance, and tests proving no resend action. |
| BE-05 | Low | `MailSettingsPanel.tsx:567` | Retry toast promises “it goes out within a minute” after queueing, although scheduler/SMTP may fail. Replace with an accepted-for-queue statement. Assert success text does not claim send or delivery. |
| BE-06 | Medium | `api/deploy/README.md:218–231` | Manual rollback instructions recommend undoing schema and deleting the applied migration's row, contradicting forward-only history and the user's preservation rules. Replace with backup restore/forward correction guidance; do not change migrations or records. |
| BE-07 | Medium | `api/README.md:770,804–806`; `api/deploy/README.md:243` | Absolute “never enrolls/sends twice” claims exceed implemented guarantees. Unique event keys prevent duplicate queue rows, not SMTP exactly-once delivery. LMS depends on documented adapter lookup/idempotency. The maximum five attempts permits only four automatic retry delays (1,5,15,60), not a fifth 240-minute delay. Correct documentation to match implementation and ambiguity limits. |

Financial GET side effects are also a **read-only audit boundary**, not an invitation to change business behavior: `CommissionService::releaseDue():238–260` selects due commissions globally and credits wallets. It is called by commission list/show/stats, AffiliateService, sales views, WalletService and TransactionService. Opening authenticated financial pages can therefore mutate the working database. Session touch, lazy wallet/profile/account creation and singleton initialization add further GET writes. Use only a verified disposable test stack for authenticated browser/API tests; do not infer GET means read-only.

## Financial safeguards actually present

- Commission generation locks the order (`CommissionService::syncOrder():82`) and existing commissions, with item/source uniqueness in migration 008.
- Wallet posting locks the wallet, derives delta against existing ledger entries, and uses unique references/adjustment keys (migration 009). WalletReconciliationService rebuilds expected balances from the ledger.
- Payout creation locks owner/wallet and checks request-key reuse, eligibility and available balance before reservation. `PayoutService::act():408–417` locks the payout before lifecycle decisions. Migration 010 constrains wallet/request key, payout/type and wallet-transaction linkage.
- Loyalty redemption locks the account/reward, checks request-key reuse, balance/eligibility and limits; migration 011 adds redemption/request and transaction/reference uniqueness.
- Refund processing locks the order and each source payment, rechecks available amount, and rolls back if the requested remainder cannot be satisfied (`OrderService::refund():714–748`). This limits concurrent over-refunds. A dedicated refund request idempotency key is not implemented; business approval/readback remains important for partial refund retries.
- These are **source safeguards**, not tested financial integrity or correct production totals. Mail failure-isolation tests do not validate commission calculation, balances, refunds or ledger reconciliation.

## Tests and evidence

Repository `package.json` runs `node --test tests/*.test.cjs`. Actual present wrappers are dashboard regressions, mail SMTP/service, fresh-reset guard, LMS HTTP and LMS reconcile. Inspected harnesses load explicit source classes, avoid deployment bootstrap/`.env`/real PDO, and bind fake transports to loopback ephemeral ports. `tests/production-seeder.test.php` substitutes Config/Env/Database and never invokes the migration CLI. `tests/compare-eslint.cjs` compares seven dashboard files only; it does **not** reproduce a repository-wide finding-by-finding baseline.

| Area | Actual repository coverage | Unverified portion |
| --- | --- | --- |
| Dashboards | 9 SSR/source regressions | Browser clicks, authenticated real API/data readback |
| Mail | 4 actual PHPMailer loopback protocol tests; PHP in-memory harness now expects **21** scenarios | Real MySQL worker overlap, authenticated settings browser, provider TLS/acceptance/inbox/bounce/scheduler |
| Auth/notifications | Reset/preferences/failure isolation inside mail harness, with isolated account/session collaborators | Full login/session/role middleware and persisted password/session changes |
| Financial | Transaction commit/rollback survives optional mail failure | Ledger math, state races, commissions/wallet/payout/refund readback/concurrency |
| Reset safety | Pure guard decision tests and static guard-before-connect check | No reset was run; target/current approval must be verified separately |
| LMS | 17 fake reconcile scenarios and 6 loopback HTTP scenarios | Real contract, adapter, catalog authority, provider confirmation |

Safe isolated commands after source inspection: `npm test`; `C:\xampp\php\php.exe tests\production-seeder.test.php`; `php -l` on API/test PHP files; `node node_modules/typescript/bin/tsc --noEmit -p .`; `npm run lint`/ESLint JSON comparison; `npm run build` with generated-file changes tracked/preserved. **This subreview did not execute these commands.** The root audit owns current results.

Historical reports disagree in date-specific counts because code changed: MAIL_HARDENING_REPORT records 19 mail scenarios/14 Node tests; RELEASE_READINESS_REVIEW/STAGING_GATE record the subsequent 21 mail scenarios; LMS additions expand the current Node suite. Do not reuse old totals as today's results. STAGING_GATE records HEAD 497 errors/17 warnings vs tree 495/17 and 11 TypeScript errors, 0 new findings, using an external scratch comparison; the seven-file repository comparison is narrower evidence.

The reports reference `apimail.mjs`, `stmail-db.mjs`, browser/financial suites and runners in a temporary scratch drive. They are **not repository files or part of `npm test`**. Their current availability and guard safety must be checked before use. The root reviewer subsequently located those files and is assessing the approved local disposable target; this subreview did not inspect or execute them. No standalone committed comprehensive database/browser/financial suite was found.

## Release prerequisites

1. Fix/retest payment and order transition races before calling financial operations release-ready.
2. Verify the approved disposable database host/name and guarded reset confirmation before any database-backed test. Never connect this audit to the working database.
3. Preserve current changes and use a new empty production/staging database and dedicated SQL user. The migration runner can alter app-user passwords/grants; do not share that SQL identity with an existing deployment.
4. Verify migrations, actual role/permission boundaries, persisted state/readback, financial reconciliation and multi-process worker overlap in that isolated stack.
5. LMS vendor documentation, non-production tenant/test learners and adapter implementation are missing. Local sellable courses and staff-managed completion/certificates remain incomplete against the stated LMS authority requirement; do not invent vendor endpoints.
6. SMTP account/test mailbox and explicit sending approval, trusted HTTPS frontend URL, separate mail key, sender authorization, scheduler identity/registration/monitoring and backup/key retention remain deployment work. Source scheduler recurrence is defined but live registration is unverified.

Decision for this source subreview: **Blocked for production sign-off**. Financial race findings and external/staging verification remain open. Build/handler presence or isolated fixture success cannot substitute for persisted end-to-end verification.
