const assert = require("node:assert/strict");
const path = require("node:path");
const { execFile } = require("node:child_process");
const test = require("node:test");
test("MFA secrets use a separate authenticated encryption context and reject tampering or wrong keys", async () => {
  const output = await new Promise((resolve, reject) =>
    execFile(
      process.env.TEST_PHP || "C:/xampp/php/php.exe",
      [path.join(__dirname, "mfa-encryption.test.php")],
      { timeout: 15000 },
      (error, stdout, stderr) =>
        error ? reject(new Error(stdout + stderr || error.message)) : resolve(stdout),
    ),
  );
  assert.match(output, /12 MFA encryption regression checks passed/);
});
