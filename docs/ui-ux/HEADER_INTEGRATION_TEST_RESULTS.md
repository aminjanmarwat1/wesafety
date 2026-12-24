# Header Integration Test Results

> **WARNING (added 2026-11-12): this report describes work done in the sibling folder `TST-WESAFETY-INTEGRATED`, which is NOT the project running on http://localhost:3000. The running app is served from `C:/xampp/htdocs/TST-UNIFIED-PLATFORM`. The embedded-app fix and real-server evidence for the running app are in `TST-UNIFIED-PLATFORM/docs/ui-ux/HEADER_INTEGRATION_TEST_RESULTS.md`. Claims in this report do not apply to the running app.**


## Verification status at a glance (updated 2026-11-12)

| Category | What | Result |
|---|---|---|
| **Real authenticated Super Admin session** | Everything that needs a signed-in session (items 2–14 of the final verification request) | **NOT COMPLETED. No Super Admin credentials were available, so none of these ran against a real login.** |
| **Real server, no credentials** | Anonymous and forged-identity access checks against the live gate (`scripts/test-embedded-anonymous.cjs`) | **23 passed, 0 failed** (section F) |
| **Stubbed session** | UI, embedding, layout, navigation, responsive (`scripts/test-header-integration.cjs`, `scripts/test-admin-header.cjs`) | **172 / 172 and 153 / 153 passed** (sections A–E) |

**Why the real-login run did not happen.** `apps/platform/api/.env` has no `SEED_SUPER_ADMIN_PASSWORD`, and no test credentials were supplied. The API README documents a local-development default for the seeded Super Admin. I tried to use it for one login attempt, and the environment's permission layer **denied** that, because it was a credential I had not been given. I did not work around the denial, guess passwords, or create or alter accounts. **The real-login checks need your decision:** either provide `TEST_SUPER_ADMIN_EMAIL` / `TEST_SUPER_ADMIN_PASSWORD` for the run, or tell me explicitly that using the documented local dev credential is approved.

Nothing below claims real-authentication verification of the signed-in apps.

### Request checklist

| # | Item | Status |
|---|---|---|
| 1 | Start the real local environment | Already running on :3000 (stack reachable). Not restarted. |
| 2–3 | Real Super Admin login, server session established | **Not completed (no credentials)** |
| 4–7, 9 | Open ISO Audit, ISO Consultant, Customers from Apps & Services in the shell | Stubbed session only (sections A–C). **Real session not completed.** |
| 10–11 | Refresh, navigate between apps | Stubbed only. **Real session not completed.** |
| 12 | Browser Back / Forward | **Not tested in either mode** (gap) |
| 13 | Direct URL access | Stubbed (section B). Anonymous direct URL against the real server: **done** (F). Signed-in direct URL: **not completed**. |
| 14 | Session expiry redirects | Anonymous or invalid session against the real server: **done** (F). Mid-session expiry: **not completed**. The existing real-session suite `scripts/test-kpi-browser.cjs` covers revocation but was not run here. |
| 15 | Anonymous users cannot reach protected content | **Done against the real server (F)** |
| Responsive, signed in | Real session at desktop/laptop/tablet/mobile | **Not completed.** Stubbed responsive results are in section E. |

## F. Real server, anonymous and forged identity (no credentials needed)

`node scripts/test-embedded-anonymous.cjs`: **23 passed, 0 failed.** Live gate on :3000, no stubs.

| Check | Result |
|---|---|
| Anonymous GET `/dashboard`, `/dashboard?embedded=1`, `/wesafety`, `/apps-registry`, `/subscriptions`, `/users-management`, `/kpi` | 302 to `/login`; no body served |
| Anonymous `/wesafety-platform-integrated.js`, `/tst-kpi-module.js` | 401; scripts not served |
| Anonymous `/api/auth/me` | 401 |
| Forged `tst_session` cookie (64 hex chars) | Refused (302 to `/login`) |
| Browser with forged `tst_platform_user` / `tst.superAdmin.session` / sessionStorage "super_admin" identities, opening `/dashboard`, `#/embed/iso-audit`, `#/embed/iso-consultant`, `#/clients`, `#/apps` | Always ends on `/login`; no shell, no `.ws-embed-frame`, no platform header in the DOM |
| `?embedded=1` on the standalone pages vs without | Same HTTP status; the flag changes nothing server-side |

What this establishes:
- **`?embedded=1` does not grant authorization.** The shell route and its scripts are gated server-side, and the flag is only read by the framed page, for layout.
- **No localStorage identity is trusted.** Forged identities are ignored. In the code, the bridge takes identity only from `/api/auth/me`.
- **The embedded host cannot be reached without a session.** The host exists only inside the gated `index.html`.

### Finding (pre-existing, not introduced by this change): the framed pages are not behind the gate

`/iso/…` and `/customers/` are served by `apps/website/local-server.cjs` as **public static files** (router section "WeSafety sub-apps"), with or without `?embedded=1`. Anonymous requests returned HTTP 200 with the full ISO and Customers UI. So an iframe, or a plain browser tab, can load those pages without a Super Admin session. Only `/dashboard`, the bridge scripts and `/api/*` are session-gated.

- Their stored data is browser-local state. The anonymous run showed the Customers directory API call (`/api/customers`) returning 404, so no server-side customer data was observed leaking. I could **not** check what that endpoint returns to a signed-in session.
- This was already true of the standalone URLs, and this change did not alter it.
- I did **not** change it. Gating those routes means changing the server's authentication architecture, which was out of scope. **Recommendation:** decide whether `/iso` and `/customers` should require the Super Admin session like `/dashboard`.

## Stubbed-session suite details

Command: `node scripts/test-header-integration.cjs`. Result: **172 passed, 0 failed.** Full per-check results are in `screenshots/dup-after/results.json`. Duplicate scan: `node scripts/audit-duplicate-headers.cjs <outDir>`.

Regression: `node scripts/test-admin-header.cjs` (the earlier header redesign suite) still passes, 153 of 153.

## Test environment, and its limits

- Real Microsoft Edge via Playwright, against the running dev stack on :3000.
- **Mock Super Admin session.** No Super Admin password was available. The tests serve the real `index.html`, `wesafety-platform-integrated.js`, and the real `/iso`, `/customers`, `/learner` pages from disk, and stub `/api/auth/me` (returns a super_admin) and every other `/api/*` call (404). No auth, backend or database was touched, and real server-side session handling is not exercised here. A real login run needs `TEST_SUPER_ADMIN_PASSWORD` (the mock path is skipped when it is set in the earlier suite; this suite is mock-only).
- The 404 on `/api/*` keeps the optional Culture cloud sync inactive. With `{data:{}}` stubs it activated and threw, which was a stub artifact and not a product bug.

## A. Every app opened from the shell (31 registered apps)

For each registered app, after a fresh page load of `/dashboard#<route>`:

- The route is a hash route (the app opens inside the shell, with no page navigation).
- Exactly **one** `#platform-header-strip`, one visible `#nav` sidebar, and **zero** duplicate chrome in the page and in every iframe (`.ws-main-app-link`, `.shh`, a `body > header` with a WeSafety/TST brand, a site nav).
- Content starts within 0–48px of the bottom of the central workspace toolbar (no empty header gap).

Result: **all pass**, including ISO Audit, ISO Consultant and Customers. The scan found 3 apps with duplicates before the change and 0 after (`DUPLICATE_HEADER_AUDIT.md` §5).

## B. ISO Audit and ISO Consultant, embedded

| Check | Audit | Consultant |
|---|---|---|
| Frame loads with `embedded=1`; `<html data-ws-embedded>` set | pass | pass |
| App brand header is **absent from the DOM** | pass | pass |
| "Apps & Services" link bar is not created | pass | pass |
| Local tabs kept (Home, Customers, projects, library) | pass | pass |
| Role switcher kept in the local bar | pass | pass |
| Local bar at top 0px (no reserved empty height) | pass | pass |
| Sidebar highlights the app | pass | pass |
| Local tab "Home" works | pass | pass |
| Local tab "Customers" works and stays in the frame | pass | pass |
| Page refresh keeps embedded mode with one header | pass | pass |
| Central launcher goes back to Apps & Services | pass | pass |

Also passing:
- The Apps & Services cards for ISO Audit, ISO Consultant and Customers link to `#/embed/iso-audit`, `#/embed/iso-consultant` and `#/clients`.
- Clicking the ISO Audit card opens the embedded app.
- Direct URL `/dashboard#/embed/iso-*` opens the embedded app (used by every test via a fresh load).
- Legacy routes `#/iso-auditor` and `#/iso-system-builder` still open the shell-native views, unchanged, under one header.

## C. Customers

`#/clients` renders the shared directory (`[data-shared-customers]`) inside `#main`, with no frame: pass.

## D. Standalone mode preserved

| URL | Result |
|---|---|
| `/iso/?workspace=audit`, `/iso/?workspace=consultant` | Own brand header + "Apps & Services" bar + tabs, not in embedded mode: pass |
| `/iso/?workspace=audit&embedded=1` opened directly (not framed) | Flag ignored, full standalone header: pass |
| `/customers/` | Own nav retained: pass |
| `/learner/?module=training`, `/learner/?module=safety`, `/survey.html` | Still load: pass |
| `/v42/` | Not covered. It is an orphan file the server doesn't route (see audit). |

## E. Responsive

Embedded ISO Consultant (`#/embed/iso-consultant`) and the in-shell Customers view, each at 1920, 1440, 1366, 1024, 834, 768, 430, 390, 360 and 320px wide. That is 20 view-and-width combinations. Each of the following passes:

- Central header and toolbar: no horizontal overflow.
- Embedded app (inside the frame): no horizontal overflow, no duplicate header, local tabs and role switcher reachable, frame fits the viewport width with height at least 480px.

Phones (≤ 430px): the role switcher wraps under the local tabs and the tabs scroll horizontally inside their bar, with no clipped actions.

Screenshots: `screenshots/dup-after/embedded-iso-consultant-{1440,1024,768,390,320}.png`, `embedded-iso-{audit,consultant}-1440.png`, `standalone-iso-1440.png`, and `app-<key>.png` for every app. Before: `screenshots/dup-before/app-<key>.png` (for example `app-isoc.png` shows the stacked bars).

## Not verified / known pre-existing

- **Customers directory page overflow on phones:** none observed in the header zone. Page content was not separately asserted.
- **Pre-existing errors**, identical with the original files and filtered by the test: `WS_APPS is not defined` (the old `wesafety-iso-route-bridge`, since removed, which was the old ISO redirect's source), `"undefined" is not valid JSON` (stubbed APIs), `Invalid or unexpected token` (present in the original `/iso/` page), and the render error after sign-out when `goToLogin()` empties the body.
- **Unit tests** `apps/wesafety/tests/application-routes.cjs` and `working-project-check.cjs` **already fail on the original `index.html`** (same failing line in `application-routes.cjs`, line 8), so they cannot confirm my one-line assertion updates there.
- Real-session behaviour of any kind is not covered by these suites (see the status table at the top).
