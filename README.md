# TST + WeSafety Integrated Source Workspace

This workspace consolidates the three supplied source projects without destructively merging their runtimes or databases.

## Project layout

- `apps/website/` — existing TST public website.
- `apps/platform/` — existing TST application (partner, education, operations and KPI-related features) and its PHP 8 API.
- `apps/wesafety/` — supplied WeSafety / CultureSAFE source, preserved as its own application.

## Intended product architecture

WeSafety is the selected central dashboard and future global Super Admin experience. The TST application is to appear inside it as an internal application. The public TST website remains public-facing and links users to the central platform.

## Important status

This is a **consolidated source workspace and integration handoff**, not a completed runtime merge. No source code, routes, authentication, database schemas or business logic were rewritten. In particular, no global Super Admin, cross-application SSO, unified permission service, or customer subscription entitlement service has been implemented by this packaging step.

Read `docs/integration/WESAFETY-CENTRAL-PLATFORM-INTEGRATION.md` before making implementation changes.

## Local prerequisites

- Node.js 22.13+ for WeSafety.
- Node.js compatible with the TST platform dependencies.
- PHP 8+ and MySQL for the TST API.
- Install dependencies separately in each app folder using its lockfile and documented install process.

## Security

Environment-specific `.env` files were intentionally excluded. Create local environment files from the retained `.env.example` templates and supply credentials locally. Never copy production credentials into this archive or commit them.
