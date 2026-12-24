import "./apischedule.mjs";
import assert from "node:assert/strict";
import { spawn, spawnSync, execFileSync } from "node:child_process";
import { mkdtempSync, existsSync, writeFileSync } from "node:fs";
const root = "C:/xampp/htdocs/nexus-tst-loyalty-main";
const script = root + "/audit/schedule-race-worker.php";
const sql = (query) =>
  execFileSync(
    "C:/xampp/mysql/bin/mysql.exe",
    [
      "--protocol=TCP",
      "--host=127.0.0.1",
      "--port=3306",
      "--user=root",
      "--batch",
      "--skip-column-names",
      "tst_partner_platform_test",
      "-e",
      query,
    ],
    { encoding: "utf8" },
  ).trim();
function worker(input) {
  const process = spawn("C:/xampp/php/php.exe", [script], { windowsHide: true, timeout: 30000 });
  let output = "",
    errors = "";
  process.stdout.on("data", (x) => (output += x));
  process.stderr.on("data", (x) => (errors += x));
  process.stdin.on("error", () => {});
  const done = new Promise((resolve, reject) => {
    process.on("error", reject);
    process.on("exit", (code) => (code === 0 ? resolve(output) : reject(new Error(errors))));
  });
  done.catch(() => {});
  process.stdin.write(JSON.stringify(input) + "\n");
  if (input.mode !== "holder") process.stdin.end();
  return { process, done, output: () => output };
}
async function waitFor(test, children) {
  const deadline = Date.now() + 20000;
  while (!test()) {
    if (Date.now() > deadline || children.some((x) => x.process.exitCode !== null))
      throw new Error("Independent producer lock proof did not complete");
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
}
let races = 0;
process.stdout.write(
  execFileSync("C:/xampp/php/php.exe", [root + "/audit/schedule-mixed-digest-checks.php"], {
    encoding: "utf8",
  }),
);
const beforeCli = sql(
  "SELECT CONCAT((SELECT COUNT(*) FROM mail_outbox),':',(SELECT COUNT(*) FROM notification_email_events))",
);
const dryRun = JSON.parse(
  execFileSync(
    "C:/xampp/php/php.exe",
    [root + "/api/database/schedule-notifications.php", "--dry-run", "--limit=1"],
    { encoding: "utf8" },
  ),
);
assert.equal(dryRun.dryRun, true);
assert.equal(
  sql(
    "SELECT CONCAT((SELECT COUNT(*) FROM mail_outbox),':',(SELECT COUNT(*) FROM notification_email_events))",
  ),
  beforeCli,
);
const invalidCli = spawnSync(
  "C:/xampp/php/php.exe",
  [root + "/api/database/schedule-notifications.php", "--limit=201"],
  { encoding: "utf8", windowsHide: true },
);
assert.equal(invalidCli.status, 2);
assert.ok(invalidCli.stderr.includes("No message contents logged"));
console.log("PASS actual producer CLI dry run preserves records and invalid limits fail closed");
for (const reverse of [false, true]) {
  const evidence = mkdtempSync(root + "/audit/schedule-race-");
  const input = JSON.parse(
    execFileSync("C:/xampp/php/php.exe", [script], {
      input: JSON.stringify({ mode: "prepare", key: "race:" + evidence.split("/").at(-1) }) + "\n",
      encoding: "utf8",
    }),
  );
  assert.ok(input.clock && input.uid > 0);
  sql(
    "SET GLOBAL innodb_stats_auto_recalc=OFF; ANALYZE TABLE users,roles,notification_preferences,notification_email_events,mail_settings,mail_outbox",
  );
  const before = Number(
    sql("SELECT COUNT(*) FROM mail_outbox WHERE template='notification_digest'"),
  );
  const holder = worker({ mode: "holder" });
  const children = [holder];
  try {
    await waitFor(() => holder.output().includes("LOCKED"), children);
    const inputs = ["a", "b"].map((x) => ({
      mode: "produce",
      clock: input.clock,
      readyFile: evidence + "/worker-" + x + ".ready",
    }));
    for (const item of reverse ? [...inputs].reverse() : inputs) children.push(worker(item));
    await waitFor(() => inputs.every((x) => existsSync(x.readyFile)), children);
    let waiters = 0;
    await waitFor(() => {
      waiters = Number(
        sql("SELECT COUNT(*) FROM information_schema.INNODB_TRX WHERE TRX_STATE='LOCK WAIT'"),
      );
      writeFileSync(evidence + "/lock-state.txt", String(waiters));
      return waiters >= 2;
    }, children);
    holder.process.stdin.end("RELEASE\n");
    await holder.done;
    const results = await Promise.all(
      children.slice(1).map(async (x) => JSON.parse((await x.done).trim())),
    );
    assert.equal(
      results.reduce((sum, x) => sum + x.queued, 0),
      1,
    );
    assert.equal(
      Number(sql("SELECT COUNT(*) FROM mail_outbox WHERE template='notification_digest'")) - before,
      1,
    );
    assert.equal(
      Number(
        sql(
          `SELECT COUNT(*) FROM notification_email_events WHERE user_id=${input.uid} AND status='pending'`,
        ),
      ),
      0,
    );
    writeFileSync(
      evidence + "/result.json",
      JSON.stringify({ reverse, waiters, results, digestDelta: 1 }, null, 2),
    );
    races++;
    console.log("PASS independent producers wait and assign one digest, reverse=" + reverse);
  } finally {
    for (const child of children) if (child.process.exitCode === null) child.process.kill();
    await Promise.allSettled(children.map((x) => x.done));
  }
}
console.log(`${races} independent scheduling races passed, 0 failed`);
