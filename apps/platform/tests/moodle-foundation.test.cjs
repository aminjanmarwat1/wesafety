const assert = require("node:assert/strict");
const path = require("node:path");
const test = require("node:test");
const { execFile } = require("node:child_process");

test("Moodle foundation: site address rules, form encoding, capabilities, encrypted tokens, redaction", async () => {
  const output = await new Promise((resolve, reject) =>
    execFile(
      process.env.TEST_PHP || "C:\\xampp\\php\\php.exe",
      [path.join(__dirname, "moodle-foundation.test.php")],
      { timeout: 15000 },
      (error, stdout) => (error ? reject(new Error(stdout || error.message)) : resolve(stdout)),
    ),
  );
  assert.match(output, /20 Moodle foundation checks passed\./, output);
});
