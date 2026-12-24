# TST Platform — Production Rollback Plan

Prepared in Stage 1.3.14 (22 December 2026). Nothing in this plan has been executed against production. It pairs
with `PRODUCTION_DEPLOYMENT_CHECKLIST.md` (roles and step numbers) and `apps/platform/api/deploy/README.md`
("guide §n").

---

## 1. Principles

1. **Rollback means restoring the backup taken just before the change** (guide §4). Migrations are forward-only. A
   schema correction is a new, reviewed forward migration.
2. **Turn a feature off before rolling code back.** Most incidents in the features that matter here (website intake,
   email, LMS) are stopped by a switch in seconds, with no data loss (§3).
3. **Never improvise on production.** No hand-written SQL, no editing applied migrations, no deleting rows from
   `schema_migrations`, except the reviewed scripts in §6 with the owner's written approval.
4. **Restore into a new database first, check it, then switch** (guide §3, Restore).
5. **Decide fast.** If a smoke test fails during the deployment window and the cause is not understood within
   30 minutes, roll back.

| Decision | Who |
|---|---|
| Use a switch (§3) | Engineering lead (inform the owner) |
| Roll back code or configuration (§4, §5) | Engineering lead with the owner |
| Restore a database backup (§5.2) or run a per-migration rollback script (§6) | Owner, in writing |

---

## 2. When to roll back

- Any §9 smoke test in the checklist fails and cannot be fixed by configuration within the window.
- A security control fails: a file in checklist §9.3 is served, a portal opens for the wrong role, a Sales Agent sees
  another agent's records, cookies lack `Secure` / `HttpOnly`, or error details reach a browser.
- `reconcile-all.php` reports a mismatch after the deployment.
- Repeated `server_error:{id}` responses, or new fatal errors in `php-error.log`.
- Data written to the wrong place, or the migration step stops part-way.

---

## 3. Switches (no rollback needed)

| Problem | Switch | Effect |
|---|---|---|
| Website enquiry intake misbehaving or abused | `PUBLIC_ENQUIRIES_ENABLED=false` in `api/.env` | Endpoint answers 503; website forms fall back to the email draft by themselves. Stored enquiries are kept |
| Email sending wrongly or too much | Super Admin → Settings → Mail: turn delivery off | Queue is held; nothing is lost. Do not delete the outbox |
| LMS hand-off failing | Super Admin → LMS: turn the integration off | Hand-offs wait; `lms-sync.php` becomes a no-op |
| A scheduled job misbehaving | Disable that cron line / Windows task | The job stops; the others continue |
| Staff portal problem (Support, Finance, Marketing) | `STAFF_PORTAL_ENABLED=false` | Their sign-in and sessions are refused; Admin and Super Admin unaffected |
| Platform learner sign-up creating duplicates | `LEARNER_REGISTRATION_OPEN=false` (or Settings → General) | New learner sign-ups refused; existing accounts unaffected |
| Super Admin sign-in exposure on `/login` | `SUPER_ADMIN_COMMON_SIGNIN=false` | Super Admin signs in only at `/secure-admin-login` |
| Whole platform must stop | Maintenance page at the web server | Users see maintenance; nothing is written |

An `.env` change applies to the next request (no restart). Record every switch change in the release log.

---

## 4. Scenario A: first production deployment fails

The production database is new, so there is no business data to protect yet.

1. Put the maintenance page back (Hosting operator).
2. Restore the hosting account's previous `public_html` / target folders and DNS zone from checklist §6
   (first-deployment backup).
3. Keep the new database and `api/storage/logs` untouched for diagnosis; do not drop them until the cause is known.
4. Remove the cron jobs that were installed in checklist step 9.
5. Rotate any secret that may have been exposed (for example, if `.env` was served): new `DB_PASSWORD`, new
   `SEED_SUPER_ADMIN_PASSWORD`, and new encryption keys (no data is encrypted with them yet). Rotation of production
   credentials is an owner action.
6. Record the failure and the fix before the next attempt; repeat the full checklist.

---

## 5. Later deployments

### 5.1 Scenario B: code-only release (no new migration)

1. Maintenance page on; disable the cron jobs.
2. Replace the deployed folder with `release-<previous-version>.tar.gz` (checklist §6, step 4). Keep the current
   `api/.env`, `api/storage/uploads` and `api/storage/logs`.
3. Re-enable the cron jobs; run checklist §9; maintenance off.

### 5.2 Scenario C: release with one or more migrations

The previous code may not run against the new schema, and the new schema cannot be undone in place. Follow guide §3
and §4:

1. Maintenance page on; disable every cron job (no writes during the restore).
2. Take a **second backup of the current state** (`backup-db.sh`), so data written since the deployment is not lost.
3. Deploy the previous code package (§5.1 step 2), so the release's new migrations are no longer on the server.
4. Restore the pre-deployment backup into a **new** database (`tst_restore_<date>`; on shared hosting, create it and
   give the app account the same rights in the hosting panel first). Do **not** run `migrate.php`
   against it. Check that its `schema_migrations` count equals the previous release's, then run
   `DB_DATABASE=tst_restore_<date> php api/database/reconcile-all.php` with the previous code (must say "all checks
   pass").
5. Point `DB_DATABASE` in `api/.env` at the restored database. Restore `uploads-<stamp>.tar.gz` into
   `api/storage` to match. Keep the rolled-back database untouched for diagnosis.
6. Re-enable the cron jobs; run checklist §9; maintenance off.
7. Re-enter business events written between the deployment and the rollback (orders, payments, payouts, sign-ups,
   enquiries) **through the portals**, using the second backup from step 2 and bank / provider records as the
   source; never by SQL. Run `reconcile-all.php` again.
8. Sessions from the backup are valid again; revoke them from Team or Security if needed.

### 5.3 Scenario D: configuration rollback

1. Restore `api/.env` from the password-manager entry recorded for the previous release.
2. If a secret was exposed, rotate it (owner action) rather than restoring the old value.
3. Run checklist §9.1.

---

## 6. Per-migration rollback scripts (exception, owner approval required)

`apps/platform/api/database/rollbacks/` holds hand-run scripts for four migrations. They conflict with guide §4
("do not … delete rows from `schema_migrations`"), because each one deletes its own row there. Use one **only**
when a restore (§5.2) is impossible or would lose more than the script, the previous code has already been
deployed, and the owner approves in writing. Export the data each script names first.

| Migration | Script | What is lost |
|---|---|---|
| 028 `user_roles` | `028_user_roles.rollback.sql` | Every additional role grant (primary roles stay) |
| 029 `application_access` | `029_application_access.rollback.sql` | Every per-user application grant / revoke and role default. **029 was edited after it was applied elsewhere; check which version the database ran before using this** |
| 030 `website_enquiries` | `030_website_enquiries.rollback.sql` | Every stored website enquiry, rate-limit event and `enquiries.*` permission (CRM leads stay) |
| 031 `integrated_portal_catalogue` | **None** | No script exists: restore-only (§5.2) |
| 032 `website_course_mapping` | `032_website_course_mapping.rollback.sql` | Every website → platform course link and the enquiries' course classification |
| 001–027 | None | Restore-only (§5.2) |

---

## 7. Rolling back the Stage 1.3.14 changes (files only; no database change)

Stage 1.3.14 changed five files and no schema. The pre-change copies are in
`backups/phase-1.3.14-production-readiness-2026-12-22/files/`, listed with their SHA-256 in that folder's
`MANIFEST.sha256` (paths relative to `files/`).

| File | Change | Rollback |
|---|---|---|
| `apps/platform/api/app/Controllers/LmsController.php` | Sales Agents refused on `GET /api/lms/enrollments` and `GET /api/lms/log` (S1) | Copy the backup over it. **Re-opens S1**: agents can list every learner's LMS hand-off rows |
| `apps/platform/api/deploy/crontab.txt` | Added the notification schedule job; added enquiry retention (commented out) | Copy the backup over it, then reinstall the crontab |
| `apps/platform/api/deploy/register-windows-tasks.ps1` | Same two jobs (retention commented out) | Copy the backup; run the script with `-Remove`, then without, to re-register |
| `apps/platform/api/deploy/README.md` | Jobs table: two rows and a note | Copy the backup |
| `apps/platform/api/.env.example` | Documented `STAFF_PORTAL_ENABLED` and `SUPER_ADMIN_COMMON_SIGNIN` (commented out) | Copy the backup (no runtime effect) |

Verify after copying: `cd backups/phase-1.3.14-production-readiness-2026-12-22/files && sha256sum -c ../MANIFEST.sha256`
lists the backup copies as OK, and comparing each original with its backup copy (`cmp`) shows no difference.

---

## 8. After any rollback

- [ ] Checklist §9 smoke tests pass on the rolled-back system.
- [ ] `reconcile-all.php` says "all checks pass"; `php-error.log` has no new entries.
- [ ] The scheduler is running again (check `scheduler.log`).
- [ ] The release log records: trigger, decision maker, time, backup file used, data re-entered, switches changed.
- [ ] A fix is planned as a new release (and, for schema problems, a new forward migration), reviewed and tested on
      staging before another attempt.
