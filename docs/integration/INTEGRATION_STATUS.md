# Integration Status and Findings

## What is included
- Boss website project copied to `apps/website/`.
- Nexus TST platform project copied to `apps/platform/`.
- Both retain their internal source layouts.

## Important finding
The uploaded `nexus-tst-loyalty-main` is not a standalone KPI-only project. It includes a wider platform with partner, commission, education, learner, sales-agent and administrative functionality. KPI-related functions exist within that wider application. Do not move the whole project into an employee-only KPI folder.

## Recommended target model
- Public website: `apps/website/`
- Central application / SaaS customer portal: build by integrating the existing `apps/platform/` frontend carefully.
- Internal employee workspace: a restricted area within the central application.
- KPI: expose the relevant existing KPI routes/features to employees only, after confirming the route and permission boundaries.
- PHP API: retain at `apps/platform/api/` during initial integration. A later backend extraction should be a separate, tested change.

## Not done
- No frontend merge or shared design-system implementation.
- No central single sign-on.
- No subscription billing/entitlement integration.
- No route rewrites.
- No database merge or migration.
- No deployment configuration.
- No production readiness claim.

## Security
`apps/platform/api/.env` was intentionally excluded from this workspace because it contains environment-specific secrets. Use `.env.example` to create a local environment file. If the original `.env` contained real credentials and the ZIP was shared outside a trusted environment, rotate those credentials.
