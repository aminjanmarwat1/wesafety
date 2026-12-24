const assert = require("node:assert/strict");
const path = require("node:path");
const test = require("node:test");
const { execFile } = require("node:child_process");

test("Stage 1.3.8: client IP behind trusted proxies, enquiry validation, Turnstile URL rule and configuration check", async () => {
  const output = await new Promise((resolve, reject) =>
    execFile(
      process.env.TEST_PHP || "C:\\xampp\\php\\php.exe",
      [path.join(__dirname, "enquiry-foundation.test.php")],
      { timeout: 30000 },
      (error, stdout) => (error ? reject(new Error(stdout || error.message)) : resolve(stdout)),
    ),
  );
  assert.match(output, /^\d+ enquiry foundation checks passed\.$/m);
  assert.doesNotMatch(output, /^FAIL /m);
});
