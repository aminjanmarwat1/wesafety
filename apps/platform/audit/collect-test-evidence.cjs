// Collect only this approved run's logs. Never opens a database or application environment file.
const fs = require("node:fs");
const path = require("node:path");
const audit = __dirname;
const readLog = (file) => {
  const bytes = fs.readFileSync(file);
  return bytes
    .toString(bytes[0] === 0xff && bytes[1] === 0xfe ? "utf16le" : "utf8")
    .replace(/^\uFEFF/, "");
};
const scratch =
  "C:/Users/AMINJA~1/AppData/Local/Temp/claude/c--xampp-htdocs-nexus-tst-loyalty-main/92f822ad-d5ff-455b-8b8b-026107be21d0/scratchpad/out";
const runner = fs.readFileSync(path.join(audit, "approved-test-run.ps1"), "utf8");
const names = runner.match(/param\(\[string\]\$Suites = '([^']+)'/)[1].split(",");
const start = fs.statSync(path.join(audit, "primary-target-proof.log")).mtimeMs;
const batch = [
  "database-backed-run-verified.log",
  "database-backed-remaining.log",
  "database-backed-enrollment-rerun.log",
  "database-backed-corrected-rerun.log",
  "database-backed-current-api-followup.log",
]
  .filter((file) => fs.existsSync(path.join(audit, file)))
  .map((file) => {
    const bytes = fs.readFileSync(path.join(audit, file));
    return bytes.toString(bytes[0] === 0xff && bytes[1] === 0xfe ? "utf16le" : "utf8");
  })
  .join("\n");
const results = names.map((name) => {
  const local = path.join(audit, "out", `${name}.out`);
  const file =
    fs.existsSync(local) && fs.statSync(local).mtimeMs >= start
      ? local
      : path.join(scratch, `${name}.out`);
  if (!fs.existsSync(file) || fs.statSync(file).mtimeMs < start) return { name, status: "NOT_RUN" };
  const log = readLog(file);
  const marker = batch
    .split(/\r?\n/)
    .findLast((line) => line.startsWith("===== " + name + "  "))
    ?.match(/(PASS|FAIL) \(exit (\d+), (\d+)s/);
  const summaries = [...log.matchAll(/(\d+) passed, (\d+) failed/g)];
  const summary = summaries.at(-1);
  const failures = log
    .split(/\r?\n/)
    .filter((line) =>
      /\u2717|FAILED\s*\[|^FAILED$|AssertionError|(?:TypeError|ReferenceError):/.test(line),
    );
  const status = !marker
    ? "INCOMPLETE"
    : marker[1] === "FAIL" || failures.length || (summary && +summary[2])
      ? "FAIL"
      : summary
        ? "PASS"
        : "OBSERVATIONAL";
  const resetFile = path.join(path.dirname(file), `${name}.reset.log`);
  const reset =
    fs.existsSync(resetFile) && fs.statSync(resetFile).mtimeMs >= start ? readLog(resetFile) : "";
  const resetVerified =
    /^Dropped database tst_partner_platform_test\r?$/m.test(reset) &&
    /^Database tst_partner_platform_test ready\r?$/m.test(reset);
  if (marker) {
    const evidenceDir = path.join(audit, "database-backed-evidence");
    fs.mkdirSync(evidenceDir, { recursive: true });
    fs.copyFileSync(file, path.join(evidenceDir, `${name}.out`));
    if (resetVerified) fs.copyFileSync(resetFile, path.join(evidenceDir, `${name}.reset.log`));
  }
  return {
    name,
    kind: name.startsWith("api") ? "API/database" : "authenticated browser/database",
    status,
    exit: marker ? +marker[2] : null,
    seconds: marker ? +marker[3] : null,
    passed: summary ? +summary[1] : null,
    failed: summary ? +summary[2] : null,
    resetVerified,
    failureEvidence: failures,
    scope: summary
      ? "Counted assertions; inspect suite source for workflow scope"
      : "No complete assertion count; logged observations are not end-to-end certification",
  };
});
const totals = results.reduce((o, r) => {
  o[r.status] = (o[r.status] || 0) + 1;
  return o;
}, {});
const counts = results.reduce(
  (o, r) => ({ passed: o.passed + (r.passed || 0), failed: o.failed + (r.failed || 0) }),
  { passed: 0, failed: 0 },
);
const evidence = {
  date: "2026-10-10",
  target: "tst_partner_platform_test@127.0.0.1:3306",
  totals,
  countedAssertions: counts,
  results,
};
fs.writeFileSync(
  path.join(audit, "database-backed-results.json"),
  JSON.stringify(evidence, null, 2) + "\n",
);
console.log(
  JSON.stringify(
    {
      totals,
      countedAssertions: counts,
      failures: results
        .filter((r) => r.status === "FAIL")
        .map((r) => ({ name: r.name, failures: r.failureEvidence })),
    },
    null,
    2,
  ),
);
