# Embedded App Layout Report

> **WARNING (added 2026-11-12): this report describes work done in the sibling folder `TST-WESAFETY-INTEGRATED`, which is NOT the project running on http://localhost:3000. The running app is served from `C:/xampp/htdocs/TST-UNIFIED-PLATFORM`. The embedded-app fix and real-server evidence for the running app are in `TST-UNIFIED-PLATFORM/docs/ui-ux/HEADER_INTEGRATION_TEST_RESULTS.md`. Claims in this report do not apply to the running app.**


## Strategy

The central shell is the only source of global navigation. An app that is its own web page is now hosted **inside** the shell, and the shell tells it so with an explicit integration flag. Nothing relies on guessing from the DOM.

| Piece | Mechanism |
|---|---|
| Host | `WS_EXTRA_VIEWS.embed` in `apps/wesafety/public/index.html`, route `#/embed/<app>`. It renders one `<iframe class="ws-embed-frame" src="…&embedded=1">`. A shell `NAV` entry applies the normal role gate (`denied()` if the app's `ok()` fails). |
| Flag | Query parameter `embedded=1`, set only by the shell. The app also requires `window.parent !== window`, so an unframed page ignores the flag. A direct visit to `/iso/?workspace=audit&embedded=1` still shows the standalone header (tested). |
| Sizing | `wsEmbedFit()` sizes the frame to the space below the toolbar (min 520px) on render and on resize. The frame scrolls internally, so the app's modals and fixed elements work correctly. |
| Re-render | A `render` wrapper keeps the mounted frame alive across same-state re-renders (same approach as the existing OSHE Training / Safety Card frames), so the app's state and scroll are not lost. |
| Sidebar state | The sidebar rail highlights the app through the app's own `m()` matcher for `#/embed/…`. |

## Per-app behaviour

### ISO Audit and ISO Consultant (`apps/wesafety/public/iso/index.html`)

When embedded, the page's `wesafety-main-app-bridge` script:
1. **Removes** `body > header` from the DOM (the brand block and the role box live inside it).
2. **Does not create** the `.ws-main-app-link` "Apps & Services" bar.
3. Creates one slim `.ws-local-bar`, and moves the existing `<nav id="nav">` (local tabs) and the `.role` box (role switcher plus "INTERACTIVE Project" badge) into it. These are *moved*, not rebuilt, so the page's own `render()`, `navigate()` and `select.onchange` keep working.
4. Intercepts clicks on `a[href="/customers/"]` and sends the **shell** to `#/clients`, so a standalone page is never nested in the frame.

Layout fixes, all scoped under `html[data-ws-embedded]`: no reserved 76px header height, and no empty parent bar. The local bar sits flush at the top of the frame (measured top = 0px). On phones (≤700px) the role switcher wraps under the tabs. The page's print CSS hides the local bar.

When opened directly without the flag, the page behaves as before: brand header, "← Apps & Services" bar, tabs.

### Customers

The shell already had a native `#/clients` view of the same shared-customer directory (`TSTCustomers.directory('', 'main')`). The Customers app, its Apps & Services card, and the in-shell "Customers"/"Manage Customers"/"Open customer directory" buttons now point at `#/clients`. It no longer opens a separate page and needs no iframe. The standalone `/customers/` page stays available, and it also honours `embedded=1` by dropping its site nav, in case it is framed.

### Everything else

All other apps already render inside `#main` under the one header, so they are unchanged. OSHE Training and Safety Card Report keep their existing `/learner/?module=…` iframes.

## Embedded vs standalone

| | Embedded (`#/embed/iso-*`) | Standalone (`/iso/?workspace=…`) |
|---|---|---|
| Global header | Central header only | Page's own brand header + "← Apps & Services" bar |
| Sidebar | Central sidebar, app highlighted | none |
| Local tabs | Yes (in the slim local bar) | Yes |
| Role switcher | Yes (local bar) | Yes (brand header) |
| Data | Same `localStorage` / same origin, so both modes see the same records | same |

## Components modified

| File | Change |
|---|---|
| `apps/wesafety/public/index.html` | Embedded host view, `NAV` entry, frame CSS and fit logic, render wrapper; ISO and Customers app hrefs and matchers; catalogue seed rows; four in-shell links re-pointed; removed the dead, always-throwing `wesafety-iso-route-bridge` script body. |
| `apps/wesafety/public/iso/index.html` | Embedded branch in `wesafety-main-app-bridge` and the scoped embedded CSS. |
| `apps/wesafety/public/customers/index.html` | Optional embedded mode. |
| `apps/wesafety/tests/application-routes.cjs`, `working-project-check.cjs` | Updated the two string assertions that expected `href="/customers/"` (now `#/clients`). |
| `scripts/audit-duplicate-headers.cjs`, `scripts/test-header-integration.cjs` | New audit and test scripts. |

Not touched: the central header (`wesafety-platform-integrated.js`), the sidebar, auth, roles, routing tables, backend, TST KPI, Application Registry, Subscriptions.

## Known limits

- The embedded ISO app scrolls inside its frame, not with the page. That is deliberate, so modals and the sticky global header behave.
- The ISO page's own floating "Project records" button and build badge still render, because they are app content and not platform chrome.
- `#/iso-auditor` and `#/iso-system-builder` still open the shell's native ISO views, as before. They were not routed to the embedded standalone app.
- `wesafety__{v}_*.html` role portals in the Apps launcher, and the orphan `/v42/`, are outside this change (see the audit).
