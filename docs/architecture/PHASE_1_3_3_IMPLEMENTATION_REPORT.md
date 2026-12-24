# STAGE 1.3.3 — Application Access Control

**Project:** TST Platform (PHP 8.2 API + MariaDB, React portals, WeSafety static apps)
**Workspace:** `C:\xampp\htdocs\TST-WESAFETY-INTEGRATED`
**Date:** 19 December 2026
**Scope:** Stage 1.3.3 only. Stage 1.3.4 has **not** been started. Nothing was deployed. No production database or
credential was touched.

---

## Summary

* **What changed.** Access to each application is now granted explicitly, separately from roles. Three new tables
  hold this:
  * a catalogue of the 7 applications;
  * **role defaults** (which roles open which application);
  * **per-user overrides** (an individual *grant* or *revoke*).
* **Deny by default.** A user may use an application only if all of these hold:
  * the application is active;
  * it belongs to a portal one of the user's roles already opens;
  * it has not been revoked for that user;
  * it has been granted to the user, either individually or through a role default.
  
  Role permissions alone open nothing. This is tested: a role with no default can't sign in.
* **Enforced on the server, on every request.** `AuthMiddleware` checks access for every authenticated API request.
  Without access, every request is refused with **403 `application_access_denied`**. The only exceptions are
  `/api/auth/me` (so the portal can explain the situation) and `/api/auth/logout`. Sign-in is refused the same way.
  Nothing the browser sends is used to decide access.
* **Direct URLs.** The Node proxy now gates the WeSafety static apps:
  * ISO: `/iso`, `/v42`
  * Customer: `/customers`
  * the old shell copy: `/learner`
  
  Signed-out visitors are sent to sign-in; signed-in users without access get a 403 page. This also closes Phase 1.1
  item P11-11 (these demos were public) for the dev/proxy setup.
* **Super Admin.**
  * Manages access in **Team → Application Access** (catalogue and account search) and in the member drawer's new
    **Applications** section.
  * Changes need confirmation where they would lock someone out, and every change is audited.
  * The Super Admin always has every application, and no one, the Super Admin included, can change their own
    access or the Super Admin's.
* **Nobody gains or loses access at migration.** The role defaults reproduce today's access exactly. Existing
  sessions keep working.
* **Readiness.** Admin, Affiliate, Sales Agent and Learner are **active**. WeSafety is active for the Super Admin
  only. **Customer** and **ISO** are **not ready** (no backend, no accounts) and can't be granted (§4.4).

| Evidence (executed 19 Dec 2026, isolated stack, throwaway database) | Result |
|---|---|
| New suite `scripts/test-auth-phase133.cjs` | **74 passed, 0 failed** |
| New browser test `scripts/test-app-access-browser.cjs` (Edge) | **14 passed, 0 failed** |
| New migration lifecycle check `scripts/test-app-access-migration.cjs` | **13 passed, 0 failed** |
| Stage 1.3.2 suite / browser test | **76 / 76**, **9 / 9** |
| Stage 1.3.1 suite (incl. the `STAFF_PORTAL_ENABLED=false` instance) / browser test | **114 / 114**, **35 / 35** |
| `scripts/test-security.cjs` | **124 / 124** |
| `scripts/test-security-phase1.cjs` | **236 / 236** (1 expected warning, Apache section skipped, as before) |
| Platform unit tests (`node --test tests/*.test.cjs`) | **80 / 80** |
| `tsc --noEmit`, ESLint (13 changed frontend files), `php -l`, `node --check` | pass (only the 5 pre-existing ESLint errors in untouched lines of `src/api/auth.ts`) |

Testing found two defects in the new code, both fixed and re-tested (§6.3).

**Status: PASS WITH WARNINGS** (warnings in §7).

---

## 1. Implementation summary

### 1.1 What was inspected first

| Item | Finding |
|---|---|
| Roles | 8 roles: `super_admin`, `admin`, `support`, `finance`, `marketing`, `sales_agent`, `affiliate`, `student`. No API creates roles; only their permissions can be edited. |
| Portals | Data-driven since Stage 1.3.1 (`roles.portal` → `config/app.php`). Staff roles use the Admin portal unless `STAFF_PORTAL_ENABLED=false`. |
| `user_roles` (1.3.2) | Additional roles are limited to Admin-portal roles, so every account has exactly **one** portal today. |
| Admin, Affiliate, Sales Agent | React portals (`/admin`, `/affiliate`, `/sales-agent`) with real APIs. **Ready.** |
| Learner | React portal `/student` (role `student`) with `/api/learner/*`. **Ready.** |
| WeSafety | Static shell at `/dashboard`, already gated to the Super Admin by the proxy. It has no per-user identity or data separation. **Ready for the Super Admin only.** |
| Customer | React `/customer` only redirects to the learner dashboard. WeSafety `/customers` is a browser-only demo with no backend. **Not ready.** |
| ISO | `/iso` and `/v42` are browser-only demos with no accounts or server data. **Not ready.** |

### 1.2 Design

* **Catalogue** (`applications`): one row per application, with its portal, path and status (`active`, `inactive`,
  `not_ready`).
* **Role defaults** (`role_applications`): which roles open which application.
* **Per-user overrides** (`user_applications`): an individual `grant` or `revoke`, at most one per user and
  application.
* **`ApplicationAccess`** decides access on the server and caches the result for the rest of the request.
  * `AuthMiddleware` uses it on every authenticated request.
  * `AuthService` uses it at sign-in and when presenting the user.
* **`ApplicationAccessService`** handles Super Admin management, validation and auditing.
* **The proxy** asks the API (`/api/auth/me`) and serves a gated static app only if the API lists it for the user.
* **The React portals** show an access-denied screen when the API refuses (display only; the API enforces).

---

## 2. Database changes and migrations

**Migration** `api/database/migrations/029_application_access.sql`. It is additive: no existing table or row is
changed.

| Table | Columns / keys |
|---|---|
| `applications` | `id`, `slug` (unique), `name`, `description`, `portal` (NULL = no portal yet), `base_path`, `status ENUM('active','inactive','not_ready') DEFAULT 'not_ready'`, `sort_order`, timestamps |
| `role_applications` | PK `(role_id, application_id)`; FKs to `roles` and `applications`, `ON DELETE CASCADE` |
| `user_applications` | `id`, `user_id`, `application_id`, `access ENUM('grant','revoke')`, `assigned_by`, `assigned_at`; **UNIQUE** `(user_id, application_id)`; FKs: user and application `CASCADE`, `assigned_by` `SET NULL` |

**Seeded catalogue** (`INSERT IGNORE`, safe to re-run):

| slug | name | portal | path | status |
|---|---|---|---|---|
| `admin` | Admin portal | admin | `/admin` | active |
| `affiliate` | Affiliate portal | affiliate | `/affiliate` | active |
| `sales_agent` | Sales Agent portal | sales_agent | `/sales-agent` | active |
| `learner` | Learner portal | student | `/student` | active |
| `wesafety` | WeSafety central dashboard | super_admin | `/dashboard` | active |
| `customer` | Customer portal | — | `/customers/` | **not_ready** |
| `iso` | ISO portal | — | `/iso/` | **not_ready** |

**Role defaults:**

| Role(s) | Default application |
|---|---|
| `super_admin` | `wesafety` |
| `admin`, `support`, `finance`, `marketing` | `admin` |
| `sales_agent` | `sales_agent` |
| `affiliate` | `affiliate` |
| `student` | `learner` |

The defaults are written in two places:
* by the migration, when the roles already exist (existing databases);
* by `DatabaseSeeder::applicationDefaults()` on a fresh database, because migrations run before roles are seeded.
  This step only fills roles that have no defaults yet.

**Rollback script** `api/database/rollbacks/029_application_access.rollback.sql`. It is run by hand and drops the
three tables and the `schema_migrations` row (§8).

**Lifecycle, as tested on the throwaway database (all passed):**
* fresh `migrate.php --seed`: 001–029 applied, "application defaults: 8";
* the rollback script;
* the platform with the new code and **no** tables;
* re-applying 029 onto a database with accounts and live sessions (the migration itself wrote the 8 defaults);
* re-running the seeder (no duplicates).

---

## 3. Files modified

**Backups:** `backups/phase-1.3.3-app-access-2026-12-19/` with `MANIFEST.sha256` (15 entries, re-verified OK after
testing). Paths below are relative to `apps/platform/` unless they start with `apps/` or `scripts/`.

| File | SHA-256 before → after (12 chars) | Change |
|---|---|---|
| `api/app/Middleware/AuthMiddleware.php` | `d99cc27dbac6 → 0f27ea54899f` | Application check on every authenticated request |
| `api/app/Services/AuthService.php` | `bf360300bf79 → a9f4679eda6c` | Sign-in refusal; `application` / `applications` on the user |
| `api/app/Services/RoleResolver.php` | `33c012f2592e → 50ca62e589dc` | `forget()` also clears the application cache |
| `api/app/Services/TeamService.php` | `081c94f04abd → cc8a82a63a50` | Timeline titles for the 3 audit actions |
| `api/database/seeds/DatabaseSeeder.php` | `dcf5109730da → 85d5b2e7861b` | `applicationDefaults()` step |
| `api/routes/api.php` | `5cc64170aab5 → d32c62e0b145` | 4 Super-Admin-only routes |
| `src/api/auth.ts` | `83671c8906c6 → 66515b6f97b2` | `application`, `applications` on `ApiUser` |
| `src/api/client.ts` | `f6f2d315ae46 → 6556b4dbef0d` | `application_access_denied` → listeners |
| `src/components/auth/ApiSessionSync.tsx` | `71493bdb1ae8 → fe7117215687` | Reports a denial seen in `/api/auth/me` |
| `src/routes/__root.tsx` | `f94229076817 → 708b0b855000` | Wraps the app in `ApplicationAccessBoundary` (outermost) |
| `src/components/super-admin/team/TeamPage.tsx` | `847034bb9d6b → ab7758f60648` | "Application Access" tab |
| `src/components/super-admin/team/teamMeta.ts` | `d5c2aff5eb99 → 426d2ad021e1` | Tab type `apps` |
| `src/routes/_shell.admin.team.tsx` | `693acc504edb → 2e8e4029d3e8` | `?tab=apps` |
| `src/components/super-admin/team/MemberDrawer.tsx` | `0477ba5a1d8f → 0bb72fedc4bb` | "Applications" section, timeline icons |
| `apps/website/local-server.cjs` | `8fed0f53dbf1 → eac0f081c3e3` | Gate for the WeSafety static apps; WeSafety app check |

**Created files:**

| File | SHA-256 (12) | Lines |
|---|---|---|
| `api/database/migrations/029_application_access.sql` | `dd7beecab317` | 66 |
| `api/database/rollbacks/029_application_access.rollback.sql` | `a9582f4356bf` | 13 |
| `api/app/Services/ApplicationAccess.php` | `56d52fabec04` | 134 |
| `api/app/Services/ApplicationAccessService.php` | `e96bea8f2adf` | 188 |
| `api/app/Controllers/ApplicationController.php` | `f9e9eeaab84f` | 40 |
| `src/api/applications.ts` | `3e72646915e1` | 71 |
| `src/hooks/useApplications.ts` | `c289194a6ff1` | 61 |
| `src/components/auth/ApplicationAccessBoundary.tsx` | `bcbd37a2de7f` | 61 |
| `src/components/super-admin/team/UserApplicationsPanel.tsx` | `0fc75aada60c` | 177 |
| `src/components/super-admin/team/ApplicationAccessTab.tsx` | `b479b9ab7794` | 119 |
| `scripts/test-auth-phase133.cjs` | `321e6607ab72` | 330 |
| `scripts/test-app-access-browser.cjs` | `717742c13ab6` | 200 |
| `scripts/test-app-access-migration.cjs` | `871fc3b98478` | 82 |

The result JSON files are listed in §6.4. `scripts/security-fixtures.php` was not changed.

**New API routes** (all `auth:super_admin`; the change route also needs `csrf`):

| Method and path | Purpose |
|---|---|
| `GET /api/applications` | Catalogue with status, default roles, and grant/revoke counts |
| `GET /api/applications/users?q=` | Account search (≥ 2 characters, at most 10 results, wildcards escaped) |
| `GET /api/users/{id}/applications` | One account's applications, with access, source or reason, and override |
| `PUT /api/users/{id}/applications/{app}` | Body `{access: "grant" \| "revoke" \| "default", confirm?}` |

**Response compatibility:** existing fields are unchanged. The user object gains two fields:
* `application`: the slug of the application behind the user's portal;
* `applications`: the open applications, as `{slug, name, path, status}`. It is `null` while migration 029 isn't
  applied, meaning "not known".

---

## 4. Application access rules

### 4.1 Decision, in order (first match wins)

| # | Condition | Result (`reason`) |
|---|---|---|
| 0 | The user is the Super Admin | **Access** to every application, source `super_admin` (not changeable) |
| 1 | Application status `not_ready` | No access (`not_ready`) |
| 2 | Application status not `active` | No access (`inactive`), even with an individual grant |
| 3 | Its portal is not one the user's granting roles open | No access (`role`): **a grant never adds role capabilities** |
| 4 | The user has a `revoke` override | No access (`revoked`). This wins over every role default. |
| 5 | The user has a `grant` override, or any granting role has a default | **Access** (source `granted` or `role`) |
| 6 | Otherwise | No access (`not_granted`): **deny by default** |

* Roles are those `RoleResolver` treats as granting (Stage 1.3.2): active, same portal, and Super Admin exclusive.
* With several roles, role defaults are combined (a union).
* A suspended or inactive account is refused by the existing account checks before this decision is made.

### 4.2 Where it is enforced

| Point | Rule |
|---|---|
| Every authenticated API request (`AuthMiddleware`) | Requires access to the user's **portal application**. Otherwise 403 `application_access_denied` with the message "You don't have access to the {application}. Contact your administrator if you need it." Exceptions: `/api/auth/me`, `/api/auth/logout`. |
| Sign-in (`AuthService::login`, all modes) | Checked only **after** the password is verified. Refused with the same code; recorded as a failed attempt and audited as `auth.login_failed`; no session is created. Re-checked under the user lock. |
| Proxy `/dashboard` (WeSafety shell) | As before, plus the API must list `wesafety` for the user (always true for the Super Admin). |
| Proxy `/iso`, `/v42`, `/customers`, `/learner` | Signed out: sign-in redirect (HTML) or 401. Signed in without the application: 403. Matched case-insensitively and by real path. `PUBLIC_DEMO_APPS=iso,customer` re-opens a demo by explicit choice. |
| React portals | `ApplicationAccessBoundary` replaces the portal with "You don't have access to this application", the server's message, and **Sign out**. Display only. |

### 4.3 Management rules (Super Admin only)

| Rule | Response |
|---|---|
| Caller isn't the Super Admin | 403 (route middleware) |
| Target is the Super Admin or a protected account | 403 `protected_account` |
| Target is the caller | 403 |
| Unknown user or application | 404 |
| `access` not `grant`, `revoke` or `default` | 422 |
| Grant a `not_ready` application | 422 `application_not_ready` |
| Grant an inactive application | 422 `application_inactive` |
| Grant an application outside the user's portals | 422 `application_unavailable_for_role` |
| Grant when already granted / revoke when already revoked | 409 `already_granted` / `already_revoked` |
| Revoke the application the user signs in to, without `confirm: true` | 409 `confirmation_required` (the UI asks first) |
| `default` with no individual setting | 409 `no_override` |
| Success | Written in one transaction. Audited as `applications.access_granted`, `applications.access_revoked` or `applications.access_reset`, with the actor, IP, user agent, and access/source/override **before and after**. Shown in the member's Team timeline. |

### 4.4 Readiness decisions

* **Customer** and **ISO** are `not_ready`. They have no backend, accounts or server data, so they can't be granted to
  anyone. The Super Admin can open them for review.
* **WeSafety** is limited to the Super Admin: its portal is `super_admin`, so granting it to anyone else is refused.
  It has no per-user identity, and migrating WeSafety is out of scope.
* Changing an application's status, or a role's defaults, is done in the database or a migration for now. There is
  no UI for it yet (§7).

---

## 5. Security implementation

| Requirement | How it is met | Tested by |
|---|---|---|
| Deny by default | Rule 6. Applications start `not_ready`. A role without a default can't sign in. | 133 suite: "Deny by default"; browser: Marketing refused, then granted |
| Never trust frontend values | Access is computed from the database for each request. `application`/`applications` in the sign-in body are ignored. The React boundary and the proxy only act on the API's answer. | "applications claimed in the sign-in request are ignored" |
| Prevent privilege escalation | A grant can't add a portal or role (rule 3). Not-ready applications can't be granted. Grants written straight into the database for WeSafety or ISO have no effect. Super-Admin-only routes, CSRF. | 422 checks; direct-database grant check; 419 check |
| Preserve Super Admin protections | The Super Admin always has every application and can't be changed (`protected_account`). The WeSafety gate still needs a Super Admin session. | "the Super Admin's access can't be changed"; "Super Admin is unaffected" |
| No self-grants | Management routes are Super Admin only, and even the Super Admin can't change their own access. | "only the Super Admin can view or change application access (others 403, incl. their own)" |
| No restricted data through APIs | Every authenticated request of an account without access gets 403, live sessions included. Existing role and permission checks still apply on top. | Revoked: module API and `/api/notifications` 403 |
| Audit | 3 audit actions with before/after metadata | "revocation audited…", "reset … audited" |
| No sensitive data exposed | Management responses carry uuid, name, email, role name, status and the access fields only. Generic 503 if the tables are missing (no SQL detail). | Leak check over every API response (no hash, token or SQL text); lifecycle 503 check |

---

## 6. Test results (actual)

All runs: isolated local stack (MariaDB bound to 127.0.0.1, throwaway database `tst_auth_p133`, PHP API, Vite,
Node proxy on loopback ports), random secrets never printed, test accounts `@sec-test.invalid`. Every regression
suite ran **after** the last code change.

### 6.1 New tests

**`scripts/test-auth-phase133.cjs`: 74 passed, 0 failed** (final run; same result on the previous run).

| Section | Checks | What is covered |
|---|---|---|
| Schema, catalogue and defaults | 5 | 3 tables, 7 applications, 8 defaults, unique key, catalogue API |
| Authorized access | 9 | Admin, Support, Finance, Marketing, Affiliate, Sales Agent and Learner each sign in, get the right `application`/`applications`, and their own API returns 200. The Super Admin has all 7 and the WeSafety shell. |
| Revoked access | 12 | Confirmation required; existing session → 403 on every API; `/me` still 200; sign-in 403 without a session; audit before/after; logout works; reset restores; revoke and reset for Affiliate, Sales Agent and Learner |
| Deny by default | 5 | Role permissions without a default: sign-in and live session refused, `not_granted`; individual grant opens it; `already_granted` |
| Unauthorized changes / escalation | 14 | 5 refused grants (other portals, WeSafety, not ready); protected Super Admin; Admin, Support and Finance can't view or change, not even their own; CSRF 419; 404s; 422; `no_override`; ignored client claims; direct-database grants ineffective |
| Inactive application, suspended users | 4 | Inactive application closed despite a grant, Super Admin unaffected, switched back on; suspended account stays out despite a grant (403 `account_inactive`, live session 401) |
| Multiple roles | 5 | Support + Finance: union of defaults; denied when no default is left despite permissions; revoke wins over all defaults; reset |
| Direct URLs (proxy) | 17 | Signed out: 302 to `/login` for `/iso/`, `/v42/`, `/customers/`, `/learner/` and upper/mixed-case variants. Admin: 403. Super Admin: 200. Staff `/dashboard` still refused. |
| Login and logout | 2 | Unchanged sign-in/out; a session created before the change keeps working |
| Leak check | 1 | No password hash, token hash, SQLSTATE or stack trace in any API response |

**`scripts/test-app-access-browser.cjs` (Microsoft Edge, real UI): 14 passed, 0 failed**, covering:
* the catalogue tab and account search;
* revoke with the "closes ALL their access" confirmation;
* the member's **open** portal switching to the access-denied screen on its next page, and its Sign out;
* the sign-in form showing the message;
* Restore, after which the member signs in again;
* deny by default, then Grant, after which the member signs in;
* no actions on the Super Admin's own access;
* no JavaScript errors;
* anonymous `/iso/` landing on sign-in.

**`scripts/test-app-access-migration.cjs`: 13 passed, 0 failed** (run twice, from the scratchpad and then from
`scripts/`). It covers the rollback script and, without the tables:
* existing sessions work;
* all roles sign in;
* management answers a generic 503;
* the Super Admin still reaches WeSafety;
* `/iso` stays gated.

It then re-applies 029 onto live data (existing session still valid) and re-runs the seeder (no duplicates).

### 6.2 Regression suites (all on the final code)

| Suite | Result |
|---|---|
| `scripts/test-auth-phase132.cjs` | 76 / 76 |
| `scripts/test-team-roles-browser.cjs` | 9 / 9 |
| `scripts/test-auth-phase131.cjs` with `NO_STAFF_API_URL` (second API instance, `STAFF_PORTAL_ENABLED=false`) | 114 / 114, 0 skipped |
| `scripts/test-admin-portal-browser.cjs` | 35 / 35 |
| `scripts/test-security.cjs` | 124 / 124 |
| `scripts/test-security-phase1.cjs` with `VITE_URL` | 236 / 236. 1 warning: no `Secure` cookie on local HTTP (expected). Apache section skipped (`APACHE_BASE` not set), as in earlier stages. |
| `node --test tests/*.test.cjs` | 80 / 80 |
| `tsc --noEmit` | exit 0 |
| ESLint on the 13 changed frontend files | only the 5 pre-existing Prettier errors in untouched `resetPassword` lines of `src/api/auth.ts` |
| `php -l` (9 changed or new PHP files), `node --check` (proxy and 3 new scripts) | no errors |
| API error log (`api/storage/logs/php-error.log`) | 2 new entries, both the expected `42S02 … applications doesn't exist` from the lifecycle check calling the management endpoint while 029 was rolled back (once per run). Nothing else. |

### 6.3 Defects found by the tests and fixed

1. **Rolled-back database: Super Admin lost the WeSafety dashboard** (lifecycle check, first run 11/12).
   * Cause: without the tables the API listed `applications: []`, which the proxy read as "no access".
   * Fix: `applications` is `null` ("not known") when the tables are absent. The proxy then keeps its previous rule,
     and the gated demos stay Super Admin only.
   * Re-run: 13/13.
2. **The access-denied screen didn't appear in an open Admin portal** (browser test, second run 13/14).
   * Cause: the 2FA boundary wrapped it and showed its own error while the 403 arrived, so the message was lost.
   * Fix: `ApplicationAccessBoundary` is now the outermost wrapper in `__root.tsx`.
   * Re-run: 14/14.
3. **Wrong test expectations (not product changes):**
   * The first 133 run (73/74) expected `/v42/` to be served. The proxy serves that folder only by file name
     (`/v42/index.html`), which is unchanged behaviour, so the check now uses the file URL.
   * The first browser run timed out on a cold Vite start (environmental).

### 6.4 Result files (`docs/architecture/`)

* **This stage:** `phase-1-3-3-test-results.json` (74/0), `phase-1-3-3-browser-results.json` (14/0),
  `phase-1-3-3-migration-results.json` (13/0).
* **Regression copies:**
  * `phase-1-3-3-regression-auth132.json` (76/0)
  * `-auth131.json` (114/0)
  * `-security.json` (124/0)
  * `-security-phase1.json` (236/0)
  * `-browser132.json` (9/0)
  * `-browser131.json` (35/0)
* **Note:** the regression suites write their own result files. As in earlier stages, today's passing runs have
  replaced:
  * `phase-1-3-1-test-results.json`
  * `phase-1-3-2-test-results.json`
  * `phase-1-3-1-browser-results.json`
  * `phase-1-3-2-browser-results.json`
  * `docs/integration/security-test-results.json`
  * `docs/security/phase-1-1-test-results.json`

**Cleanup done:**
* all test servers stopped, with no listeners left on the test ports;
* the test database and its user dropped;
* MariaDB shut down (it was not running before);
* the test secrets file deleted.

---

## 7. Known limitations and warnings

1. **The proxy gate exists only in the development Node proxy**, as with the WeSafety shell (Phase 1.1 P11-11). The
   production web server must do the same for `/dashboard`, `/iso`, `/v42`, `/customers` and `/learner` (ask the API,
   or don't publish those folders). Until then, production would still serve them publicly.
2. **Behaviour change:** the ISO, `/v42`, Customer and `/learner` demos now require a Super Admin sign-in. If any
   were meant to be public, set `PUBLIC_DEMO_APPS` (an explicit decision).
3. **No UI for application status or role defaults.** Both are changed in the database or a migration for now.
   Neither roles nor applications can be created from the UI. Any future role **must** get a `role_applications` row
   (or individual grants), or its users can't sign in. That is deny by default working as intended.
4. **Granularity is the user's portal application.** API routes are not tagged per application; this is sufficient
   today because every account has exactly one portal (Stage 1.3.2), and role and permission checks still apply. If
   cross-portal role combinations are enabled later, a route→application map is needed.
5. **Revocation doesn't end sessions.** The session stays so the portal can explain and sign out cleanly, but every
   other request is refused from the next request on. The revoked user also can't reach 2FA setup or change their
   password until access is restored.
6. **Customer and ISO aren't ready; WeSafety is Super Admin only.** Activating them needs backends, accounts and
   per-user data separation (out of scope; WeSafety migration not started).
7. **Cost:** three small extra queries per authenticated request (catalogue, role defaults, the user's overrides),
   cached for the request. Fine at current scale; it can be cached further if needed.
8. **Before migration 029, management endpoints answer a generic 503.** The Team tab then shows "Applications
   couldn't be loaded".
9. **No step-up confirmation** (password or 2FA re-entry) for access changes. Same as Stage 1.3.2.
10. **Still open, not part of this stage:**
    * the Team page crash when any member is `suspended` (found in 1.3.2, not fixed; the new Application Access tab
      itself doesn't use that lookup);
    * the 5 Prettier errors in `src/api/auth.ts`;
    * Phase 1.1/1.2 items: credential rotation, MySQL `root`, the Apache web root, `TRUSTED_PROXY`.

---

## 8. Rollback instructions

1. Optionally export the overrides first (the query is in the rollback script's header).
2. Deploy the previous code: restore the 15 files in `backups/phase-1.3.3-app-access-2026-12-19/` (verify with
   `MANIFEST.sha256`) and remove the 10 created application files listed in §3. The Stage 1.3.3 code also runs
   without the tables, so steps 2 and 3 can be done in either order.
3. Run `api/database/rollbacks/029_application_access.rollback.sql` by hand with the migration account. It drops
   `user_applications`, `role_applications` and `applications` and removes the `schema_migrations` row.
4. Effect: access goes back to portal-based rules (tested). Roles, `user_roles`, accounts and sessions are untouched.
   All individual grants and revokes are lost unless exported.

---

## 9. Production deployment instructions

1. [ ] Approve or adjust the decisions in §4.4 and §7 (at least items 1–3).
2. [ ] Configure the production web server to gate `/dashboard`, `/iso`, `/v42`, `/customers` and `/learner`
   (§7.1), or stop publishing them.
3. [ ] Back up the production database.
4. [ ] Deploy the API code. It is safe before the migration: without the tables, access is decided as before.
5. [ ] Apply the migration with `php api/database/migrate.php`, which applies only `029_application_access.sql`.
   Verify:
   * the 3 tables;
   * 7 rows in `applications`;
   * **8** rows in `role_applications`;
   * `schema_migrations` lists 029.
   
   If `role_applications` has fewer than 8 rows, stop: some accounts would be locked out. Do **not** run the
   seeder in production just for this; insert the missing defaults with the migration's own statement.
6. [ ] Deploy the frontend (boundary, Team tab, member drawer). Clear CDN caches.
7. [ ] Smoke-test in staging, then production:
   * Super Admin sign-in and WeSafety;
   * one sign-in per role (Admin, Support, Finance, Marketing, Sales Agent, Affiliate, Learner);
   * on a **test** account: revoke, confirm it is refused, then restore;
   * check the audit timeline;
   * `/iso` signed out redirects to sign-in.
8. [ ] Run `scripts/test-auth-phase133.cjs`, `test-app-access-browser.cjs`, `test-app-access-migration.cjs` and the
   earlier suites against **staging only**. They create test data, and the migration check rolls back and
   re-applies 029.
9. [ ] **Rollback:** §8.

---

## Status

### **PASS WITH WARNINGS**

Application access is now independent of roles and deny-by-default. It is enforced on the PHP backend for every
authenticated request and at sign-in, and on direct URLs through the proxy. It is managed only by the Super Admin,
with confirmation and auditing, and protects the Super Admin account. Existing login, sessions, multi-role behaviour
and API fields are preserved.

Verified by executed tests: 74 + 14 + 13 new checks, and every earlier suite passing. Two defects found during
testing were fixed and re-tested.

The warnings:
* the URL gate exists only in the dev proxy until production gets an equivalent;
* the ISO, Customer and `/learner` demos are no longer public;
* there is no UI for application status or role defaults;
* enforcement is per portal application;
* Customer, ISO and (for non-Super-Admins) WeSafety are not ready;
* earlier open items remain.

**Stage 1.3.4 has not been started. Awaiting the platform owner's approval.**
