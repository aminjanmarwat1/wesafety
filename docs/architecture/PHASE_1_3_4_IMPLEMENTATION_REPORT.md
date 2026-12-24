# Stage 1.3.4 — Centralized Permission Management: Implementation Report

| | |
|---|---|
| Stage | 1.3.4 Centralized Permission Management |
| Date | 2026-12-20 |
| Environment | Local, isolated test stack only (throwaway MariaDB databases `tst_auth_p134*`, PHP built-in server, Vite, Node proxy). Nothing deployed, no production database or credential touched. |
| Final status | **PASS WITH WARNINGS** (section 9) |

## 1. Summary

The Super Admin can now see and change what each role may do from **Team → Roles & Permissions**, and every change is enforced by the PHP API on the next request of every affected account, without signing out.

- **One definition.** All 118 permissions (module, action, description, portal scope, sensitive flag, "checked by the code or not yet", default roles) now live in one PHP class, `PermissionCatalogue`. The seeder, the role resolver, the role API and the React page all read it. The browser no longer contains a permission list. It used to keep its own copy, which lacked Announcements and Materials and silently dropped them whenever Admin was saved.
- **The mappings stay in the database** (`role_permissions`). **There is no schema change and no migration.** The refactored seeder was proven to write exactly the same rows as the old one.
- **Grant and revoke** work one at a time (new endpoints) or as a full save (existing endpoint, now with a version check). Each enforces these rules on the server: the protected Super Admin role can't change; nobody can change a role they hold; Team/Roles stay with the Super Admin; a permission can only be added to a role whose portal it works in; sensitive additions need explicit confirmation; dependent permissions are kept consistent.
- **Every change is audited** in `user_activity_logs` (who, which role, added, removed, sensitive), and the page shows each role's recent changes.
- **Enforcement is server side.** Out-of-portal or reserved grants stored in the database are ignored when permissions are resolved. The Super Admin keeps every permission even if its rows are deleted. Client-sent role or permission values are ignored.
- **Menus, buttons and pages follow the server's answer.** The Admin and Sales Agent portals re-read the session's permissions on page load, after any 403 "forbidden" from the API, and when the tab regains focus. The Sales Agent portal, which ignored permissions entirely, now filters its menu, guards its pages and hides its main action buttons.

Results: **102/102** in the new API suite, **27/27** in the new browser test, every earlier suite passing (section 8), 80/80 unit tests (after fixing one regression the unit suite caught), clean type check, and clean lint on every changed file.

## 2. Scope and restrictions honoured

Done in this stage: tasks 1–10 of the brief.

Not done, as instructed: no email verification, no LMS SSO, no WeSafety migration, no subscriptions or payments, no deployment, no production credential change, and nothing from Stage 1.3.5.

Standing rules: no secret values were printed or stored outside the throwaway secrets file, which has been deleted. Existing functionality and API response shapes are kept; responses only gained fields (section 5). Every one of the 29 modified files is backed up: 26 verified copies and 3 reconstructed (section 10, W7). The other 4 files are new.

## 3. Audit of existing roles and permissions (task 1)

Verified facts before this stage:

| # | Finding | Effect |
|---|---|---|
| A1 | Permission definitions lived in **three places**: `DatabaseSeeder` constants (112 permissions), migrations 018/023/025 (support, announcements and materials permissions, 6 more), and a hand-written list in `src/api/roles.ts`. | The lists drifted apart. |
| A2 | The browser list **lacked Announcements and Materials**. The old Roles tab rebuilt the save list from its own modules, so **saving Admin removed `announcements.*` and `materials.*`** without saying so. Its "Restore defaults" used the browser's outdated defaults. | Silent loss of access. Regression test added (browser check 4). |
| A3 | The old bulk save (`PUT /api/roles/{id}/permissions`) had **no portal check**. Admin-portal permissions could be given to Sales Agent, Affiliate or Student; for example `students.view` on Sales Agent opened `/api/students`. | Privilege escalation path. Now refused (422) and inert at resolution. |
| A4 | No own-role guard, no sensitive confirmation, no conflict detection. Audit rows had no added/removed detail. | Fixed. |
| A5 | The old Roles tab showed every module for every role and only the four Team roles. | Replaced by a matrix filtered to the role's portal, covering all 8 roles. |
| A6 | 30 of 118 permissions are **not checked anywhere** in the PHP code (for example `orders.delete`, `transactions.create`, `reports.edit`). | Now flagged "not used yet" in the catalogue and the UI; checkboxes disabled (section 9, W1). |
| A7 | The portals kept a **stale copy** of permissions until a full page load (`AdminShell` was stale for one load more), and `useCan` read it once. | Now refreshed live (section 4.7). |
| A8 | The Sales Agent portal had **no permission gating** in its menu, pages or buttons. | Added (section 4.7). |
| A9 | `/api/permissions` was not used by the frontend. | Kept, with extra flags. |

## 4. Implementation

### 4.1 Central catalogue (task 2)

`apps/platform/api/app/Services/PermissionCatalogue.php` (new) holds:

- `MODULES`: each module's label, group, CRUD actions and portal scope. `ACTIONS`, `RESERVED_MODULES = [team, roles]`, `SENSITIVE_ACTIONS` (delete, approve, process, adjust, refund, reverse, suspend, import, override_price).
- `EXTRAS`: the 30 non-CRUD permissions (for example `payouts.approve`, `leads.assign`), with descriptions and initial roles.
- `SCOPE`: per-permission overrides. `orders.view`, `orders.create`, `orders.override_price`, `enrollments.view`, `enrollments.create` and `commissions.view` work in both the Admin and the Sales Agent portal. `leads.assign` works in the Admin portal.
- `NOT_ENFORCED`: the 30 names no code checks yet.
- `DEFAULTS`: each role's default permissions, identical to the old seeder.
- Helpers: `all()`, `get()`, `has()`, `isReserved()`, `isSensitive()`, `appliesTo(name, portal)`, `portalOfRole()`, `applicableTo(portal)`, `defaults(role)` and `present()` (the JSON the page uses).

A permission's **portal scope** is where it can take effect: `admin` (Admin, Support, Finance, Marketing, which share the Admin portal) or `sales_agent`. Affiliate and Student portals scope records by ownership inside the services, so no catalogue permission applies to them. That matches today's defaults: both have none.

`requires`: a module's Create, Edit, Delete and extra permissions need its View, where both work in the same portal. `leads.assign` (Admin) has no requirement, because `leads.view` is a Sales permission.

### 4.2 Seeder (no schema change)

`DatabaseSeeder::permissions()` now iterates the catalogue:

- It upserts all 118 permission rows.
- It gives the Super Admin every permission.
- It writes a role's defaults **only when the role has no rows yet**, so changes made in the UI survive `--seed`.
- It grants a brand-new permission to its listed roles once.
- If the seeder file runs without the app's autoloader (as the production-seeder unit test does), it loads the catalogue with a guarded `require_once`.

### 4.3 Resolution and backend enforcement (tasks 6, 9)

`RoleResolver` (Stage 1.3.2 multi-role logic unchanged) now:

- gives the Super Admin `Permission::allNames()`, every stored permission, regardless of `role_permissions` rows;
- for everyone else, takes the union of the permissions of every **active** role they hold (primary plus additional grants), then keeps only names that are known to the catalogue, not reserved, and applicable to the account's portal.

So a grant stored outside its portal (for example `students.view` on Sales Agent, inserted straight into the database), a reserved grant (`team.view` on Admin), or an unknown name is **inert**. Enforcement is unchanged in mechanism: `PermissionMiddleware` (`can:x` on routes) and the service-level `PermissionMiddleware::allows/authorize` calls answer 403 `forbidden` when the permission is missing. Permissions are resolved from the database on every request, never from the client.

### 4.4 Role management API (tasks 3, 5, 8, 10)

`RoleService` and `RoleController` were rewritten. The routes keep the Super Admin gate (`auth:super_admin` + `roles.view` / `roles.edit` + CSRF on writes).

| Method and path | Purpose | Notes |
|---|---|---|
| `GET /api/roles` | All roles | Adds `permissions`, `permissionsVersion`, `permissionPortal`, `applicable`, `ineffective`, `sensitive`, `defaults`, `manageable`, `reason`. |
| `GET /api/roles/{id}` | One role (id or slug) | Same fields. |
| `GET /api/roles/{id}/permissions` | Names | Adds `version`. |
| `PUT /api/roles/{id}/permissions` | Full save | Body `{permissions, version?, confirm?}`. |
| `POST /api/roles/{id}/permissions/{permission}` | **New**: grant one | Body `{confirm?}`; also grants the View it needs. |
| `DELETE /api/roles/{id}/permissions/{permission}` | **New**: revoke one | Refused while a dependent permission is held. |
| `GET /api/roles/{id}/history` | **New**: last 25 permission changes | From `user_activity_logs`. |
| `GET /api/permissions/catalogue` | **New**: catalogue for the page | Plus `unrecognised` stored names. |
| `GET /api/permissions` | Stored permissions | Adds `scope`, `sensitive`, `enforced`, `reserved`, `known`. |

Rules checked by the server on every change, with the response each produces:

| Rule | Response |
|---|---|
| Super Admin role (protected) | 403 `protected_role` |
| A role the acting user holds, primary or additional (prevents changing your own permissions) | 403 `own_role` |
| `team.*` / `roles.*` to another role | 422 `reserved_permission` |
| Unknown permission | 404 (single) / 422 (save) `unknown_permission` |
| Adding a permission outside the role's portal | 422 `permission_not_applicable` (removing is always allowed) |
| Adding a sensitive permission without `confirm: true` | 409 `confirmation_required` |
| Full save from an outdated `version` | 409 `permissions_changed` |
| Grant something already held / revoke something not held | 409 `already_granted` / `not_granted` |
| Revoke a View that another held permission needs | 409 `permission_required` |
| Non-Super-Admin caller | 403; missing CSRF token: 419 |

**Audit:** every effective change writes one row in `user_activity_logs` with `target_type = 'role'`, the role id, the actor and metadata:

- `roles.permissions_updated` (full save): `added`, `removed`, `sensitiveAdded`, counts before and after, versions before and after;
- `roles.permission_granted` / `roles.permission_revoked`: `permission`, `added`, `removed`.

A save that changes nothing writes no row.

### 4.5 Super Admin authority and separation (security rules)

- The Super Admin always resolves to every permission. The test deletes all its `role_permissions` rows and access stays complete.
- Staff never inherit Super Admin permissions: reserved modules are filtered at resolution. A Super Admin role held as an additional role grants nothing (Stage 1.3.2, re-tested).
- Application access (Stage 1.3.3) and role permissions stay separate. A permission grant changes no application access. Revoking an application blocks the account whatever its permissions. Affiliate and Student roles can't be given staff permissions.

### 4.6 Roles & Permissions page (tasks 3, 4)

`RolesPermissionsTab.tsx` was rewritten; data comes only from the API.

- **Role cards** for all 8 roles: portal, user count, Disabled and Protected badges, modules held.
- **Matrix** limited to the modules that work in the selected role's portal, grouped. It has View / Create / Edit / Delete checkboxes and the extra permissions beneath each module, marked Sensitive or "Not used yet" (disabled).
  - Ticking a permission ticks the View it needs; unticking a View unticks what depends on it.
  - Stored grants that have no effect are listed.
- **Read-only, with the reason:** the Super Admin, Affiliate and Student roles, and any role you hold.
- **Save bar** with Restore defaults (the API's defaults) and Cancel. It says whether the role matches its defaults.
- **Confirmation dialog** listing what is added, removed and sensitive. Saving sends the version, so a concurrent change is refused instead of overwritten.
- **Recent changes** from the history endpoint.

### 4.7 Menus, buttons and pages reflect actual permissions (task 7)

- `lib/sessionEvents.ts` (new): a `tst:session-changed` window event, fired whenever a portal session copy is started, refreshed or cleared (`adminAuth`, `salesAgentAuth`).
- `useCan` and `AdminShell` re-read the session on that event, so menus, the page guard and buttons update without a reload.
- `api/client.ts`: `onForbidden()` listeners run on any 403 `forbidden`.
- `ApiSessionSync` re-fetches `GET /api/auth/me` and adopts the fresh permissions:
  - after a refused request (at most every 5 s, so a page that keeps retrying can't loop);
  - when the tab regains focus (at most every 15 s);
  - not for the Super Admin.
- `lib/permissions.ts`: `currentCan()` also covers the Sales Agent session, which now stores `permissions`.
- **Sales Agent portal**:
  - menu items carry the permission their API requires (Dashboard and Leads `leads.view`, Customers `customers.view`, Orders `orders.view`, Enrollments `enrollments.view`, Performance and Targets `performance.view`, Commissions/Wallet/Payouts/Transactions `commissions.view`);
  - the shell filters the menu and shows "You don't have access to this page" on a direct URL;
  - these buttons are hidden without their permission:
    - Add Lead: `leads.create`
    - Add Customer: `customers.create`
    - Customer row/profile actions: Edit `customers.edit`, Create Order `orders.create`, Enroll `enrollments.create`, Add Follow-up `leads.edit`
    - Create Order and Mark as paid: `orders.create`
    - Request Payout and Cancel request: `sales_payouts.request`
    - Dashboard quick actions: matching permissions.

All of this is display only. The API refuses the same requests with 403 whatever the browser shows.

### 4.8 Behaviour changes to note

1. Adding an out-of-portal permission, or a sensitive one without confirmation, is now refused. Existing out-of-portal grants (none exist in seeded data) stay stored but have no effect, and can be removed.
2. The reserved and unknown refusals keep status 422 but now carry specific error codes instead of the generic validation code.
3. The old UI auto-added `leads.view` when `leads.assign` was ticked for Admin. That no longer happens: `leads.view` is a Sales Agent permission and never had an effect for Admin.

## 5. Compatibility

- Existing endpoints keep their paths, methods, guards and success shapes; fields were only added.
- `version` and `confirm` are optional, so a caller that sends only `{permissions}` still works for non-sensitive, in-portal changes.
- `/api/auth/me` and the login response are unchanged (`permissions` was already present).

## 6. Database changes

**None.** No migration, no new table or column. Definitions moved from seeder constants to a PHP class; the mappings remain in `role_permissions`.

Seeder equivalence, executed on throwaway databases:

| Check | Result |
|---|---|
| Fresh database seeded by the **new** seeder vs one seeded by the **old seeder from the backup** (`tst_auth_p134c` vs `tst_auth_p134d`, final code) | `role_permissions` 223 vs 223, 0 differences; `permissions` 118 vs 118 rows, 0 differing (name, module, action, description); `role_applications` 8 vs 8. **Identical.** (Also identical on the first pair, `tst_auth_p134` vs `tst_auth_p134b`.) |
| Per-role grants (new) | Admin 53, Finance 15, Marketing 15, Sales Agent 14, Support 8, Super Admin 118 (Affiliate and Student 0) |
| Upgrade path: customise roles (admin −1 grant, support +`payments.refund`), then re-run `migrate --seed` | Customisations kept; no defaults re-applied; row count unchanged. |
| Re-seeding a seeded database | No change (idempotent). |

Migration and rollback tests were not required, because there is no schema change. The Stage 1.3.3 migration lifecycle suite still passes (13/13).

## 7. Permission matrix

### 7.1 Default permissions by role and module

V/C/E/D = View/Create/Edit/Delete; other words are extra permissions. "Portal" is the module's scope. Exceptions:

- `orders.view`, `orders.create`, `orders.override_price`, `enrollments.view`, `enrollments.create` and `commissions.view` also work in the Sales Agent portal;
- `leads.assign` works in the Admin portal.

The Super Admin has every permission; Affiliate and Student have none, because their portals limit them to their own records.

| Module | Portal | Admin | Support | Finance | Marketing | Sales Agent |
|---|---|---|---|---|---|---|
| Students | Admin | V C E D import groups | V E | — | — | — |
| Courses | Admin | V C E D archive | — | — | — | — |
| Enrollments | Admin | V C E complete cancel | V E | — | — | V C |
| Orders | Admin | V C E cancel refund | V | V | — | V C |
| Payments | Admin | view create refund | — | view create | — | — |
| Leads | Sales | assign | — | — | — | V C E D |
| Customers | Sales | — | — | — | — | V C E |
| Performance | Sales | — | — | — | — | V |
| Sales payouts | Sales | — | — | — | — | request |
| Sales Agents | Admin | V C E | — | — | — | — |
| Affiliates | Admin | V C E approve suspend | — | — | V C E approve suspend | — |
| Referral links | Admin | view create edit | — | — | view create edit | — |
| Referrals | Admin | V E | — | — | V E | — |
| Campaigns | Admin | — | — | — | V C E D | — |
| Marketing materials | Admin | V C E | — | — | — | — |
| Commissions | Admin | V E | — | V E | — | V |
| Commission rules | Admin | view | — | view | — | — |
| Wallets | Admin | V | — | V | — | — |
| Payouts | Admin | V | — | V C E approve process cancel | — | — |
| Transactions | Admin | — | — | V | — | — |
| Financial Reports | Admin | — | — | V | — | — |
| Reports | Admin | V | — | — | V | — |
| Loyalty | Admin | V | — | — | — | — |
| Support | Admin | V E | V C E | — | — | — |
| Announcements | Admin | V C E | — | — | — | — |
| Team | Super Admin only | — | — | — | — | — |
| Roles & Permissions | Super Admin only | — | — | — | — | — |

### 7.2 Totals

| | Count |
|---|---|
| Permissions | 118 |
| Checked by the PHP code ("enforced") | 88 |
| Not checked anywhere yet (shown "Not used yet", checkbox disabled) | 30 |
| Reserved (Team, Roles: Super Admin only) | 6 |
| Sensitive (need confirmation to add) | 33 |
| Defaults | Admin 53 · Support 8 · Finance 15 · Marketing 15 · Sales Agent 14 · Affiliate 0 · Student 0 · Super Admin all |

The full per-permission list (portal, sensitive, enforced, default roles) is in Appendix A.

## 8. Security testing: actual results

All runs on 2026-12-20 against the isolated local stack (proxy :3137 → PHP :8137 → MariaDB `tst_auth_p134`; second API without the staff portal on :8138; Vite :5137). Login attempts were cleared between suites.

| Suite | Result | Evidence |
|---|---|---|
| **New: Stage 1.3.4 API** `scripts/test-auth-phase134.cjs` | **102 / 102** (run 2, 08:34 UTC; re-run on final code: 102/102) | `phase-1-3-4-test-results.json`, `phase-1-3-4-final-run-console.txt` |
| **New: Stage 1.3.4 browser** `scripts/test-permissions-browser.cjs` (Edge) | **27 / 27** | `phase-1-3-4-browser-results.json` |
| Stage 1.3.3 API (application access) | 74 / 74 | `phase-1-3-4-regression-auth133.json` |
| Stage 1.3.3 browser | 14 / 14 | `phase-1-3-4-regression-browser133.json` |
| Stage 1.3.3 migration lifecycle | 13 / 13 | `phase-1-3-4-regression-migration133.json` |
| Stage 1.3.2 API (multi-role) | 76 / 76 | `phase-1-3-4-regression-auth132.json` |
| Stage 1.3.2 team-roles browser | 9 / 9 | `phase-1-3-4-regression-browser132.json` |
| Stage 1.3.1 API (portal routing, with the no-staff API) | 114 / 114, 0 skipped | `phase-1-3-4-regression-auth131.json` |
| Stage 1.3.1 admin-portal browser | 35 / 35 | `phase-1-3-4-regression-browser131.json` |
| `test-security.cjs` | 124 / 124 | `phase-1-3-4-regression-security.json` |
| `test-security-phase1.cjs` | 236 / 236, 1 warning (no Secure cookie flag on local HTTP, as before), 1 skip (no Apache) | `phase-1-3-4-regression-security-phase1.json` |
| Unit tests (`node --test tests/*.test.cjs`) | 80 / 80, **after a fix** (below) | console |
| TypeScript (`tsc --noEmit`) | pass | console |
| ESLint, every changed frontend file | pass, 0 problems | console |
| `php -l`, every changed PHP file | pass | console |
| Seeder equivalence (section 6) | identical | console |

Evidence files are in `docs/architecture/`. The earlier stages' own result files were restored after the regression runs, so they still show their original evidence.

**Regression found and fixed during testing.** The unit test `production-seeder.test.php` loads the seeder file without the autoloader, and failed with "Class `App\Services\PermissionCatalogue` not found" (79/80). Fix: the seeder loads the catalogue with a guarded `require_once` when no autoloader provides it. Result: 80/80. Seeder equivalence was re-proven on fresh databases with the final file, and the API suite was re-run (102/102).

**Earlier test-script fix.** The first API run was 101/102. The static check missed permissions checked through `AffiliateService::scope($request, '…')`, which calls `PermissionMiddleware::authorize`. The scanner now recognises that helper; the catalogue was correct.

### 8.1 What the new tests cover (brief's testing list)

| Required | Covered by (API suite section / browser check) |
|---|---|
| Permission grants and revocations | Grant/revoke one: live effect on the same session, audit row, history, 409s. Full save: version, sensitive confirmation, auto-added View, no-op writes nothing. Browser: untick, confirm, save, Recent changes, Restore defaults. |
| Multiple-role aggregation | Support + Finance = union. Revoked from one role, still allowed through the other; revoked from both, refused; granted back, allowed. |
| Unauthorized API requests | Admin, Support and Sales Agent calling roles endpoints: 403. Missing CSRF: 419. Protected role: 403. Reserved: 422. Out of portal (Sales Agent, Support, Affiliate, Student; single and bulk): 422. Unknown permission/role: 404/422. Client-sent `X-Permissions`/`X-Role` headers ignored. |
| Direct URL access | Browser: `/admin/students` after removal shows access denied (live and after reload); Sales Agent `/sales-agent/customers` access denied; Support's own module still opens. |
| Disabled roles | Finance set inactive: the Support + Finance account keeps only Support's permissions; a Finance-only account is refused; a grant to the disabled role has no effect; re-enabled, works again. |
| Suspended users | A suspended account's live session: 401. Granting its role more doesn't revive it; sign-in refused. |
| Super Admin restrictions | Own role (simulated additional Support grant on a Super Admin): 403 `own_role` and read-only with the reason; protected Super Admin role unchangeable. Super Admin keeps everything with its rows deleted. Staff never get `team.*`/`roles.*` (stored grants inert). |
| Existing login and application access | All six fixture roles sign in and open their module; a pre-existing session works; application revocation still blocks regardless of permissions; grants don't change application access. |
| Regression tests 1.3.1–1.3.3 | All pass (table above). |
| Prevent privilege escalation / don't trust the frontend | All of the above, plus inert stored grants. Static check: every permission the PHP code checks exists in the catalogue and is flagged enforced; every enforced permission is checked somewhere; every permission name in the React code exists; `roles.ts` no longer defines a permission list. |
| Leaks | No API response in any suite contained a password hash, token hash, SQL error or stack trace. |

**PHP error log:** one new entry during this stage's runs, at 08:43:32 UTC. It is the `42S02` "table applications doesn't exist" error that the Stage 1.3.3 migration-lifecycle regression causes on purpose while migration 029 is rolled back. No other errors.

**Clean-up done:** test servers stopped; databases `tst_auth_p134`, `_p134b`, `_p134c` and `_p134d` and user `tst_p134` dropped (verified); MariaDB shut down; secrets file deleted; fixture accounts removed by each suite's teardown; every role's permissions verified back to the starting list.

## 9. Known limitations and warnings

| # | Warning | Impact and recommendation |
|---|---|---|
| W1 | **30 permissions are not checked by any code** (for example `orders.delete`, `transactions.create`, `reports.edit`, `campaigns.create/edit/delete`, `support.create`, `leads.delete`). Some are in defaults: Marketing's `campaigns.create/edit/delete`, Support's `support.create`, Sales Agent's `leads.delete`. | Granting them changes nothing. They are flagged "Not used yet" and can't be ticked. Either wire them to real actions or retire them in a later stage. |
| W2 | **No UI to disable or enable a role.** `roles.status` is honoured (tested) but only changeable in the database. | Add a guarded toggle if needed. |
| W3 | **Sales Agent button gating covers the main actions only.** Lead row and drawer actions (edit, move stage, log contact, mark lost, convert) and "mark follow-up done" still show. | The API refuses them (403) and the portal then refreshes its permissions. Gate them in a follow-up if wanted. |
| W4 | **Refresh latency.** An open portal picks up a change on its next refused request (within 5 s), on tab focus (within 15 s), or on reload. A page that makes no requests keeps showing a removed button until then. | Display only; the server refuses immediately. |
| W5 | `version` is optional on the full save (kept for compatibility). The page always sends it; a raw API caller who omits it gets no conflict check. | Make it required once no other caller exists. |
| W6 | **Lint debt in the whole `src` tree:** 495 errors and 14 warnings in 55 files that this stage didn't touch (formatting, `no-explicit-any`, `react-refresh`), 53 of them last modified 2026-11-01/02, plus the 5 known Prettier errors in `src/api/auth.ts`. | Pre-existing. Every file changed in 1.3.4 lints clean. |
| W7 | **Three backups are reconstructed:** `SettingsBits.tsx`, `customerMeta.ts`, `OrderDrawer.tsx` were changed before being copied to the backup. Their originals were rebuilt by reversing the exact edits. | Listed in `RECONSTRUCTED.txt` / `MANIFEST-RECONSTRUCTED.sha256`, separate from the 30 verified copies. |
| W8 | The own-role guard was tested by simulating a second role on a Super Admin account. In normal data the only role a Super Admin holds is the protected one. | The guard is in place for any future multi-admin setup. |
| W9 | Not re-tested in this stage: the pre-existing Team-page crash on a suspended member noted in earlier stages. The Team page's own tests pass. | Unchanged by this stage. |

## 10. Rollback

There is no database change, so rollback is file-only and needs no migration.

1. Restore every file from `backups/phase-1.3.4-permissions-2026-12-20/`, keeping each file's relative path. First verify the backup: `sha256sum -c MANIFEST.sha256` (30 files, verified OK) and `sha256sum -c MANIFEST-RECONSTRUCTED.sha256` (3 reconstructed files).
2. Delete the files this stage created:
   - `apps/platform/api/app/Services/PermissionCatalogue.php`
   - `apps/platform/src/lib/sessionEvents.ts`
   - `scripts/test-auth-phase134.cjs`
   - `scripts/test-permissions-browser.cjs`
   - the `docs/architecture/phase-1-3-4-*` evidence files
3. Rebuild the frontend as usual and restart PHP. Existing `role_permissions` rows work unchanged with the old code. Exception: anything granted through the new UI that the old code would have refused (for example an out-of-portal grant) can't exist, because the new code never stores one.
4. Optional check: run `scripts/test-auth-phase133.cjs` and `scripts/test-auth-phase132.cjs` against a test database.

## 11. Files changed (SHA-256, first 12 hex characters)

"Before" is the backup copy; "new" means the file was created in this stage. All paths except `scripts/` are under `apps/platform/`.

| File | Before | After |
|---|---|---|
| `api/app/Services/PermissionCatalogue.php` | new | f02a3eeb4b85 |
| `api/database/seeds/DatabaseSeeder.php` | 85d5b2e7861b | 36025b25b0ea |
| `api/app/Services/RoleResolver.php` | 50ca62e589dc | 6a28b2325941 |
| `api/app/Models/Permission.php` | 4fc54453e8cb | 1db4fc49a0b8 |
| `api/app/Services/RoleService.php` | 3e9d980579a7 | 79b9b49e31cd |
| `api/app/Controllers/RoleController.php` | 29f46dc7cdaa | 04097c4ffd91 |
| `api/routes/api.php` | d32c62e0b145 | b84c940a0fe2 |
| `src/api/client.ts` | 6556b4dbef0d | 827a4dd15b8a |
| `src/api/roles.ts` | 918eeb6ca5df | 076504d5e527 |
| `src/lib/sessionEvents.ts` | new | 22e1edb7caac |
| `src/lib/permissions.ts` | 7ed0476e6283 | 82127b2c6da0 |
| `src/lib/adminAuth.ts` | 4cc25fe43c3a | 8d0cdb715a8c |
| `src/lib/salesAgentAuth.ts` | a9ceb461f03d | 059d4aec6217 |
| `src/hooks/useCan.ts` | 0de72f5d5c4a | b4d875aca5f3 |
| `src/hooks/useTeam.ts` | a86f76c0f750 | 0a9a082befe3 |
| `src/components/admin/AdminShell.tsx` | d2f535ef5fb9 | 6928337d97f9 |
| `src/components/admin/settings/SettingsBits.tsx` | 98b1bfedcb80 | 4cb92a277bd7 |
| `src/components/auth/ApiSessionSync.tsx` | fe7117215687 | bd863c1213c7 |
| `src/components/super-admin/team/RolesPermissionsTab.tsx` | c686823c3336 | aa53d112c13d |
| `src/components/super-admin/team/TeamPage.tsx` | ab7758f60648 | 24d97e80c393 |
| `src/config/salesAgentNavigation.ts` | 7b8dd64e3d5b | e4f0cc181b2f |
| `src/components/sales-agent/SalesAgentShell.tsx` | aac36bea6d69 | 2d5d6755301f |
| `src/components/sales-agent/leads/LeadsPage.tsx` | 39d32b05f026 | bba99258da7c |
| `src/components/sales-agent/customers/CustomersPage.tsx` | 6fea937b0e8d | 9015919c356e |
| `src/components/sales-agent/customers/CustomerProfilePage.tsx` | cc9a7a73d467 | 47f5e663a476 |
| `src/components/sales-agent/customers/customerMeta.ts` | ad769b27af90 | aaa6ebfa453e |
| `src/components/sales-agent/orders/OrdersPage.tsx` | d38a55beee9c | e69f0cf0f199 |
| `src/components/sales-agent/orders/OrderDrawer.tsx` | 03aae094c3aa | 240e959d1f9d |
| `src/components/sales-agent/payouts/PayoutsPage.tsx` | 43dc997c3ab9 | 3e206aefdf80 |
| `src/components/sales-agent/wallet/WalletPage.tsx` | 652216779893 | fc76f8dd553c |
| `src/components/sales-agent/dashboard/SalesDashboardPage.tsx` | 04e0feaddcf9 | b6c90b1adabe |
| `scripts/test-auth-phase134.cjs` | new | d2e565cdfa43 |
| `scripts/test-permissions-browser.cjs` | new | be4d44f08228 |

Unchanged, verified against the backup: `scripts/security-fixtures.php`, `src/api/permissions.ts`, `api/app/Middleware/PermissionMiddleware.php`, `api/app/Services/UserRoleService.php`.

## Appendix A: every permission

| Permission | Portal | Sensitive | Enforced | Default roles |
|---|---|---|---|---|
| `students.view` | Admin |  | yes | Admin, Support |
| `students.create` | Admin |  | yes | Admin |
| `students.edit` | Admin |  | yes | Admin, Support |
| `students.delete` | Admin | yes | yes | Admin |
| `students.import` | Admin | yes | yes | Admin |
| `students.groups` | Admin |  | yes | Admin |
| `courses.view` | Admin |  | yes | Admin |
| `courses.create` | Admin |  | yes | Admin |
| `courses.edit` | Admin |  | yes | Admin |
| `courses.delete` | Admin | yes | yes | Admin |
| `courses.archive` | Admin |  | yes | Admin |
| `enrollments.view` | Admin + Sales |  | yes | Admin, Support, Sales Agent |
| `enrollments.create` | Admin + Sales |  | yes | Admin, Sales Agent |
| `enrollments.edit` | Admin |  | yes | Admin, Support |
| `enrollments.delete` | Admin | yes | **not yet** | — |
| `enrollments.complete` | Admin |  | yes | Admin |
| `enrollments.cancel` | Admin |  | yes | Admin |
| `orders.view` | Admin + Sales |  | yes | Admin, Support, Finance, Sales Agent |
| `orders.create` | Admin + Sales |  | yes | Admin, Sales Agent |
| `orders.edit` | Admin |  | yes | Admin |
| `orders.delete` | Admin | yes | **not yet** | — |
| `orders.cancel` | Admin |  | yes | Admin |
| `orders.refund` | Admin | yes | yes | Admin |
| `orders.override_price` | Admin + Sales | yes | yes | — |
| `payments.view` | Admin |  | yes | Admin, Finance |
| `payments.create` | Admin |  | yes | Admin, Finance |
| `payments.refund` | Admin | yes | yes | Admin |
| `leads.view` | Sales |  | yes | Sales Agent |
| `leads.create` | Sales |  | yes | Sales Agent |
| `leads.edit` | Sales |  | yes | Sales Agent |
| `leads.delete` | Sales | yes | **not yet** | Sales Agent |
| `leads.assign` | Admin |  | yes | Admin |
| `customers.view` | Sales |  | yes | Sales Agent |
| `customers.create` | Sales |  | yes | Sales Agent |
| `customers.edit` | Sales |  | yes | Sales Agent |
| `customers.delete` | Sales | yes | **not yet** | — |
| `performance.view` | Sales |  | yes | Sales Agent |
| `performance.create` | Sales |  | **not yet** | — |
| `performance.edit` | Sales |  | **not yet** | — |
| `performance.delete` | Sales | yes | **not yet** | — |
| `sales_payouts.request` | Sales |  | yes | Sales Agent |
| `sales_agents.view` | Admin |  | yes | Admin |
| `sales_agents.create` | Admin |  | yes | Admin |
| `sales_agents.edit` | Admin |  | yes | Admin |
| `sales_agents.delete` | Admin | yes | **not yet** | — |
| `affiliates.view` | Admin |  | yes | Admin, Marketing |
| `affiliates.create` | Admin |  | yes | Admin, Marketing |
| `affiliates.edit` | Admin |  | yes | Admin, Marketing |
| `affiliates.delete` | Admin | yes | yes | — |
| `affiliates.approve` | Admin | yes | yes | Admin, Marketing |
| `affiliates.suspend` | Admin | yes | yes | Admin, Marketing |
| `affiliate_links.view` | Admin |  | yes | Admin, Marketing |
| `affiliate_links.create` | Admin |  | yes | Admin, Marketing |
| `affiliate_links.edit` | Admin |  | yes | Admin, Marketing |
| `affiliate_links.delete` | Admin | yes | **not yet** | — |
| `referrals.view` | Admin |  | yes | Admin, Marketing |
| `referrals.create` | Admin |  | **not yet** | — |
| `referrals.edit` | Admin |  | yes | Admin, Marketing |
| `referrals.delete` | Admin | yes | **not yet** | — |
| `campaigns.view` | Admin |  | yes | Marketing |
| `campaigns.create` | Admin |  | **not yet** | Marketing |
| `campaigns.edit` | Admin |  | **not yet** | Marketing |
| `campaigns.delete` | Admin | yes | **not yet** | Marketing |
| `materials.view` | Admin |  | yes | Admin |
| `materials.create` | Admin |  | yes | Admin |
| `materials.edit` | Admin |  | yes | Admin |
| `commissions.view` | Admin + Sales |  | yes | Admin, Finance, Sales Agent |
| `commissions.create` | Admin |  | **not yet** | — |
| `commissions.edit` | Admin |  | yes | Admin, Finance |
| `commissions.delete` | Admin | yes | **not yet** | — |
| `commissions.reverse` | Admin | yes | yes | — |
| `commission_rules.view` | Admin |  | yes | Admin, Finance |
| `commission_rules.create` | Admin |  | yes | — |
| `commission_rules.edit` | Admin |  | yes | — |
| `commission_rules.delete` | Admin | yes | yes | — |
| `wallets.view` | Admin |  | yes | Admin, Finance |
| `wallets.create` | Admin |  | **not yet** | — |
| `wallets.edit` | Admin |  | yes | — |
| `wallets.delete` | Admin | yes | **not yet** | — |
| `wallets.adjust` | Admin | yes | yes | — |
| `payouts.view` | Admin |  | yes | Admin, Finance |
| `payouts.create` | Admin |  | yes | Finance |
| `payouts.edit` | Admin |  | yes | Finance |
| `payouts.delete` | Admin | yes | **not yet** | — |
| `payouts.approve` | Admin | yes | yes | Finance |
| `payouts.process` | Admin | yes | yes | Finance |
| `payouts.cancel` | Admin |  | yes | Finance |
| `transactions.view` | Admin |  | yes | Finance |
| `transactions.create` | Admin |  | **not yet** | — |
| `transactions.edit` | Admin |  | **not yet** | — |
| `transactions.delete` | Admin | yes | **not yet** | — |
| `financial_reports.view` | Admin |  | yes | Finance |
| `financial_reports.create` | Admin |  | **not yet** | — |
| `financial_reports.edit` | Admin |  | **not yet** | — |
| `financial_reports.delete` | Admin | yes | **not yet** | — |
| `reports.view` | Admin |  | yes | Admin, Marketing |
| `reports.create` | Admin |  | **not yet** | — |
| `reports.edit` | Admin |  | **not yet** | — |
| `reports.delete` | Admin | yes | **not yet** | — |
| `loyalty.view` | Admin |  | yes | Admin |
| `loyalty.create` | Admin |  | yes | — |
| `loyalty.edit` | Admin |  | yes | — |
| `loyalty.delete` | Admin | yes | yes | — |
| `loyalty.adjust` | Admin | yes | yes | — |
| `loyalty.redemptions` | Admin |  | yes | — |
| `support.view` | Admin |  | yes | Admin, Support |
| `support.create` | Admin |  | **not yet** | Support |
| `support.edit` | Admin |  | yes | Admin, Support |
| `support.delete` | Admin | yes | **not yet** | — |
| `announcements.view` | Admin |  | yes | Admin |
| `announcements.create` | Admin |  | yes | Admin |
| `announcements.edit` | Admin |  | yes | Admin |
| `team.view` | Super Admin only |  | yes | — |
| `team.create` | Super Admin only |  | yes | — |
| `team.edit` | Super Admin only |  | yes | — |
| `team.delete` | Super Admin only | yes | yes | — |
| `roles.view` | Super Admin only |  | yes | — |
| `roles.edit` | Super Admin only |  | yes | — |
