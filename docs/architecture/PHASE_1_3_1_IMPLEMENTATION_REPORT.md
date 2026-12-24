# PHASE 1.3.1 — Data-Driven Portal Routing and Centralized Authentication

**Project:** TST Platform (PHP 8.2 API + MariaDB, React portals, WeSafety shell behind the Node proxy)
**Workspace:** `C:\xampp\htdocs\TST-WESAFETY-INTEGRATED`
**Date:** 19 December 2026
**Stage:** 1.3.1 only, stage A of the Phase 1.2 roadmap. Stage 1.3.2 has **not** been started.

---

## 1. Executive summary

The existing TST PHP API remains the single identity provider. This stage changes three things inside it, with no
new service, endpoint or database table:

1. **Portal routing is now data-driven.**
   * A user's portal comes from their role's `roles.portal` column, mapped to an application in one configuration
     block (`config/app.php` → `portals`).
   * The hard-coded role lists are gone, in both PHP (`AuthService::PORTAL_ROLES`) and React (`portalOf()`).
   * The API now returns `portal` and `home` with the user, and React routes by them.
   * An account whose role has no portal can't sign in. Its sessions are refused on every request (deny by default).
2. **Support, Finance and Marketing can sign in.**
   * They use the existing shared `/login`, exactly like the Admin role, and land in the Admin portal (`/admin`).
   * Inside it, the sidebar, the header search and every page are limited to their role's existing permissions.
     Pages outside those permissions show an access-denied panel.
   * The API enforces the same permissions on every request, so the UI is not the boundary.
   * None of them receives a Super Admin permission or the Super Admin session type.
3. **One sign-in request for every portal.**
   * `POST /api/auth/login` takes an optional `entry` (`common` = `/login`, `admin` = the private Super Admin page)
     and decides the portal on the server.
   * The client retry against `/api/auth/admin-login` is removed, so a wrong password is now recorded once, not twice
     (fixes Phase 1.1 finding P11-16).
   * The same password check, throttling, account-status checks, two-factor verification, session creation and CSRF
     tokens are reused unchanged.
   * Older clients keep working: a request without `entry`, and `admin-login`, behave exactly as before.

**Database changes: none.** No migration was needed (§5).

**Acceptance criteria:**

| Criterion | Result | Evidence |
|---|---|---|
| Support authenticates and reaches only authorized modules | **Met** | Integration §1-7, §10b, §11 (10 permitted module GETs open, 60 refused, all 119 out-of-permission writes refused); browser: sidebar = Management, Communication, System; `/admin/payouts` shows access denied |
| Finance: same | **Met** | 13 open, 57 refused, 120 writes refused; browser: Management, Financial, Analytics, Communication, System; `/admin/students` denied |
| Marketing: same | **Met** | 6 open, 64 refused, 125 writes refused; browser: Partners, Analytics, Communication, System; `/admin/orders` denied |
| Super Admin access intact | **Met** | Signs in via `/login`, the `/admin` page and legacy `admin-login`; gets the `super_admin` session; WeSafety dashboard served by the proxy gate; Super-Admin-only API 200; browser: `/login` opens the WeSafety dashboard |
| Admin, Affiliate, Sales Agent sign-in intact | **Met** | All three sign in with the new request and the legacy request; land in their own portals (API and browser) |
| All applicable portals use the centralized contract | **Met** | `/login` (every role) and the `/admin` page both call `POST /api/auth/login`; no client calls `admin-login` any more |
| Backend authorization prevents unauthorized access | **Met** | Data-driven matrix for Admin, Support, Finance and Marketing; portal-level refusals; tampering tests |
| Regression tests pass | **Met** | 124/124, 236/236, 80/80 unit tests, TypeScript and ESLint (§10) |

**Status: PASS WITH WARNINGS.** All criteria are met. The warnings (§11) are about deployment order (API before
frontend), business decisions on staff permission sets, and the Super Admin page staying Super-Admin-only.

---

## 2. Existing architecture reused

| Reused as is | Where |
|---|---|
| Password verification (bcrypt, dummy hash for unknown e-mails, rehash on sign-in) | `AuthService::login()` |
| Throttling: per e-mail and per IP, checked again under the user lock | `AuthService::throttle()`, `login_attempts` |
| Account-status checks (inactive, suspended, pending learner or affiliate) | `AuthService::assertCanSignIn()`, `AuthMiddleware` |
| Two-factor verification (TOTP, replay protection, recovery codes) | `MfaService::verifyLocked()` (unchanged) |
| Session creation, HttpOnly cookie, CSRF token, "one session per browser" | `AuthService::startSession()`, `Helpers/Cookie.php`, `user_sessions` (unchanged) |
| Elevated Super Admin session (`portal = super_admin`) required by `auth:super_admin` | `AuthMiddleware` (unchanged) |
| Role → permission model and the `can:` middleware | `roles`, `role_permissions`, `PermissionMiddleware` (unchanged) |
| The portal of each role, already stored in data | `roles.portal` (`super_admin`, `admin`, `sales_agent`, `affiliate`, `student`, `staff`) |
| Services that already treat `staff` like the admin side | `HelpService`, `AccountService`, `ActivityService`, `NotificationService`, `DashboardService`, `TransactionService`, `ReportContext` |
| Client session adoption, per-portal display copies, `/me` re-validation | `portalAuth.adoptSession()`, `ApiSessionSync` |
| UI permission checks and the module-tab `permission` field | `useCan()`, `currentCan()`, `adminModuleTabs` |
| WeSafety Super Admin gate | `apps/website/local-server.cjs` (unchanged) |
| Test fixtures and the Phase 1.1 suites | `scripts/security-fixtures.php`, `scripts/test-security*.cjs` |

No duplicate authentication system was created. There is still one login pipeline, one session table, one cookie
pair and one permission model.

---

## 3. Files created

| File | Purpose |
|---|---|
| `apps/platform/api/app/Services/PortalAccess.php` | Resolves a user's portal from `roles.portal` + config, the portal's home, which sign-in entry may open it, and its session type |
| `apps/platform/src/components/admin/AdminAccessDenied.tsx` | Access-denied panel inside the Admin portal, built on the existing `EmptyState` |
| `apps/platform/tests/portal-routing.test.cjs` | 12 unit tests: role visibility, page access, server-driven `portalOf`, single sign-in request, start-page fallback |
| `scripts/test-auth-phase131.cjs` | 114-check integration suite against the running stack (the 16 required areas plus the permission matrix and the rollout switch) |
| `scripts/test-admin-portal-browser.cjs` | 35-check browser test (Edge via playwright-core) of the real UI |
| `docs/architecture/phase-1-3-1-test-results.json`, `phase-1-3-1-browser-results.json` | Results of the final runs |
| `docs/architecture/phase-1-3-1-regression-security.json`, `phase-1-3-1-regression-security-phase1.json` | Copies of the two regression-suite results from this stage (see §10.3) |
| `backups/phase-1.3.1-auth-2026-12-19/` | Pre-change copies of every modified file, plus `MANIFEST.sha256` |
| `docs/architecture/PHASE_1_3_1_IMPLEMENTATION_REPORT.md` | This report |

---

## 4. Files modified

Pre-change copies are in `backups/phase-1.3.1-auth-2026-12-19/`. `MANIFEST.sha256` holds 16 entries, all verified.

| File | SHA-256 before → after (12 chars) | Change |
|---|---|---|
| `apps/platform/api/config/app.php` | `f4bc84ed78a3 → ced7dfd4bb88` | New `portals` block: `apps` (roles.portal → portal, `staff` → `admin` behind `STAFF_PORTAL_ENABLED`), `homes`, `entries` (`SUPER_ADMIN_COMMON_SIGNIN`) |
| `apps/platform/api/app/Services/AuthService.php` | `403ab357e09e → 1104d43626db` | `login($request, $mode)` with modes `common`, `admin`, `legacy`, `super_admin`; `PORTAL_ROLES` replaced by data-driven `portalDenial()`, checked before the transaction and again under the user lock; session type from the portal; `present()` adds `portal` and `home` |
| `apps/platform/api/app/Controllers/AuthController.php` | `ea50b2dfb013 → a11dde83021b` | `login()` reads and validates `entry` (unknown value → 422); `adminLogin()` unchanged (legacy alias) |
| `apps/platform/api/app/Middleware/AuthMiddleware.php` | `549f4c4d9b91 → 7895f6aa4c88` | Deny by default: a session whose role has no portal gets 403 `no_portal` (sign-out still allowed) |
| `apps/platform/src/api/auth.ts` | `8f3d7caf601a → 4e3cff60fa5d` | `ApiPortal` and `SignInEntry` types; `ApiUser.portal` / `.home` (optional); `authApi.login(…, entry?)` |
| `apps/platform/src/lib/portalAuth.ts` | `737a1e57abc4 → f4ccae3a5f37` | `portalOf()` uses the server's `portal` (slug fallback for older API responses); `signInPortal()` sends one request with `entry: "common"`, retry removed; `homeOf("admin")` falls back to the dashboard when the stored start page isn't permitted |
| `apps/platform/src/lib/superAdminAuth.ts` | `8241e636757e → 5df162d65e96` | `signInSuperAdmin()` uses `authApi.login(…, "admin")`; refuses to open the Super Admin UI for any other portal |
| `apps/platform/src/components/auth/common/CommonLoginForm.tsx` | `496a58a68d62 → da18b5685554` | Success message shows the role's own name (e.g. "Finance") instead of "Admin / Manager" |
| `apps/platform/src/config/navigation.ts` | `f731219cc2c9 → 4214600fc171` | Optional `permission` field on `NavItem` |
| `apps/platform/src/config/adminNavigation.ts` | `444cbc268e7b → f22313ada275` | Each sidebar module carries the permission its API requires; helpers `visibleAdminNavSections`, `adminModuleFor`, `adminPageRequirements`, `canOpenAdminPath` |
| `apps/platform/src/components/admin/sidebar/AdminSidebar.tsx` | `674d6a3e6d87 → 9e38c9b88608` | Renders only permitted modules |
| `apps/platform/src/components/admin/AdminShell.tsx` | `69d11a37fc4b → d2f535ef5fb9` | Page guard (access-denied panel) and permission-filtered header search |
| `apps/platform/src/routes/admin.index.tsx` | `46bd4974b680 → 8f67811788e7` | Admin-portal landing via `homeOf("admin")` (permission-aware) |
| `apps/platform/src/routes/workspace.tsx` | `223c3e0b1320 → 558f762ff32b` | Same |
| `scripts/security-fixtures.php` | `d69e3bffc718 → 8d9bbff3529e` | New `portals` command: an account for every portal role, a suspended account, a 2FA-enrolled account, and a session inserted directly. Test-only; CLI-only guard from Phase 1.1 kept |

`apps/platform/src/lib/permissions.ts` was backed up but needed no change.

**Files that test runs rewrote:** `docs/integration/security-test-results.json` and
`docs/security/phase-1-1-test-results.json` were rewritten by the regression runs (§10.3).

---

## 5. Database changes

**None. No migration was created or applied.**

* **Why none is needed:**
  * Support, Finance and Marketing already exist as roles with `roles.portal = 'staff'` and seeded permission sets.
  * The `staff` value already means "admin side" across the services listed in §2.
  * The new configuration maps `staff` → the Admin portal instead of rewriting the column. Changing the rows to
    `admin` would have altered the behaviour of every service that tests for `'staff'`.
* **Schema unchanged:** no table or column was added. Sessions keep their existing `portal` values (`super_admin`,
  `common`), so no existing session is invalidated. This was tested with a session row created directly, as an
  older one would be.
* **Test database:** testing used a throwaway database (`tst_auth_p131`) with its own least-privileged user. Both
  were created by the project's own `migrate.php --seed` and dropped afterwards. MariaDB was stopped again, as it was
  before. No production or development data was touched.

---

## 6. Authentication flow

```mermaid
sequenceDiagram
  participant B as Browser (/login or /admin page)
  participant A as PHP API  POST /api/auth/login
  participant D as MySQL
  B->>A: {email, password, rememberMe, secondFactor, entry: "common" | "admin"}
  A->>A: validate input, entry must be common/admin (else 422)
  A->>D: throttle (login_attempts by e-mail and IP)
  A->>D: user + role (roles.portal), password_verify
  A->>A: portal = config portals.apps[roles.portal]
  A->>A: entry may open this portal? (config portals.entries)
  A->>A: account status (inactive, suspended, pending)
  A->>D: lock user row, re-check password, portal and status, 2FA (MfaService)
  A->>D: user_sessions row (type super_admin for the Super Admin portal, else common)
  A-->>B: 200 {user: {..., role, portal, home, permissions, session}, csrfToken} + HttpOnly cookie
  B->>B: open user.portal at user.home (Admin portal: permitted start page)
```

### 6.1 Sign-in modes (one pipeline)

| Request | Mode | Portals accepted | Notes |
|---|---|---|---|
| `POST /api/auth/login {entry:"common"}` (React `/login`) | `common` | config `entries.common`: all five portals (the Super Admin only while `SUPER_ADMIN_COMMON_SIGNIN=true`, the default, which keeps today's behaviour) | New contract |
| `POST /api/auth/login {entry:"admin"}` (React `/admin` page) | `admin` | config `entries.admin`: Super Admin | New contract |
| `POST /api/auth/login` without `entry` | `legacy` | every portal except the Super Admin | Older clients, unchanged behaviour |
| `POST /api/auth/admin-login` | `super_admin` | Super Admin | Older clients, unchanged behaviour |

### 6.2 Consistent responses

| Situation | HTTP | `code` | Session created |
|---|---|---|---|
| Success | 200 | — | yes |
| Wrong password or unknown e-mail | 401 | `invalid_credentials` | no |
| Super Admin on a page that doesn't serve it | 401 | `invalid_credentials` (same as a wrong password; the private login isn't revealed) | no |
| Role has no portal | 403 | `no_portal` | no |
| Non-Super-Admin on the private Super Admin page | 403 | `wrong_portal` | no |
| Suspended or inactive account | 403 | `account_inactive` | no |
| Pending learner or affiliate | 403 | `account_pending` (affiliates also `account_rejected`) | no |
| 2FA code missing / wrong / replayed | 428 / 401 / 401 | `mfa_required` / `mfa_invalid` / `mfa_invalid` | no |
| Too many attempts | 429 + `Retry-After` | `too_many_attempts` | no |
| Unknown `entry` value | 422 | `validation_failed` | no |

Every refusal after a correct password is recorded in `login_attempts` exactly once, as before. Passwords, session
tokens and password hashes never appear in responses; the leak check in the suite verifies this.

---

## 7. Portal routing behavior

**Configuration** (`config/app.php` → `portals`):

| `roles.portal` (data) | Portal | Home | Session type |
|---|---|---|---|
| `super_admin` | `super_admin` | `/dashboard` (WeSafety central dashboard) | `super_admin` |
| `admin` | `admin` | `/admin/dashboard` (or the user's start page) | `common` |
| `staff` (Support, Finance, Marketing) | `admin` when `STAFF_PORTAL_ENABLED=true` (default), otherwise none | `/admin/dashboard` | `common` |
| `sales_agent` | `sales_agent` | `/sales-agent/dashboard` | `common` |
| `affiliate` | `affiliate` | `/affiliate/dashboard` | `common` |
| `student` | `student` | `/student/dashboard` | `common` |
| any other or unmapped value | none (deny by default) | — | refused |

**How each piece behaves:**
* **Redirects.** React takes `user.portal` and `user.home` from the API, at sign-in and on every page load through
  `/api/auth/me`.
* **Admin start page.** It is a per-browser preference, so it is checked against the role's permissions. One the
  role can't open (for example, chosen by another account on the same browser) falls back to `/admin/dashboard`.
* **Unauthorized portal access, at the API.**
  * Super-Admin-only routes need the `super_admin` session type: 403 otherwise.
  * Other portals' APIs refuse foreign roles: learner endpoints 403; the Sales Agent portal API 403 for non-agents.
  * The WeSafety central dashboard and its scripts are refused by the proxy gate (302 to `/login`, or 401).
* **Unauthorized portal access, in React.** A signed-in user opening another portal's pages is sent back to their own
  portal with the existing "You don't have access to that page" message. In the Admin portal, a module outside the
  role's permissions shows the access-denied panel. Both are display only; the API decides.
* **Super Admin routing is preserved.** The Super Admin still lands on the WeSafety dashboard with an elevated
  session from `/login`, the private `/admin` page or the legacy endpoint.

---

## 8. Role and permission behavior

Permissions are the existing seeded defaults (`DatabaseSeeder::DEFAULTS`); none was invented or changed. The
Super Admin can still edit them per role in Roles & Permissions.

| Role | Portal | Sign-in pages | Admin-portal modules visible (UI) | API (verified) |
|---|---|---|---|---|
| Super Admin | Super Admin | `/login`, `/admin` page | n/a (WeSafety dashboard + TST pages) | all, incl. 25 Super-Admin-only routes |
| Admin | Admin | `/login` | all 20 sidebar items + Help (unchanged with default permissions) | 49 permitted module GETs open; Super-Admin-only refused |
| Support | Admin | `/login` | Dashboard, Students, Orders, Enrollments, Notifications, Support Requests, Profile, Settings, Help | 10 open; 60 refused; 119 out-of-permission writes refused |
| Finance | Admin | `/login` | Dashboard, Orders, Commissions, Wallets, Payouts, Transactions, Reports, Notifications, Profile, Settings, Help | 13 open; 57 refused; 120 writes refused |
| Marketing | Admin | `/login` | Dashboard, Affiliates, Referrals, Reports, Analytics, Notifications, Profile, Settings, Help | 6 open; 64 refused; 125 writes refused |
| Sales Agent | Sales Agent | `/login` | — (sent back to own portal) | Admin modules refused (tested); shared permissions such as `orders.view` are scoped to its own records by the services (verified in code) |
| Affiliate | Affiliate | `/login` | — | Admin modules refused |
| Learner | Learner | `/login` | — | Admin modules refused |

**Module permissions used by the menu** (each is the permission the module's own API checks):

| Module | Permission |
|---|---|
| Students | `students.view` |
| Courses | `courses.view` |
| Orders | `orders.view` |
| Enrollments | `enrollments.view` |
| Affiliates | `affiliates.view` |
| Referrals | `referrals.view` |
| Sales Agents | `sales_agents.view` |
| Commissions | `commissions.view` |
| Wallets | `wallets.view` |
| Payouts | `payouts.view` |
| Transactions | any of `transactions.view`, `payments.view`, `commissions.view`, `payouts.view`, `wallets.view`, `loyalty.view` (as `TransactionService`) |
| Loyalty | `loyalty.view` |
| Reports | any of `reports.view`, `financial_reports.view` (as `ReportContext`) |
| Analytics | `reports.view` |
| Announcements | `announcements.view` (the Admin page lists in manage mode) |
| Support Requests | `support.view` |
| Dashboard, Notifications, Profile, Settings, Help | open to every Admin-portal role; the API fills only permitted sections |

**Deny by default:**
* A role with no permissions sees only Dashboard, Notifications, Profile, Settings and Help.
* An unmapped portal value can't sign in or use a session.
* Staff roles never receive Super Admin permissions or the `super_admin` session.

**Business decisions still open** (the seeded defaults are used until decided):
1. Should Support see Courses (read-only)? It currently has no `courses.view`.
2. Should Finance see Analytics? It has `financial_reports.view` but not `reports.view`.
3. Should Marketing manage commission rules and marketing materials (`commission_rules.*`, `materials.*`)? Today
   those sub-pages inside Affiliates load but their API answers 403.
4. Who may manage announcements besides Admin?
5. Should 2FA be mandatory for these staff roles? The existing `requiredForStaff` setting already covers them when
   switched on.

---

## 9. Security measures

* **The server decides.** The portal and session type come only from the account's role in the database. Request
  fields such as `role`, `portal` or `roleId` are ignored (tested), and `entry` can only *narrow* which portals a page
  accepts, never add one.
* **No elevation through the new path.** Staff sessions are `common`, so every `auth:super_admin` route stays closed
  (tested on 6 routes per role). The private Super Admin page still accepts only the Super Admin.
* **Deny by default.** Unmapped portals are refused at sign-in and on every request. `STAFF_PORTAL_ENABLED=false`
  closes both sign-in and live staff sessions (tested on a second API instance).
* **One attempt per sign-in.** Removing the client retry fixes the double counting (P11-16) and keeps throttling
  meaningful. The 6th failure still returns 429.
* **Unchanged protections.** CSRF double-submit (419 for missing, wrong or another session's token), HttpOnly cookie,
  `Secure` forced in production, idle and absolute expiry, suspension checks on every request, 2FA with replay
  protection and single-use recovery codes, account-enumeration resistance, and the WeSafety proxy gate.
* **No sensitive data in responses or logs.** No session token, password or password hash appears in any API
  response (leak check across all responses). No new logging of credentials was added.
* **The UI is not the boundary.** The sidebar, search and page guard read a display copy of the permissions. The
  matrix tests call every module API directly with each staff role's session.

---

## 10. Tests executed and results

All runs were on 19 December 2026 against an isolated stack:
* MariaDB on `127.0.0.1` with the throwaway database
* PHP API on `:8131`, plus a second API on `:8132` with `STAFF_PORTAL_ENABLED=false` on the same database
* Vite on `:5131`
* the Node proxy on `:3131`

### 10.1 Required test areas (`scripts/test-auth-phase131.cjs`): final run **114 passed, 0 failed**

| # | Area | Checks | Result |
|---|---|---|---|
| 1 | Super Admin login | `/login` (super_admin portal and session, home `/dashboard`); `/admin` page; legacy `admin-login`; WeSafety dashboard through the proxy; Super-Admin API 200 | Pass |
| 2 | Admin login | new and legacy requests; portal admin | Pass |
| 3–5 | Support / Finance / Marketing login | 200; portal admin; common session; permissions exactly the role's own (8 / 15 / 15), no `team.*` / `roles.*` | Pass |
| 6–7 | Affiliate / Sales Agent login | new and legacy requests; own portals (learner too, after sign-up) | Pass |
| 8 | Invalid password | 401 generic; **one** recorded attempt; unknown e-mail gives the same answer | Pass |
| 9 | Suspended account | sign-in 403 `account_inactive`; live session 401 | Pass |
| 10 | Unauthorized portal access | 6 roles refused by the Super Admin page (403 `wrong_portal`); legacy admin-login refuses Support; unknown `entry` 422; tampered role/portal fields ignored; Super-Admin-only routes 403; learner API and WeSafety gate refuse staff; Admin-portal APIs refuse affiliate, agent and learner | Pass |
| 11 | Unauthorized administrative modules | data-driven matrix for Admin, Support, Finance and Marketing over every permission-guarded GET (open iff permitted, no 5xx) and every out-of-permission write (403 with valid CSRF) | Pass |
| 12 | Missing or invalid session | no cookie, forged and malformed → 401 | Pass |
| 13 | CSRF | missing, wrong and foreign token → 419; session survives | Pass |
| 14 | Two-factor authentication | 428 without code; 401 wrong code; 200 with current TOTP; replay 401; recovery code 200; reuse 401 | Pass |
| 15 | Session persistence | "remember me" → persistent cookie, ~30 days, reused across requests; without it → browser-session cookie; a pre-existing session row stays valid; a new sign-in replaces the browser's old session | Pass |
| 16 | Logout | 200 with CSRF; cookie dead for `/me` and module APIs; the user's other device stays signed in | Pass |
| — | Rollout switch | `STAFF_PORTAL_ENABLED=false`: Finance sign-in 403 `no_portal`; Marketing's live session 403; sign-out works; Admin unaffected | Pass |
| — | Throttling | 6th failure → 429 | Pass |
| — | Leak check | no token, password hash or internal error in any response | Pass |

**Run history, for transparency:**
* **Run 1** stopped at fixture creation. Git Bash's MSYS path conversion rewrote the test MFA key because it began
  with `/`. This was a harness issue: the key was regenerated without `/`.
* **Run 2:** 109 passed, 5 failed. All five were wrong test expectations:
  * sign-up returns 201, not 200;
  * two verified service rules (the Sales Agent portal API needs the `sales_agent` role; referral rewards also need
    `commissions.view`) make some endpoints stricter than their route permission.
  These were encoded in the test, not loosened.
* **Run 3 (final):** 114/114.

### 10.2 Browser test (`scripts/test-admin-portal-browser.cjs`, Edge headless): **35 passed, 0 failed, on two consecutive runs**

* **Admin portal roles:** Admin, Support, Finance and Marketing land on `/admin/dashboard`, see exactly their
  sidebar sections, open a permitted module, and get the access-denied panel on a forbidden one. They aren't served
  the WeSafety dashboard, and there are no JavaScript errors.
* **Partner roles:** Affiliate and Sales Agent land in their own portals and are sent back there from
  `/admin/students`.
* **Super Admin:** `/login` opens the WeSafety dashboard with one request.
* **Earlier attempts:** a selector bug (labels are upper-cased by CSS) and one timing flake (a route compiled on first
  visit) were fixed in the test.
* **Excluded:** WeSafety's own `WS_APPS is not defined` error (pre-existing, recorded in
  `docs/integration/SECURITY_FIX_REPORT.md`) is ignored for the Super Admin page only.

### 10.3 Regression

| Suite | Result |
|---|---|
| `scripts/test-security.cjs` (existing; shell gate, role matrix, logout, bridge) | **124 passed, 0 failed** |
| `scripts/test-security-phase1.cjs` (Phase 1.1) | **236 passed, 0 failed**, 1 warning (no `Secure` on local HTTP, by configuration), 1 skipped (optional Apache section: `APACHE_BASE` not set) |
| `apps/platform` unit tests (`node --test tests/*.test.cjs`) | **80 passed, 0 failed** (68 existing + 12 new) |
| `tsc --noEmit` (apps/platform) | pass |
| ESLint on the 11 changed or created frontend files | clean except 5 **pre-existing** formatting errors in untouched lines of `src/api/auth.ts` (`resetPassword`), present before this stage |
| `php -l` on the 6 changed or created PHP files | no syntax errors |
| PHP error log during the final runs | no new entries |

These runs rewrote `docs/integration/security-test-results.json` and `docs/security/phase-1-1-test-results.json`.
The latter therefore now shows this stage's regression run (236 checks, Apache skipped), not the Phase 1.1 final run
(254 checks), which remains documented in `docs/security/PHASE_1_1_SECURITY_AUDIT.md`. Copies of this stage's runs
are in `docs/architecture/`.

### 10.4 Not run

* **The older browser suites** (`test-role-routing.cjs`, `test-platform-compat.cjs`, `test-embedded-anonymous.cjs`).
  They need the demo accounts with default development passwords, which the throwaway database doesn't seed. The new
  browser test covers the role-routing paths this stage changed.
* **Apache probes.** Not relevant to this stage.
* **HTTPS and production configuration.** Not tested.

---

## 11. Outstanding limitations

1. **Deployment order matters (warning).** The new React code sends `entry` and no longer retries. Against an
   **older** API, which ignores `entry`, the Super Admin could sign in on neither page. Deploy the API first (it
   accepts old and new clients), then the frontend. Roll back in the reverse order (§12).
2. **The private Super Admin page stays Super-Admin-only.** Staff sign in at `/login`, like the Admin role. Allowing
   them on the `/admin` page is one config line (`portals.entries.admin`), but that page would then also need to route
   non-Super-Admin users. `signInSuperAdmin()` currently signs such a session out.
3. **Sub-page permissions in the UI.** The guard covers modules, plus the sub-pages that already had a tab
   permission (e.g. Add Student, Import, Add Course). Some sub-pages inside a permitted module have their own API
   permission without a UI one, for example Affiliates → Commission Rules (`commission_rules.view`) and Marketing
   Materials (`materials.view`). A role allowed into the module but not that sub-page sees the page's normal API error
   instead of the access-denied panel. The data is still protected (403). Adding those tab permissions is a small
   follow-up once the business decisions in §8 are made.
4. **Staff permission sets are the seeded defaults** and need business confirmation (§8).
5. **One role per user** (by design for this stage; multi-role is roadmap stage E).
6. **The UI permission copy refreshes on page load** (`/api/auth/me`). If the Super Admin changes a role's
   permissions, an open tab shows the old menu until reloaded. The API enforces the new permissions immediately.
7. **Still open from Phases 1.1 and 1.2** (not part of this stage): credential rotation, MySQL `root`, the repository
   under Apache's web root, the public WeSafety copies, `TRUSTED_PROXY`, and the WeSafety gate existing only in the
   dev proxy.

---

## 12. Rollback instructions

**Fastest (no deployment):** switch the feature off in the API environment and restart PHP:

| Variable | Effect |
|---|---|
| `STAFF_PORTAL_ENABLED=false` | Support, Finance and Marketing can't sign in and their live sessions are refused (403 `no_portal`; sign-out still works). Everything else is unchanged |
| `SUPER_ADMIN_COMMON_SIGNIN=false` | The Super Admin can sign in only on the private `/admin` page |

**Full code rollback.** No database step is needed and no session is invalidated.

1. **Frontend first.** Restore the frontend files from `backups/phase-1.3.1-auth-2026-12-19/apps/platform/src/…`:
   `api/auth.ts`, `lib/portalAuth.ts`, `lib/superAdminAuth.ts`, `config/navigation.ts`, `config/adminNavigation.ts`,
   `components/admin/AdminShell.tsx`, `components/admin/sidebar/AdminSidebar.tsx`,
   `components/auth/common/CommonLoginForm.tsx`, `routes/admin.index.tsx`, `routes/workspace.tsx`. Then delete
   `components/admin/AdminAccessDenied.tsx`.
2. **Then the API.** Restore `config/app.php`, `app/Services/AuthService.php`, `app/Controllers/AuthController.php`
   and `app/Middleware/AuthMiddleware.php`, then delete `app/Services/PortalAccess.php`.
3. **Optionally the tests.** Restore `scripts/security-fixtures.php`, then delete `scripts/test-auth-phase131.cjs`,
   `scripts/test-admin-portal-browser.cjs` and `apps/platform/tests/portal-routing.test.cjs`.
4. **Verify** with `sha256sum -c MANIFEST.sha256`, run from the repository root against the restored files.

---

## 13. Production deployment checklist

1. [ ] Approve or adjust the staff permission sets in Roles & Permissions (§8 decisions).
2. [ ] Decide whether the Super Admin may sign in at `/login` (`SUPER_ADMIN_COMMON_SIGNIN`, default `true`).
   Recommended for production: `false`, so only the private page is used.
3. [ ] Set `STAFF_PORTAL_ENABLED=true` (default) when ready; keep `false` until staff accounts and permissions are
   reviewed.
4. [ ] **Deploy the API before the frontend.** Smoke-test `POST /api/auth/login` without `entry` and
   `POST /api/auth/admin-login` (older clients).
5. [ ] Deploy the frontend. Clear CDN caches for the React bundle.
6. [ ] Run `scripts/test-auth-phase131.cjs`, `scripts/test-security.cjs` and `scripts/test-security-phase1.cjs`
   against **staging** (never production; they create test accounts).
7. [ ] Sign in once per role in staging: Super Admin, Admin, Support, Finance, Marketing, Affiliate, Sales Agent,
   Learner.
8. [ ] Consider turning on mandatory 2FA for staff (`requiredForStaff`), and set `MFA_ENCRYPTION_KEY` in every
   environment.
9. [ ] Production basics from Phase 1.1:
   * `APP_ENV=production`
   * HTTPS
   * `TRUSTED_PROXY` set
   * least-privileged DB user
   * rotated credentials
   * the WeSafety gate reproduced outside the dev proxy
10. [ ] Monitor `no_portal`, `wrong_portal` and 403 rates for the first days after release.

---

## Status

### **PASS WITH WARNINGS**

Every acceptance criterion is met, with executed evidence:
* 114/114 integration checks
* 35/35 browser checks, on two runs
* 80/80 unit tests
* 124/124 and 236/236 on the regression suites

The warnings:
* the API must be deployed before the frontend;
* the staff permission sets need business confirmation;
* the private Super Admin page intentionally remains Super-Admin-only;
* the minor UI sub-page gaps in §11.3.

**Stage 1.3.2 has not been started. Awaiting the platform owner's approval.**
