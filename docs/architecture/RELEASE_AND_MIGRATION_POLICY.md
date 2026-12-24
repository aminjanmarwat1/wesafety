# TST Platform — Release and Migration Policy (proposal)

**Stage:** 1.4.0 · **Date:** 23 December 2026 · **Status:** PROPOSAL for owner approval. Nothing in this document has been
executed: no repository was created, nothing was committed or pushed, no migration was changed or applied to a shared or
production database.

**Readers:** platform owner, engineering lead, anyone who changes code or databases in this workspace (people and AI
coding tools alike).

---

## 1. Why this is needed now

* There is **no version control** anywhere in the workspace: Git 2.56 is installed, but no `.git` folder exists
  (checked to depth 4). `apps/platform/AGENTS.md` says that folder is connected to Lovable through Git, so a remote
  repository probably exists elsewhere; the local copy is not linked to it (**unverified**).
* On 21 December 2026, outside the staged process, a migration that had already run was edited twice and a new
  migration was created and applied to the shared local database within seconds, and the KPI module and WeSafety menu
  were changed (details: `PHASE_1_4_0_INVESTIGATION_REPORT.md` §2–§3). Each change was requested by the owner in a
  separate tool session; none had a backup, a review or a record. Only the staged backups made it possible to
  reconstruct what changed. One intermediate version of migration 029 — the one that actually ran on the shared database
  — is lost.
* The deploy guide's migration rules (`apps/platform/api/deploy/README.md` §4) and the rollback scripts in
  `api/database/rollbacks/` contradict each other (§4.4).

---

## 2. Initial Git setup (local only)

**Approval required before any step.** No remote is added and nothing is pushed until the owner approves a hosting
location (private repository) separately.

### 2.1 Decide the Lovable relationship first (decision R1)

`apps/platform` is synced with Lovable. Before creating a repository that contains it:

1. Identify Lovable's repository for this project and compare it with `apps/platform` (read-only clone in a scratch folder).
2. Choose: (a) the root repository is the source of truth and Lovable is updated from it under the rules in
   `apps/platform/AGENTS.md` (never rewrite published history, never force-push); or (b) `apps/platform` stays a separate
   repository and the root repository excludes it. Do **not** nest an unrelated `.git` inside another repository.

### 2.2 Root `.gitignore` (proposed content)

```gitignore
# Dependencies and build output
node_modules/
**/node_modules/
apps/platform/dist/
apps/platform/.output/
apps/platform/.nitro/
apps/platform/.tanstack/
apps/wesafety/.next/
apps/wesafety/.vinext/
apps/wesafety/dist/
apps/wesafety/.wrangler/

# Secrets and environment files (keep the documented examples)
.env
.env.*
**/.env
**/.env.*
!**/.env.example
*.pem
*.key
*.p12
*.pfx

# Runtime data and uploads (never in Git)
apps/platform/api/storage/logs/*
apps/platform/api/storage/uploads/**
apps/platform/api/storage/backups/
!apps/platform/api/storage/**/.gitkeep

# Backups, dumps and evidence copies (kept outside Git; they contain code copies and test exports)
backups/
*.sql.gz
*.sql.zip
*.dump
*.bak

# Third-party customer document: owner decision H6 (hosting doc) before it may be stored anywhere shared
apps/wesafety/public/customer-plans/

# Local tool state
.claude/
.codex/
.vscode/*
!.vscode/extensions.json
.idea/
```

Notes:

* `apps/platform/.gitignore` ignores `*.sql` and re-includes only `api/database/migrations/*.sql`. As written it would
  **leave out the rollback scripts** in `api/database/rollbacks/`. Add `!api/database/rollbacks/*.sql`.
* `apps/platform/node_modules` is a **junction** to `C:\xampp\htdocs\TST-PLATFORM-FULL\apps\platform\node_modules`
  (created 1 November 2026). Builds therefore depend on another folder. Releases must install dependencies from the
  lockfile (`apps/platform/bun.lock`, `apps/wesafety/package-lock.json`) in a clean checkout.
* Size without `node_modules` and `backups` is about 230 MB; the largest tracked files would be the WeSafety
  `index.html` (13.8 MB) and `iso/index.html` (3.5 MB). Whether `apps/website/dist` is committed or rebuilt at release
  time is decision R2.

### 2.3 First commits (proposed)

1. `git init` in `C:\xampp\htdocs\TST-WESAFETY-INTEGRATED`, add the `.gitignore`, and run a secret scan of what would be
   added (`git add -n .` piped to a simple pattern check for `PASSWORD=`, `SECRET`, private-key headers, `.env`). Stop if
   anything matches.
2. **Commit 1 — approved baseline.** Stage the working tree, then replace the index entries of the four files changed
   outside the process with their last approved versions from the backups, **without touching the working tree**
   (`git hash-object -w <backup file>` + `git update-index --cacheinfo 100644,<hash>,<path>`), and unstage the new
   migration 031. Commit as "Approved baseline (Stage 1.3.14)".
3. **Commit 2 — outside changes of 21 December 2026, pending approval.** `git add` the four current files and 031. Commit
   with the authorship evidence in the message. This makes the outside changes a reviewable diff instead of an invisible
   part of the tree.
4. Commit 3 — Stage 1.4.0 documents. Tag `stage-1.4.0` only after the owner approves this stage.

---

## 3. Release tagging and records

* Stage baselines: tag `stage-<n.n.n>` on the commit the owner approved (for example `stage-1.4.0`).
* Production releases: `v<major>.<minor>.<patch>` (first production release `v1.0.0`). A release tag is created only after
  the deployment checklist gates are signed.
* Each release has a record (a file in `docs/releases/` or the tag message) with: tag and commit; the list of migrations
  added since the last release with their SHA-256; the database backup taken before deployment and its verification
  result; the test results used for sign-off; approvals (name, date); known issues accepted.
* Hotfixes branch from the release tag and get their own patch tag.
* AI coding tools and people follow the same rule: no change reaches a shared database or production without a commit,
  a review and a record.

---

## 4. Migration rules

### 4.1 Forward-only (unchanged rule, now enforced)

* Migrations in `apps/platform/api/database/migrations/` are applied once, in order, and recorded in `schema_migrations`.
* **Never edit or renumber a migration that has run anywhere** — including a developer's local database. Fix it with a
  new migration. (Migration 029 was edited twice after it had run; see the report.)
* A new migration is applied first to a throwaway database, then staging, then production; never first to a shared
  database.

### 4.2 Checksums

Proposed, in two steps:

1. **Now, no schema change:** a committed manifest `apps/platform/api/database/migrations.sha256` and a check
   (`sha256sum -c`) in the release procedure. Any difference stops the release.
2. **Later, reviewed migration:** a `checksum` column in `schema_migrations`, written by `migrate.php` when a migration is
   applied and verified on every run (refuse to continue on mismatch, with an explicit override for documented cases).

Known divergence to record in the manifest's history (not to be "fixed" by editing files):

| Migration | Version | SHA-256 (first 16) | Where it ran |
|---|---|---|---|
| 029 | approved in Stage 1.3.3 (66 lines) | `dd7beecab317466f` | throwaway test databases, Stage 1.3.3–1.3.10 |
| 029 | intermediate edit, 21 Dec 06:14 UTC | lost (not saved anywhere) | shared local database `tst_partner_platform` |
| 029 | current (112 lines) | `a96615898f58a01a` | throwaway test databases since 21 Dec |
| 031 | current (65 lines) | `cfb8443ae6fef74f` | `tst_partner_platform` (twice: once directly, once by `migrate.php`); throwaway test databases |

### 4.3 Shared databases

* This workspace's local `.env` points at `tst_partner_platform`, which the sibling project TST-UNIFIED-PLATFORM also
  uses. **Do not run `migrate.php` against it.** Give this project its own development database (decision R3).
* The approved rollback of 029 drops the whole `applications` table. In `tst_partner_platform` that table now also holds
  the sibling's ten application rows. **Never run the 029 rollback on a shared database.**

### 4.4 Rollback: one rule needed (decision R4)

| Source | Rule |
|---|---|
| Deploy guide §4 | Rollback = restore the backup taken just before the migration; preserve migration history; never delete `schema_migrations` rows; fix with a new forward migration |
| `rollbacks/028`, `029`, `030`, `032` | Undo the schema by hand **and delete the migration's `schema_migrations` row** |

Recommendation: production follows the deploy guide (restore the verified backup). The rollback scripts stay as
development/staging tools, each with a header that says so, and are never part of a production procedure.

### 4.5 Migration 031 has no rollback

* It was created outside the process; in the shared database its added columns belong to the sibling's registry, so a
  generic rollback would damage the sibling.
* A **proposed** conditional reversal is in `docs/architecture/proposals/031_integrated_portal_catalogue.reversal.PROPOSED.sql`.
  It refuses to act when the sibling's registry is present. It was tested only on throwaway databases (fresh install →
  reversal → reversal again → re-apply; and a simulated shared database). It is **not approved**, not in
  `rollbacks/`, and not run anywhere else.

### 4.6 Before production: engine compatibility

`007_affiliates_referrals.sql` uses `PERSISTENT` for a generated column, which MySQL 8 rejects. Under rule 4.1 the file
must not be edited if it has run anywhere, and it has run in every local database. Options (decision H4 in the hosting
document): choose MariaDB 10.6+ (no change needed), or — only because no production database exists yet — approve a
documented one-time exception that replaces `PERSISTENT` with `STORED` (same meaning in MariaDB), recorded in the
checksum manifest history.

---

## 5. Backups, verification and recovery

### 5.1 Database

* Before every migration and every release: `mysqldump --single-transaction --routines --triggers --events
  --hex-blob` (triggers matter: 20 exist), compressed, with a SHA-256 file.
* **Verify every backup by restoring it** into a scratch database on the same engine version, then compare table counts,
  row counts of key tables (`users`, `orders`, `payments`, `wallet_transactions`, `schema_migrations`) and trigger count
  with the source. A backup that has not been restored is not verified.
* Keep at least: the last 7 daily, the last 4 weekly, and every pre-release backup until the next release is stable.
  Keep one copy off the host. Encrypt copies that leave the host.
* Encryption keys (`MFA_ENCRYPTION_KEY`, `MAIL_ENCRYPTION_KEY`, LMS key, `ENQUIRY_HASH_KEY`) are backed up separately
  (password manager), never in the same archive as the dump.

### 5.2 Files

* `api/storage/uploads` (avatars, course files, support attachments) daily; `api/.env` only in the encrypted secrets
  store. Code is restored from the release tag, not from file backups.

### 5.3 Recovery procedure (summary)

1. Put the site in maintenance mode (or stop the web server for the platform host).
2. Restore the code of the previous release tag.
3. Restore the verified pre-release database backup into a **new** database, check it, then switch `DB_DATABASE`.
4. Review data written between the backup and the failure (orders, payments, wallet entries) before reopening.
5. Run the smoke tests in the deployment checklist; reopen; record the incident.

Target recovery point and recovery time (RPO / RTO) are for the owner to set (decision R5). Practise the restore once
before go-live and then quarterly.

### 5.4 Workspace backups (this project's convention)

Each stage keeps `backups/phase-<stage>-<topic>-<date>/` with `files/`, `MANIFEST.sha256` and `README.md`, checked
with `sha256sum -c` and compared byte-for-byte with the live files. Existing backups are never deleted or overwritten.

---

## 6. MariaDB 10.4 (local) versus the production engine

* Local development and all tests so far use MariaDB **10.4.32**. That series has reached the end of its community
  support. Production must use MariaDB 10.6+ or MySQL 8 (Stage 1.3.14 checklist).
* Findings (static; details in `PRODUCTION_HOSTING_ARCHITECTURE.md` §7):
  * **Blocks MySQL 8:** `PERSISTENT` generated column in `007`.
  * **Check on the exact version:** `VALUES()` in `031`'s `ON DUPLICATE KEY UPDATE` (deprecated in MySQL 8.0.20+);
    20 triggers with binary logging on; `JSON` column behaviour (MariaDB alias vs. MySQL native type).
  * **No issue found:** collations (all `utf8mb4_unicode_ci`), MariaDB-only DDL, reserved words, `CHECK` versus foreign-key
    actions.
  * **Shared hosting:** `migrate.php` user management (`CREATE USER`, `GRANT`, `FLUSH PRIVILEGES`) will likely fail with a
    panel-created database user.
* No MySQL 8 or MariaDB 10.6+ engine is available on this machine (no Docker, no WSL). **Gate:** run all migrations and
  the API suites on the exact production engine version on a staging database before go-live.

---

## 7. Decisions requested

| ID | Decision |
|---|---|
| R1 | Lovable relationship and repository layout (§2.1) |
| R2 | Commit `apps/website/dist` or rebuild it at release time |
| R3 | A dedicated development database for this project instead of `tst_partner_platform` |
| R4 | One rollback rule (§4.4) |
| R5 | RPO / RTO targets and backup retention |
| R6 | Approve the local-only Git setup in §2.3 (no remote, no push) |
