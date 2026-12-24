# External dependencies

Updated 12 October 2026 (Claude continuation). Nothing in this list can be completed from the repository alone.

## Vendor LMS (owner: TST vendor coordinator)

**Exact inputs needed**

- Versioned API documentation, covering:
  - authentication and scopes;
  - base URLs;
  - pagination;
  - status vocabularies;
  - error and rate-limit semantics.
- A non-production tenant, with credentials delivered through an approved secret channel.
- The catalog and availability contract: sellable courses, schedules or cohorts, and seat limits.
- The learner identity contract: find or create a user, and identifier stability.
- The enrollment contract: create, revoke, read back, and idempotency keys with their retention.
- The ambiguity contract: how to reconcile after a timeout without creating a duplicate.
- Progress, completion, assessment and certificate endpoints, or an explicit statement that each is unsupported.
- If webhooks exist: signature scheme and replay rules.

**Already safe without the vendor** (verified in source and tests)

- The `custom` adapter has no implementation, and none is invented.
- The test-only mock provider is refused unless `APP_ENV` is `testing` or `local`. Covered by `tests/lms-provider-environment.test.cjs`.
- An ambiguous enroll response is parked as `unknown`. Retrying it requires explicit verified-not-enrolled confirmation, so there is no blind resend.
- An order does not mark an enrollment synchronized.
- Learner certificates return an explicit unavailable response, not local issuance.
- Sales-agent learning metrics show as unavailable.

**Staff review workflow (added 13 October)**

Staff need to view assignments, submissions, activities and mock papers, give feedback, and check review status. That requires:

- an assignment/submission read API;
- a mock-paper/activity API;
- a feedback write operation with confirmation and idempotency semantics;
- review-status fields;
- staff authentication scopes.

None of this exists locally and nothing is simulated; the screens will be built against the documented API.

**Blocked acceptance tests**

- Provider catalog import and the sellable-course gate.
- Real enrollment with readback.
- Timeout reconciliation against the real API.
- Revocation.
- Provider progress, completion and certificates.
- Webhook verification.

The generated sales batch dates stay labelled as proposals until a schedule contract exists.

## Staging and infrastructure (owner: infrastructure)

**Exact inputs needed**

- Approved host, HTTPS domain and deployment account.
- Secret provisioning: `MFA_ENCRYPTION_KEY`, `MAIL_ENCRYPTION_KEY`, database credentials.
- PHP and MariaDB versions.
- Backup and restore access.

**Blocked acceptance**

- Forward-only migration rehearsal (021–027) on a copy of production data.
- HTTPS, CSP, CORS and cookie checks on the real domain.
- Rollback rehearsal.
- MFA key custody and recovery drill.
- Monitoring.

## SMTP (owner: mail administrator)

**Exact inputs needed**

- Staging SMTP account.
- TLS and authentication details.
- Approved sender identity.
- A designated test recipient mailbox.

**Blocked acceptance**

- Real receipt of password-reset mail: expiry, single use, and session revocation.
- Real receipt of digest and notification mail.
- An ambiguous-delivery investigation on real infrastructure.

Loopback fake-SMTP results are separate evidence and do not prove delivery.

## Scheduler and operations (owner: operations)

**Exact inputs needed**

- Approval to install the two CLI jobs: `schedule-notifications.php` and `send-mail.php` (see `NOTIFICATION_SCHEDULER_DEPLOYMENT.md`).
- Cadence and timezone.
- Exit-code monitoring and an alert owner.

**Blocked acceptance**

- Deployed worker cadence, concurrent claims and backlog continuation.
- Retention on staging.

No task or cron entry has been installed.

## Product scope (owner: product owner)

These programme options are not on the required feature list:

- second commission tier;
- SMS and phone OTP;
- outgoing webhooks;
- payment gateways and tax;
- per-user date format and language.

They are disabled with honest notes. Each needs an explicit include or exclude decision.

The single-organization scope is confirmed and is not a blocker.
