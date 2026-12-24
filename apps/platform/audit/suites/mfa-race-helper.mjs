import assert from "node:assert/strict";
import { spawn, execFileSync } from "node:child_process";
import { mkdtempSync, existsSync, writeFileSync } from "node:fs";
import path from "node:path";
const root = "C:/xampp/htdocs/nexus-tst-loyalty-main";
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
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
function worker(input) {
  const process = spawn("C:/xampp/php/php.exe", [root + "/audit/mfa-race-worker.php"], {
    windowsHide: true,
    timeout: 30000,
    stdio: ["pipe", "pipe", "pipe"],
  });
  process.stdin.on("error", () => {});
  let stdout = "",
    stderr = "";
  process.stdout.on("data", (chunk) => {
    stdout += chunk;
  });
  process.stderr.on("data", (chunk) => {
    stderr += chunk;
  });
  const done = new Promise((resolve, reject) => {
    process.on("error", reject);
    process.on("exit", (exit) =>
      exit === 0 ? resolve(stdout) : reject(new Error("MFA worker failed: " + stderr)),
    );
  });
  // A handler is attached immediately; termination/failure is still awaited below.
  done.catch(() => {});
  process.stdin.write(JSON.stringify(input) + "\n");
  if (input.mode !== "holder") process.stdin.end();
  return { process, done, output: () => stdout, error: () => stderr };
}
async function waitFor(predicate, workers) {
  const deadline = Date.now() + 20000;
  while (!predicate()) {
    if (workers.some((item) => item.process.exitCode !== null))
      throw new Error(
        "Worker exited before lock-wait proof: " + workers.map((item) => item.error()).join(" "),
      );
    if (Date.now() > deadline)
      throw new Error("Independent MFA workers did not reach expected lock waiting.");
    await pause(25);
  }
}
export async function runMfaRace({
  name,
  uid,
  email,
  password,
  factor,
  reverse = false,
  enrollment = null,
}) {
  if (
    process.env.TEST_DB !== "tst_partner_platform_test" ||
    process.env.API !== "http://127.0.0.1:8001"
  )
    throw new Error("Guarded disposable race runner required");
  assert.ok(Number.isSafeInteger(uid) && uid > 0);
  const evidence = mkdtempSync(path.join(root, "audit/mfa-race-"));
  // Stabilize only this disposable server's optimizer statistics before holding a row.
  // Otherwise a tiny freshly rebuilt table can stall initial reads in Statistics before
  // the workers reach the application transaction, making the lock-wait proof inconclusive.
  sql(
    "SET GLOBAL innodb_stats_auto_recalc=OFF; ANALYZE TABLE users,roles,departments,login_attempts,user_sessions,user_mfa",
  );
  writeFileSync(
    path.join(evidence, "statistics-precondition.txt"),
    "Disposable server only; automatic statistics recalculation disabled; six fixture tables analyzed before holder lock.\n",
  );
  const before = Number(sql(`SELECT COUNT(*) FROM user_sessions WHERE user_id=${uid}`));
  const holder = worker({ mode: "holder", uid });
  const children = [holder];
  try {
    await waitFor(() => holder.output().includes("LOCKED"), children);
    const inputs = [
      {
        mode: "login",
        uid,
        email,
        password,
        factor: enrollment ? "" : factor,
        readyFile: path.join(evidence, "worker-a.ready"),
      },
      {
        mode: enrollment ? "confirm" : "login",
        uid,
        email,
        password,
        factor,
        sessionId: enrollment?.sessionId,
        readyFile: path.join(evidence, "worker-b.ready"),
      },
    ];
    const ordered = reverse ? [...inputs].reverse() : inputs;
    for (const input of ordered) children.push(worker(input));
    await waitFor(() => inputs.every((input) => existsSync(input.readyFile)), children);
    let waiters = 0;
    await waitFor(() => {
      const state = sql(
        "SELECT COALESCE(TRX_STATE,'none'),COUNT(*) FROM information_schema.INNODB_TRX GROUP BY TRX_STATE",
      );
      writeFileSync(path.join(evidence, "lock-state.txt"), state + "\n");
      writeFileSync(
        path.join(evidence, "process-state.txt"),
        sql(
          "SELECT COALESCE(STATE,'idle'),COUNT(*) FROM information_schema.PROCESSLIST WHERE ID<>CONNECTION_ID() GROUP BY STATE",
        ) + "\n",
      );
      waiters = Number(
        sql("SELECT COUNT(*) FROM information_schema.INNODB_TRX WHERE TRX_STATE='LOCK WAIT'"),
      );
      return waiters >= 2;
    }, children);
    holder.process.stdin.end("RELEASE\n");
    await holder.done;
    const results = await Promise.all(
      children.slice(1).map(async (item) => JSON.parse((await item.done).trim())),
    );
    const after = Number(sql(`SELECT COUNT(*) FROM user_sessions WHERE user_id=${uid}`));
    if (enrollment) {
      assert.ok(results.some((result) => result.status === 200));
      assert.ok(results.every((result) => result.status === 200 || result.status === 428));
      assert.equal(sql(`SELECT enabled_at IS NOT NULL FROM user_mfa WHERE user_id=${uid}`), "1");
      assert.equal(
        sql(`SELECT COUNT(*) FROM user_sessions WHERE user_id=${uid} AND revoked_at IS NULL`),
        "1",
      );
      assert.equal(
        sql(
          `SELECT COUNT(*) FROM user_sessions WHERE id=${enrollment.sessionId} AND revoked_at IS NULL`,
        ),
        "1",
      );
    } else {
      assert.deepEqual(results.map((result) => result.status).sort(), [200, 401]);
      assert.equal(after - before, 1);
    }
    const proof = {
      name,
      reverse,
      waitedWorkers: waiters,
      results,
      sessionDelta: after - before,
      boundary: enrollment
        ? "Enrollment leaves only the factor-verified enrolling session active"
        : "Exactly one factor consumption creates a session",
    };
    writeFileSync(path.join(evidence, "result.json"), JSON.stringify(proof, null, 2) + "\n");
    return proof;
  } finally {
    for (const child of children) if (child.process.exitCode === null) child.process.kill();
    await Promise.allSettled(children.map((child) => child.done));
  }
}
