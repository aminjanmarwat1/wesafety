# WeSafety Design & Workflow Rules — v1.0
Updated 2026-10-19. Owner: TST Education. Applies to new and revised consulting modules; existing modules require scoped migration, not an automatic rewrite.

## Purpose and scope
Enable consultants and customer counterparts to identify a gap, agree a change, execute work, verify evidence and review effectiveness. Keep the six CultureSAFE pillars and their diagnostic links. Share interaction patterns, not an identical business process: incident investigation, policy review, assessment and leadership routines retain their appropriate steps. Never infer maturity Level from task completion.

## Page structure
1. Concise title, project context and primary action.
2. Performance overview where the module has meaningful outcome measures.
3. One Work area with shared filters and view selection.
4. Details open on demand in an inline row or accessible editor; no repeated dashboards, nested tab chains or duplicate forms.
5. Reports are available from the reporting area or a compact action; do not embed a report dashboard in daily work.

Use Activity table / Task list / Calendar as alternate views of the same records. Default to the task-relevant table. Retain creation, editing, approvals, evidence, verification, history and export when consolidating screens. Show the next meaningful action by status, not generic Open/Apply buttons everywhere.

## Filters and navigation
- Shared scope: objective, activity, responsible person, task status, period and search, as relevant. Performance may retain its separate reporting scope, clearly labelled.
- Apply dropdown selections immediately. No Apply button. Search should include meaningful names and codes; debounce search where needed without losing focus.
- Searchable selectors for large catalogues; create new catalogue entries only for authorised roles. Store stable IDs, display names.
- Changing a parent filter clears an incompatible child selection. Preserve view and filters when opening/closing details.
- Navigation from a chart/result must reveal the referenced record and set its scope, not leave it hidden by old filters.
- All dates, Selected day/week/month and Unscheduled must be explicit. Period summaries, counts, charts and visible records must agree.

## Charts and indicators
- Work charts default Hidden; choose one at a time: status donut, verified progress, work by date or overdue by person. Do not show two large charts by default merely for variety.
- Other sections can show paired charts only when expressly approved and useful. The current Performance pair is a retained exception.
- Donut/pie: mutually exclusive categories with a known total. Overlapping Due today / Overdue / Awaiting verification must never form slices of one total.
- Standalone totals use neutral count rings/cards, never invented completion percentages.
- Progress shows numerator, denominator and period. No data, zero, pending approval and not assessed are distinct.
- Bar: category comparisons; line: time trend with missing-value gaps; matrix: periods by status. Avoid decorative 3D charts.
- Deduplicate tasks by ID. Do not sum different KPI units or average percentages without a documented weighting/denominator.
- Completion, KPI attainment and verified effectiveness are separate measures. Results count only according to the approved formula and evidence rules.
- Label overdue scope explicitly. Cancelled work is excluded; verified work is not overdue. Awaiting verification can remain overdue until accepted where that is the agreed task rule.

## Visual system
- Primary navy #163A5F; ink #111827; white surfaces; page #F5F8FA; subtle header #E6EDF5; borders #CBD9DF.
- Black/near-black body text on light backgrounds. Never put black text on dark navy. Navy accents and chart marks, not heavy dark title blocks.
- Flat buttons/cards: no raised edges, shadows or hover movement. Short action labels stay on one line; reserve sufficient action-column width and allow table scrolling on narrow screens. Thin borders, 5–8px corners; clear keyboard focus remains visible.
- Preserve approved RACI colours: Responsible pale blue, Accountable mint, Consulted pale yellow, Informed grey. Always include role letters/labels. RACI table headers, buttons and summary surfaces use the shared app palette; mint is reserved for the Accountable role chip.
- Green verified/on target; amber pending/attention; red overdue/below target; grey unavailable. Colour never carries meaning alone.
- Reuse the app font stack. Target body 14px, input 14px, helper 12px, section heading 18px, page heading 24px, line height 1.45–1.6. Do not introduce another font per module.
- Consistent spacing using 4/8/12/16/24/32px. Align widths and edges from top to bottom. Compact charts; avoid large blank panels.
- Responsive filters wrap; tables may scroll horizontally with clear headers. Controls have visible labels and adequate touch targets. Keyboard access, accessible names and focus management are required.
- App UI English. User-facing discussion may be Vietnamese.

## Data, tasks and connected tools
- One canonical record; link by ID across modules instead of copying outputs.
- Task includes objective/gap, owner, accountable person where relevant, due date, required output, execution tool, verifier and acceptance criteria.
- Execution output links back to the task with source record ID, version/status and timestamp. Show integration as available only if it works; otherwise offer a clearly labelled manual attachment route.
- Evidence can be an internal record or external upload. Persist real files server-side with access checks; show upload errors, file metadata, download and version history. A text description is not an uploaded file.
- Imported client data keeps its original source alongside the approved mapping. Never silently reinterpret fields or overwrite client records.
- Simulation must be labelled, isolated and idempotent. Browser-local simulation is not proof of shared server persistence.

## Approvals and policy review
- Permissions are enforced server-side; UI hiding is not authorisation.
- Preserve current app rules for independent verification, approver eligibility and revision conflicts. Material edits invalidate affected approval and retain history.
- Workflow labels describe the work; do not add a redundant PDCA navigation layer.
- People/Operations policies: Upload → Consultant review → Revise & approve → Apply & verify. Upload success does not establish adequacy or approval.
- Policy metadata: category, title/code, version, effective/review dates, owner/department, original file, diagnostic links. Support no existing policy and a consultant drafting request.
- Review findings cite page/section, required change and owner. Keep superseded versions. Approval, application and verified effectiveness are distinct.

## Acceptance for a module change
- No requested capability disappears during simplification.
- Counts reconcile to filtered records, including empty scopes, overdue, missing data and duplicate links.
- Test opening/editing a record from each changed entry point; preserve scope and unsaved-change handling.
- Where backend changes occur, test authorisation, persistence, approval transitions and evidence retrieval.
- Build and relevant regression checks pass. Browser QA when supported: narrow/wide layout, keyboard access, upload/download and chart changes. If unavailable, explicitly report that limit.
- Publish the exact tested source through the Sites workflow. Report what changed and the actual verification performed; do not claim whole-app acceptance.

## Current adoption
Applied to the new unified Governance Work area. Recent CultureSAFE palette, flat controls and chart selectors implement parts of this standard. People and Operations Policy Review now implement document revisions, consultant checklists, client approval, application tasks and independent verification. Browser visual QA remains outstanding. Other modules require review when next modified.
