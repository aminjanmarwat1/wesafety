# Release decision

Updated 12 October 2026, 16:45 PKT (Claude continuation). HEAD `654725a`. No commit or push; the working tree is preserved.

## Decision

**BLOCKED_EXTERNAL_DEPENDENCY · NOT_READY_FOR_PRODUCTION**

The application build meets the local bar for `READY_FOR_STAGING`. There are no known open application defects. It cannot advance further without resources the repository cannot supply:

- an approved staging environment;
- SMTP credentials and a test recipient;
- vendor LMS documentation and a non-production tenant;
- approval to install the scheduler.

Production readiness is not claimed.

## Evidence (final source, isolated test stack)

| Gate | Result | Evidence |
| --- | --- | --- |
| Integration suites | **73 of 73 PASS** (latest completed result for each suite) | `implementation-suite-results.json` |
| API/database assertions | 2,826 counted once per suite | batches 28, 29, 30, 31 and 37 |
| Forward-only migration rehearsal (020 → 027 on populated data) | 27 PASS: data unchanged, second run a no-op, live API on the upgraded schema | `implementation-batch37-migration.log` |
| Browser assertions | 1,147 counted, plus 4 descriptive suites with no errors | batch 35 (all 36 browser suites on the final source) |
| Independent-PDO order/payment races | 6 of 6 PASS with persisted readback | batch 35; `order-concurrency-db-results.json` |
| Isolated unit tests | 66 of 66 | `claude-unit-final.log` |
| TypeScript / build / PHP syntax | PASS / PASS / 182 files, 0 failures | `claude-types-final.log`, `claude-build-final.log`, `claude-php-lint.json` |
| ESLint against HEAD | **FAIL (legacy).** 489 errors and 14 warnings remain (HEAD: 497/17); **0 new** | `application-eslint-comparison.json` |

Assertion counts are not unique-control counts. About 2,669 inventoried control declarations have not each been individually accepted.

## Defects fixed in this continuation (all with regression tests)

1. **Weekly digest events discarded.** Events captured just after Monday's cutoff were retention-expired when the producer ran late. Expiry is now measured from the due time, with a 15-day capture bound.
2. **Retention reason never recorded.** The retention update's SET order wrote the status before the reason could read it.
3. **Referral tracking not blocked by maintenance.** This public business write is now blocked while maintenance mode is on.
4. **Mock LMS selectable in staging.** The test-only LMS provider is now limited to `testing` and `local`.
5. **Super Admin sign-out landed on `/login`** instead of `/secure-admin-login`. Cause: the MFA boundary remounted the portal.
6. **Forced-password-change confirmation lost for staff.** It disappeared behind the MFA gate's loading state.
7. **Stale UI copy.** The Super Admin "no materials library" placeholder and the "two-factor isn't available" help text were replaced.

**Implemented:** the staff notification sound consumer (previously a disabled control).

## What blocks the next state

| Blocking | Exactly what is needed |
| --- | --- |
| Staging | Host, HTTPS domain, secrets (`MFA_ENCRYPTION_KEY`, `MAIL_ENCRYPTION_KEY`, database), backup/restore, and a rehearsal of migrations 021–027 |
| SMTP | Staging account plus a designated recipient, for reset, digest and ambiguous-delivery acceptance |
| Scheduler | Approval to install `schedule-notifications.php` and `send-mail.php` on staging |
| LMS | Vendor API documentation plus a non-production tenant, for catalog, enrollment, progress and certificate authority |
| Release exceptions | Either clean the 489 legacy lint errors (formatting in 39 files and 9 `any`) or approve an exception; also decide the product scope of the disabled programme options |
