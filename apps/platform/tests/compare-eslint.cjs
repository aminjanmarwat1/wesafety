const fs = require("node:fs");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const { ESLint } = require("eslint");

async function main() {
  const eslint = new ESLint();
  const files = [
    "src/routes/_shell.dashboard.index.tsx",
    "src/routes/_shell.enrollments.index.tsx",
    "src/components/activity/ActivityFilters.tsx",
    "src/components/common/StatCard.tsx",
    "src/components/admin/dashboard/AdminKpiCard.tsx",
    "src/components/student/dashboard/StudentDashboardPage.tsx",
    "src/components/affiliate/dashboard/AffiliateDashboardPage.tsx",
  ];
  const results = [];
  for (const file of files) {
    const before = execFileSync("git", ["show", `HEAD:${file}`], {
      encoding: "utf8",
    });
    const options = { filePath: path.resolve(file) };
    const [base] = await eslint.lintText(before, options);
    const [current] = await eslint.lintText(fs.readFileSync(file, "utf8"), options);
    results.push({
      file,
      headErrors: base.errorCount,
      currentErrors: current.errorCount,
      headWarnings: base.warningCount,
      currentWarnings: current.warningCount,
      currentRules: [...new Set(current.messages.map((m) => m.ruleId))],
    });
  }
  fs.writeFileSync("audit/eslint-comparison.json", JSON.stringify(results, null, 2) + "\n");
  for (const r of results)
    console.log(`${r.file}: HEAD ${r.headErrors} errors; current ${r.currentErrors} errors`);
}
main().catch(() => {
  console.error("ESLint comparison failed");
  process.exitCode = 1;
});
