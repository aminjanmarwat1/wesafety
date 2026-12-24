# Production readiness checklist

Updated 12 October 2026 (Claude continuation).

- An unchecked gate is not met.
- "Local" means it was proven on the isolated test stack only: a disposable database, fake SMTP and a fake LMS.
- Evidence paths are relative to `audit/`.

## Scope and safety

- [x] **Single TST organization confirmed;** internal role and ownership boundary documented. Evidence: `SINGLE_ORGANIZATION_BOUNDARY.md`.
- [x] **Working tree and migration history preserved.**
  - No commit, push, reset or stash.
  - Forward-only migrations 021–027.
- [x] **Test isolation.**
  - Every database-backed batch ran on a new temporary MariaDB data directory.
  - Before any SQL, each batch verified `@@datadir`/port, ran a nonce preflight and reset only `tst_partner_platform_test`.
  - Proofs: `isolated-mariadb-proof.json`, `implementation-prebatch*/`.

## Application acceptance (local)

- [x] **Seven required features implemented** and accepted within their executed scenarios on final code:
  announcements, campaigns, materials, maintenance, two-factor authentication, digest/quiet hours, and alert preferences (escalation and sound).
  Evidence: `IMPLEMENTATION_ACCEPTANCE_MATRIX.md` feature rows; batches 28, 29 and 35.
- [ ] **Every required module and control** with executed success, failure, empty and reload evidence.
  - All API suites and all browser suites have current results (`implementation-suite-results.json`).
  - The inventory has 2,669 control declarations; per-control acceptance is not complete.
- [x] **Forward-only migration rehearsal (local).**
  - Test schema built at 020 and populated by the seeder.
  - The ordinary non-fresh `migrate.php` applied 021–027.
  - Every pre-existing row count, financial total and credential hash is unchanged.
  - A second run is a no-op, and the live API works on the upgraded data.
  - Result: 27 PASS (`implementation-batch37-migration.log`).
  - Still required: a rehearsal on a copy of production data in staging.
- [x] **API security headers and CORS (local).**
  - Headers: `nosniff`, `DENY`, a CSP with `frame-ancestors 'none'`, and `Referrer-Policy`.
  - CORS: a foreign Origin is refused.
  - Covered by `apisecurity`, 115 PASS.
  - HSTS and the frontend CSP depend on the deployment (staging).
- [x] **Financial order/payment concurrency (local).** Six independent-PDO race scenarios: see `order-concurrency-db-results.json` and the batch 35 log for the current run.
- [ ] **Financial behaviour of deployed workers** under real concurrency. BLOCKED on staging.
- [ ] **Authoritative LMS for catalog, availability, progress, completion and certificates.** BLOCKED; see `EXTERNAL_DEPENDENCIES.md`. Local safeguards are verified.
- [x] **Test providers and previews excluded from production builds.**
  - `?mock=` previews require `import.meta.env.DEV`.
  - The mock LMS is offered only when `APP_ENV` is `testing` or `local` (`tests/lms-provider-environment.test.cjs`).
  - There is no selectable fake SMTP transport; SMTP is the only transport.
  - Still to verify on the built staging deployment.
- [ ] **Lint clean or an approved release exception.**
  - Current legacy debt: Prettier formatting in 39 files, 9 `no-explicit-any`, 14 `react-refresh` warnings.
  - 0 new findings against HEAD (`application-eslint-comparison.json`).

## Requires staging or production resources (BLOCKED_EXTERNAL_DEPENDENCY)

- [ ] **Approved staging secrets:** `MFA_ENCRYPTION_KEY`, `MAIL_ENCRYPTION_KEY`, database credentials, application URLs. No debug credentials and no demo seed in production.
- [ ] **Database backup** with a tested restore, and a rehearsal of migrations 021–027 on a copy of production. The local rehearsal on seeded data passes.
- [ ] **HTTPS, session cookies, CORS, security headers and CSP** verified on the staging domain.
- [ ] **Real mail to an approved recipient:**
  - password reset (expiry, single use, session revocation);
  - digest and notification delivery;
  - investigation of an ambiguous delivery.
- [ ] **Approved installation of the scheduler workers** (`schedule-notifications.php`, `send-mail.php`). Cadence, concurrent claims, backlog continuation and retention verified on staging.
- [ ] **MFA key custody and recovery drill.**
- [ ] **Monitoring and operations:**
  - log redaction and retention;
  - alert owner;
  - investigation of unknown outcomes;
  - rollback package and database recovery plan, rehearsed.
- [ ] **Final release approval** after the evidence is reviewed.

Do not run production migrations, install persistent jobs, send real mail or enable an undocumented LMS adapter to satisfy this checklist.
