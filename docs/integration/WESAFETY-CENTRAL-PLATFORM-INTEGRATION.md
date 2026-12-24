# WeSafety as the TST Central Platform — Integration Handoff

## Owner-approved target

1. The TST public website remains the public marketing/catalogue frontend.
2. WeSafety is the main authenticated dashboard and the global Super Admin starting point.
3. The existing TST application is integrated as an application/module inside WeSafety. Its existing PHP API and MySQL database are preserved initially.
4. Super Admin has platform-wide access across WeSafety and TST applications.
5. Other users see only applications and operations permitted by their assigned roles. Internal KPI features are not exposed to ordinary customers.

## What the source archives actually contain

### WeSafety (`apps/wesafety/`)

- Next.js 16 / React 19 source using Vinext and Vite.
- The `app/page.tsx` page is currently only a small landing page linking to `/index.html`.
- The main WeSafety workspace UI is currently delivered from `public/index.html` with a large set of supporting scripts in `public/`.
- The culture API route at `app/api/culture/[[...path]]/route.ts` calls `handleCultureRequest()` with a Cloudflare Worker environment and `getChatGPTUser()`.
- A separate customer route exists at `app/api/customers/route.ts`.
- The app uses a Cloudflare D1 / Drizzle-oriented data layer. This is not the same database/API arrangement as the TST PHP/MySQL application.
- The source handoff's QA report records two failing tests and says a full production build and browser QA were not performed. These need to be resolved/verified before production use.

### TST application (`apps/platform/`)

- React/Vite/TanStack application.
- PHP 8 REST API using PDO and MySQL.
- It is broader than a KPI-only application: partner, affiliate, sales, education, learner, wallet, commission, order and administrative modules are present.
- KPI must be scoped by auditing the actual routes, permissions and API endpoints. Do not copy the entire platform into a KPI-only module.

### TST public website (`apps/website/`)

- Existing website source and generated `dist/` output are retained.
- Its local unified server currently proxies `/api/*` to the TST PHP API and several app paths (including `/dashboard`) to the TST Vite server. That routing must be deliberately changed during implementation because `/dashboard` is intended to become the WeSafety main dashboard.
- The website's existing static output should not be used as the authenticated application shell.

## Why a blind merge is unsafe

The two applications do not currently share an authentication contract:

- TST has its own PHP API authentication/session and role/permission implementation.
- WeSafety's current source uses ChatGPT workspace identity helpers in its culture route and Cloudflare Worker bindings.
- WeSafety's D1 data layer and TST's MySQL/PDO data layer are separate.
- Existing routes such as `/dashboard` overlap. The current TST reverse proxy sends `/dashboard` to the TST Vite frontend, but the target requires WeSafety to own the main dashboard route.
- The WeSafety root route is not itself the full workspace UI; it currently links to `/index.html`. The large actual UI is under `public/`.

Combining files or changing the proxy alone would not create SSO, global authorization, or a functional Super Admin.

## Required implementation sequence

### Stage 1 — Baseline and route inventory

- Record hashes/backups of all three source folders.
- Run the existing WeSafety test suite and build; triage the two failures already listed in `apps/wesafety/QA_EXPORT.md`.
- Run TST frontend/API tests and record baseline results.
- Inventory all WeSafety pages, API handlers, D1 tables, TST routes, PHP endpoints, MySQL tables and roles.
- Mark the exact KPI routes and employee-only permissions.

Acceptance: a route/API/database map and baseline test report exist before code changes.

### Stage 2 — Define the central identity contract

Create a platform identity model and documented token/session contract before wiring the applications together.

Required fields include a stable platform user ID, status, identity provider, and role/application grants. Map existing TST users and WeSafety users without silently merging accounts by email alone. Define account linking and duplicate/conflict handling.

Super Admin must be a platform-level grant checked server-side by every protected service. Do not rely on client-side sidebar visibility.

Acceptance: one documented login/SSO flow, token issuer/audience/expiry/revocation rules, account mapping and authorization matrix.

### Stage 3 — Establish WeSafety as the shell

- Preserve WeSafety's current design system and existing module behavior.
- Bring the existing `public/index.html` workspace UI under the authenticated dashboard entry route, rather than replacing it with a new dashboard design.
- Add platform-level navigation and a Super Admin area using the WeSafety visual system.
- Keep existing WeSafety module routes and assets working.
- Resolve the route collision: WeSafety owns the main `/dashboard` route; TST application routes are namespaced under a deliberate route prefix or loaded through a supported application mount.
- Avoid iframe-based integration as the final design unless a technical constraint requires it and SSO, navigation, accessibility and responsive behavior are verified.

Acceptance: WeSafety is the visible central dashboard and all current WeSafety workflows still pass regression tests.

### Stage 4 — Integrate TST as an internal application

- Mount TST application navigation/pages within the central platform.
- Preserve the PHP API and MySQL schema initially.
- Implement a server-to-server or signed-token trust contract; the TST API must independently validate identity and permissions.
- Map TST roles to platform roles and grants.
- Expose KPI to authorized TST employees/admins only.
- Keep affiliate, sales, learner, partner and education modules available only where explicitly granted.
- Do not duplicate user, course, order or KPI data into D1 without a migration and source-of-truth decision.

Acceptance: an authorized employee can access KPI from WeSafety, while a customer cannot access internal KPI endpoints by changing a URL or API request.

### Stage 5 — Website and customer application access

- Keep the TST website public.
- Route its Login action to the central login.
- Connect customer registration and subscriptions only after the subscription/entitlement service and verified payment workflow are specified.
- Customer app visibility is driven by server-validated entitlements.
- Internal KPI remains excluded from the customer app catalogue.

Acceptance: website → central login → authorized customer application flow works end-to-end.

### Stage 6 — Security, regression and release

Test direct API access, cross-role access, cross-tenant access, session expiry, logout/revocation, CSRF protections where cookie sessions are used, token audience/issuer validation, upload authorization, audit trails, route fallback, and all existing WeSafety/TST workflows.

Acceptance: regression tests pass, no known cross-application authorization bypass remains, backups and rollback are tested, and production configuration is documented.

## Routing proposal (not yet implemented)

- `/` — TST public website.
- `/login` — central login.
- `/dashboard` — WeSafety central dashboard.
- `/admin` — platform Super Admin area (global).
- `/apps/tst/...` — TST application mount; exact route prefix depends on router compatibility.
- `/api/platform/...` — central identity and platform APIs.
- `/api/tst/...` — TST PHP API mount or proxy.
- `/api/wesafety/...` — WeSafety API routes.

These are target route names, not a claim that they are already wired or operational.

## Database and service boundary recommendation

Keep WeSafety D1 and TST MySQL separate at first. Introduce a central identity/entitlement service and explicit APIs. Only consolidate business databases after schema mapping, data ownership, migration rehearsal, reconciliation and rollback plans are approved.

## Delivery limitations of this handoff

This package preserves the supplied source trees and records the implementation plan. It does not yet implement a working global Super Admin, SSO, unified routing, application mounting, subscription billing, or database synchronization. Those require code-level changes and end-to-end tests; they must not be represented as complete based only on copying the source folders.
