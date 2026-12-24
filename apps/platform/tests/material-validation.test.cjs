const assert = require("node:assert/strict");
const path = require("node:path");
const { execFile } = require("node:child_process");
const test = require("node:test");
test("marketing assets reject MIME spoofing, executable formats and excessive bytes", async () => {
  const output = await new Promise((resolve, reject) =>
    execFile(
      process.env.TEST_PHP || "C:/xampp/php/php.exe",
      [path.join(__dirname, "material-validation.test.php")],
      { timeout: 15000 },
      (error, stdout, stderr) =>
        error ? reject(new Error(stdout + stderr || error.message)) : resolve(stdout),
    ),
  );
  assert.match(output, /10 material content validation checks passed/);
});
