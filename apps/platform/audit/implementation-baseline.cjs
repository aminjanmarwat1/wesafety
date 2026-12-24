const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const { execFileSync } = require("node:child_process");
const root = path.resolve(__dirname, "..");
const git = (...args) => execFileSync("git", args, { cwd: root, encoding: "utf8" });
const read = (file) =>
  JSON.parse(fs.readFileSync(path.join(__dirname, file), "utf8").replace(/^\uFEFF/, ""));
const output = path.join(__dirname, "implementation-baseline-state.json");
if (fs.existsSync(output))
  throw new Error("Baseline already exists; preserve it and choose a versioned filename.");
const files = git("ls-files", "--cached", "--others", "--exclude-standard").trim().split(/\r?\n/);
const snapshot = {
  captured: new Date().toISOString(),
  branch: git("branch", "--show-current").trim(),
  head: git("rev-parse", "HEAD").trim(),
  status: git("status", "--short"),
  files: [...new Set(files)]
    .filter((file) => fs.existsSync(path.join(root, file)))
    .map((file) => ({
      file,
      sha256: crypto
        .createHash("sha256")
        .update(fs.readFileSync(path.join(root, file)))
        .digest("hex"),
    })),
  migrationStatus: "Not queried: working database is prohibited; historical disposable proof only.",
  processes:
    "Phase 0 CIM inspection: no PHP, MySQL/MariaDB, Vite or test runner; only Adobe Node and CUA runtime. No listeners on 3306/8000/8001/2026/2027. Scheduled-task name matches inspected; no project task identified.",
};
fs.writeFileSync(output, JSON.stringify(snapshot, null, 2) + "\n");
fs.writeFileSync(
  path.join(__dirname, "IMPLEMENTATION_BASELINE.md"),
  `# Implementation baseline\n\nCaptured ${snapshot.captured}; branch ${snapshot.branch}; HEAD ${snapshot.head}. Exact tracked/untracked state and hashes: [snapshot](implementation-baseline-state.json).\n\nThe latest consolidated audit is COMPLETE_APPLICATION_AUDIT.md. PROJECT_COMPLETION_AND_PENDING_WORK.md and FULL_SYSTEM_TEST_REPORT.md describe earlier intermediate states; their percentages and concurrency observations do not supersede the final audit. Preserve both.\n\n| Category | Current reconciliation |\n| --- | --- |\n| Previously confirmed defects | APP-01 through APP-21 remain historical findings; repairs are not newly attributed. |\n| Current source defect | LearnerPortalService::certificates derives issued status, issuer and issue date from local enrollment fields. No provider certificate capability exists. This violates the newly confirmed LMS authority requirement. |\n| Already repaired | Payment transitions, notification/settings error states, sales summary copy, types, quick-action search/favorites, audit export timezone and bounded learner payment retrieval have prior focused evidence. Current runtime revalidation pending. |\n| New runtime defects | None established at baseline. |\n| External dependencies | Real LMS contract/account, approved staging, SMTP account/recipient, worker deployment acceptance. |\n| Product decisions | User explicitly confirms one TST organization. No organization tenancy migration is required. Internal RBAC/ownership acceptance remains required. |\n| Not implemented | Announcements, campaigns, marketing materials, 2FA, digests/quiet hours, maintenance mode and remaining unsupported consumers. No unilateral release exclusions. |\n| Implemented but insufficiently tested | Entire control inventory, large exports/payment cap, deployed worker concurrency, real integrations. |\n\nNo application or migration was changed before this report. No working database connection. No project test processes were identified. Migration application status is deliberately unqueried. Historical results: 48 PASS/4 observational, 3622 integration assertions, 50 isolated tests, 20 public checks, six PDO races; these are not fresh implementation acceptance.\n`,
);
const routes = read("application-routes.json"),
  controls = read("application-controls.json");
const cell = (v) =>
  String(v ?? "")
    .replaceAll("|", "\\|")
    .replace(/\r?\n/g, " ");
const rows = [];
for (const [i, route] of routes.entries())
  rows.push(
    `| ROUTE-${i + 1} | ${cell(route.role)} | ${cell(route.publicPath)} | Direct URL/navigation; success/empty/loading/failure; inspect reachable controls | ${cell(route.endpoints.join(", "))} | Source dependency inventory only; role/owner API gate required | IMPLEMENTED_UNVERIFIED | application-routes.json: ${cell(route.file)}; no per-route current test |`,
  );
for (const [i, control] of controls.entries())
  rows.push(
    `| CONTROL-${i + 1} | Shared; resolve via route imports | ${cell(control.id)} | ${cell(control.label || control.tag)}; ${cell(control.handler || control.to || "inspect behavior")} | Resolve exact handler endpoint/storage before execution | ${cell(control.disabled ? "Declared disabled condition: " + control.disabled : "Authorization and success/empty/loading/failure not individually accepted")} | IMPLEMENTED_UNVERIFIED | application-controls.json; no individual execution claim |`,
  );
fs.writeFileSync(
  path.join(__dirname, "IMPLEMENTATION_ACCEPTANCE_MATRIX.md"),
  `# Implementation acceptance matrix\n\nSource declaration coverage: ${routes.length} routes and ${controls.length} controls. This initial matrix preserves every inventoried declaration; it is not unique runtime-control coverage. IMPLEMENTED_UNVERIFIED means a source declaration exists, not a functional vertical slice. Storage, exact handler endpoints, ownership and state acceptance must be resolved before promoting individual rows. Historical suites remain in the complete audit and do not automatically certify these rows.\n\nAllowed statuses: NOT_IMPLEMENTED, IMPLEMENTED_UNVERIFIED, BLOCKED_EXTERNAL_DEPENDENCY, FAIL, PASS, OUT_OF_SCOPE. No release exclusion has been approved for missing product features.\n\n| Feature ID | Portal/role | Route/screen/control | Action and required states | API/service | Persistence/permission/acceptance boundary | Status | Evidence/test/blocker |\n| --- | --- | --- | --- | --- | --- | --- | --- |\n${rows.join("\n")}\n`,
);
console.log(
  JSON.stringify({
    snapshotFiles: snapshot.files.length,
    routes: routes.length,
    controls: controls.length,
  }),
);
