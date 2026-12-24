# Final test baseline and staging gate

Date: 9 October 2026. Builds on [the release review](RELEASE_READINESS_REVIEW.md), the
[mail hardening report](MAIL_HARDENING_REPORT.md) and [production initialization](PRODUCTION_INITIALIZATION.md).

## Decision

**Blocked: not ready for controlled staging tests yet.** The code-side gate items pass, but the
items below are still missing. **Not production-ready.**

1. Approval to reset the isolated test database for the end-to-end rerun ([§3](#3-test-database-reset-boundary)).
2. A designated staging server, approved SMTP account and approved test mailbox ([§7](#7-staging-gate)).

Code-side items that pass:
- No new lint or type errors against the last commit (proven by per-finding comparison).
- 21 isolated mail tests pass on the final code.
- The read-only readiness check reports seeded failures correctly and leaks nothing.

## 1. Working state (recorded before any action)

- Branch `main`, HEAD `654725a5df9393cfcef7e4c37a3efdddaf2fb781` (“Make Super Admin platform settings editable”).
- `git diff --stat HEAD`: 35 tracked files changed, 392 insertions, 284 deletions; 39 untracked files.
  The tracked and untracked groups are listed in the release review §1.
- Preserved throughout: nothing was committed, pushed, reset, cleaned, stashed or overwritten.
- The working database was never connected to. The only database used was the disposable
  `tst_partner_platform_test`, for reads and session-only temporary tables.

## 2. Lint and TypeScript baseline (HEAD vs working tree)

**Method.** The baseline was an isolated detached worktree of `654725a`, created in the session
scratchpad with `git -c core.autocrlf=false worktree add --detach … HEAD`. Its `node_modules` was a
junction to the same packages. Both trees ran the same commands:

- `node node_modules/eslint/bin/eslint.js . -f json`
- `node node_modules/typescript/bin/tsc --noEmit -p .`

Findings were matched by file, rule, message and trimmed source-line text (as a multiset), then
classified as:

- **Identical** — same line and column.
- **Shifted** — same source text, different line.
- **New** — present only in the current tree.
- **Removed** — present only at HEAD.

The worktree was removed afterwards (junction first).

**A pitfall the comparison exposed.** The repository's local `.git/config` sets `core.autocrlf=true`.
A normal checkout of HEAD therefore gets CRLF line endings, while the working files are LF.
Prettier then reports 143,400 “Delete ␍” errors at HEAD (143,414 in total). That figure is a
checkout artefact, not lint debt. The baseline above disables the conversion for the checkout only;
the repository config was not changed.

| | HEAD (`654725a`) | Working tree | Identical | Shifted | New | Removed |
| --- | --- | --- | --- | --- | --- | --- |
| ESLint errors + warnings | 497 + 17 = 514 (728 files) | 495 + 17 = 512 (737 files) | 499 | 13 | **0** | 2 |
| TypeScript errors | 11 | 11 | 10 | 1 | **0** | 0 |

- **Shifted** findings: all 13 ESLint ones are in `src/routes/_shell.enrollments.index.tsx` (same
  findings, moved by the dashboard edits). The one TypeScript finding is TS2353 in
  `src/routes/_shell.dashboard.index.tsx`, moved from line 779 to 787.
- **Removed:** two `prettier/prettier` findings, at `_shell.affiliates.index.tsx:1210` and
  `_shell.enrollments.index.tsx:1433`.
- **Proven pre-existing:** every current ESLint and TypeScript finding exists at HEAD. The 9 files
  added since HEAD (mail UI, reset page, hooks, tests) have no findings.
- Repository ESLint **still fails**, and TypeScript still reports 11 errors. This is legacy debt,
  not a clean result.

## 3. Test-database reset boundary

**How the target is chosen.** The chain runs from the runners down to the drop:

- `run-all.ps1` and `batch.ps1` set `$env:DB_DATABASE = 'tst_partner_platform_test'` (a literal),
  then call `php api/database/migrate.php --fresh --seed`.
- `migrate.php` reads `Config::get('database')['database']`, i.e. `Env::get('DB_DATABASE')`.
- `Env::get()` prefers the real process environment, then `api/.env`, then the default
  `tst_partner_platform`.
- With `--fresh`, it runs `DROP DATABASE IF EXISTS` on that name **as root**, then recreates and seeds it.

When this section was written, the only built-in guard refused `--fresh` when
`APP_ENV=production`. **Since then** `migrate.php` calls `App\Helpers\FreshResetGuard` before
any connection (see “Guard implemented” below).

**Proof of resolution.** `gate-resolve.php` loads configuration only; `bootstrap.php` does not
connect to MySQL.

| Environment | Resolved database | `APP_ENV` |
| --- | --- | --- |
| no `DB_DATABASE` | `tst_partner_platform` (**working database**) | `local` |
| `DB_DATABASE=tst_partner_platform_test` | `tst_partner_platform_test` | `local` |

**Hazard (closed by the guard).** Before the guard, a bare `php api/database/migrate.php --fresh`
on this machine would have dropped the working database: `APP_ENV=local` does not trigger the
production guard. It is now refused before any connection.

**Runner audit.**

- Every `--fresh` caller in the runners (`run-all.ps1`, `batch.ps1`, `run-verbose.ps1`, `diag.ps1`,
  `migtest.ps1`) sets the literal test name immediately before the call.
- `stempty-db.mjs` resets with `DB_DATABASE: db` behind a `/_test$/` guard.
- The `workingdb-0xx.ps1` scripts never call `--fresh` (their only mentions are “no --fresh”
  comments). Their dry runs drop and recreate throwaway copies (`*_psdry`, `*_maildry`) with the
  `mysql` client, and they are not part of any test run.
- Every PHP process the run-all suites spawn passes `DB_DATABASE: DB` explicitly. The fake LMS
  `router.php` loads neither the app nor a database. The 8001 test API gets the test database
  from `with-servers.ps1`.
- **Defect found and fixed (test harness only, outside the repository):** `apistudents.mjs`,
  `apitest.mjs` and `stpassword.mjs` used `process.env.TEST_DB ?? "tst_partner_platform"`, which
  is the working database, with root `UPDATE`s and no guard. The runners always set `TEST_DB`, but
  running such a file directly would have modified the working database. They now default to the
  test database and refuse any name not ending in `_test`. No suite in the drive still defaults to
  the working database name.

**Verdict.** With these fixes, the runner path can only reach `tst_partner_platform_test` on
`127.0.0.1:3306`, and production is not reachable from this machine's configuration.

**Guard implemented** (`api/app/Helpers/FreshResetGuard.php`, called from `migrate.php` before the
first `Database::connect`). `--fresh` is refused unless all of these hold:

- `APP_ENV` is not `production`.
- `DB_DATABASE` is set in the **process environment**, not only in `api/.env` or the default.
- The resolved name equals it and is **exactly** `tst_partner_platform_test`.
- `MIGRATE_FRESH_CONFIRM` is set to the same name.
- `DB_HOST` is `127.0.0.1`, `localhost` or `::1`.

Migrations without `--fresh` are unchanged.

Every `--fresh` caller now sets both variables and clears them right after the reset; `run-all.ps1`
previously left `DB_DATABASE` set for the suites. `stempty-db.mjs` passes the confirmation only on
its `--fresh` call. Tests: `tests/fresh-reset-guard.test.php` (28 cases) and
`tests/fresh-reset-guard.test.cjs` (decision table plus a static check that the guard runs before
any connection or `DROP DATABASE`), both in `npm test`. Neither executes `migrate.php`.

**Second write path closed (test drive only).** Suites could also reach the working database
through the dev API (8000 / Vite 2026) without touching SQL:

- Seven run-all suites (`apitest`, `apistudents`, `stauth`, `stpassword`, `stportals`,
  `stregister`, `stteam`) defaulted to those servers when `API`/`BASE` were unset. They now default
  to the test stack.
- All 52 run-all suites start with a line that refuses an `API`, `BASE` or argument on port 8000 or
  2026. `ststudents.mjs` also gained the `_test` database guard.
- 111 legacy scripts that hard-code the dev servers (98 in the drive root, 13 in `retired/`) now
  start with a `throw`, so they are inert.
- `guard-lines-check.cjs` evaluates each guard line under hostile settings (260 cases) and statically
  checks that every database guard precedes the suite's first action. All checks pass.

**Proposed command — not executed; needs explicit approval.**

- Target: `tst_partner_platform_test` on 127.0.0.1:3306.
- Before every suite it is dropped, recreated, migrated and seeded with demo data (`APP_ENV=local`).
- Mail uses the fake SMTP server and a test-only key; no real email is sent.
- Expected duration: about 25 minutes. The dev servers on 2026 and 8000 are not touched.

```powershell
$d = 'C:\Users\AMINJA~1\AppData\Local\Temp\claude\c--xampp-htdocs-nexus-tst-loyalty-main\d404e7c7-a4fe-49ce-835c-788e25169f83\scratchpad\drive'
$s = 'C:\Users\AMINJA~1\AppData\Local\Temp\claude\c--xampp-htdocs-nexus-tst-loyalty-main\92f822ad-d5ff-455b-8b8b-026107be21d0\scratchpad'
# Preflight (configuration only, no connection): its own explicit checks + the migrate.php guard; nonce-bound output
$nonce = [guid]::NewGuid().ToString('N')
$env:DB_DATABASE = 'tst_partner_platform_test'; $env:MIGRATE_FRESH_CONFIRM = 'tst_partner_platform_test'
$r = & C:\xampp\php\php.exe "$s\gate-preflight.php" $nonce; $pre = $LASTEXITCODE
Remove-Item Env:DB_DATABASE, Env:MIGRATE_FRESH_CONFIRM
if ($pre -ne 0 -or $r -cne "OK $nonce tst_partner_platform_test@127.0.0.1") { throw "Refusing reset: $r" }
# Targeted run: mail end-to-end on the final code, the three guarded suites, the outdated or flaky browser suites
Set-Location $d
& "$d\with-servers.ps1" -Run "& '$s\batch.ps1' -Suites 'apimail,stmail-db,apitest,apistudents,stpassword,stpayouts-db,stcourses-db,stenrollments,staffiliates-db'"
"run exit code: $LASTEXITCODE"
```

Pre-run review (test harness, outside the repository):

- `batch.ps1` stops at the first reset that fails, is refused, or doesn't print proof of rebuilding
  exactly `tst_partner_platform_test`.
- `batch.ps1` records each suite's real exit code (a failed-check line also counts as a failure),
  prints a summary, and exits 1 unless every suite ran and passed. Dry runs with stub resets and
  suites covered pass, fail, crash, silent failure, refused reset, wrong-database reset and a
  missing suite.
- `with-servers.ps1` refuses to start if any test-stack port is already in use, and checks that the
  processes it started own 8001 and 2027.
- `with-servers.ps1` kills only headless browsers that appeared during the run, and passes the
  run's exit code through (2 when the stack can't be set up). Tested: refusal with 8001 occupied,
  and exit-code propagation.

A full regression would run the same preflight, then
`& "$d\with-servers.ps1" -Run "& '$d\run-all.ps1'"` (52 suites, about 2 hours). Same target.

## 4. Hardened mail — test coverage matrix

Final mail code timestamps (9 Oct, local time):

- `MailOutbox.php` 18:46 (D1/D2 fix)
- `PasswordResetService.php` and `send-mail.php` 18:29
- `SmtpTransport.php` 18:17
- `EmailNotifier.php` and `NotificationService.php` 18:02

Last end-to-end runs:

- `apimail` **17:15** — before all hardening.
- `stmail-db` **18:34** — after hardening, before the D1/D2 fix.

**No end-to-end result validates the final code.**

| Behaviour | Isolated unit / service (`npm test`, 21-scenario harness — run on final code) | Database integration (real MariaDB) | Authenticated browser | Real provider |
| --- | --- | --- | --- | --- |
| D1 failed reset stays failed | ✓ scenario | ✓ temp-table check of the real SQL (7/7) | — | — |
| D2 failure reason kept after retention | ✓ scenario | ✓ temp-table check | — | — |
| Stale claim → `delivery_unknown`, no resend | ✓ crash-after-acceptance + recovery | ✗ (apimail predates it) | — | — |
| Late result cannot overwrite recovery | ✓ | ✗ | — | — |
| DATA sent, reply lost → `delivery_unknown` | ✓ loopback SMTP `lost-reply` | ✗ | — | ✗ |
| Overlapping workers send once | ✓ deterministic interleaving (not multi-process) | ✗ | — | ✗ |
| Retry / backoff / bounded attempts | ✓ | stale (apimail 17:15) | — | ✗ |
| Reset: expiry, single use, session revocation | ✓ | stale (apimail 17:15) | stale (stmail-db 18:34) | ✗ |
| Reset: generic response incl. queue failure | ✓ | stale | stale; old wording asserted | ✗ |
| After-commit isolation; deadlock cannot roll back business | ✓ | ✗ | — | — |
| Rollback discards queued mail | ✓ | ✗ | — | — |
| Independent email / in-app preferences, `security_only` | ✓ | stale | — | ✗ |
| 90-day redaction, API masking, no ciphertext | ✓ | stale | stale | — |
| SMTP auth failure / timeout classification | ✓ loopback | stale (fake TLS server) | stale | ✗ |
| TLS certificate verification | — | stale (fake STARTTLS + untrusted cert) | — | ✗ |
| Settings UI, test email, delivery log | — | stale | stale | ✗ |

✓ = validated on the final code · stale = last run before the final code (not validation) ·
✗ = not covered · — = not applicable.

## 5. Read-only readiness check (`api/database/mail-readiness.php`)

**Read-only.**
- It contains no INSERT, UPDATE or DELETE.
- Database reads happen inside `START TRANSACTION READ ONLY`, rolled back at the end.
- It runs no worker and opens no SMTP connection.
- Output is limited to statuses, counts, timestamps, the database name and `APP_ENV`. Key
  equality is checked by comparing hashes.

**Accuracy was proven with a harness**: a scratch copy that redirects the migrations folder and the
scheduler log, with session-only temporary mail tables in the `_test` database.

| Seeded state | Reported |
| --- | --- |
| Link base not an allowed origin | FAIL |
| No mail key | FAIL (and the encryption check FAILs) |
| One extra pending migration | FAIL, names it |
| Stored password not decryptable | FAIL; configuration WARN |
| 1 stale claim · 2 `delivery_unknown` (1 recent) · 1 overdue pending · 1 payload past retention | WARN with exact counts |
| Scheduler log 1 h old, without worker output | 2 × WARN |
| Valid configuration, fresh log with worker line, empty queue | no FAIL, exit 0 |

Seven sensitive strings were checked in the output of both scenarios: both keys, the SMTP password,
the username, the recipient, the host and the `v1:` ciphertext prefix. None appeared.

**Improvements made in this phase:**

- The key-difference check is skipped (INFO) when there is no mail key; it no longer passes vacuously.
- The database-failure message is accurate.
- The `delivery_unknown` count shows the total and the last 7 days.
- A new check looks for the mail worker's own output in the scheduler log tail.
- The output is ASCII-only, because Windows PowerShell 5.1 showed em dashes as mojibake.

**Limits:**

- `send-mail.php` output has no timestamps, so the log shows that the worker ran recently, not
  exactly when.
- The stored “last connection test” can predate a later key change.
- `delivery_unknown` has no “reviewed” marker, so its total never decreases.

## 6. `delivery_unknown` — operational gap

**Current behaviour:**

- Rows are stored as `status = 'skipped'` with `last_error_category = 'delivery_unknown'`, and only
  Super Admins can list them (`auth:super_admin`).
- The API already returns `errorCategory` and the outbox UUID as `id`, and `?status=skipped` filters
  on the server.
- They cannot be resent: `retry()` rejects anything not `failed`, and `canRetry` is false.

**The gap:**

- The UI filter offers only All / Accepted / Waiting / Failed.
- The status card has no count.
- `skipped` mixes preference, expiry, retention and ambiguous rows.
- The UUID is never shown.

A Super Admin can only find these rows by scrolling through “All” and reading the error text. They
cannot see the identifier needed to search relay logs: the Message-ID is `<uuid@APP_FRONTEND_URL
host>`, and stale-recovered rows have no stored `smtp_message_id`. Until fixed, investigations rely
on `mail-readiness.php` (counts) plus read-only SQL by an authorized operator.

**Smallest safe future implementation** (not built in this phase; no resend, no status changes):

1. `MailOutbox::list()`: accept `errorCategory=delivery_unknown`, and return `messageId`
   (`smtp_message_id`, or `<uuid@host>` when absent). The data stays masked and contains no payload.
2. `MailSettingsService::view()`: add `outbox.deliveryUnknown` to the stats.
3. `MailSettingsPanel`:
   - a “Needs review” pill on the status card, linking to a new filter option;
   - in each row, the Message-ID with a copy button and the investigation guidance;
   - still no Retry for these rows.
4. Tests:
   - the API filter returns only `delivery_unknown` rows, masked, with no params and `canRetry` false;
   - the browser shows the count and the Message-ID.
5. Later, needing a migration and an audit event: a “reviewed” decision (`mail.delivery_reviewed`)
   so the count can fall.

## 7. Staging gate

Nothing below was performed in staging. Code-side items show the evidence obtained locally in this
phase; staging items are **not run**, and no evidence has been invented.

Prerequisites, none of which exist yet:

- a designated non-production server and **new empty** database;
- an approved SMTP account;
- an approved test mailbox;
- written approval to send.

Record these four outcomes separately and never infer one from another:

- **(a) Connection** — TLS and authentication.
- **(b) Acceptance** — `250` after DATA (`sent` / *Accepted*).
- **(c) Inbox receipt** — visible in the approved mailbox.
- **(d) Delivery / bounce** — provider log or bounce notice for the Message-ID.

| # | Gate item | How to verify | Result | Evidence |
| --- | --- | --- | --- | --- |
| G1 | Fresh isolated staging database | `PRODUCTION_INITIALIZATION.md` steps 1–3 with a new database and SQL user; `audit-readonly.php` shows no business records | ☐ pass ☐ fail — **not run** | |
| G2 | Migration status and first Super Admin | `migrate.php` then `--seed` in production mode; `mail-readiness.php` → *none pending*; exactly 1 user; bootstrap password removed | ☐ pass ☐ fail — **not run** | |
| G3 | Mail key | `mail-readiness.php`: *valid base64, 32 bytes*, *usable*, *differs from LMS key*; key backed up separately | ☐ pass ☐ fail — **not run** | |
| G4 | Trusted https `APP_FRONTEND_URL` and origins | `mail-readiness.php`: *set explicitly*, *uses https*, *allowed origin*; COOKIE_SECURE; APP_ENV production | ☐ pass ☐ fail — **not run** | |
| G5 | Approved SMTP provider and test recipient | Written approval naming the account and mailbox | ☐ yes ☐ no — **missing** | |
| G6a | (a) Connection | Settings → Mail → *Test connection* → *Connected and signed in* | ☐ pass ☐ fail — **not run** | |
| G6b | (b) Acceptance | *Send test email* to the approved mailbox → *accepted*, log *Accepted* | ☐ pass ☐ fail — **not run** | Message-ID |
| G6c | (c) Inbox receipt | Message in the approved mailbox; sender, HTML and text parts correct | ☐ pass ☐ fail — **not run** | |
| G6d | (d) Delivery / bounce | Provider log for the Message-ID; no bounce within 24 h | ☐ pass ☐ fail — **not run** | |
| G6e | Certificate verification | Mismatched host → category `tls`; never passes with checks disabled | ☐ pass ☐ fail — **not run** | |
| G7 | Password reset | Release review §3 item 7: identical answers, trusted link host, token removed from the URL, single use, expiry, sessions revoked, *password changed* email | ☐ pass ☐ fail — **not run** | |
| G8 | Invitations and affiliate decisions | Release review §3 item 8 | ☐ pass ☐ fail — **not run** | |
| G9 | Preferences and `security_only` | Release review §3 item 9 | ☐ pass ☐ fail — **not run** | |
| G10 | Worker scheduling and execution logs | One scheduler installed after review; `mail-readiness.php` → log freshness and worker output PASS; exit codes 0 / explained 1; log rotation configured | ☐ pass ☐ fail — **not run** | |
| G11 | Retention | *Payloads past 7-day retention* stays 0 over the first week | ☐ pass ☐ fail — **not run** | |
| G12 | Stale-claim handling | Release review §3 item 10: two concurrent workers send once; a lost-reply relay yields `delivery_unknown`, not resent, no Retry | ☐ pass ☐ fail — **not run** | |
| G13 | Ambiguous-delivery investigation | Release review §3 item 11, with the §6 interim procedure (counts + read-only SQL by UUID) | ☐ done — **not run** | |
| G14 | No secrets in output or logs | Release review §3 item 13 | ☐ pass ☐ fail — **not run** | |
| G15 | Build | `npm run build` | ☑ pass (local, this phase) | exit 0 |
| G16 | Tests | `npm test` 16/16 (incl. 2 reset-guard tests, 28 guard cases); harness 21/21; seeder 3/3 | ☑ pass (local, isolated) | §4 |
| G17 | End-to-end suites on the final code | Proposed command in §3, after approval | ☐ pass ☐ fail — **awaiting approval** | |
| G18 | PHP lint | `php -l` over `api/` and `tests/`: 147 files, 0 failures | ☑ pass (local) | |
| G19 | ESLint against HEAD | §2: 0 new, 2 removed, 13 shifted; the repository still fails with 495 errors / 17 warnings of legacy debt | ☑ no regression · ☒ not clean | `gate-compare.json` (scratchpad) |
| G20 | TypeScript against HEAD | §2: 0 new; 11 legacy errors | ☑ no regression · ☒ not clean | |

## 8. Outstanding blockers

1. **Approval to reset `tst_partner_platform_test`** and run §3's command (G17); until then, no
   end-to-end result covers the final mail code.
2. **Staging resources** (G1–G5): a server, new database, secret store with `MAIL_ENCRYPTION_KEY`,
   https `APP_FRONTEND_URL`, approved SMTP account and approved test mailbox.
3. **Provider outcomes** (G6a–G6e, G7–G9) and **scheduler operation** (G10–G13), all unverified.
4. **Release policy on legacy lint and type debt** (G19, G20): no regression, but the repository is not clean.
5. **Decision:** the §6 `delivery_unknown` visibility work. (The `migrate.php --fresh`
   confirmation guard from §3 is now implemented.)

## 9. Changes in this phase

In the repository:

- `api/database/mail-readiness.php`: accuracy and output fixes, listed in §5.
- `audit/STAGING_GATE.md`: this document.

Outside the repository (session scratchpad test drive):

- `apistudents.mjs`, `apitest.mjs`, `stpassword.mjs`: `_test` guard and test-database default.
- New helpers: `gate-resolve.php`, `gate-compare.cjs`, `readiness-harness/`.

The temporary baseline worktree was removed. No migrations, seeders, resets, workers, financial jobs,
scheduler installers, SMTP connections or real email.
