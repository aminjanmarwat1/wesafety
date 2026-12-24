const fs = require("node:fs");
const path = require("node:path");
const file = path.join(__dirname, "write-implementation-progress.cjs");
let source = fs.readFileSync(file, "utf8");
const changes = [
  [
    "'implementation-batch11-integration.log'",
    "'implementation-batch11-api.log','implementation-batch12-integration.log'",
  ],
  [
    "55 PASS, zero failures/skips | implementation-materials-unit.log",
    "56 PASS, zero failures/skips | implementation-mfa-unit-final.log",
  ],
  [
    "implementation-materials-types.log; implementation-materials-build.log",
    "implementation-mfa-types-final.log; implementation-mfa-build-final.log",
  ],
  [
    "Pinned TOTP library review only | Six RFC vectors and invalid-code rejection PASS; not installed/auth acceptance",
    "Pinned installed TOTP primitive review | Six RFC vectors and invalid-code rejection PASS; API/browser acceptance remains separately counted",
  ],
  [
    "maintenance fixture assumed a nonexistent card ID (semantic region correction awaiting current rerun)",
    "maintenance fixture assumed a nonexistent card ID (semantic region corrected; nine browser checks PASS)",
  ],
  [
    "materials fixture reached 26 passing checks then queried wrong audit/migration table names (corrected fixture awaiting current result)",
    "materials fixture reached 26 passing checks then queried wrong audit/migration table names (corrected fixture: 28 API and 12 browser checks PASS); initial MFA credential recheck used a lookup without password hashes (verification-only lookup repaired; core login and permission suites each 115 PASS); MFA helper environment lacked the reset-only database name (explicit approved child target restored); settings fixture expected permanent 2FA unavailability (real key/unenrolled state now 94 PASS); MFA concurrency attempts timed out before all lock waits were established (partial results retained; no full concurrency acceptance claimed until the complete six-scenario run passes)",
  ],
  [
    "The library vector review is separate from MFA authentication acceptance.",
    "The installed library vector review is separate from MFA authentication acceptance.",
  ],
  [
    "two-factor enrollment/verification/recovery/session policy and rate limits;",
    "complete two-factor API/browser/race acceptance, mandatory staff policy if required and operational recovery/key custody;",
  ],
];
for (const [before, after] of changes) {
  if (source.includes(before)) source = source.replace(before, after);
}
fs.writeFileSync(file, source);
console.log("Current MFA verification labels refreshed; incomplete acceptance stays explicit.");
