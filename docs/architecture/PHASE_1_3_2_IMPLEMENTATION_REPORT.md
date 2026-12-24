# STAGE 1.3.2 — Multiple Roles Per User and Role Resolution

**Project:** TST Platform (PHP 8.2 API + MariaDB, React portals)
**Workspace:** `C:\xampp\htdocs\TST-WESAFETY-INTEGRATED`
**Date:** 19 December 2026
**Scope:** Stage 1.3.2 only. Stage 1.3.3 has **not** been started.

---

## Summary

* **What changed.** One user can now hold several roles: a **primary role** (the existing `users.role_id`,
  unchanged) plus **additional roles** granted by the Super Admin, stored in a new table `user_roles`.
* **How access is decided.** On every request the server resolves which roles grant access and combines their
  permissions. Nothing is taken from the browser.
* **Super Admin stays isolated.** No combination of ordinary roles yields Super Admin. Team and role management
  stay with the Super Admin.
* **Disabled roles grant nothing.** This now applies to primary roles too (§5).
* **Combinations allowed in this stage.** Only Admin-portal accounts (Admin, Support, Finance, Marketing) can receive
  additional roles, and only Admin-portal roles can be added. Combining a payee role (Sales Agent, Affiliate) with
  staff roles is refused. The payout approval code has no self-approval guard, so such a combination would let one
  account approve its own payout (§4.3, §10).
* **Management.** The Super Admin manages roles in **Team → member → Roles & access**: view, add, remove, portals,
  permission summary, with confirmation for sensitive changes. Every change is audited.
* **Backward compatibility.** Existing accounts, sessions and API fields keep working. `role` stays the primary role;
  `roles` and `portals` are added.

| Evidence (executed 19 Dec 2026, isolated stack) | Result |
|---|---|
| New Stage 1.3.2 suite `scripts/test-auth-phase132.cjs` | **76 passed, 0 failed** |
| New browser test `scripts/test-team-roles-browser.cjs` (Edge) | **9 passed, 0 failed**, on two runs |
| Stage 1.3.1 suite (incl. the `STAFF_PORTAL_ENABLED=false` instance) | **114 / 114** |
| Stage 1.3.1 browser test | **35 / 35** |
| `scripts/test-security.cjs` | **124 / 124** |
| `scripts/test-security-phase1.cjs` | **236 / 236** (1 expected warning, Apache section skipped) |
| Platform unit tests | **80 / 80** |
| Migration lifecycle (fresh apply, rollback script, code without the table, re-apply on a database with existing accounts) | all worked |
| `tsc --noEmit`, ESLint (changed files), `php -l` | pass (5 pre-existing ESLint errors in untouched lines of `src/api/auth.ts`) |

**Status: PASS WITH WARNINGS** (warnings in §10).

---

## 1. Architecture changes

* **Database inspection** (Task 1):
  * `users.role_id` is a single foreign key to `roles`, so the existing schema **could not** hold more than one role
    per user.
  * `roles`, `permissions` and `role_permissions` are already normalized and reusable as they are.
  * `user_activity_logs` is the existing audit log and is reused.
  * Nothing was duplicated.
* **New table `user_roles`** holds *additional* role grants only. The primary role stays in `users.role_id`, so no
  data was copied or moved and every existing account keeps exactly its current access.
* **New `RoleResolver`** (server): loads the primary role plus all grants, decides which roles grant (§5), and
  returns the effective roles, the portal(s) and the permission union. The result is cached per request.
* **Wired into the existing pipeline:**
  * `AuthMiddleware` sets `$request->user['permissions']` from the resolver.
  * `PortalAccess::forUser()` returns the resolver's portal, so sign-in, deny-by-default and session type use the
    effective roles.
  * `AuthService::present()` returns `roles` and `portals`.
  * `AccountService` (staff profile) uses the same permissions.
* **Unchanged:**
  * `PermissionMiddleware`. The Super Admin bypass still checks the **primary** role only.
  * The `auth:super_admin` session check.
  * The login pipeline, sessions, CSRF, 2FA and throttling.
* **New `UserRoleService` + 3 Team endpoints** (Super Admin only) to view, add and remove additional roles. These
  keep the table consistent and audit every change.
* **Primary-role changes** through the existing Team *Edit* now also remove grants that no longer apply.

---

## 2. Database schema changes

Migration `api/database/migrations/028_user_roles.sql`, additive:

```sql
CREATE TABLE IF NOT EXISTS user_roles (
  id           BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id      BIGINT UNSIGNED NOT NULL,
  role_id      BIGINT UNSIGNED NOT NULL,
  assigned_by  BIGINT UNSIGNED NULL,
  assigned_at  DATETIME NOT NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_user_roles_user_role (user_id, role_id),            -- no duplicate grant, ever
  KEY idx_user_roles_role (role_id),
  CONSTRAINT fk_user_roles_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE,
  CONSTRAINT fk_user_roles_role FOREIGN KEY (role_id) REFERENCES roles (id) ON DELETE RESTRICT,
  CONSTRAINT fk_user_roles_assigned_by FOREIGN KEY (assigned_by) REFERENCES users (id) ON DELETE SET NULL
);
-- Disabled roles grant nothing, so the Super Admin role must never be disabled (would lock everyone out):
ALTER TABLE roles ADD CONSTRAINT chk_roles_super_admin_active CHECK (slug <> 'super_admin' OR status = 'active');
```

* **No columns changed** on `users`, `roles` (apart from the CHECK), `permissions`, `role_permissions` or
  `user_sessions`.
* **Audit trail:** grants and removals are recorded in `user_activity_logs` as `team.role_granted` and
  `team.role_revoked`. The metadata holds the role, the resulting effective role set, the portals, the
  permission-count change and the sensitive permissions. `assigned_by` and `assigned_at` are also kept on the row.

---

## 3. Migration and rollback instructions

**Apply** (development or staging first; never directly to production without a backup):

1. Back up the database.
2. `php api/database/migrate.php`. This applies only `028_user_roles.sql`. It uses the `DB_ROOT_*` migration
   credentials from the environment, as every migration does.
3. Verify: `SHOW CREATE TABLE user_roles;` and that `schema_migrations` lists `028_user_roles.sql`.

**Deployment order is flexible.** The new code works with *and* without the table: `RoleResolver` falls back to
"primary role only" if `user_roles` is missing (tested). The new code can therefore go out before or after the
migration.

**Rollback** (`api/database/rollbacks/028_user_roles.rollback.sql`, run by hand):

1. Optionally export the grants first. The query is in the script header.
2. Deploy the previous code. The new code also runs fine without the table.
3. Run the script. It drops the CHECK constraint and `user_roles`, and removes the `schema_migrations` row. Primary
   roles are untouched, so every account keeps its original access.

**What was tested, on the isolated database, all successful:**
* fresh migration 001–028
* the rollback script
* sign-in and the API with the new code and **no** `user_roles` table (200, nothing logged)
* re-applying 028 to a database that already had accounts

---

## 4. Role assignment behavior

### 4.1 Who and what

* **Who can manage:** the Super Admin only, through routes guarded by `auth:super_admin` plus `team.view` /
  `team.edit`, with CSRF on writes, as for the rest of Team. A user holding Admin, Support, Finance and Marketing at
  once still gets 403 (tested).
* **Targets:** Team members only (the existing Team scope: assignable, unprotected primary role, never a Super
  Admin), and never yourself. Affiliates, learners and the Super Admin account → 404.
* **Roles that can be added:** active, assignable, unprotected roles that open the **Admin portal**: Admin,
  Support, Finance and Marketing. The Super Admin, Sales Agent, Affiliate and Student roles → 422.
* **Primary roles that can receive additional roles:** Admin-portal roles only. A Sales Agent → 422
  `multi_role_unsupported` (§4.3).

### 4.2 Rules

| Situation | Response |
|---|---|
| Role already assigned, or equal to the primary role | 409 `duplicate_role` (also under concurrency: two parallel grants → one 201, one 409, one row) |
| Role disabled | 422, can't be added |
| Role brings sensitive permissions | 409 `confirmation_required` until `{confirm: true}` is sent |
| Removing the primary role | 409 `primary_role` (change it with Team *Edit*) |
| Removing a role that isn't assigned | 404 `role_not_assigned` |
| Removing Admin from the last active account holding the Admin role | 409 `last_admin` |
| Primary role changed via Team *Edit* | Grants that equal the new primary, or don't fit its portal, are removed and audited (`reason: primary_role_changed`). As before, a primary change signs the member out |
| Grant or removal | **Takes effect on the member's next request.** Permissions are resolved per request, so open sessions are updated without signing anyone out |

**Sensitive actions** (from `RoleResolver::SENSITIVE_ACTIONS`): delete, approve, process, adjust, refund, reverse,
suspend, import, override_price. With the seeded permissions:

| Role | Sensitive permissions |
|---|---|
| Admin | `students.delete`, `courses.delete`, `students.import`, `orders.refund`, `payments.refund`, `affiliates.approve`, `affiliates.suspend` |
| Finance | `payouts.approve`, `payouts.process` |
| Marketing | `campaigns.delete`, `affiliates.approve`, `affiliates.suspend` |
| Support | none (no confirmation needed) |

### 4.3 Why cross-portal combinations are refused in this stage

* `PayoutService::approve()` has no check that the approver isn't the payee. Today no single role is both a payee
  (Sales Agent, Affiliate) and a payout approver (Finance has `payouts.approve`).
* Allowing "Sales Agent + Finance" would let one person approve their own payout. Adding self-approval guards would
  change payment functionality, which is out of scope.
* Separately, portal-specific services key on the primary role (e.g. `SalesService::agentId()`, learner and
  affiliate profiles). A cross-portal user would need an "active portal" per session.
* Both are documented as decisions in §10. The resolver also *ignores* any cross-portal grant written to the
  database directly (tested).

---

## 5. Permission resolution rules

Applied by `RoleResolver` on every authenticated request; also at sign-in and in `/api/auth/me`.

1. **Roles considered:** the primary role (`users.role_id`) plus every row in `user_roles` for the user.
2. **A role grants only if** it is active **and** opens a portal; for an additional role, also:
   * not the Super Admin role, nor protected;
   * assignable;
   * opens the **same portal** as the primary role;
   * the primary role is not Super Admin (Super Admin is exclusive).

   Otherwise it is listed with a reason: `inactive`, `no_portal`, `other_portal`, `protected`, `not_assignable` or
   `super_admin_exclusive`.
3. **Permissions** are the **union** of the granting roles' `role_permissions`, in permission-id order. This keeps a
   single-role user's list byte-for-byte identical to before (tested). The model is additive: there are no negative
   permissions.
4. **Reserved modules** `team.*` and `roles.*` (`RoleService::RESERVED_MODULES`, the existing explicit restriction)
   are never effective for a non-Super-Admin, whatever is combined.
5. **Super Admin** stays as before: the Super Admin role's permissions plus the bypass in `PermissionMiddleware`,
   which checks the **primary** role only. Super-Admin-only routes also need the elevated `super_admin` session.
   **Combining ordinary roles cannot produce either** (tested).
6. **Portal:** the portal of the granting roles, which is always the primary role's portal family. If no role
   grants, there is no portal: sign-in → 403 `no_portal`, sessions → 403 `no_portal` (deny by default, Stage 1.3.1).
7. **Behaviour change:** a disabled **primary** role now grants nothing. Before, `roles.status` wasn't checked.
   * An account whose only role is disabled can't sign in.
   * An account with another active Admin-portal role keeps that role's access.
   * `roles.status` can only be changed in the database today (no UI). The CHECK constraint keeps the Super Admin
     role active.
8. **Services are unaffected.** Ownership and portal checks keyed on the primary role (`role_slug`, `role_portal`)
   behave exactly as before, because all granting roles share the primary role's portal.

---

## 6. API changes

**Existing fields unchanged.** `POST /api/auth/login`, `/api/auth/admin-login` and `GET /api/auth/me` keep every
field. `role` / `roleName` = primary role; `portal`, `home`, `session` as before.

**Changed field:**
* `permissions` is now the resolved union. It is identical to before for single-role users.

**Added fields:**
* `portals` (list), e.g. `["admin"]`.
* `roles`, primary first, e.g. `[{slug, name, primary, granting}]`.

**New endpoints** (Super Admin only):

| Endpoint | Guard | Returns |
|---|---|---|
| `GET /api/team/{id}/roles` | `auth:super_admin` + `team.view` | `{member, roles[{slug,name,portal,primary,active,granting,reason,assignedAt}], portals, permissions{total, modules, sensitive}, assignable[{slug,name,adds,sensitive}], multiRole{supported, reason}}` |
| `POST /api/team/{id}/roles` `{role, confirm?}` | `auth:super_admin` + `team.edit` + CSRF | 201 + the same payload |
| `DELETE /api/team/{id}/roles/{role}` | `auth:super_admin` + `team.edit` + CSRF | 200 + the same payload |

**New error codes:**
* `duplicate_role` (409)
* `confirmation_required` (409, with the sensitive permissions)
* `multi_role_unsupported` (422)
* `primary_role` (409)
* `role_not_assigned` (404)
* `last_admin` (409)
* plus validation 422 for unknown, disabled or unaddable roles

**Not trusted:** roles or portals sent by the client are ignored. Sign-in with `roles: ["super_admin"]` gives the
account's real roles (tested).

---

## 7. Frontend changes

* **Super Admin → Team → member drawer → "Roles & access"** (`MemberRolesPanel.tsx`):
  * Lists assigned roles: the primary role badged "Primary"; roles that don't grant are marked "No access" with the
    server's reason.
  * Shows portal access and a permission summary (count, modules, sensitive count, expandable list).
  * Add: a role picker offering only what the API says can be added. A confirmation dialog states how many
    permissions the role adds and names its sensitive ones.
  * Remove: a destructive confirmation.
  * For a Sales Agent it explains that additional roles aren't available, and why.
  * All results come from the API; the panel only displays them.
* **Supporting changes:**
  * `api/team.ts`: `roles()`, `grantRole()`, `revokeRole()` and the types.
  * `hooks/useTeam.ts`: `useTeamMemberRoles()` and the `grantRole` / `revokeRole` mutations; every Team query
    refreshes.
  * `api/auth.ts`: optional `portals` and `roles` on `ApiUser`.
  * Timeline icons for the new audit events.
* **Existing frontend role checks are unchanged:**
  * Portals still route by `user.portal`.
  * `currentCan()` reads the permission list, which is now the union. A Support + Finance user therefore sees the
    Financial modules in the Admin portal (browser-tested).

---

## 8. Security testing

* **Privilege isolation:**
  * All four staff roles combined: exact permission union; no `team.*` / `roles.*`; `role` stays primary; session
    stays `common`.
  * Super-Admin-only routes (including role management) → 403.
  * Data-driven matrix over every permission-guarded GET (open iff permitted).
  * Every out-of-permission write → 403, with CSRF sent.
* **Bypass attempts:**
  * Grants written straight to the database never grant: the Super Admin role as an additional role; a staff role on
    a Sales Agent (cross-portal); a grant on the Super Admin account.
  * Roles claimed in the sign-in body are ignored.
* **Unauthorized management:**
  * Admin, Finance, and Support holding the Admin role → 403 on view, add and remove.
  * Unaddable roles → 422; non-team targets → 404; Sales Agent target → 422.
  * Missing CSRF → 419.
* **Integrity:**
  * Unique key under concurrency.
  * Database CHECK refuses to disable the Super Admin role.
  * Last-Admin guard.
  * Audit rows with the resulting combination.
* **Leak check:** no password hash, token hash or internal error in any response. No new PHP error-log entries
  during the runs.

---

## 9. Actual test results

**Environment:** all runs on 19 Dec 2026 against an isolated stack:
* throwaway database `tst_auth_p132` with its own user, migrated by `migrate.php --seed`
* API `:8133`, plus a second API `:8134` with `STAFF_PORTAL_ENABLED=false`
* Vite `:5133` and the Node proxy `:3133`

Everything was dropped and stopped afterwards; MariaDB is shut down as before.

| Suite | Result |
|---|---|
| `test-auth-phase132.cjs` | **76/76**. Schema (5); single-role users unchanged (12); adding roles + confirmation (8); duplicates incl. concurrency (3); aggregation & Super Admin isolation (6); unauthorized assignment (12); direct-database grants (4); disabled roles (8); removal incl. last-Admin guard (8); primary-role change cleanup (4); sessions, login, logout (5); leak check (1) |
| `test-team-roles-browser.cjs` | **9/9**, on two consecutive runs |
| `test-auth-phase131.cjs` | **114/114** (incl. the 4 off-switch checks on `:8134`) |
| `test-admin-portal-browser.cjs` | **35/35** |
| `test-security.cjs` | **124/124** |
| `test-security-phase1.cjs` | **236/236**, 1 warning (no `Secure` on local HTTP), 1 skipped (Apache section) |
| `node --test tests/*.test.cjs` | **80/80** |
| `tsc --noEmit`; ESLint on changed files; `php -l` on 10 changed + 2 new PHP files | pass |

**Run history, for transparency:**
* **Stage 1.3.2 suite, run 1:** 56 passed, 19 failed. My test assumed Finance needed no confirmation; it does
  (`payouts.approve`, `payouts.process`). The other failures followed from that missing grant. Tests corrected;
  run 2: 76/76.
* **Browser test, first run:** the Super Admin Team page failed to render. Cause: a **pre-existing defect** (§10.6)
  triggered by the fixture's suspended member. The test now removes that fixture account first. One re-render race
  in a check was also fixed. Then 9/9 twice.
* **`test-security.cjs`, first attempt:** stopped on a 20-second timeout while Vite rendered its very first page
  (cold start). After warm-up: 124/124.

**Result files:**
* `docs/architecture/phase-1-3-2-test-results.json`, `phase-1-3-2-browser-results.json`
* regression copies: `phase-1-3-2-regression-*.json`
* These runs also rewrote the earlier stages' result files with today's (identical-count) results.

---

## 10. Outstanding decisions and warnings

1. **Cross-portal combinations** (e.g. Sales Agent + Finance, Affiliate + Learner). Refused for now.
   * Enabling them needs a business decision on segregation of duties.
   * It also needs self-approval guards in payouts and commissions (`PayoutService::approve()` has none), which
     changes payment code.
   * It also needs an "active portal" per session, so each request has one consistent role for the portal-specific
     services.
2. **Which permissions count as sensitive.** The confirmation list (§4.2) is a reasonable default, not a business
   rule. Confirm or adjust it.
3. **Last-Admin guard scope.** Today it protects only the Admin role, and only for additional grants (primary roles
   are changed via Edit, which has its own rules). Decide whether other roles need a minimum holder count.
4. **Grant expiry and step-up.** Grants don't expire. Changes don't require the Super Admin to re-enter their
   password or 2FA code. Both are possible follow-ups.
5. **Disabling roles.** There is no UI for `roles.status`, and a disabled primary role now removes access (§5.7).
   Decide whether disabling roles should become a managed feature.
6. **Pre-existing defect found, not fixed (outside this stage).** The Super Admin Team page fails to render ("This
   page didn't load") if any team member has `users.status = 'suspended'`. `teamMeta` `STATUS_META` has entries only
   for active, inactive and pending; the member drawer has the same lookup. Recommended one-line fix: add a
   `suspended` entry (or a fallback).
7. **Still open from earlier phases:** credential rotation, MySQL `root`, the Apache web root, the public WeSafety
   copies, `TRUSTED_PROXY`, and the WeSafety gate existing only in the dev proxy.

---

## 11. Production deployment instructions

1. [ ] Approve or adjust the decisions in §10 (at least items 1–2).
2. [ ] Back up the production database.
3. [ ] Deploy the API code. It is safe before the migration: the resolver falls back to primary roles only.
4. [ ] Apply the migration: `php api/database/migrate.php`, which applies only `028_user_roles.sql`. Verify the
   table, the unique key and the CHECK constraint.
5. [ ] Deploy the frontend (the Team roles panel). Clear CDN caches.
6. [ ] Smoke-test in staging, then production:
   * Super Admin sign-in.
   * One sign-in per role (Admin, Support, Finance, Marketing, Sales Agent, Affiliate).
   * Add and remove one additional role on a test staff account.
   * Check the audit timeline.
7. [ ] Run `scripts/test-auth-phase132.cjs`, `test-auth-phase131.cjs`, `test-security.cjs` and
   `test-security-phase1.cjs` against **staging** only (they create test data).
8. [ ] **Rollback:** previous code + `database/rollbacks/028_user_roles.rollback.sql`, after exporting grants. Primary
   roles are never affected.

---

## Appendix — files

**Backups:** `backups/phase-1.3.2-multirole-2026-12-19/` with `MANIFEST.sha256` (13 entries, verified).
`scripts/security-fixtures.php` was backed up but not changed.

**Modified files:**

| File | SHA-256 before → after (12 chars) | Change |
|---|---|---|
| `api/app/Middleware/AuthMiddleware.php` | `7895f6aa4c88 → d99cc27dbac6` | Permissions from `RoleResolver` |
| `api/app/Services/AuthService.php` | `1104d43626db → bf360300bf79` | `present()`: resolved permissions, `roles`, `portals` |
| `api/app/Services/PortalAccess.php` | `715f2b7a8555 → 112ec16aadca` | `forUser()` via resolver; new `appFor()` |
| `api/app/Services/RoleService.php` | `22e5f60e1346 → 3e9d980579a7` | `RESERVED_MODULES` made public (reused) |
| `api/app/Services/TeamService.php` | `091ebaa5b150 → 081c94f04abd` | Grant cleanup on primary change; audit titles |
| `api/app/Services/AccountService.php` | `db1aae3e9de2 → 3745995a64a1` | Staff profile permissions from resolver |
| `api/app/Controllers/TeamController.php` | `6125de5222fd → 8b2db0fd5853` | `roles`, `grantRole`, `revokeRole` |
| `api/routes/api.php` | `435447169692 → 5cc64170aab5` | 3 Super-Admin-only routes |
| `src/api/auth.ts` | `4e3cff60fa5d → 83671c8906c6` | `portals`, `roles` on `ApiUser` |
| `src/api/team.ts` | `66453f852766 → 3be91f0cbfe4` | Role endpoints and types |
| `src/hooks/useTeam.ts` | `91497f6354fd → a86f76c0f750` | Roles query and mutations |
| `src/components/super-admin/team/MemberDrawer.tsx` | `28266444a9db → 0477ba5a1d8f` | "Roles & access" section, timeline icons |

**Created files:**
* `api/database/migrations/028_user_roles.sql`
* `api/database/rollbacks/028_user_roles.rollback.sql`
* `api/app/Services/RoleResolver.php`
* `api/app/Services/UserRoleService.php`
* `src/components/super-admin/team/MemberRolesPanel.tsx`
* `scripts/test-auth-phase132.cjs`
* `scripts/test-team-roles-browser.cjs`
* the result JSON files listed in §9
* this report

---

## Status

### **PASS WITH WARNINGS**

Multiple roles per user, server-side role resolution, permission aggregation, Super Admin isolation, auditable and
confirmed role management, and backward compatibility are implemented and verified by executed tests: 76 + 9 new
checks, and every earlier suite passing.

The warnings:
* cross-portal combinations are deliberately refused pending a segregation-of-duties decision and payout guards;
* the sensitive-permission list and the last-Admin scope need confirmation;
* a disabled primary role now removes access;
* a pre-existing Team page defect with suspended members was found and reported.

**Stage 1.3.3 has not been started. Awaiting the platform owner's approval.**
