const { test } = require("node:test");
const assert = require("node:assert/strict");
const { execFileSync } = require("node:child_process");
const path = require("node:path");
test("actual PKT scheduling policy: daily/weekly cutoffs and half-open quiet boundaries", () => {
  const output = execFileSync(
    "C:/xampp/php/php.exe",
    [path.join(__dirname, "notification-schedule-policy.test.php")],
    { encoding: "utf8" },
  );
  assert.match(output, /13 passed, 0 failed/);
});
