const assert = require("node:assert/strict");
const path = require("node:path");
const { execFile } = require("node:child_process");
const test = require("node:test");
test("maintenance policy preserves recovery and security while blocking ordinary business APIs", async () => {
  const output = await new Promise((resolve, reject) => {
    execFile(
      process.env.TEST_PHP || "C:\\xampp\\php\\php.exe",
      [path.join(__dirname, "maintenance-policy.test.php")],
      { timeout: 15000 },
      (error, stdout, stderr) => {
        if (error) reject(new Error(stdout + stderr || error.message));
        else resolve(stdout);
      },
    );
  });
  assert.match(output, /57 maintenance policy checks passed/);
});
