# PHASE 1.2 — Centralized Authentication Architecture Audit

**Project:** TST Platform (TST PHP 8.2 API + MariaDB, React portals, WeSafety, public website, LMS integration)
**Workspace:** `C:\xampp\htdocs\TST-WESAFETY-INTEGRATED`
**Date:** 18 December 2026
**Type:** Read-only audit and implementation plan. No code, database, credential or deployment changes were made.

### How to read this report

Every statement is labelled:

| Label | Meaning |
|---|---|
| **[V]** Verified | Confirmed by reading the implementation, usually with a file reference. |
| **[R]** Recommendation | A proposal. Nothing labelled [R] exists today. |
| **[D]** Decision needed | A business or product choice the plan depends on (collected in §12). |

Paths are relative to the workspace root. "API" means the TST PHP API in `apps/platform/api`.

---

## 1. Existing architecture assessment

### 1.1 What is deployed together today [V]

All applications are served from **one origin** by the development reverse proxy
`apps/website/local-server.cjs` (port 3000). It routes requests in this order:

| Order | Path | Goes to | Authentication at this layer |
|---|---|---|---|
| 1 | `/api/*` | TST PHP API (port 8000) | None at the proxy; the API authenticates |
| 2 | `/dashboard`, `/wesafety`, `/kpi`, `/team`, `/apps-registry`, `/subscriptions`, `/users-management`, `/safety-culture`, `/iso-auditor`, `/iso-system-builder`, `/risk-assessment`, `/ohs-compliance-audit`, plus the two gated scripts | WeSafety shell (`apps/wesafety/public/index.html`) | **Gate:** the proxy calls `GET /api/auth/me` with the visitor's cookie and serves only to `role = super_admin`, `session.portal = super_admin`, no pending password change. Fails closed. |
| 3 | `/iso/*`, `/customers/*`, `/learner/*` | WeSafety static sub-apps | **None (anonymous)** |
| 4 | Any other file under `apps/wesafety/public/` (e.g. `/v42/`, `/culture-*.js`, `/data/*`, `/customer-plans/*`) | WeSafety static files | **None (anonymous)** |
| 5 | `/login`, `/admin`, `/affiliate`, `/sales-agent`, `/student`, `/customer`, `/workspace`, `/orders`, `/settings`, … | React app (Vite, port 5173) | None at the proxy; the React route guards render, the API authorizes |
| 6 | Everything else | Public website (`apps/website/dist`), falling back to Vite | None |

There is **one identity system that actually authenticates anyone: the TST PHP API.** It uses an opaque session
cookie, server-side sessions in MySQL, role-based permissions and optional TOTP 2FA. Every React portal and the WeSafety
shell gate depend on it.

### 1.2 Applications and their real locations [V]

| Application | Actual directory | Runtime | Data store |
|---|---|---|---|
| TST API (identity + business) | `apps/platform/api` (346 routes, 33 controllers, 27 migrations) | PHP 8.2, PDO | MariaDB `tst_partner_platform` |
| React portals: Super Admin TST pages, Admin, Affiliate, Sales Agent, Learner | `apps/platform/src` (TanStack Start/Router, 179 route files) | Vite (dev) | via the API only |
| WeSafety central shell | `apps/wesafety/public/index.html` (13.8 MB single page) plus 140 scripts (129 `culture-*.js`) and the integration bridge `wesafety-platform-integrated.js` | Static | **Browser storage** (`localStorage`/`sessionStorage`); see §3.7 |
| WeSafety server (original) | `apps/wesafety/app/api/{culture,customers}`, `apps/wesafety/lib/*` (44 modules, ~1,600 lines), Drizzle/D1 migrations | Cloudflare Worker (vinext) | Cloudflare D1. **Not running in this workspace.** |
| ISO portal | `apps/wesafety/public/iso/index.html` (3.6 MB) and `v42/index.html` (2.3 MB, a different build of the same app) | Static | Browser `localStorage` |
| WeSafety "learner" copy | `apps/wesafety/public/learner/index.html` (12.6 MB) | Static | Browser storage |
| WeSafety customer directory | `apps/wesafety/public/customers/index.html` + `shared-customers.js` | Static | Calls `/api/customers` (not implemented in PHP), falls back to `localStorage` |
| Public website | `apps/website/dist` (+ build scripts) | Static | None |
| LMS integration | `apps/platform/api/app/Services/LmsIntegrationService.php`, `Services/Lms/*`; `apps/website/server/moodle-client.mjs` (unused helper) | PHP (server-to-server) | `lms_*` tables |

### 1.3 Overall assessment

* **Strong core [V].** The PHP API's authentication is solid and was tested in Phase 1.1 (254 + 124 automated checks
  passing):
  * opaque 256-bit session tokens, stored as SHA-256 hashes
  * HttpOnly session cookie with SameSite, and `Secure` forced in production
  * CSRF protection on every authenticated state-changing route
  * idle and absolute expiry, with instant server-side revocation
  * account status checked on every request
  * login throttling
  * a password policy, with rehashing on login
  * a single-use, expiring reset flow that revokes all sessions
  * TOTP 2FA with encrypted secrets, replay protection and recovery codes
  * an audit log
* **Centralized for TST, not for the whole platform [V].** All TST portals already share one sign-in page (`/login`),
  one session and one password system. The Super Admin uses a separate, elevated entry point (`/admin`).
* **WeSafety is not integrated into identity [V].**
  * The shell is protected only as a whole, by the proxy gate.
  * Inside it, "users" are 14 hard-coded demo personas chosen with a **"Demo: view as"** selector, and customer
    organisations are four hard-coded clients.
  * All WeSafety data lives in the visitor's browser.
  * Three WeSafety copies (`/learner/`, `/iso/`, `/v42/`) and the customer directory are served to anyone.
* **Gaps for the target model [V]:**
  * no e-mail verification
  * one role per user
  * `support`, `finance` and `marketing` roles exist but **cannot sign in**
  * no Manager, Employee or Customer roles
  * no application entitlements
  * no organisation (tenant) model
  * no single sign-on into the LMS
  * the WeSafety gate exists only in the Node **development** proxy

**Core recommendation [R]:** make the existing PHP API the platform's central identity and authorization authority. Keep
its server-side session cookie and serve every application from one site. Add roles, multi-role grants, application
entitlements, organisations and e-mail verification **inside the same codebase and database**. No new identity
microservice, token service or SSO product is needed for the browser applications (§5).

---

## 2. Authentication implementation status

### 2.1 Implemented and enforced on the server [V]

| Capability | Status | Evidence |
|---|---|---|
| E-mail + password sign-in, every role | **Implemented** | `AuthService::login()`; `POST /api/auth/login` (portal `common`) and `POST /api/auth/admin-login` (portal `super_admin`) |
| Portal separation | **Implemented** | `common` login refuses `super_admin` (generic 401) and roles without a portal (403 `no_portal`). `admin-login` refuses non-Super-Admins. `auth:super_admin` middleware also requires `session.portal = super_admin` (`AuthMiddleware`) |
| Session management | **Implemented** | `user_sessions`: token and CSRF hashes, `portal`, `remember`, `expires_at`, IP, user agent, `last_activity_at`, `revoked_at`. Defaults: 8 h lifetime, 30 days when "remember me", 120 min idle for non-remembered sessions (`config/app.php`). One session per browser (the old one is revoked at login) |
| Cookie security | **Implemented** | `tst_session` is HttpOnly. `tst_csrf` is readable by JavaScript (double-submit). SameSite defaults to Lax. `Secure` is forced when `APP_ENV=production` (Phase 1.1). `COOKIE_DOMAIN` is optional (`Helpers/Cookie.php`) |
| CSRF | **Implemented** | `CsrfMiddleware` compares the `X-CSRF-Token` header with the session's hash, on every authenticated unsafe route (verified for all routes in Phase 1.1) |
| Account suspension | **Implemented** | `users.status` ∈ `active`, `inactive`, `pending`, `suspended`. `AuthMiddleware` rejects non-active users on every request and revokes all their sessions. Affiliate application states (`pending`, `rejected`, `inactive`) are checked at sign-in (`assertCanSignIn`) |
| Failed-login protection | **Implemented** | `login_attempts`: 5 failures per e-mail and 20 per IP in 15 min → 429 with `Retry-After`; a separate sign-up limit per IP per hour. A dummy hash is checked for unknown e-mails (no timing leak). Gap: per-IP limit behind a proxy needs `TRUSTED_PROXY` (Phase 1.1 P11-13) |
| Password hashing | **Implemented** | `password_hash(PASSWORD_DEFAULT)` (bcrypt), rehash on login. Policy: min 10, max 128, upper, lower, digit, symbol (`GET /api/auth/password-policy`) |
| Password reset | **Implemented** | `PasswordResetService`: random token stored as SHA-256, 30 min expiry, single use, older tokens invalidated, identical response whether or not the account exists, per-network throttle, **all sessions revoked** after reset. Sends the user to `/admin` (Super Admin) or `/login` (everyone else) |
| Password change | **Implemented** | `POST /api/auth/change-password` revokes all *other* sessions. An administrator reset sets `must_change_password`; until it is cleared only `me`, `logout` and `change-password` work (`AuthMiddleware`) |
| Re-authentication for sensitive actions | **Implemented** (password only) | `POST /api/auth/verify-password` |
| Two-factor authentication | **Implemented** | `MfaService`, `MfaCrypto`, `MfaPolicy`; routes `/api/auth/mfa*`: TOTP (±1 step, replay-protected by `last_time_slice`), AES-256-GCM encrypted secret, hashed single-use recovery codes. Enrolling, disabling and rotating revoke other sessions. Staff 2FA can be made mandatory by a platform setting (`requiredForStaff`, default off); staff are everyone except `student` and `affiliate` |
| Device / session management | **Implemented** | `GET /api/account/security` lists live sessions (device, created, last active). `POST /api/account/sessions/revoke` signs out selected sessions or all others. Administrator deactivation and reset revoke all of a user's sessions (`TeamService`, `StudentService`, `AffiliateService`, `SalesAgentService`) |
| Authorization (RBAC) | **Implemented** | `roles` → `role_permissions` → `permissions`. Route middleware: `auth`, `auth:super_admin`, `can:<permission>`. The Super Admin implicitly holds every permission (`PermissionMiddleware`). Breakdown: 11 public, 106 sign-in only (ownership enforced in the service), 25 Super-Admin-only and 204 permission-guarded routes, using 78 distinct permissions |
| Configurable role permissions | **Implemented** | `PUT /api/roles/{id}/permissions` (Super Admin only; the protected `super_admin` role can't be edited) |
| Audit logging | **Implemented** | `user_activity_logs` via `ActivityLogger`: sign-in, failed sign-in, 2FA failure and recovery use, sign-out, password changes, administrative changes. Feed `GET /api/activity`: staff by module permission, others see only their own actions |
| Self-registration | **Implemented** | Learner: `POST /api/auth/register` (always `student`, active immediately, signed in). Affiliate: `POST /api/affiliates/register` (pending until approved, `affiliates.approve`) |
| Logout | **Implemented** | `POST /api/auth/logout` (CSRF-protected) revokes the session server-side |

### 2.2 Not implemented, or frontend only [V]

| Capability | Status | Evidence |
|---|---|---|
| **E-mail verification** | **Not implemented.** No column, token table, route, service or template exists. The learner profile screen shows "Email verified: Not yet" from a **hard-coded** `emailVerified: false` (`src/components/admin/students/studentAdapters.ts:89`), so it is a frontend draft. Welcome and invitation e-mails exist but contain no verification link | grep across `api/` and migrations |
| Sign-in for `support`, `finance`, `marketing` | **Not possible.** The roles exist with portal `staff` and permissions, but `AuthService::PORTAL_ROLES` = `admin`, `sales_agent`, `affiliate`, `student`, so the API answers 403 `no_portal`. React `portalOf()` has no portal for them either | `AuthService.php:30`, `src/lib/portalAuth.ts:49` |
| Multiple roles per user | **Not supported.** `users.role_id` is one foreign key | `001_core.sql` |
| Per-user permission overrides | **Not supported** | No table |
| Application entitlements ("which apps may this user open") | **Not implemented.** The bridge's Applications/Subscriptions/Role-matrix views are labelled reference views with static data | `wesafety-platform-integrated.js` (lines ~150–210) |
| Organisations / tenants | **Not implemented in the API** (no tenant columns in any of the 27 migrations). WeSafety's clients exist only as hard-coded browser data. WeSafety's Worker has an owner/member model (`culture_members`), but it isn't running here | migrations; `apps/wesafety/lib/culture-access.mjs` |
| WeSafety per-user identity | **Not implemented.** The "Demo: view as" persona switch is purely client-side | `index.html` (`const USERS=[…]`, `#who` selector) |
| Single sign-on into the LMS | **Not implemented.** The integration only provisions users and enrolments server-to-server (API key, encrypted). Learners open the course URL from `GET /api/learner/courses/{code}/launch` and sign in to the LMS separately. The only provider entries are `custom` (no adapter yet) and `mock` (tests) | `Services/Lms/*`, `LearnerPortalService::launch` |
| Immediate cross-tab logout | **Not implemented** (no BroadcastChannel or storage event). Other tabs notice on their next API call (React) or within 60 s or on focus (WeSafety bridge) | grep |
| Production equivalent of the WeSafety gate | **Missing.** The gate exists only in the Node development proxy | `local-server.cjs` |

### 2.3 Client-side copies (by design, not a weakness in themselves) [V]

Each React portal keeps a display copy of the signed-in user in browser storage: `adminAuth`, `affiliateAuth`,
`salesAgentAuth`, `studentAuth` and `superAdminAuth`. These copies are used only for:
* route guards (`SuperAdminGate`, `AdminShell`, `deniedRedirect`)
* menus and labels
* `currentCan()`, which shows or hides buttons

`ApiSessionSync` re-validates with `GET /api/auth/me` on load and clears every copy on any 401. All decisions are
re-made by the API, so editing browser storage can change the UI but never grants access. This was verified by the
Phase 1.1 privilege-escalation tests.

---

## 3. Portal-by-portal findings

| # | Portal | Entry and routes | Authentication [V] | Authorization [V] | Notable findings |
|---|---|---|---|---|---|
| 3.1 | **Main TST Platform: shared sign-in** | `/login` (React `CommonLogin`); `/affiliate/login`, `/sales-agent/login` and `/student/login` all redirect to `/login`; `/`, `/customer` and `/workspace` redirect by role | `POST /api/auth/login`. On `invalid_credentials` the client **retries the same credentials** on `/api/auth/admin-login` so one page serves the Super Admin too (`portalAuth.ts:168–180`) | Role → portal: `admin` → `/admin/*`, `affiliate` → `/affiliate/*`, `sales_agent` → `/sales-agent/*`, `student` → `/student/*` | The retry counts one wrong password **twice** (Phase 1.1 P11-16) and makes two requests per sign-in. Fix by having the server choose the portal in one call (§5.4) |
| 3.2 | **Super Admin portal** | Sign-in `/admin` (`SecureAdminLogin`; `/secure-admin-login` redirects there). Lands on `/dashboard` (WeSafety shell). TST operations pages run in the React `_shell` layout (51 route files: `/orders`, `/commissions`, `/settings`, `/users-roles`, …) | `POST /api/auth/admin-login` → session `portal = super_admin` | API: `auth:super_admin` (25 routes) and implicit all-permissions. Proxy gate for the shell. `SuperAdminGate` is display only | The Super Admin works across two UIs (WeSafety shell and React). Both rely on the same cookie. Production needs its own gate (§3.7) |
| 3.3 | **Admin / Manager portal** | `/admin/*` (63 route files) | Shared `/login`, `portal = common`, role `admin` | `can:*` permissions of the `admin` role (configurable) | "Manager" is not a separate role: the `admin` role is labelled "Admin / Manager" |
| 3.4 | **Affiliate portal** | `/affiliate/*` (17), register `/affiliate/register` | Shared `/login`; affiliate status gate at sign-in | 0 role permissions; `/api/affiliate*`, `/api/wallet`, `/api/campaigns` etc. are sign-in only with **ownership enforced in services** | OK |
| 3.5 | **Sales Agent portal** | `/sales-agent/*` (18) | Shared `/login` | 14 permissions (leads, customers, orders, enrollments, performance, commissions, `sales_payouts.request`) plus own-record scoping in `/api/sales/*` | "Customers" here means the agent's CRM records (`customers` table), not a portal role |
| 3.6 | **Learner portal** | `/student/*` (15), register `/student/register` | Shared `/login`; `pending` learners refused | 0 role permissions; `/api/learner/*`, `/api/me/*` are sign-in only and resolve the learner from the session (`LearnerPortalService::student`) | Display name "Learner", slug `student` |
| 3.7 | **WeSafety (central shell)** | `/dashboard` etc. (table in §1.1) | Proxy gate via `/api/auth/me` (Super Admin only); the bridge re-verifies on load, every 60 s and on focus | Super Admin only. Inside: 14 demo personas (roles `admin`, `lead`, `auditor`, `reviewer`, `pic`, `mgmt`) switched by "Demo: view as"; clients `c1`–`c4` hard-coded | **(a)** The gate exists only in the Node dev proxy. **(b)** No real per-user identity, roles or tenancy inside WeSafety. **(c)** Data is in the browser, so it isn't shared between users or devices. **(d)** Its `/api/culture/*` calls reach the PHP API, which has no such routes (404), so cloud features are inert |
| 3.8 | **Learner portal (WeSafety copy) `/learner/`** | Static | **None** | Client-side personas | An **older full copy of the WeSafety shell**: same `USERS` array, same "Demo: view as", no bridge. Anonymous (Phase 1.1 P11-11) |
| 3.9 | **Customer portal** | React `/customer` → redirect (anonymous → `/login`, learner → `/student/dashboard`). WeSafety `/customers/` → customer directory | React: shared session. WeSafety `/customers/`: **none** | React: none of its own. WeSafety directory: original Worker required the configured owner e-mail; **here `/api/customers` returns 404 and the page runs on `localStorage`** | Two different meanings: the TST "customer" is a learner, the WeSafety "customer" is a client organisation. No Customer role exists (§4) |
| 3.10 | **ISO portal** `/iso/` (and `/v42/`) | Static "WeSafety Consultant · TST Role-Separated v5" | **None** | Client-side roles `manager`, `lead`, `auditor`, `consultant`, `client` | Anonymous; data in `localStorage` (`wesafety-consultant-iso-v2`). `/v42/` is another build of the same app, reachable at its own path |
| 3.11 | **Main website** | `/` (`apps/website/dist`) | None (public by design) | — | Links to `/login`. `moodle-client.mjs` is used only by verification scripts. The course map has `enrolmentEnabled: false` everywhere |
| 3.12 | **LMS integration** | Super Admin: `/api/lms/*` (3 SA-only, 10 permission routes); learner launch | Server-to-server API key (encrypted with `LMS_ENCRYPTION_KEY`) | Launch link only for an enrolment in a "ready" state | No SSO; no production LMS adapter yet |

### 3.13 Intentionally public vs authentication required [V] + [R]

| Surface | Today | Intent |
|---|---|---|
| Website `/`, `/login`, `/admin` (sign-in form), `/student/register`, `/affiliate/register`, `/reset-password` | Public | **Public by design** [V]: these are entry points |
| API: `GET /api/health`, `/api/auth/password-policy`, `/api/settings/public`, `POST` login, admin-login, register, forgot-password, reset-password, `/api/affiliates/register`, `/api/referrals/track`, `GET /api/referrals/lookup` | Public (11 routes) | **Public by design** [V], reviewed in Phase 1.1 |
| WeSafety shell `/dashboard` … | Super Admin gate (dev proxy only) | Authenticated: Super Admin now; entitled users later [R] |
| `/learner/` | Anonymous | **Should not be public** [R]: it duplicates the admin shell. Remove it, or gate it as the shell is gated. [D] |
| `/iso/`, `/v42/` | Anonymous | Unknown intent [D]. If they are public demos, label them as demos and keep demo data only. If they are products, gate them through the entitlement check [R] |
| `/customers/` | Anonymous (its API is absent) | Customer directory = business data, so **authenticated** (Super Admin or staff with permission) [R] |
| WeSafety root data (`/data/*.json`, `/customer-plans/*`, `/assessment-records/*`, `/testpack-evidence/*`, `/fieldwork-examples/*`, `/reports/*.pdf`, `culture-*.js`) | Anonymous | Appear to be sample/demo content (`EX-COLLECTED-…`, "Simulation"). `customer-plans/` contains a `.docx` action plan whose origin is unknown. **Owner to confirm none is real customer data** [D] |

---

## 4. Current role mapping

### 4.1 Roles in the database today [V] (`database/seeds/DatabaseSeeder.php`)

| Slug | Name | `roles.portal` | Protected / assignable | Can sign in? | Default permissions |
|---|---|---|---|---|---|
| `super_admin` | Super Admin | `super_admin` | protected, not assignable | Yes, `/admin` only | Implicitly all |
| `admin` | Admin / Manager | `admin` | assignable | Yes, `/login` | students vced; courses vced; orders vce; enrollments vce; affiliates vce; referrals ve; sales_agents vce; commissions ve; wallets v; payouts v; loyalty v; reports v; support ve; announcements vce; materials vce; plus the extras (import, groups, archive, complete/cancel, refund, payments) |
| `sales_agent` | Sales Agent | `sales_agent` | assignable | Yes | leads vced; customers vce; orders vc; enrollments vc; performance v; commissions v; `sales_payouts.request` |
| `affiliate` | Affiliate | `affiliate` | not assignable (self-registers) | Yes, once approved | none (ownership-based) |
| `student` | Student / Learner | `student` | not assignable (self-registers or staff-created) | Yes, if active | none (ownership-based) |
| `support` | Support | **`staff`** | assignable | **No** (`no_portal`) | students ve; orders v; enrollments ve; support vce |
| `finance` | Finance | **`staff`** | assignable | **No** | orders v; commissions ve; wallets v; payouts vce; transactions v; financial_reports v; payments vc |
| `marketing` | Marketing | **`staff`** | assignable | **No** | affiliates vce; referrals ve; campaigns vced; reports v |

(v = view, c = create, e = edit, d = delete.)

* `roles.portal` is an ENUM: `super_admin`, `admin`, `sales_agent`, `affiliate`, `student`, `staff`.
* Departments exist (`departments`, `users.department_id`) but grant nothing.
* There is **no API to create roles**: the set is fixed at 8, and only permissions are editable.

### 4.2 Hard-coded role logic that must change for new roles [V]

| Where | What is hard-coded | Effect on new roles |
|---|---|---|
| `AuthService::PORTAL_ROLES` (`AuthService.php:30`) | `admin`, `sales_agent`, `affiliate`, `student` | Any new role is refused at `/login` |
| `portalOf()` (`src/lib/portalAuth.ts:49`) and `ApiRole` type (`src/api/auth.ts:4`) | Slug → portal switch | New roles get no portal in React |
| `MfaPolicy::staff()` | Staff = not `student`/`affiliate` | New customer-type roles would count as staff |
| Proxy gate and bridge | `role === 'super_admin'` | Fine for Super Admin; entitled users will need a different check |
| In services | `role_slug` compared with `'super_admin'` (9×), `'student'` (4×), `'affiliate'` (2×) | Ownership logic keyed on slugs |

---

## 5. Proposed centralized architecture [R]

### 5.1 Options evaluated

| Option | Description | Verdict |
|---|---|---|
| A. **Central PHP identity + server-side session cookie on one site** (extend what exists) | All apps behind one site (one domain, or subdomains of one registrable domain). The PHP API issues and validates the opaque session; every backend authorizes through it | **Recommended.** Reuses proven, tested code, gives instant revocation, keeps CSRF in place, needs no new infrastructure |
| B. JWT access and refresh tokens issued by PHP | Stateless tokens for every app | Not justified: revocation becomes harder (deny-lists), tokens in browser storage are XSS-exposed, and it duplicates working session logic. Use tokens only at the edges (§5.5) |
| C. External IdP or SSO product (Keycloak, Auth0, Cognito, Cloudflare Access) | OIDC for everything | Adds infrastructure, cost and migration of all accounts and 2FA. Revisit only if TST needs enterprise SSO for customers' own directories |
| D. Separate identity microservice | New service plus database | Rejected by the brief ("avoid unnecessary microservices"); the PHP API already is this service |

### 5.2 Target logical architecture

```mermaid
flowchart LR
  B[Browser] --> RP[Reverse proxy - one site<br/>prod: Apache or nginx<br/>dev: local-server.cjs]
  RP -->|/| WEB[Public website - static]
  RP -->|/login /admin /affiliate /sales-agent /student| REACT[React portals - static build]
  RP -->|/dashboard and app routes| GATE{Gate:<br/>session + entitlement}
  GATE -->|allowed| WS[WeSafety shell]
  GATE -->|denied| LOGIN[/login redirect/]
  RP -->|/api/*| API[TST PHP API]
  subgraph API_MODULES[PHP API - one codebase, one database]
    ID[Identity: login, sessions, MFA,<br/>reset, verification]
    AZ[Authorization: roles, permissions,<br/>entitlements, organisation scope]
    AU[Audit log]
    BIZ[TST business modules]
    WSAPI[WeSafety API - ported<br/>/api/wesafety/*]
  end
  API --- ID & AZ & AU & BIZ & WSAPI
  API --> DB[(MariaDB)]
  API -. server-to-server .-> LMS[External LMS]
  B -. signed launch .-> LMS
```

**Principles:**
1. **One identity authority.** `users` stays the single account table. WeSafety personas are replaced by real accounts.
   Accounts are never merged silently by e-mail ([D] for linking rules).
2. **One session.** The existing `tst_session` / `tst_csrf` cookies serve every app on the site. Sign-in, sign-out,
   expiry, suspension and revocation are therefore automatically synchronized across portals.
3. **Authorization only on the server.** Route middleware (`auth`, `can:`) plus new scope checks (organisation,
   entitlement). React and WeSafety UIs only hide what the server would refuse.
4. **Elevated Super Admin session stays.** `portal = super_admin` remains a distinct, 2FA-protected session type,
   requested explicitly from `/admin`.
5. **Additive changes with feature flags** (§9). Existing API contracts stay valid.

### 5.3 Session and cookie design

| Topic | Design | Status |
|---|---|---|
| Session type | Opaque 256-bit token in the HttpOnly cookie; server row in `user_sessions` | **Keep** [V] |
| Cross-portal | All portals on one site. Path `/`. If subdomains are used (e.g. `app.` and `wesafety.`), set `COOKIE_DOMAIN` to the parent domain, keep SameSite=Lax and serve the API under the same site | Hosting decision [D] |
| Cookie hardening | When no `COOKIE_DOMAIN` is set, use the `__Host-` cookie prefix (`__Host-tst_session`), which binds the cookie to the exact host over HTTPS. Keep the old name during a transition window | [R] |
| Expiry | Keep 8 h, 30 days and 120 min idle; let the Super Admin and staff have shorter policies (setting per portal) | [R] |
| 2FA state in session | Add `user_sessions.mfa_verified_at` so sensitive actions can require a recent second factor (step-up) instead of the password only | [R] |
| Logout sync | Server-side revocation already ends the session everywhere. Add `BroadcastChannel('tst-auth')` so other open tabs leave immediately | [R] |
| Gate for static apps | **Production must reproduce the dev proxy gate.** Two equivalent options: **(1)** a small PHP front controller serves the WeSafety shell file after `AuthService` and authorization checks (works on any Apache host); **(2)** nginx `auth_request` to `GET /api/platform/authorize?app=wesafety`. Use one of them; never rely on the shell's own JavaScript | [R], [D] hosting |

### 5.4 Sign-in flow consolidation

* **[R]** Replace the client-side retry (`/api/auth/login`, then `/api/auth/admin-login`) with **one** request.
  * `POST /api/auth/login` with an optional `entry: "admin"`.
  * The server decides the portal: a Super Admin signing in at `/login` is told to use `/admin` without a second
    failed attempt being recorded.
  * This fixes the double-counting (P11-16) and halves the requests.
  * `admin-login` stays as an alias for backward compatibility.
* **[R]** Drive portal routing from data, not code:
  * Replace `PORTAL_ROLES` with `roles.portal IN (…)`, and have the API return `portal` in `/api/auth/me`.
  * React then uses the server's `portal` instead of `portalOf(slug)`.
  * This is what lets new roles (Manager, Support, Finance, Marketing, Employee) sign in without code changes per role.

### 5.5 Where tokens *are* appropriate [R]

| Case | Mechanism |
|---|---|
| LMS single sign-on | Short-lived (≤ 60 s), single-use, audience-bound signed launch assertion created by `GET /api/learner/courses/{code}/launch`. **LTI 1.3** if the LMS supports it (Moodle does), otherwise the vendor's SSO plugin. Depends on the LMS choice [D] |
| WeSafety Worker, **only if** it stays on Cloudflare on another origin [D] | Token exchange: PHP mints a 5-minute JWT (issuer `tst-platform`, audience `wesafety`, subject = platform user id, plus organisation and app grants), signed with a key used only for this. The Worker verifies signature, audience and expiry. Not needed if WeSafety's API is ported to PHP (recommended, §11 stage H) |
| Service-to-service (cron, LMS provisioning) | Existing API keys, encrypted at rest |

### 5.6 Authorization model (RBAC + entitlements + scope)

A request is allowed only if **all** of these hold. The server evaluates them in this order:

1. **Authenticated:** a valid, unrevoked, unexpired session, an active account, no pending password change or 2FA
   enrolment. **[V] exists.**
2. **Portal / session type:** e.g. a Super-Admin-only operation needs `portal = super_admin`. **[V] exists.**
3. **Permission:** `can:<module.action>` from the union of the user's roles' permissions. **[V] for one role**;
   multi-role union is [R].
4. **Application entitlement:** the user (or their organisation) holds access to the application, e.g. `wesafety`,
   `wesafety.iso`, `tst.kpi`. [R]
5. **Scope / ownership:** own records (affiliate, agent, learner; [V] exists in services) and **organisation scope**
   for tenant data. [R]

---

## 6. Proposed database schema [R]

### 6.1 Decision per proposed entity

| Proposed entity | Exists? [V] | Recommendation [R] |
|---|---|---|
| `users` | Yes | **Keep.** Add `email_verified_at DATETIME NULL`. Keep `role_id` as the **primary role** during and after transition (backward compatibility) |
| `roles` | Yes | **Keep.** Extend `portal` ENUM with `customer` (and `employee` if [D] says so). Add `scope ENUM('platform','organization')`, `is_exclusive TINYINT` (Super Admin can't be combined) and `sort_order` |
| `permissions` | Yes (78 used by routes) | **Keep.** Add rows for new modules (applications, organisations, WeSafety areas) |
| `role_permissions` | Yes | **Keep** as is |
| `user_roles` | No | **Add**: multi-role grants (§6.2). Backfill one row per user from `users.role_id` with `is_primary = 1` |
| `user_permissions` | No | **Don't add now.** Per-user overrides make access hard to audit. Model exceptions with an extra role instead. Revisit if a real need appears |
| `user_sessions` | Yes | **Keep.** Add `mfa_verified_at DATETIME NULL` (step-up). Extend `portal` only if a new elevated session type is needed (not planned) |
| `login_attempts` | Yes | **Keep.** Add `reason VARCHAR(30) NULL` (`bad_password`, `mfa_failed`, `throttled`, `inactive`, `wrong_portal`) and `user_agent VARCHAR(255) NULL` for investigations |
| `user_app_access` | No | **Add**, with an `applications` registry and `role_applications` defaults (§6.2) |
| `audit_logs` | **Yes, as `user_activity_logs`** | **Don't create a second table.** Extend `user_activity_logs` with `organization_id BIGINT NULL`, `request_id CHAR(8) NULL` (the error logs already use 8-hex request ids), `outcome ENUM('success','denied','failed') NULL` |
| `password_reset_tokens` | Yes | **Keep** |
| `user_mfa` | Yes | **Keep unchanged** (preserves 2FA) |
| *New:* `email_verification_tokens` | No | **Add**, mirroring `password_reset_tokens` (hashed token, expiry, used_at) |
| *New:* `organizations`, `organization_members` | No | **Add**, required for Customer and WeSafety tenancy (§6.2) |

### 6.2 Proposed DDL (MariaDB 10.4; illustrative, **not a migration**)

```sql
-- Multi-role grants. users.role_id remains the primary role (kept in sync).
CREATE TABLE user_roles (
  id              BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id         BIGINT UNSIGNED NOT NULL,
  role_id         BIGINT UNSIGNED NOT NULL,
  organization_id BIGINT UNSIGNED NULL,          -- set only for organisation-scoped roles
  is_primary      TINYINT(1) NOT NULL DEFAULT 0,
  granted_by      BIGINT UNSIGNED NULL,
  granted_at      DATETIME NOT NULL,
  expires_at      DATETIME NULL,
  revoked_at      DATETIME NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_user_role_org (user_id, role_id, organization_id),
  KEY idx_user_roles_role (role_id),
  CONSTRAINT fk_ur_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE,
  CONSTRAINT fk_ur_role FOREIGN KEY (role_id) REFERENCES roles (id) ON DELETE RESTRICT,
  CONSTRAINT fk_ur_granter FOREIGN KEY (granted_by) REFERENCES users (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Application registry (WeSafety modules, TST areas, ISO, LMS ...).
CREATE TABLE applications (
  id           BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  slug         VARCHAR(60)  NOT NULL,            -- e.g. 'wesafety', 'wesafety.iso', 'tst.kpi', 'tst.admin'
  name         VARCHAR(120) NOT NULL,
  audience     ENUM('internal','customer','partner','learner') NOT NULL,
  base_path    VARCHAR(120) NULL,                -- e.g. '/dashboard', '/iso/'
  status       ENUM('active','inactive') NOT NULL DEFAULT 'active',
  created_at   TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_applications_slug (slug)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Default application access per role.
CREATE TABLE role_applications (
  role_id         BIGINT UNSIGNED NOT NULL,
  application_id  BIGINT UNSIGNED NOT NULL,
  PRIMARY KEY (role_id, application_id),
  CONSTRAINT fk_ra_role FOREIGN KEY (role_id) REFERENCES roles (id) ON DELETE CASCADE,
  CONSTRAINT fk_ra_app  FOREIGN KEY (application_id) REFERENCES applications (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Explicit grants and subscription entitlements (per user or per organisation).
CREATE TABLE user_app_access (
  id               BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  application_id   BIGINT UNSIGNED NOT NULL,
  user_id          BIGINT UNSIGNED NULL,         -- exactly one of user_id / organization_id
  organization_id  BIGINT UNSIGNED NULL,
  source           ENUM('manual','subscription','trial') NOT NULL DEFAULT 'manual',
  valid_from       DATETIME NOT NULL,
  valid_to         DATETIME NULL,
  granted_by       BIGINT UNSIGNED NULL,
  revoked_at       DATETIME NULL,
  created_at       TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_uaa_user (user_id, application_id),
  KEY idx_uaa_org (organization_id, application_id),
  CONSTRAINT fk_uaa_app  FOREIGN KEY (application_id) REFERENCES applications (id) ON DELETE CASCADE,
  CONSTRAINT fk_uaa_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE,
  CONSTRAINT chk_uaa_subject CHECK ((user_id IS NULL) <> (organization_id IS NULL))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Tenants: WeSafety customer organisations.
CREATE TABLE organizations (
  id          BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  uuid        CHAR(36) NOT NULL,
  code        VARCHAR(40) NOT NULL,
  name        VARCHAR(180) NOT NULL,
  status      ENUM('active','suspended','inactive') NOT NULL DEFAULT 'active',
  created_by  BIGINT UNSIGNED NULL,
  created_at  TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at  TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_org_uuid (uuid),
  UNIQUE KEY uq_org_code (code)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE organization_members (
  organization_id BIGINT UNSIGNED NOT NULL,
  user_id         BIGINT UNSIGNED NOT NULL,
  member_role     ENUM('org_admin','manager','member','viewer') NOT NULL DEFAULT 'member',
  status          ENUM('active','inactive') NOT NULL DEFAULT 'active',
  created_at      TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (organization_id, user_id),
  KEY idx_om_user (user_id),
  CONSTRAINT fk_om_org  FOREIGN KEY (organization_id) REFERENCES organizations (id) ON DELETE CASCADE,
  CONSTRAINT fk_om_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- E-mail verification (same pattern as password_reset_tokens).
CREATE TABLE email_verification_tokens (
  id          BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id     BIGINT UNSIGNED NOT NULL,
  email       VARCHAR(190) NOT NULL,             -- the address being verified (supports e-mail change)
  token_hash  CHAR(64) NOT NULL,
  expires_at  DATETIME NOT NULL,
  used_at     DATETIME NULL,
  created_at  TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_evt_token (token_hash),
  KEY idx_evt_user (user_id),
  CONSTRAINT fk_evt_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Column additions on existing tables.
ALTER TABLE users              ADD COLUMN email_verified_at DATETIME NULL AFTER email;
ALTER TABLE user_sessions      ADD COLUMN mfa_verified_at DATETIME NULL AFTER last_activity_at;
ALTER TABLE login_attempts     ADD COLUMN reason VARCHAR(30) NULL, ADD COLUMN user_agent VARCHAR(255) NULL;
ALTER TABLE user_activity_logs ADD COLUMN organization_id BIGINT UNSIGNED NULL,
                               ADD COLUMN request_id CHAR(8) NULL,
                               ADD COLUMN outcome ENUM('success','denied','failed') NULL;
ALTER TABLE roles MODIFY portal ENUM('super_admin','admin','sales_agent','affiliate','student','staff','customer') NOT NULL,
                  ADD COLUMN scope ENUM('platform','organization') NOT NULL DEFAULT 'platform',
                  ADD COLUMN is_exclusive TINYINT(1) NOT NULL DEFAULT 0;
```

### 6.3 Migration strategy: expand → migrate → contract

1. **Expand (no behaviour change).**
   * Add the new tables and nullable columns.
   * Backfill `user_roles` from `users.role_id` (`is_primary = 1`).
   * Seed `applications` and `role_applications` to reproduce today's access exactly, e.g. `super_admin` → `wesafety`,
     `tst.*`.
   * Mark all existing users as e-mail-verified, with `email_verified_at = created_at`, so nobody is locked out.
     Flag them as "legacy-verified" in the audit log.
2. **Dual-run (behind flags in `platform_settings`).**
   * The API computes permissions from `user_roles` and compares them with the old single-role result, logging any
     difference.
   * `/api/auth/me` adds `roles[]`, `portal`, `apps[]` and `emailVerified`, alongside the unchanged `role`
     (primary slug).
3. **Switch.** Turn the flags on one at a time: multi-role, entitlements, then e-mail verification enforcement. Each
   switch is reversible by turning its flag off.
4. **Contract (much later).** Keep `users.role_id` as the primary-role mirror permanently. It costs nothing and keeps
   older clients working. Remove nothing that an existing client reads.

**Rules:**
* Migrations run as the least-privileged migration user (never `root`; Phase 1.1 P11-12).
* Back up and run a restore drill before each step.
* Every migration is additive and idempotent (the current migrations follow this style).

---

## 7. Role and permission matrix [R]

### 7.1 Proposed roles

| # | Role | Exists today? [V] | Portal | Modules (default) | Own permission set? | Multiple roles? | Configurable? |
|---|---|---|---|---|---|---|---|
| 1 | **Super Admin** | Yes `super_admin` | WeSafety central dashboard + TST ops pages (`/admin` sign-in) | Everything: platform settings, roles, team, applications, organisations, KPI | No: implicit all (keep) | **No, exclusive.** Use a separate personal account for any other activity | No (protected). 2FA **mandatory** |
| 2 | **Admin** | Yes `admin` | `/admin` | TST operations (today's `admin` defaults) | Yes | + Learner | Yes (Super Admin) |
| 3 | **Manager** | **No.** Merged into `admin` ("Admin / Manager") | `/admin` | Proposed: Admin's view and approve rights without delete, refunds or settings | Yes (new role row) | + Learner | Yes. **[D]**: separate role, or keep merged? |
| 4 | **Support** | Yes `support`, but **can't sign in** | `/admin`, menu filtered by permission | students ve, orders v, enrollments ve, support vce | Yes | + Finance, + Marketing, + Learner | Yes |
| 5 | **Finance** | Yes `finance`, **can't sign in** | `/admin` | orders v, payments vc, commissions ve, wallets v, payouts vce, transactions v, financial_reports v | Yes | + Support, + Learner. **Not** with Affiliate or Sales Agent (segregation of duties: approving own payouts) | Yes |
| 6 | **Marketing** | Yes `marketing`, **can't sign in** | `/admin` | affiliates vce, referrals ve, campaigns vced, reports v, materials, announcements | Yes | + Support, + Learner. **Not** with Affiliate | Yes |
| 7 | **Employee** | **No** | **[D]**: either internal staff with minimal TST access (`/admin`: profile, notifications, help, KPI self-view) or a WeSafety workforce member (organisation-scoped: surveys, observations, training) | Minimal | Yes | + Learner | Yes |
| 8 | **Customer** | **No.** TST "customer" = learner; WeSafety "customer" = client organisation users (client-side only) | WeSafety customer workspace (organisation-scoped) | WeSafety applications the organisation is entitled to; **never** internal KPI or TST operations | Yes + organisation scope + app entitlement | + Learner | Organisation admins manage their members; permission sets defined by TST [D] |
| 9 | **Affiliate** | Yes | `/affiliate` | Own referrals, links, campaigns, commissions, wallet, payouts, materials | Ownership-based (keep) | + Learner. **Not** with staff financial or marketing roles | Portal features fixed; materials and campaigns by Marketing |
| 10 | **Sales Agent** | Yes | `/sales-agent` | Leads, CRM customers, orders, enrolments, targets, own wallet | Yes (14) + own scope | + Learner. **Not** with Finance | Yes |
| 11 | **Learner** | Yes `student` (keep slug; label "Learner") | `/student` | Own courses, enrolments, orders, payments, certificates, loyalty, referrals, LMS launch | Ownership-based | Combines with any non-exclusive role | Fixed |

### 7.2 Multi-role rules [R]

* **Permissions** are the **union** across active `user_roles`. Organisation-scoped roles apply only within their
  organisation.
* **Portal:** the primary role's portal is the landing page. A **portal switcher** lists the other portals the user's
  roles allow. Example: Affiliate + Learner switches between `/affiliate` and `/student` with the same session.
* **Exclusive:** `super_admin` can't be combined with any role.
* **Segregation of duties** is enforced on grant, server-side, as a deny-list of role pairs:
  * Finance × Affiliate
  * Finance × Sales Agent
  * Marketing × Affiliate
* **Who may grant:**
  * Platform roles: Super Admin only (`team.edit`, `roles.edit` today), never self-grant.
  * Organisation roles: Super Admin, or that organisation's `org_admin`, but only `member`, `viewer` and `manager`
    inside their own organisation.

### 7.3 Application access matrix (proposed defaults, `role_applications`)

| Application → / Role ↓ | Website | TST Admin (`/admin`) | TST Super Admin pages | WeSafety shell (internal) | WeSafety customer apps | ISO portal | KPI | Affiliate | Sales | Learner | LMS |
|---|---|---|---|---|---|---|---|---|---|---|---|
| Super Admin | ✓ | — (uses SA pages) | ✓ | ✓ | ✓ (all organisations) | ✓ | ✓ | view as | view as | view as | admin |
| Admin / Manager | ✓ | ✓ | — | [D] | — | [D] | — | — | — | — | — |
| Support / Finance / Marketing | ✓ | ✓ (by permission) | — | — | — | — | — | — | — | — | — |
| Employee | ✓ | [D] | — | [D] | [D] | — | — | — | — | — | — |
| Customer | ✓ | — | — | — | ✓ (entitled, own organisation) | ✓ if entitled | **✗ never** | — | — | — | — |
| Affiliate | ✓ | — | — | — | — | — | — | ✓ | — | — | — |
| Sales Agent | ✓ | — | — | — | — | — | — | — | ✓ | — | — |
| Learner | ✓ | — | — | — | — | — | — | — | — | ✓ | ✓ (launch) |

"view as" here means read-only impersonation, which is **not implemented** and would need its own audited design [D].
WeSafety's client-side "Demo: view as" must be removed once real accounts exist.

---

## 8. Authentication flow diagrams

### 8.1 Current: sign-in with optional 2FA [V]

```mermaid
sequenceDiagram
  participant U as User (browser)
  participant R as React /login or /admin
  participant A as PHP API
  participant D as MySQL
  U->>R: e-mail, password, (2FA code)
  R->>A: POST /api/auth/login  (or /admin-login)
  A->>D: throttle check (login_attempts)
  A->>D: find user, password_verify (dummy hash if unknown)
  A->>A: portal rules, account status, affiliate status
  A->>D: lock user row, re-verify, MFA verify (user_mfa)
  alt MFA required and code missing or wrong
    A-->>R: 428 mfa_required / 401 mfa_invalid
  else success
    A->>D: revoke this browser's old session, insert user_sessions (hashes)
    A->>D: user_activity_logs auth.login
    A-->>R: 200 user + Set-Cookie tst_session (HttpOnly), tst_csrf
    R->>R: store display copy, route to portal home
  end
```

### 8.2 Proposed: one sign-in for every role, with server-chosen portal [R]

```mermaid
sequenceDiagram
  participant U as Browser
  participant R as React /login
  participant A as PHP API
  U->>R: credentials
  R->>A: POST /api/auth/login {entry: "common"}
  alt account is Super Admin
    A-->>R: 409 use_admin_entry (no failed attempt recorded)
    R->>U: "Use the administrator sign-in"
  else valid, not verified and policy requires verification
    A-->>R: 403 email_unverified (offer resend)
  else success
    A-->>R: user {role, roles[], portal, apps[], emailVerified} + cookies
    R->>U: land on primary portal, portal switcher if roles[] > 1
  end
```

### 8.3 Proposed: opening a gated application (production gate) [R]

```mermaid
sequenceDiagram
  participant U as Browser
  participant P as Reverse proxy / PHP front controller
  participant A as PHP API (authorize)
  U->>P: GET /dashboard (cookie)
  P->>A: authorize(session, app = wesafety)
  A->>A: session valid? user active? no forced password or 2FA setup?
  A->>A: entitlement: role_applications or user_app_access (user or organisation)
  alt allowed
    A-->>P: allow + {user id, organisation, grants}
    P-->>U: WeSafety shell (no-store, X-Frame-Options DENY)
  else not signed in
    P-->>U: 302 /login
  else signed in, not entitled
    P-->>U: 403 page "No access to this application"
  end
```

### 8.4 Logout and revocation propagation [V] + [R]

```mermaid
sequenceDiagram
  participant T1 as Tab 1 (any portal)
  participant T2 as Tab 2 (other portal)
  participant A as PHP API
  T1->>A: POST /api/auth/logout (X-CSRF-Token)
  A->>A: user_sessions.revoked_at = now, clear cookies
  A-->>T1: 200
  T1-->>T2: BroadcastChannel "logged-out" [R]
  T2->>T2: clear display copy, go to /login
  Note over T2,A: Without the broadcast [V]: T2's next API call gets 401,<br/>or the WeSafety bridge notices within 60 s or on focus
```

The same server-side revocation already applies [V] to:
* password change (other sessions)
* password reset (all sessions)
* 2FA enrol, disable or rotate (other sessions)
* administrator deactivation, suspension or reset (all sessions)
* "sign out other devices"

### 8.5 Password reset across applications [V]

```mermaid
sequenceDiagram
  participant U as User
  participant A as PHP API
  participant M as Mail outbox
  U->>A: POST /api/auth/forgot-password {email}
  A->>A: per-network throttle, same answer whether or not the account exists
  A->>M: link /reset-password?token=... (30 min, single use, stored hashed)
  U->>A: POST /api/auth/reset-password {token, password, confirm}
  A->>A: validate token and policy, set hash, invalidate all tokens
  A->>A: revoke ALL sessions, audit log
  A-->>U: signInPath: /admin (Super Admin) or /login (everyone else)
```

### 8.6 Proposed: e-mail verification [R]

```mermaid
sequenceDiagram
  participant U as User
  participant A as PHP API
  participant M as Mail outbox
  U->>A: POST /api/auth/register (or staff creates account / e-mail change)
  A->>A: create user, email_verified_at = NULL
  A->>M: verification link (24 h, single use, hashed in email_verification_tokens)
  U->>A: POST /api/auth/verify-email {token}
  A->>A: token valid and e-mail unchanged -> set email_verified_at, audit log
  Note over A: Enforcement per role is a setting [D]:<br/>e.g. learners may sign in but can't buy or enrol until verified,<br/>affiliates and customers must verify before sign-in.
  U->>A: POST /api/auth/verify-email/resend (throttled, generic answer)
```

### 8.7 LMS launch: today [V] and proposed SSO [R]

```mermaid
sequenceDiagram
  participant L as Learner (signed in)
  participant A as PHP API
  participant X as External LMS
  L->>A: GET /api/learner/courses/{code}/launch
  A->>A: enrolment state ready? (today [V])
  A-->>L: {url} -> learner signs in at the LMS separately (today [V])
  Note over L,X: Proposed [R]: A returns an LTI 1.3 / vendor-SSO launch<br/>(signed, 60 s, single use, audience = LMS),<br/>X validates and opens the course already signed in
```

---

## 9. Migration and backward-compatibility strategy [R]

| Area | Compatibility rule |
|---|---|
| API contract | `GET /api/auth/me` keeps every existing field (`role` = primary slug, `permissions`, `session.portal`, …). New fields are added, never renamed: `roles[]`, `portal`, `apps[]`, `emailVerified`, `organization` |
| Endpoints | `POST /api/auth/admin-login` stays as an alias of `login` with `entry=admin`. All existing routes and middleware strings (`auth`, `auth:super_admin`, `can:`) keep their meaning |
| Role slugs | Keep `student` (display "Learner"), `admin` (display "Admin / Manager" until Manager is decided) |
| Cookies | Keep `tst_session` / `tst_csrf`. Any rename (e.g. to `__Host-`) accepts both names for one full session lifetime (30 days) |
| React | Portals keep working unchanged while the flags are off. `portalOf()` falls back to the server's `portal` field when present |
| WeSafety | Phase-in: **(1)** gate in production; **(2)** replace "Demo: view as" with the real signed-in user (from `/api/auth/me`) behind a flag; **(3)** move data from browser storage to the server per organisation, with a one-time export/import tool so existing browser data isn't lost |
| Accounts | No automatic merging by e-mail. A linking procedure (verified e-mail + Super Admin approval) is used for WeSafety users who also exist in TST [D] |
| Flags | Stored in `platform_settings` and audited: `auth.multiRole`, `auth.entitlements`, `auth.emailVerification.enforce`, `auth.wesafetyIdentity` |
| Rollback | Each stage is reversible by flag. Schema is additive, so rolling back code never needs a down-migration |
| Testing | Extend `scripts/test-security-phase1.cjs` and `scripts/test-security.cjs` per stage: cross-role, cross-organisation, entitlement denial, verification enforcement, portal switching, revocation |

---

## 10. Security considerations

| Requirement (brief §7) | How the design meets it | Status |
|---|---|---|
| Backend authorization, not React | Unchanged principle: middleware + service checks. New entitlement and organisation checks go into the API and the production gate, never only into React or WeSafety JS | [V] today, [R] for new layers |
| Prevent privilege escalation | Only the Super Admin grants platform roles. The protected and exclusive Super Admin role. Segregation-of-duties deny-list enforced on grant. No self-grant. Organisation admins limited to their own organisation's member roles. Every grant and revoke audited. Mass-assignment protection stays (Phase 1.1 tests prove sign-up ignores `role` and `role_id`) | [R] |
| Prevent cross-tenant access | `organization_id` on tenant data. A single query helper in the API that always adds the caller's organisation scope. Super Admin cross-organisation access is explicit and logged. Automated tests try every tenant endpoint with another organisation's IDs. **Note:** WeSafety tenant data is browser-only today, so isolation becomes real only once it moves server-side (stage H) | [R] |
| Secure session cookies | HttpOnly, SameSite, `Secure` forced in production (Phase 1.1), 256-bit opaque tokens hashed at rest. Add the `__Host-` prefix and per-portal lifetimes | [V] + [R] |
| Protect sensitive endpoints | Super-Admin-only routes need an elevated session. Add **step-up** (recent 2FA via `mfa_verified_at`) for role, permission, entitlement and payout operations | [V] + [R] |
| Audit logging | Existing `user_activity_logs` covers authentication events. Add role, app and organisation grant events, `outcome` (denied attempts) and `request_id` | [V] + [R] |
| No exposure of passwords or tokens | Tokens are only ever stored hashed (sessions, reset, verification). Single-use tokens in URLs only for reset and verification links. Session tokens never in URLs or JSON. `zend.exception_ignore_args` is on (Phase 1.1). No JWT in browser storage | [V] + [R] |
| Preserve 2FA | `MfaService`, `MfaCrypto`, `MfaPolicy` and `user_mfa` unchanged. Recommend **mandatory** 2FA for Super Admin and staff (today a setting that defaults to off). Requires `MFA_ENCRYPTION_KEY` in every environment (absent from the current dev `.env`) | [V] + [R] |
| Phase 1.1 findings to resolve first | **P11-11:** gate or remove `/learner/`, decide `/iso`, `/v42`, `/customers`. **P11-10:** keep the repository out of Apache's web root. **P11-13:** set `TRUSTED_PROXY` (per-IP throttling). **P11-12:** least-privileged DB user. **P11-16:** single login call (§5.4). **Credential rotation checklist** | Required before go-live |

---

## 11. Implementation tasks in smaller phases [R]

Each stage is independently shippable, starts behind a flag and ends with automated tests. **Stage A is the proposed
Phase 1.3.**

| Stage | Scope | Depends on | Est. hours |
|---|---|---|---|
| **A. Foundations (proposed Phase 1.3)** | Data-driven portal routing (`roles.portal` replaces `PORTAL_ROLES`); API returns `portal`; React uses it; Support, Finance and Marketing can sign in to `/admin` with permission-filtered navigation; single login call with `entry` (fixes P11-16); tests | — | 28–40 |
| **B. Production gate and public-surface clean-up** | PHP front controller (or `auth_request`) for the WeSafety shell; remove or gate `/learner/`; apply decisions for `/iso`, `/v42`, `/customers` and the WeSafety data folders; tests | [D] hosting; [D] public surfaces | 20–32 |
| **C. E-mail verification** | Schema, endpoints (verify, resend), mail template, React screens, per-role enforcement setting, legacy backfill, tests | [D] enforcement policy | 24–36 |
| **D. Session and 2FA hardening** | `mfa_verified_at` step-up for sensitive operations; mandatory 2FA policy for Super Admin and staff; BroadcastChannel logout; `login_attempts.reason`; audit enrichment; `__Host-` cookie option; `TRUSTED_PROXY` | Phase 1.1 items | 24–36 |
| **E. Multi-role** | `user_roles`, primary-role mirror, permission union, segregation-of-duties rules, portal switcher, admin UI for grants, backfill, dual-run comparison, tests | A | 48–72 |
| **F. New roles** | Manager, Employee, Customer role rows, default permissions, portal mapping, UI labels | A, E; [D] definitions | 12–24 |
| **G. Application registry and entitlements** | `applications`, `role_applications`, `user_app_access`, `/api/platform/apps`, gate uses entitlements, WeSafety app launcher reads server data, KPI excluded for customers, tests | B, E | 36–56 |
| **H. Organisations and WeSafety identity** | `organizations`, `organization_members`, organisation scope helper. Replace "Demo: view as" with the real user. Port WeSafety's culture and customer API (~1,600 lines of JS in `apps/wesafety/lib`) to PHP/MySQL under `/api/wesafety/*` with organisation scoping, plus a browser-data export/import tool. Cross-tenant tests | G; [D] keep Worker vs port | 120–180 |
| **I. LMS single sign-on** | LTI 1.3 or vendor SSO launch, provider adapter, tests | [D] LMS vendor | 24–60 |
| **QA, regression and documentation** | Full regression of the existing portals per stage, security suites, runbooks | all | 40–60 |
| **Total** | | | **376–596 hours** |

The ranges are wide where decisions are still open (H, I). Stages A–D (96–144 h) deliver a hardened, centralized TST
sign-in for all existing roles plus a production-safe WeSafety gate, with no new tables except e-mail verification.

---

## 12. Dependencies and business decisions required

| # | Decision | Needed before | Options / note |
|---|---|---|---|
| D1 | **Production hosting topology** | B | One domain with paths (simplest, recommended), or subdomains of one domain (needs `COOKIE_DOMAIN`). Apache (PHP front-controller gate) vs nginx (`auth_request`) |
| D2 | **Public status** of `/iso/`, `/v42/`, `/customers/`, `/learner/` and the WeSafety data folders (incl. `customer-plans/*.docx`) | B | Remove, keep as clearly labelled demos with demo data only, or gate behind sign-in and entitlement |
| D3 | **Manager**: separate role or keep merged with Admin? | F | Separate role recommended if its rights differ (no delete, refunds or settings) |
| D4 | **Employee**: who is it? | F | Internal TST staff with minimal access, or WeSafety customer workforce (organisation-scoped) |
| D5 | **Customer**: WeSafety client-organisation user, distinct from Learner? Subscription and entitlement model? Payment workflow? | F, G, H | Recommended: Customer = organisation user; entitlements per organisation |
| D6 | **Multi-role policy** and segregation-of-duties pairs | E | Proposed list in §7.2 |
| D7 | **E-mail verification enforcement** per role | C | e.g. Affiliate and Customer must verify before sign-in; Learner before purchase or enrolment; staff verified by invitation acceptance |
| D8 | **2FA policy** | D | Mandatory for Super Admin and all staff (recommended) |
| D9 | **WeSafety backend**: port to PHP/MySQL or keep the Cloudflare Worker + D1? | H | Port recommended (one identity, one database, no token exchange). Keeping the Worker requires token exchange (§5.5) and a second data store |
| D10 | **LMS vendor and SSO method** | I | LTI 1.3 (Moodle supports it) or vendor plugin |
| D11 | **Account linking** for people who exist in both WeSafety and TST | H | Verified-e-mail + Super Admin approval; never automatic |
| D12 | **Super Admin "view as"** (impersonation) | G | If wanted: read-only, time-boxed, fully audited, visible banner |
| D13 | **Phase 1.1 open items**: credential rotation, MySQL root, Apache web root, `TRUSTED_PROXY` | Before go-live | See Phase 1.1 report §8–9 |

---

## 13. Estimated development hours

| Stage | Hours (low–high) | Confidence |
|---|---|---|
| A. Foundations | 28–40 | High |
| B. Production gate and public-surface clean-up | 20–32 | Medium (hosting) |
| C. E-mail verification | 24–36 | High |
| D. Session and 2FA hardening | 24–36 | High |
| E. Multi-role | 48–72 | Medium |
| F. New roles | 12–24 | Medium (definitions) |
| G. Application registry and entitlements | 36–56 | Medium |
| H. Organisations and WeSafety identity + API port | 120–180 | Low (largest unknown: WeSafety data model and migration of browser data) |
| I. LMS single sign-on | 24–60 | Low (vendor) |
| QA, regression, documentation | 40–60 | Medium |
| **Total** | **376–596** | |

These estimates assume one engineer familiar with this codebase. They include writing automated tests and exclude
UI design work, content and translation, and production infrastructure setup.

---

## Verification notes

* Every [V] statement was checked against source code in this workspace on 18 December 2026. Key files:
  * PHP API: `routes/api.php`, `AuthService.php`, `AuthMiddleware.php`, `PermissionMiddleware.php`,
    `CsrfMiddleware.php`, `MfaService.php`, `MfaPolicy.php`, `PasswordResetService.php`, `AccountService.php`,
    `config/app.php`, `Helpers/Cookie.php`, migrations `001`–`027`, `DatabaseSeeder.php`, `Services/Lms/*`
  * React: `src/lib/*Auth.ts`, `src/api/auth.ts`, `src/components/auth/ApiSessionSync.tsx`,
    `src/components/layout/SuperAdminGate.tsx`, `src/routes/*`
  * WeSafety: `public/index.html`, `learner/`, `iso/`, `v42/`, `customers/`, `shared-customers.js`,
    `wesafety-platform-integrated.js`, `app/api/*`, `lib/culture-access.mjs`, `lib/customer-service.mjs`
  * Website: `local-server.cjs`, `server/moodle-client.mjs`
* Route statistics come from loading `routes/api.php` into a recording router (read-only).
* **Not done in this phase:** no servers were started and no database was queried; the schema comes from the
  migration files. No browser testing. Runtime behaviour cited here comes from the Phase 1.1 executed test runs.
* No application code, migrations, databases, credentials or deployments were changed. The only file created is this
  report.

---

## Status

### **PASS WITH WARNINGS**

The audit is complete and the plan is implementable on the existing PHP/MySQL/React stack without new infrastructure.
The warnings:

1. **WeSafety has no real authentication of its own.** Its only protection is the Super Admin gate, which exists only
   in the development proxy. Three copies are anonymous, and all its data is browser-local.
2. **Several roles in the brief don't exist.** Manager, Employee and Customer are missing, and Support, Finance and
   Marketing exist but can't sign in.
3. **E-mail verification is not implemented.** The UI field is a hard-coded draft.
4. **Stages F–I depend on business decisions D1–D13.** Stages A–D can start without them, apart from D1 and D2 for
   stage B.

**Phase 1.3 has not been started. Awaiting approval.**
