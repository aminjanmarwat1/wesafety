const assert = require("node:assert/strict");
const path = require("node:path");
const test = require("node:test");
const { execFile } = require("node:child_process");

const run = (cmd, args, opts = {}) =>
  new Promise((resolve, reject) =>
    execFile(cmd, args, { timeout: 60000, ...opts }, (error, stdout, stderr) =>
      error ? reject(new Error(`${stdout}\n${stderr}` || error.message)) : resolve(stdout),
    ),
  );

test("Stage 1.3.12: website course recognition, classification and published fees (no invented price)", async () => {
  const output = await run(process.env.TEST_PHP || "C:\\xampp\\php\\php.exe", [
    path.join(__dirname, "website-courses.test.php"),
  ]);
  assert.match(output, /^\d+ website course checks passed\.$/m);
  assert.doesNotMatch(output, /^FAIL /m);
});

test("Stage 1.3.12: the platform's website course catalogue matches the website (read-only check)", async () => {
  const website = path.join(__dirname, "..", "..", "website");
  const output = await run(process.execPath, ["build-course-catalogue.cjs", "--check"], {
    cwd: website,
  });
  assert.match(output, /up to date/i);
});
