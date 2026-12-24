const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { execFile } = require("node:child_process");

// Never executes migrate.php: the decision table runs on the pure guard class, and the wiring is
// checked statically.
test("--fresh guard accepts only the explicit, confirmed, local test database", async () => {
  const output = await new Promise((resolve, reject) =>
    execFile(
      process.env.TEST_PHP || "C:\\xampp\\php\\php.exe",
      [path.join(__dirname, "fresh-reset-guard.test.php")],
      { timeout: 15000 },
      (error, stdout) => (error ? reject(new Error(stdout || error.message)) : resolve(stdout)),
    ),
  );
  assert.doesNotMatch(output, /^FAIL /m);
  assert.match(output, /^PASS accept test database, explicit \+ confirmed/m);
  assert.match(output, /^PASS reject working database, explicit \+ confirmed/m);
  assert.match(output, /^PASS reject APP_ENV=production with the test database/m);
  assert.match(output, /\d+ reset-guard checks passed\./);
});

test("migrate.php consults the guard before connecting or dropping anything", () => {
  const src = fs.readFileSync(path.join(__dirname, "..", "api", "database", "migrate.php"), "utf8");
  const guard = src.indexOf("FreshResetGuard::refusal(");
  const connect = src.indexOf("Database::connect(");
  const drop = src.indexOf('exec("DROP DATABASE'); // the executed statement, not the doc comment
  assert.ok(guard > 0, "guard call present");
  assert.ok(connect > guard, "guard runs before the first connection");
  assert.ok(drop > guard, "guard runs before DROP DATABASE");
  assert.match(src.slice(guard, connect), /exit\(1\)/, "a refusal exits before connecting");
  assert.match(src, /getenv\('DB_DATABASE'\)/, "target is read from the process environment");
  assert.match(
    src,
    /getenv\(FreshResetGuard::CONFIRM_VARIABLE\)/,
    "confirmation is read from the process environment",
  );
  assert.equal((src.match(/exec\("DROP DATABASE/g) || []).length, 1, "single DROP statement");
});
