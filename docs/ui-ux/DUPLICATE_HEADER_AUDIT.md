# Duplicate Header Audit: WeSafety Central Platform

> **WARNING (added 2026-11-12): this report describes work done in the sibling folder `TST-WESAFETY-INTEGRATED`, which is NOT the project running on http://localhost:3000. The running app is served from `C:/xampp/htdocs/TST-UNIFIED-PLATFORM`. The embedded-app fix and real-server evidence for the running app are in `TST-UNIFIED-PLATFORM/docs/ui-ux/HEADER_INTEGRATION_TEST_RESULTS.md`. Claims in this report do not apply to the running app.**


Audited 2026-11-12 with `scripts/audit-duplicate-headers.cjs`. It opens every app in the shell, plus every standalone entry point, in a real Edge browser. It screenshots each one and scans the page and any iframe for a second platform header: a brand bar, an "Apps & Services" bar, a role-shell brand header, or a site nav. "Before" screenshots are in `screenshots/dup-before/`, "after" in `screenshots/dup-after/`, and the raw scans in each folder's `scan.json`.

Method note: the browser session is a mock Super Admin session. It serves the real `index.html` and bridge script from disk and stubs only the identity API. See `HEADER_INTEGRATION_TEST_RESULTS.md`.

## 1. How apps reach the user

The shell (`apps/wesafety/public/index.html`, served at `/dashboard`) has 31 registered apps. They fall into three kinds:

| Kind | Apps | Duplicate-header risk |
|---|---|---|
| **In-shell hash routes**: rendered into the shell's own `#main` | all apps except the three below (listed in §2) | None by construction: no second document. |
| **In-shell iframe, already embed-aware**: the shell frames `/learner/?module=…` | OSHE Training (`#/train`), Safety Card Report (`#/obs`) | None. The scan found no visible brand header in the learner frame in module mode. |
| **Standalone pages that navigate away from the shell**: `<a href="/iso/?workspace=…">`, `<a href="/customers/">` | ISO Audit, ISO Consultant, Customers | **Yes.** The shell, its header and its sidebar disappear, and the page draws its own chrome. |

## 2. Duplicate headers found (before)

| App | Opened as | Duplicates found | Evidence |
|---|---|---|---|
| **ISO Audit** | standalone `/iso/?workspace=audit` | (1) dark "← Apps & Services / Customers / service name" bar (`.ws-main-app-link`, injected by the page's `wesafety-main-app-bridge` script); (2) brand header "WeSafety · TST · ISO SERVICES" with the role switcher (`body > header`, 76px, reserved height) | `dup-before/app-iso.png` |
| **ISO Consultant** | standalone `/iso/?workspace=consultant` | Same as above | `dup-before/app-isoc.png` |
| **Customers** | standalone `/customers/` | Dark site nav (`WeSafety · ISO Services · Safety Culture`) | `dup-before/app-clients.png` |
| All other in-shell apps | hash route | none | `dup-before/app-*.png` |
| OSHE Training, Safety Card Report | shell iframe | none | `dup-before/app-train.png`, `app-obs.png` |

Why this matches the reported screenshot: when ISO Consultant opened as a standalone page, the central chrome was missing altogether. The page's own "Apps & Services" bar and brand header were all there was. Any embedding of that page under the shell then showed all four layers at once.

In-shell apps checked (no duplicates): Home, OHS Compliance Audit, Environment Compliance Audit, Risk Assessment, Incident Investigation, OSHE Compliance Report, Permit to Work, Lock Out – Tag Out, Safety Inspection, Emergency Preparedness & Drills, Occupational Health & Fitness, HSE Document Control, Safety Culture Change (CultureSAFE), Gemba Walk & Talk, Contractor Management, Project Management, OSHE Site Audit, the four Five Star audits, ZERO Programme, TST KPI Management, Application Registry, Subscription Management, Platform Users & RBAC. The catalogue entries for ISO 45001, ISO 14001, Findings, Corrective Actions and Customer Workspaces are shell-native views and do not open a second document.

## 3. Other entry points

| Entry point | Reachable how | Finding | Action |
|---|---|---|---|
| `/iso/?workspace=audit\|consultant` direct URL | Public static route (`local-server.cjs` §3) | Full standalone page. Duplicate chrome is expected here because it is the page's own header. | **Kept** as standalone. Unchanged when opened without the embed flag. |
| `/customers/` direct URL | Public static route | Same: standalone nav. | **Kept** as standalone, plus optional embed support. |
| `/learner/?module=training\|safety` | Shell iframe, or direct | Already clean in the module mode. | None. |
| `/v42/index.html` | **Not routed by the server and not linked from any shell route.** Orphan legacy file. | Has its own `<header>`. | Not modified. Reported only. |
| `/survey.html` | Public respondent survey, no shell | Standalone by design (external respondents). | None. |
| `WS_ECO` links (Quản trị TST, Tư vấn ISO, Giảng viên, Doanh nghiệp ISO, …) in the Apps launcher | `target=_blank` to `wesafety__{v}_*.html` role portals | Separate role portals opened in a new tab. They are not embedded in the shell, so they don't duplicate it. | None. Noted for the product owner: these target files are not present in `public/`. |
| Legacy hash routes `#/iso-auditor`, `#/iso-system-builder` | In-shell links | These open the shell-native ISO views and have always done so. A redirect to `/iso/…` in the source is dead code: it lived outside the app closure and threw `WS_APPS is not defined`. | **Left as they are.** I did not activate that dead redirect, because in-shell links depend on the native views. |
| In-shell links that left the shell (ISO "Go to ISO workspace", Customers buttons in Safety Culture) | In-shell | Opened `/iso/…` or `/customers/` in a new tab, so the user fell out of the shell. | Re-pointed to `#/embed/iso-audit` and `#/clients`. |

## 4. Local navigation that must stay

| App | Keep | Remove |
|---|---|---|
| ISO Audit / ISO Consultant | Workspace tabs (Home, Customers, Audit projects / Consulting projects or My consultant, Standards Library), the role switcher with its "INTERACTIVE Project" badge, the page's own breadcrumbs, filters and action buttons | Brand header ("WeSafety · TST · ISO SERVICES"); "← Apps & Services / Customers / service name" bar |
| Customers | Directory search, stats, "New customer", per-customer actions | Dark site nav (standalone only) |
| OSHE Training, Safety Card Report | Course/progress/results/certificate tabs | none (already clean) |
| All hash-route apps | Their own tabs, filters and actions | none |

## 5. Result (after)

| App | Duplicates before | Duplicates after | Now opens as |
|---|---|---|---|
| ISO Audit | 2 | **0** | `#/embed/iso-audit` (shell iframe, explicit embed flag) |
| ISO Consultant | 2 | **0** | `#/embed/iso-consultant` |
| Customers | 1 | **0** | `#/clients` (shell-native directory) |
| All other apps | 0 | 0 | unchanged |
| Direct `/iso/…`, `/customers/` | 2 / 1 | 2 / 1 | unchanged (standalone, intentionally) |
