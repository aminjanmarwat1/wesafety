# Demo courses, staff and students: audit, tooling and cleanup plan

13 October 2026 (Claude).

**The working database has not been opened or changed.** The brief requires your approval of the exact
record list before any working-database cleanup, and forbids connecting to it without approval.

## 1. Where demo courses, staff and students come from

| Source | What it creates | Status |
| --- | --- | --- |
| `api/database/seeds/DatabaseSeeder.php` | **Courses:** 13 sample courses, 6 categories, 7 instructors. **Staff:** 5 demo accounts with known passwords and 24 team members (`…@tstpartner.com`). **Students:** 12 named plus 33 generated (`STU-10300`…`STU-10332`, `@example.com`) and 9 groups. **Linked demo records:** 8 affiliates and links, referral traffic, 5 commission rules, 9 loyalty rewards. Backfills then create commissions, wallets, loyalty accounts and agent profiles. | Runs only when `APP_ENV` is `local` or `testing` (`DatabaseSeeder::demoAllowed()`). Every other value, including staging, production, unset, unknown, empty or uppercase, gets reference data plus the owner account only, and requires `SEED_SUPER_ADMIN_*`. Covered by `tests/production-seeder.test.php` across 7 environments. |
| Application code (`src/`, `api/app`) | **No hardcoded course, staff or student records, and no fallback lists.** Lists come from the API and show empty or error states. | Verified by source scan. `stempty-db` covers every portal on an empty production-style database. |
| Super Admin instructors page | The form pre-filled **5.0** as every new instructor's rating, and the page showed "Average Rating · Student cohort feedback", although no feedback system exists. | **Fixed:** no default; labelled "staff-entered; not learner feedback". |
| Course intakes (`src/lib/intakes.ts`, `api/app/Helpers/Intakes.php`) | A hardcoded schedule of intake months (Jul 2026 to Jan 2027), with "open" meaning from 2026-10. The server validates courses and enrollments against it, and manual enrollment requires an intake. | **Not changed. Your decision.** Removing it changes a required workflow. See the end of this report. |
| Sales start dates (`SalesService::batches`) | Generated Mondays. | Labelled "Proposed … · LMS schedule not verified" (earlier task). |

## 2. Staff and LMS workflow

The limited staff duties are viewing assignments, submissions and mock papers, reviewing them, giving
feedback and checking review status. **None of these exist in the code, locally or as an LMS call.**

- Nothing fake is shown.
- No local substitute was built.
- No endpoint was invented.

They can be built once the LMS vendor supplies the following (added to `EXTERNAL_DEPENDENCIES.md`):

- an assignment and submission read API;
- a mock-paper or activity API;
- a feedback write operation with its confirmation and idempotency semantics;
- review-status fields;
- authentication scopes for staff (not learner) access;
- a non-production tenant.

Until then these screens should not exist; no placeholder screens were added.

## 3. Cleanup tooling (new, tested on disposable databases only)

**`api/database/demo-cleanup.php`**

1. `--make-plan --out=FILE` (read only).
   - **Matching.** Records are matched against `api/database/seed-fingerprint.json`, the keys of a real seed run. A record is **confirmed demo** only when all keys match:
     - staff: email, name, job title and role;
     - students: learner number, email and name;
     - courses: code and title;
     - commission rules: name, rate and notes.

     A partial match, or a reserved test domain, is **review only** and never actioned.
   - **Safeguards.**
     - The owner and Super Admin accounts are never candidates.
     - Each record's dependency closure is computed from the live foreign keys.
   - **Action per record:**
     - **hard delete:** no append-only ledger or audit history in the closure;
     - **soft remove:** inactive and hidden, or archived; used when append-only ledgers (wallets, payouts, loyalty, sales attribution) or audit and mail logs name the record, so history stays intact and attributed;
     - **review:** the closure touches a genuine person, a non-demo catalogue record, reference data, or would detach a genuine record.
   - **Output.** Table, ID, a code-or-role label, dependent-row counts per table, and conflicts. No names, emails, credentials or balances.
2. `--apply-plan=FILE --backup=FILE [--commit]`.
   - **Refuses when:**
     - `APP_ENV=production`;
     - there is no non-empty backup from the last 24 hours;
     - the database changed since the reviewed plan (hash re-verified).
   - **Applies** in one transaction: deletes child-first (foreign-key errors retried, anything else aborts), then soft removals.
   - **Post-checks:** per-table counts change exactly as planned; the owner account is untouched.
   - Without `--commit` it is a dry run that rolls back.

**`audit/seed-fingerprint.php`** regenerates the fingerprint from a fresh disposable seed (guarded runner only).

### Proof on a disposable database (`audit/suites/apidemocleanup.mjs`, batch 44: **36/0**)

Setup: a fresh seed, plus genuine records added through the real API:

- a staff member;
- a student enrolled in demo course `iosh-ws`;
- a standalone student;
- a staff-made commission rule on demo course `first-aid`.

Results:

- **Matching:**
  - the Super Admin, the genuine staff member and both genuine students are never candidates;
  - `iosh-ws` and `first-aid` are held for review, and the staff rule survives;
  - a seeded staff record edited after seeding becomes a review item.
- **Refusals and dry run:**
  - planning writes nothing, and the plan file contains no emails, names or credentials;
  - apply is refused without a backup, under `APP_ENV=production`, and when stale (a record was edited after review);
  - the dry run changes nothing.
- **Commit:**
  - append-only ledgers are unchanged;
  - the owner can still sign in, and a removed demo account cannot;
  - the team, student and course lists show genuine records only (plus the 2 courses held for review);
  - re-planning finds nothing left to delete.

What the committed plan did on that copy (`audit/demo-cleanup-disposable-plan.json`):

| Table | Hard delete | Soft remove | Review |
| --- | ---: | ---: | ---: |
| users | 42 (learner logins with no history) | 37 (staff and affiliates with ledgers or audit history) | 1 |
| students | 39 | 7 | 0 |
| courses | 6 | 5 (archived) | 2 |
| instructors / categories / groups / rules / rewards | 7 / 6 / 9 / 5 / 9 | 0 | 0 |
| affiliates | 0 | 8 | 0 |
| Dependent demo rows deleted with them | enrollments 61, orders 60, order items 61, payments 58, loyalty accounts 37, group memberships 37, referrals 2, agent profiles 2 | — | — |

Append-only ledgers (wallets, wallet transactions, payouts, loyalty transactions, sales attribution) and audit logs were not deleted.

## 4. Working database: exact next steps (needs your approval at step 4)

1. Start XAMPP MySQL. Confirm `api/.env` points at `tst_partner_platform` with `APP_ENV=local`.
2. Back up:

   ```
   C:\xampp\mysql\bin\mysqldump.exe -uroot --single-transaction --routines --triggers tst_partner_platform > C:\backups\tst_partner_platform-before-demo-cleanup.sql
   ```

3. Plan (read only):

   ```
   C:\xampp\php\php.exe api\database\demo-cleanup.php --make-plan --out=audit\working-db-demo-plan.json
   ```

4. **Review the plan with me.** Your own test accounts and records will appear as review or "not a candidate", for example xyz@test.com, amin@tst.edu.vn and the CSV learners. Approve the hard-delete and soft-remove lists.
5. Dry run:

   ```
   C:\xampp\php\php.exe api\database\demo-cleanup.php --apply-plan=audit\working-db-demo-plan.json --backup=C:\backups\tst_partner_platform-before-demo-cleanup.sql
   ```

6. Commit only after approval: the same command with `--commit`.
7. **Rollback:**
   - Any failure before commit rolls back automatically.
   - After commit, restore the backup into a new database, then swap it in, or re-import it.

**Caveat.** The fingerprint is from the current seeder. If the working database was seeded by an older
seeder version, or records were edited later, those records show up as review items rather than
confirmed. That is the safe direction.

## 5. Decision needed: course intakes

The brief asks to remove fabricated course availability. The intake list is a hardcoded schedule, but it
is also a required field when staff enroll a learner manually. Options:

- **(a)** Remove the list: intake becomes optional or hidden until the LMS schedule exists.
- **(b)** Keep it as a TST-managed setting: move it to an editable table or setting with no hardcoded dates.
- **(c)** Leave it as it is for now.

I have not changed it.
