const assert = require("node:assert/strict");
const path = require("node:path");
const test = require("node:test");
const { execFile } = require("node:child_process");

test("Stage 1.3.11: enquiry email templates are configurable, bilingual, regional and carry platform data only", async () => {
  const output = await new Promise((resolve, reject) =>
    execFile(
      process.env.TEST_PHP || "C:\\xampp\\php\\php.exe",
      [path.join(__dirname, "enquiry-notifications.test.php")],
      { timeout: 30000 },
      (error, stdout) => (error ? reject(new Error(stdout || error.message)) : resolve(stdout)),
    ),
  );
  assert.match(output, /^\d+ enquiry email template checks passed\.$/m);
  assert.doesNotMatch(output, /^FAIL /m);
});
