const assert = require("node:assert/strict");
const path = require("node:path");
const test = require("node:test");
const { execFile } = require("node:child_process");

test("seeder writes demo data only for local development and automated tests", async () => {
  const output = await new Promise((resolve, reject) =>
    execFile(
      process.env.TEST_PHP || "C:\\xampp\\php\\php.exe",
      [path.join(__dirname, "production-seeder.test.php")],
      { timeout: 15000 },
      (error, stdout) => (error ? reject(new Error(stdout || error.message)) : resolve(stdout)),
    ),
  );
  assert.match(output, /PASS: production credential preflight fails before writes/);
  assert.match(output, /PASS: production seeder creates\/reuses only owner and reference data/);
  assert.match(output, /PASS: mail encryption roundtrip/);
});
