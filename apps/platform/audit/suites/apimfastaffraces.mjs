import "./apimfastaffextra.mjs";
import assert from "node:assert/strict";
import { spawn, execFileSync } from "node:child_process";
import { mkdtempSync, existsSync, writeFileSync } from "node:fs";
const root = "C:/xampp/htdocs/nexus-tst-loyalty-main";
const script = root + "/audit/staff-policy-race-worker.php";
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
      throw new Error("Independent staff-policy lock proof did not complete");
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
}
let passed = 0;
for (const reverse of [false, true]) {
  const evidence = mkdtempSync(root + "/audit/staff-policy-race-");
  const prepared = JSON.parse(
    execFileSync("C:/xampp/php/php.exe", [script], {
      input: JSON.stringify({ mode: "prepare" }) + "\n",
      encoding: "utf8",
    }),
  );
  assert.ok(prepared.uid > 0 && prepared.sessionId > 0 && prepared.codes.length === 2);
  sql(
    "SET GLOBAL innodb_stats_auto_recalc=OFF; ANALYZE TABLE users,roles,departments,user_sessions,user_mfa,platform_settings,login_attempts",
  );
  const holder = worker({ mode: "holder" });
  const children = [holder];
  try {
    await waitFor(() => holder.output().includes("LOCKED"), children);
    const inputs = [
      {
        mode: "enable",
        code: prepared.codes[0],
        sessionId: prepared.sessionId,
        readyFile: evidence + "/worker-a.ready",
      },
      {
        mode: "remove",
        code: prepared.codes[1],
        sessionId: prepared.sessionId,
        readyFile: evidence + "/worker-b.ready",
      },
    ];
    for (const input of reverse ? [...inputs].reverse() : inputs) children.push(worker(input));
    await waitFor(() => inputs.every((input) => existsSync(input.readyFile)), children);
    let waiters = 0;
    await waitFor(() => {
      waiters = Number(
        sql("SELECT COUNT(*) FROM information_schema.INNODB_TRX WHERE TRX_STATE='LOCK WAIT'"),
      );
      writeFileSync(evidence + "/lock-state.txt", String(waiters));
      writeFileSync(
        evidence + "/transaction-state.txt",
        sql(
          "SELECT COALESCE(TRX_STATE,'none'),COUNT(*) FROM information_schema.INNODB_TRX GROUP BY TRX_STATE",
        ),
      );
      writeFileSync(
        evidence + "/process-state.txt",
        sql(
          "SELECT COALESCE(STATE,'idle'),COUNT(*) FROM information_schema.PROCESSLIST WHERE ID<>CONNECTION_ID() GROUP BY STATE",
        ),
      );
      return waiters >= 2;
    }, children);
    holder.process.stdin.end("RELEASE\n");
    await holder.done;
    const results = await Promise.all(
      children.slice(1).map(async (x) => JSON.parse((await x.done).trim())),
    );
    assert.equal(results.filter((x) => x.status === 200).length, 1);
    assert.ok(results.every((x) => [200, 409, 422].includes(x.status)));
    const policy = JSON.parse(sql("SELECT settings FROM platform_settings WHERE id=1")).sections.mfa
      .requiredForStaff;
    const enrolled =
      sql(`SELECT enabled_at IS NOT NULL FROM user_mfa WHERE user_id=${prepared.uid}`) === "1";
    assert.ok(
      !policy || enrolled,
      "enforced policy cannot commit with its acting recovery owner unenrolled",
    );
    assert.equal(
      sql(
        `SELECT COUNT(*) FROM user_sessions WHERE id=${prepared.sessionId} AND revoked_at IS NULL`,
      ),
      "1",
    );
    writeFileSync(
      evidence + "/result.json",
      JSON.stringify(
        { reverse, waiters, results, policy, enrolled, verifyingSessionRetained: true },
        null,
        2,
      ),
    );
    passed++;
    console.log(
      "PASS policy enable versus factor removal preserves recovery invariant, reverse=" + reverse,
    );
  } finally {
    for (const child of children) if (child.process.exitCode === null) child.process.kill();
    await Promise.allSettled(children.map((x) => x.done));
  }
}
console.log(`${passed} independent staff-policy races passed, 0 failed`);
