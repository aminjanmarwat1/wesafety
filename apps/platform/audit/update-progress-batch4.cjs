const fs = require("node:fs");
const path = "audit/write-implementation-progress.cjs";
let s = fs.readFileSync(path, "utf8");
s = s.replaceAll(
  "53 PASS, 0 fail/skip | implementation-batch2-unit.log",
  "54 PASS, 0 fail/skip | implementation-batch3-unit.log",
);
s = s.replaceAll(
  "implementation-announcements-browser.log",
  "implementation-batch5-integration.log",
);
s = s.replace(
  "const changed =",
  'const currentEvidence = evidence + `\n| Campaign API | 22 PASS, 0 fail | implementation-batch4-api.log |\n| Maintenance API | 24 PASS, 0 fail | implementation-batch4-api.log |\n| Broader API, original permission-count fixture | 113 PASS, 2 FAIL; corrected local fixture awaiting batch 5 | implementation-batch4-api.log |\n| Maintenance isolated policy | 57 cases PASS | implementation-maintenance-policy.log |\n| Maintenance browser | ${/stmaintenance-db\\s+PASS/.test(browserLog) ? "PASS within recorded scenario" : "Pending/inconclusive"} | implementation-batch5-integration.log |`;\nconst changed =',
);
s = s.replaceAll("${evidence}", "${currentEvidence}");
s = s.replace(
  "Remaining: finish announcement browser acceptance if pending; campaigns, marketing materials, 2FA, digests/quiet hours, maintenance mode;",
  "Further implemented batches: owner-scoped affiliate campaigns reuse existing campaigns/link memberships, with real grouped metrics and preserved historical fields; persistent maintenance mode blocks ordinary business APIs and public registration while preserving private Super Admin recovery. API acceptance passed; browser acceptance remains scoped to the current recorded results.\n\\nRemaining: finish announcement/maintenance browser acceptance if pending and campaign browser acceptance; marketing materials, 2FA, digests/quiet hours;",
);
s = s.replace(
  "Current unique API suites total 229 passing assertions (91 + 115 + 23); the failed original security attempt is separate evidence.",
  "Current unique fully passing API suites total 275 passing assertions (91 + 115 + 23 + 22 + 24); the broader API permission-count fixture failed 113/2 and its corrected rerun is pending. Failed attempts are separate evidence.",
);
fs.writeFileSync(path, s);
