# Admin Header Redesign Report: TST + WeSafety Central Platform

> **WARNING (added 2026-11-12): this report describes work done in the sibling folder `TST-WESAFETY-INTEGRATED`, which is NOT the project running on http://localhost:3000. The running app is served from `C:/xampp/htdocs/TST-UNIFIED-PLATFORM`. The embedded-app fix and real-server evidence for the running app are in `TST-UNIFIED-PLATFORM/docs/ui-ux/HEADER_INTEGRATION_TEST_RESULTS.md`. Claims in this report do not apply to the running app.**


Scope: the Super Admin top navigation and workspace toolbar only. Dashboard, TST Operations, KPI module, auth, sessions, roles, backend APIs and database are untouched.

## 1. Problems identified

The old header was a `#platform-header-strip` bar of inline-styled text buttons. Above the app content sat a separate `#top` row made of three unrelated parts.

| Problem | Cause in the code |
|---|---|
| Two disconnected white containers | The strip (`wesafety-platform-integrated.js`, inline `style=`) and `#top` (`renderTop` in `index.html`) were unrelated elements. |
| Navigation looked like ordinary links | Five `.btn.sm.ghost` buttons, no icons, no active state. |
| Large red "GLOBAL SUPER ADMIN" badge and a full email on a permanent line | `pill major` plus `Signed in as: name (email)` always shown. |
| Sign Out poorly integrated | A `.btn.danger` at the end of a text row. |
| The "Ứng dụng" button wrapped onto its own row | `.ecomenu` was appended to `#top` after the bell, inside a `flex-wrap:wrap` row. It had a hard-coded Vietnamese label and a dropdown anchored `right:0`. |
| No hierarchy for scope, client and demo selector | `.who` labels were plain text beside bare selects (`min-width:230px`). |
| Inconsistent heights and excessive vertical space | Strip 6px padding plus 12px margin, `#top` 18px margin, bell and selects at different heights. |
| The text-link bell | "Notifications" as a `.btn` with an absolutely positioned dot. |

## 2. New header architecture

Everything lives in one file, `apps/wesafety/public/wesafety-platform-integrated.js`, section 4. It is the existing bridge, so it still runs only after the server has verified a Super Admin session. No new files ship to the browser, and no libraries were added.

```
#platform-header-strip  (Level 1, dark navy, sticky, 57px)
  [menu*] [mark TST + WeSafety / Central Platform] [● Global Super Admin]  … nav …  | [avatar Name / Super Admin ▾] [Sign Out]
                                                  TST Operations · App Registry · Subscriptions · Roles & RBAC
#top.gwt-host > .gwt    (Level 2, light surface, 58px)
  LEFT [shield WeSafety · Scope: …]   CENTER [CLIENT ▾] [DEMO: VIEW AS ▾]   RIGHT [filters*] [bell] [apps]
```
`*` marks controls that appear only on narrow widths.

How Level 2 works with the legacy app: WeSafety rebuilds `#top` on every `render()`, through about seven stacked `renderTop` wrappers. A `MutationObserver` on `#top` re-decorates it after each render. The decorator **moves** the existing nodes (`.wsscope`, `label#clientsel`, `label#who`, `a.bell`, the `.ecomenu` links) into the new layout instead of recreating them. The app's document-level `change` handlers (`#clientsel`, `#who`) and the Culture-cloud "Signed in" replacement keep working unchanged.

Notifications appear **once**, in the workspace toolbar. The brief lists them under both levels, and a second bell would be a duplicate control.

### Components (reusable pieces inside the file)

| Brief name | Implementation |
|---|---|
| GlobalAdminHeader / PlatformIdentity | `enhanceWeSafetyHeader()` builds `.gah-brand` and `.gah-status`. |
| GlobalAdminNavigation | `.gah-nav` (desktop) and `#gah-navmenu` (drawer), both generated from one `NAV_ITEMS()` list. |
| SuperAdminAccountMenu | `#gah-acctmenu`. |
| WorkspaceToolbar / ClientSelector / ViewAsSelector | `decorateWorkspaceToolbar()` restyles the original selects. |
| NotificationControl | The restyled `a.bell`. |
| ApplicationsLauncher | `#gwt-appsmenu`. |
| Menu behaviour | One delegated handler set, bound once (`bindHeaderBehaviour()`), shared by every dropdown. |

## 3. Design tokens

The existing design-system tokens are reused for everything in the light areas: `--surface`, `--paper`, `--ink`, `--muted`, `--rule`, `--rule-strong`, `--primary`, `--primary-soft`, `--major`. Dropdowns and the toolbar therefore follow the app's dark theme as well. New tokens are limited to the dark global header:

| Token | Value | Use |
|---|---|---|
| `--gah-navy` / `--gah-navy-2` | `#0B2035` / `#102D46` | Header gradient |
| `--gah-blue` / `--gah-cyan` | `#2563EB` / `#38BDF8` | Brand mark, active underline, focus ring, hairline accent |
| `--gah-r` | `10px` | Control radius (menus use 12px, toolbar 14px) |
| `--gah-dur` / `--gah-ease` | `200ms` / `cubic-bezier(.2,.7,.2,1)` | All transitions |

Heights: header row 56px, toolbar row 56px, all controls 38–40px. The Demo selector uses a dashed amber border and tint to separate it from production controls. The "Demo: view as" caption is the app's existing text, and the original wording and behaviour are kept.

## 4. Responsive behaviour

Level 1 uses container queries, so it responds to the space beside the sidebar and not to the viewport.

| Width of header | Behaviour |
|---|---|
| > 1240px | Full: brand, Global Super Admin chip, four nav items with icons, account name, Sign Out with label. |
| ≤ 1240px | Chip hides. The account menu still states the role. |
| ≤ 1180px | Nav collapses into a menu drawer (4 destinations). Account shows the avatar only. Sign Out becomes an icon button (also in the account menu). |
| ≤ 640px | Brand subtitle and visible Sign Out hide. Sign Out stays in the account menu. |

Level 2:

| Viewport | Behaviour |
|---|---|
| > 1180px | Scope text, both selectors, bell, "Apps" with label, single row. |
| ≤ 1180 / ≤ 1000px | Scope subtext, then the scope name, hide. Selectors shrink. Icon-only bell and apps. |
| ≤ 720px | Selectors move behind a **Filters** disclosure button, stacked full-width. Bell and apps stay in the row. The apps popup is anchored to the toolbar, so it can't clip. |

## 5. Interaction behaviour

- **Active nav:** `aria-current="page"` follows `location.hash`, with a cyan underline on desktop and a highlighted item in the drawer. TST Operations is a hard link to `/orders` and is never "current" on this page.
- **Menus:** `aria-haspopup`, `aria-expanded`, `role=menu`/`menuitem`. Enter, Space or click opens a menu. ArrowDown/ArrowUp opens it and moves focus. Home and End jump. Esc closes and returns focus to the trigger. Tab closes. Outside click closes. Choosing an item closes.
- **Account menu:** name, email, role chip, My Profile (`/admin/profile`), Profile Settings (`/admin/profile#contact`), Account Security and Active Sessions (`/admin/profile#security`), Sign Out. See "Limits".
- **Sign Out:** both buttons call the unchanged `window.platformSignOut()`. That is `POST /api/auth/logout` with the `X-CSRF-Token` header taken from the `tst_csrf` cookie. It fails loudly if the server doesn't confirm.
- **Motion:** 200ms opacity/transform transitions, no bounce or glow. `prefers-reduced-motion` disables them. Focus uses a 2px cyan outline.
- **Localization:** the new labels follow the app's own language switch (`?lang=` / `tst-am-lang`), English and Vietnamese. The launcher button is now "Apps" in English and "Ứng dụng" in Vietnamese. Before, it was always Vietnamese.

## 6. Components modified

| File | Change |
|---|---|
| `apps/wesafety/public/wesafety-platform-integrated.js` | Section 4 rewritten (about 330 lines): header, toolbar decoration, menus, CSS. Calls `bindHeaderBehaviour()` once in `initBridge`. The sign-out, auth, session and route code is unchanged. |
| `scripts/test-admin-header.cjs` | New Playwright test and screenshot script. |

`index.html` was **not** edited. The old `.top`/`.who`/`.ecomenu` CSS still exists but is overridden for this role only. Non-Super-Admin shells don't load the bridge and are unaffected.

## 7. Test results

`node scripts/test-admin-header.cjs`: **153 passed, 0 failed.** Screenshots are in [screenshots/](screenshots/) and results in `screenshots/results.json`.

Covered:
- **Layout:**
  - Single header and toolbar.
  - No old text-link strip.
  - No orphan Applications button.
  - Original `#clientsel` and `#who` retained.
  - Bell still links to `#/notifications`.
- **Behaviour:**
  - Client selection re-renders the page and the toolbar is re-decorated.
  - Navigation to App Registry, Subscriptions and Roles & RBAC, with active state.
  - Direct URL `/dashboard#/subscriptions`.
  - KPI route still renders.
  - TST Operations keeps `/orders`.
- **Menus:** every open/close path, keyboard behaviour and viewport containment for the account menu and the apps launcher.
- **Locale:** Vietnamese labels.
- **Sign out:** lands on `/login`, the server session ends, and the logout request carries the CSRF token.
- **14 viewports** (1920, 1600, 1440, 1366, 1280, 1024, 834, 768, 430, 414, 390, 375, 360, 320). At every width the header and toolbar have no horizontal overflow, no overlapping controls and no clipped controls. The toolbar is one row at 1024 and above. The nav drawer and both menus stay inside the viewport. Mobile filter panels expand without overflow.

Screenshots: `header-1440x900`, `header-1366x768`, `header-1024x768`, `header-768x1024`, `header-390x844`, `header-360x800`, plus `drawer-*`, `filters-*`, `menu-account-1440`, `menu-apps-1440` and `vi-1440` (all `.png`).

### Limits

1. **The run used a stubbed session, not a real Super Admin login.** No Super Admin password was available (`.env` has no `SEED_SUPER_ADMIN_PASSWORD`, and the API returned 422), and I did not create an account or change auth to get one. The test serves the real `index.html` and the real bridge script from disk and stubs only `/api/auth/me` and `/api/*`. It still proves the UI and that the logout request carries the CSRF token. It does **not** prove real server-side session revocation. Re-run with the real login: `TEST_SUPER_ADMIN_PASSWORD=<pw> node scripts/test-admin-header.cjs`. The existing `scripts/test-kpi-browser.cjs` covers real revocation.
2. **Profile deep links:** the links go to `/admin/profile`, `#contact` and `#security`, which are the existing Profile page and its Contact and Security sections. Active Sessions shares the Security link because sessions are listed in that section. Whether `#contact`/`#security` scroll to the section depends on the React page and was not verified. The stub served a placeholder for `/admin/profile`.
3. **Pre-existing, not caused by this change:**
   - On the Apps page at 430px and narrower, the page's own `aside.wsaside` overflows horizontally by 379–489px. I confirmed the original bridge produces the same overflow. The header and toolbar contribute none, and the old header had 5 overflowing elements at 390px.
   - `WS_APPS is not defined` from the page's own `wesafety-iso-route-bridge` script, which is noted in `test-kpi-browser.cjs`.
   - After sign-out, `index.html:26991` throws once because `goToLogin()` has emptied the body.
4. **Notifications panel:** the bell goes to the existing `#/notifications` page. No dropdown panel exists in the app, so none was invented.
5. **Left sidebar:** no glassmorphism sidebar exists in this codebase. The header follows the current sidebar's tokens and stacking order: header `z-index:70`, menus 80, toolbar 30. If the sidebar redesign lands, check the container's left edge and border radius.
6. **Dark theme:** the light areas use the app's dark-theme tokens. I did not capture dark-mode screenshots.
