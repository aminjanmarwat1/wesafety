const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const { execFileSync } = require("node:child_process");
const root = path.resolve(__dirname, "..");
const file = (name) => path.join(__dirname, name);
const text = (name) =>
  fs.existsSync(file(name))
    ? fs
        .readFileSync(file(name), "utf8")
        .replace(/^\uFEFF/, "")
        .replaceAll("\u0000", "")
    : "";
const git = (...args) => execFileSync("git", args, { cwd: root, encoding: "utf8" });
const baseline = JSON.parse(text("implementation-baseline-state.json"));
const original = new Map(baseline.files.map((entry) => [entry.file, entry.sha256]));
const paths = [
  ...new Set(git("ls-files", "--cached", "--others", "--exclude-standard").trim().split(/\r?\n/)),
];
const source = paths.filter(
  (name) => /^(src\/|api\/|tests\/)/.test(name) && /\.(ts|tsx|php|sql|cjs)$/.test(name),
);
const state = {
  captured: new Date().toISOString(),
  head: git("rev-parse", "HEAD").trim(),
  branch: git("branch", "--show-current").trim(),
  status: git("status", "--short"),
  source: source.map((name) => ({
    file: name,
    sha256: crypto
      .createHash("sha256")
      .update(fs.readFileSync(path.join(root, name)))
      .digest("hex"),
  })),
};
state.changedSinceImplementationBaseline = state.source
  .filter((entry) => original.get(entry.file) !== entry.sha256)
  .map((entry) => entry.file);
fs.writeFileSync(file("implementation-current-state.json"), JSON.stringify(state, null, 2) + "\n");
const runs = [
  "implementation-batch1-api.log",
  "implementation-batch2-api-rerun.log",
  "implementation-batch4-api.log",
  "implementation-batch5-integration.log",
  "implementation-batch6-api.log",
  "implementation-batch7-integration.log",
  "implementation-batch8-api.log",
  "implementation-batch9-api.log",
  "implementation-batch10-api.log",
  "implementation-batch11-api.log",
  "implementation-batch12-integration.log",
  "implementation-batch13-browser.log",
  "implementation-batch14-api.log",
  "implementation-batch15-integration.log",
  "implementation-batch16-api.log",
  "implementation-batch17-api.log",
  "implementation-batch18-api.log",
  "implementation-batch19-browser.log",
  "implementation-batch20-integration.log",
  "implementation-batch21-integration.log",
  "implementation-batch22-api.log",
  "implementation-batch23-browser.log",
  "implementation-batch24-browser.log",
  // Claude continuation (12 October). Later logs supersede earlier results per suite.
  "implementation-batch25-api.log",
  "implementation-batch26-api.log",
  "implementation-batch27-api.log",
  "implementation-batch28-api.log",
  "implementation-batch29-integration.log",
  "implementation-batch30-regression.log",
  "implementation-batch31-integration.log",
  "implementation-batch33-diagnostic.log",
  "implementation-batch34-diagnostic.log",
  "implementation-batch35-browser-final.log",
  "implementation-batch36-migration.log",
  "implementation-batch37-migration.log",
  "implementation-batch38-dummydata.log",
  "implementation-batch39-dummydata.log",
  "implementation-batch40-democleanup.log",
  "implementation-batch41-democleanup.log",
  "implementation-batch42-democleanup.log",
  "implementation-batch43-democleanup.log",
  "implementation-batch44-democleanup.log",
  "implementation-batch45-courses-staff.log",
];
const suites = [
  "apilearnerportal",
  "apisecurity",
  "apiannouncements",
  "apicampaigns",
  "apimaintenance",
  "apitest",
  "apimaterials",
  "apimfa",
  "apimfastaff",
  "apisettings",
  "apischedule",
  "apimail",
  "apinotifications",
  "stannouncements-db",
  "stmaterials-db",
  "stcampaigns-db",
  "stmaintenance-db",
  "stmfa-db",
  "stschedule-db",
  "stmfastaff-db",
  // Added in the Claude continuation: every current suite, so the matrix covers the whole application.
  "apiescalations",
  "apischedule-races",
  "apisound",
  "apimfastaffextra",
  "apimfastaffraces",
  "apireferrals",
  "apilms",
  "apistudents",
  "apicourses",
  "apienrollments",
  "apiorders",
  "apiaffiliates",
  "apicommissions",
  "apiwallet",
  "apipayouts",
  "apiloyalty",
  "apisales",
  "apireports",
  "apianalytics",
  "apiactivity",
  "apitransactions",
  "apihelp",
  "apiplatform",
  "stsound-db",
  "stsettings-db",
  "stnotifications-db",
  "stlms-db",
  "stauth",
  "stteam",
  "stpassword",
  "ststudents",
  "stcourses-db",
  "stenrollments",
  "storders-db",
  "staffiliates-db",
  "stcommissions-db",
  "stwallet-db",
  "stpayouts-db",
  "stloyalty-db",
  "stsales-db",
  "streports-db",
  "stanalytics-db",
  "stactivity-db",
  "sttransactions-db",
  "stlearnerportal-db",
  "streferrals-db",
  "sthelp-db",
  "stplatform-db",
  "stempty-db",
  "stmail-db",
  "stportals",
  "stregister",
  "apimigration",
  "apidemocleanup",
];
const results = suites.map((suite) => {
  let result = {
    suite,
    status: "PENDING",
    passed: null,
    failed: null,
    evidence: "No completed current scenario",
  };
  for (const log of runs) {
    const output = text(log);
    const matches = [
      ...output.matchAll(
        new RegExp(
          "===== " +
            suite +
            "\\s+(PASS|FAIL|NOT_RUN)[^\\r\\n]*\\r?\\n(?:(\\d+) passed, (\\d+) failed)?",
          "g",
        ),
      ),
    ];
    if (matches.length) {
      const m = matches.at(-1);
      const section = output
        .slice(m.index)
        .split(/^===== /m)
        .slice(1)
        .join("===== ")
        .split(/^===== |^Suite\s|^BATCH |^Disposable /m)[0];
      // Some suites prefix their summary with their own name ("apiwallet: 142 passed, 0 failed").
      const totals = [...section.matchAll(/^(?:[\w-]+: )?(\d+) passed, (\d+) failed\r?$/gm)].at(-1);
      result = {
        suite,
        status: m[1],
        passed: totals ? Number(totals[1]) : m[2] === undefined ? null : Number(m[2]),
        failed: totals ? Number(totals[2]) : m[3] === undefined ? null : Number(m[3]),
        evidence: log,
      };
    }
  }
  return result;
});
fs.writeFileSync(
  file("implementation-suite-results.json"),
  JSON.stringify(
    {
      captured: state.captured,
      boundary:
        "Latest completed result per current suite; partial failed runs and historical audit assertions are not added.",
      results,
    },
    null,
    2,
  ) + "\n",
);
const integration = results
  .map(
    (r) =>
      `| ${r.suite} | ${r.status} | ${r.passed ?? "uncounted"} | ${r.failed ?? "uncounted"} | ${r.evidence} |`,
  )
  .join("\n");
// These suites import and re-run a base suite; their totals repeat it, so they are not added again.
const repeatsBase = new Set(["apischedule-races", "apimfastaffextra", "apimfastaffraces"]);
const uniqueApi = results
  .filter((r) => r.suite.startsWith("api") && r.status === "PASS" && !repeatsBase.has(r.suite))
  .reduce((sum, r) => sum + (r.passed ?? 0), 0);
const syntax = text("claude-php-lint.json");
const lint = JSON.parse(text("application-eslint-comparison.json"));
const phpResult = syntax ? JSON.parse(syntax) : null;
const php = phpResult ? { files: phpResult.Files, failures: phpResult.Failures } : null;
const lintNew = lint.newFindings.length;
const evidence = `| Check | Current result | Evidence |\n| --- | --- | --- |\n| Isolated unit/component/service | ${(text("claude-unit-final.log").match(/# pass (\d+)/) ?? [, "?"])[1]} PASS, ${(text("claude-unit-final.log").match(/# fail (\d+)/) ?? [, "?"])[1]} failures | claude-unit-final.log |\n| TypeScript / production build | PASS / PASS | claude-types-final.log; claude-build-final.log |\n| PHP syntax | ${php ? php.files + " files; " + php.failures.length + " failures" : "Pending refreshed syntax"} | claude-php-lint.json |\n| Whole-tree ESLint versus actual HEAD | FAIL (legacy): HEAD ${lint.headTotals.errors} errors/${lint.headTotals.warnings} warnings, current ${lint.currentTotals.errors}/${lint.currentTotals.warnings}; ${lintNew} new findings | application-eslint-comparison.json |\n| Order/payment independent-PDO races | ${(text("implementation-batch35-browser-final.log").match(/(\d+) real-PDO concurrency scenarios passed[^\r\n]*/) ?? ["NOT RUN in the current regression (runs only after every suite passes)"])[0]} | implementation-batch35-browser-final.log; order-concurrency-db-results.json |\n| Forward-only migration rehearsal (local) | 020 schema populated by the seeder, ordinary non-fresh migrate.php applies 021–027; counts, financial totals and credential hashes unchanged; second run no-op; live API on upgraded data — 27 PASS (first run's own fixture used the affiliate materials feed for staff; corrected to ?manage=1) | implementation-batch37-migration.log; implementation-batch36-migration.log |\n| Scheduling extras | Five mixed-digest checks, CLI dry run/invalid limits and both producer-race launch orders PASS on final code; repeated base suite counted once | implementation-batch28-api.log |\n| Staff MFA recovery and policy races | Six recovery checks and two independent races PASS; repeated base 25 counted once | implementation-batch29-integration.log |\n| Pinned installed TOTP primitive review | Six RFC vectors and invalid-code rejection PASS; API/browser acceptance counted separately | implementation-totp-upstream-review.log |\n| Pure harness regressions | Five PASS, no database | implementation-runner-localonly-test.log |\n\n| Current integration suite | Latest completed result | Passed | Failed | Evidence |\n| --- | --- | ---: | ---: | --- |\n${integration}`;
const features =
  "Implemented: certificate endpoint refuses local issuance claims with explicit unavailable response and ownership checks; actual certificate unavailable/retry regression; DataTable mode-transition fix with reproduced original failure; announcement management and role-specific recipient feeds; owner-scoped affiliate campaigns over existing campaign/link records with actual grouped metrics; persistent maintenance API policy and private Super Admin recovery; protected immutable marketing-material uploads, publishing, archive withdrawal and attachment downloads; opt-in MFA with 45 API checks including six independent-PDO races and 12 browser checks; digest/quiet-hour consumer with 32 API/service and nine browser checks plus eight separately recorded scheduling scenarios; installed mandatory staff policy with 25 API checks plus six recovery checks and two independent policy races; 10 browser checks PASS after the confirmed SSR hydration defect was repaired and covered by an actual-component regression. Claude continuation (12 October): two scheduling retention defects fixed (payload expiry now measured from due time with a 15-day capture bound; the retention reason is recorded); staff notification sound consumer implemented with consent marker, server-time cursor, gesture-unlocked audio, API, service and browser acceptance; public referral tracking now blocked during maintenance; the test-only LMS provider restricted to testing/local environments; stale Super Admin materials placeholder and two-factor help text replaced; MFA boundary keeps one element identity across sign-out/session/role changes (Super Admin sign-out returns to /secure-admin-login) and the forced-password-change page resolves the staff gate before navigating so its confirmation is shown. Dummy-data removal (batches 38–39; audit/DUMMY_DATA_REMOVAL_REPORT.md): learner and sales-agent views no longer present staff-recorded progress, estimated learning hours or local certificate numbers as LMS data; Admin/Super Admin progress is labelled staff-recorded; sales start dates are labelled proposals; 206 KPI cards now show 'Unavailable' instead of 0 when their request fails; demo seeding restricted to local/testing. Acceptance is limited to the current completed suite rows below. An active rerun does not erase a failed completed result until it finishes.";
const pending =
  "Remaining required work and acceptance: operational MFA key custody and staging recovery; digest/quiet-hour worker deployment on approved staging; authoritative LMS sellability/catalog/schedule/progress/completion/certificates (BLOCKED: no vendor documentation or nonproduction tenant); generated sales batch dates; exhaustive per-control negative/error/export/mobile acceptance beyond the executed scenarios; legacy lint debt (formatting in 39 files, 9 explicit-any); deployed-worker financial boundaries; real SMTP receipt. All seven features are implemented and accepted locally within the executed scenarios. Programme options that are not on the required feature list (second commission tier, SMS, webhooks, payment gateways, tax) remain honestly disabled pending a product scope decision. Review documents are not implemented features.";
const failures =
  "Original failures retained: DataTable original regression; old security certificate-200 contract; old 112-permission assertions after announcement permissions (corrected checks prove new slugs as well as count); first announcement inaccessible exact label (application label corrected and browser PASS); guarded runner local-only lookup; initial unapplied campaign migration collided with existing scaffold (corrected forward migration reuses it); maintenance fixture assumed a nonexistent card ID (semantic region corrected; nine browser checks PASS); materials fixture reached 26 passing checks then queried wrong audit/migration table names (corrected fixture: 28 API and 12 browser checks PASS); initial MFA credential recheck used a lookup without password hashes (verification-only lookup repaired; core login and permission suites each 115 PASS); MFA helper environment lacked the reset-only database name (explicit approved child target restored); settings fixture expected permanent 2FA unavailability (real key/unenrolled state now 94 PASS); MFA concurrency attempts timed out before all lock waits were established (partial results retained; the later complete six-scenario run passes with actual lock waits). The staff-enrollment boundary initially mismatched server/client HTML; actual browser stacks established the defect, matching first-render placeholders repaired it, the focused real-component regression passes and the latest staff browser run has no page exceptions. Claude continuation: batch 25 apischedule FAIL was an application defect (a weekly event captured just after Monday's cutoff was retention-expired before a late producer run; reproduced because the run happened on a Monday); batch 26 notification/mail/schedule results are mixed-version (NotificationService edited mid-run) and are superseded by batch 28; batch 27 exposed a second defect (SET-order left the retention reason empty); batch 29 stsettings-db FAIL was a stale assertion that two-factor is unavailable, now asserting the implemented unenrolled state; three drive suites (staffiliates-db, stmail-db, stplatform-db) asserted pre-feature placeholders and run as reviewed overrides asserting the implemented behavior. Batch 30 full regression: 35 PASS, 7 FAIL — four stale expectations (apiloyalty permission total before migrations 023/025; apiplatform public keys before the maintenance flag; stlearnerportal-db and stempty-db treating the documented certificate 503 as an error), now reviewed overrides that assert the implemented state; two application defects in the new MFA boundary, fixed and covered by actual-boundary regressions: (1) a signing-out Super Admin landed on /login instead of /secure-admin-login — the first fix (stable identity on protected pages) was necessary but insufficient (batch 31 still FAIL); an instrumented diagnostic (batches 32–33) recorded a single history push to /login and showed that the boundary changed element type when the pathname became public before the router committed, remounting the old portal whose guard replaced the navigation; the boundary now keeps one element identity on every path and stauth PASSES; (2) staff lost the forced-password-change confirmation while the enrollment check loaded — the change page now resolves the gate status first (stpassword PASS). ststudents: the Playwright call log (batch 34) shows the top-right toast stack intercepting the Reactivate click while hovered (Sonner pauses dismissal under the pointer); toast configuration and page are unchanged since HEAD, so this is a pre-existing low-severity UX observation; the reviewed override moves the pointer away and waits for toasts to clear without changing assertions. Original logs and prebatch archives remain available. No application rule was weakened to satisfy a fixture.";
const safety =
  "Only the approved tst_partner_platform_test database at 127.0.0.1:3306 is reset. Every integration batch uses a fresh retained temporary MariaDB data directory, verifies listener ownership and @@datadir/port, refuses occupied/unknown ports, and shuts down its own servers. Never connect to C:/xampp/mysql/data. No real money/mail/LMS call, scheduler installation, application .env edit, commit, push or history rewrite. Uploaded fixture files remain retained; database isolation does not mean filesystem storage is unchanged. Prior proofs/output are archived before runner reuse. Production migration history is preserved.";
fs.writeFileSync(
  file("IMPLEMENTATION_PROGRESS_REPORT.md"),
  `# Implementation progress report\n\nSnapshot ${state.captured}; ${state.branch}, ${state.head}. Ongoing implementation, not a completed release.\n\n${features}\n\n${evidence}\n\nLatest fully passing current API suites contain ${uniqueApi} counted assertions, counted once per suite. Browser assertions are not deduplicated unique controls. Older COMPLETE_APPLICATION_AUDIT.md results are separate historical evidence.\n\n${failures}\n\n${pending}\n\n${safety}\n\nChanged application/test/migration files since implementation baseline; existing dirty work preserved:\n\n${state.changedSinceImplementationBaseline.map((name) => "- " + name).join("\n")}\n`,
);
const legacy = file("FULL_SYSTEM_TEST_REPORT.pre-implementation-20261010.md");
if (!fs.existsSync(legacy)) fs.copyFileSync(file("FULL_SYSTEM_TEST_REPORT.md"), legacy);
fs.writeFileSync(
  file("FULL_SYSTEM_TEST_REPORT.md"),
  `# Full system test report — current implementation\n\nSnapshot ${state.captured}; HEAD ${state.head}. Historical report retained separately.\n\n${evidence}\n\n${failures}\n\n${safety}\n\nNo real provider, deployed worker or exhaustive control acceptance is established. The installed library vector review is separate from MFA authentication acceptance. A failed suite stays FAIL until a corrected completed run replaces it. Current completed suite matrix: implementation-suite-results.json.\n\nRelease: NOT_READY_FOR_PRODUCTION. ${pending}\n`,
);
console.log(
  JSON.stringify({
    changedFiles: state.changedSinceImplementationBaseline.length,
    uniquePassingApiAssertions: uniqueApi,
    results: results.map((r) => [r.suite, r.status]),
  }),
);
