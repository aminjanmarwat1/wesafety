// Compare the actual HEAD with the current tree, using current dependencies/configuration.
// Never creates a checkout, changes Git state, or loads deployment configuration.
const fs = require("node:fs");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const { ESLint } = require("eslint");
const root = path.resolve(__dirname, "..");
const git = (...args) =>
  execFileSync("git", args, { cwd: root, encoding: "utf8", maxBuffer: 32 * 1024 * 1024 });
const key = (file, m, source) =>
  JSON.stringify([
    file,
    m.ruleId,
    m.severity,
    m.message,
    source.split(/\r?\n/)[(m.line || 1) - 1]?.trim() || "",
  ]);
const totals = (results) =>
  results.reduce(
    (a, r) => ({
      errors: a.errors + r.errorCount,
      warnings: a.warnings + r.warningCount,
    }),
    { errors: 0, warnings: 0 },
  );
async function main() {
  const eslint = new ESLint({ cwd: root });
  const paths = git("ls-tree", "-r", "--name-only", "HEAD")
    .trim()
    .split("\n")
    .filter((f) => /\.(?:js|cjs|mjs|ts|tsx)$/.test(f));
  const base = [],
    baseCounts = new Map();
  for (const file of paths) {
    const absolute = path.join(root, file);
    if (await eslint.isPathIgnored(absolute)) continue;
    const source = git("show", "HEAD:" + file);
    const result = (await eslint.lintText(source, { filePath: absolute }))[0];
    if (!result) continue;
    base.push({ ...result, filePath: file });
    for (const m of result.messages) {
      const k = key(file, m, source);
      baseCounts.set(k, (baseCounts.get(k) || 0) + 1);
    }
  }
  const current = await eslint.lintFiles(["."]);
  const newFindings = [],
    matched = [];
  for (const result of current) {
    const file = path.relative(root, result.filePath).replaceAll("\\", "/");
    const source = fs.readFileSync(result.filePath, "utf8");
    for (const m of result.messages) {
      const k = key(file, m, source),
        count = baseCounts.get(k) || 0;
      if (count) {
        baseCounts.set(k, count - 1);
        matched.push({ file, ruleId: m.ruleId, line: m.line });
      } else newFindings.push({ file, ...m });
    }
  }
  const result = {
    head: git("rev-parse", "HEAD").trim(),
    method:
      "Same installed ESLint/config; HEAD tracked source via git show. Multiset identity: file/rule/severity/message/trimmed source line; line moves ignored. Whole-file formatting messages may change identity.",
    headTotals: totals(base),
    currentTotals: totals(current),
    headFiles: base.length,
    currentFiles: current.length,
    unchangedFindingCount: matched.length,
    removedFindingCount: [...baseCounts.values()].reduce((a, n) => a + n, 0),
    newFindings,
  };
  fs.writeFileSync(
    path.join(__dirname, "application-eslint-head.json"),
    JSON.stringify(base, null, 2) + "\n",
  );
  fs.writeFileSync(
    path.join(__dirname, "application-eslint-current.json"),
    JSON.stringify(current, null, 2) + "\n",
  );
  fs.writeFileSync(
    path.join(__dirname, "application-eslint-comparison.json"),
    JSON.stringify(result, null, 2) + "\n",
  );
  console.log(
    JSON.stringify({
      head: result.headTotals,
      current: result.currentTotals,
      newFindings: newFindings.length,
      unchanged: matched.length,
      removed: result.removedFindingCount,
    }),
  );
}
main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
