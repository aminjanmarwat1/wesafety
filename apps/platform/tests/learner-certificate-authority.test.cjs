const assert = require("node:assert/strict");
const path = require("node:path");
const { execFile } = require("node:child_process");
const test = require("node:test");

test("certificate endpoint preserves learner identity checks and refuses unverified local credentials", async () => {
  const output = await new Promise((resolve, reject) => {
    execFile(
      process.env.TEST_PHP || "C:\\xampp\\php\\php.exe",
      [path.join(__dirname, "learner-certificate-authority.test.php")],
      { timeout: 15000 },
      (error, stdout, stderr) => {
        if (error) reject(new Error(stdout + stderr || error.message));
        else resolve(stdout);
      },
    );
  });
  assert.match(output, /3 certificate authority checks passed/);
});
