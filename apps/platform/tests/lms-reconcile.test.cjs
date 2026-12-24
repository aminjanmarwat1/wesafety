const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const { execFile } = require("node:child_process");

// Runs the isolated reconcile harness (in-memory database stand-in + fake LMS provider).
test("LMS reconcile: confirmation, ambiguity, duplicates, identity conflicts", async () => {
  const output = await new Promise((resolve, reject) =>
    execFile(
      process.env.TEST_PHP || "C:\\xampp\\php\\php.exe",
      [path.join(__dirname, "lms-reconcile.test.php")],
      { timeout: 15000 },
      (error, stdout) => (error ? reject(new Error(stdout || error.message)) : resolve(stdout)),
    ),
  );
  assert.match(output, /18 LMS reconcile scenarios passed\./);
});
