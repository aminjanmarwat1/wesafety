import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { runMfaRace } from "./mfa-race-helper.mjs";

if (
  process.env.TEST_DB !== "tst_partner_platform_test" ||
  process.env.API !== "http://127.0.0.1:8001"
)
  throw new Error("Explicit isolated runner required");
// The batch removes the reset-only variable before Node starts; PHP children still need
// the explicit approved target so their prepend/independent-worker guards can verify it.
process.env.DB_DATABASE = "tst_partner_platform_test";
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
let passed = 0;
const ok = (condition, name) => {
  assert.ok(condition, name);
  passed++;
  console.log("PASS " + name);
};
function client() {
  const jar = {};
  return {
    async call(method, path, body, csrf = true) {
      const headers = {
        Origin: "http://localhost:2027",
        "Content-Type": "application/json",
        Cookie: Object.entries(jar)
          .map(([key, value]) => `${key}=${value}`)
          .join("; "),
      };
      if (csrf && jar.tst_csrf) headers["X-CSRF-Token"] = jar.tst_csrf;
      const response = await fetch(process.env.API + path, {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      for (const cookie of response.headers.getSetCookie()) {
        const [key, value] = cookie.split(";")[0].split("=");
        jar[key] = value;
      }
      const json = await response.json();
      return {
        status: response.status,
        headers: Object.fromEntries(response.headers),
        cookies: response.headers.getSetCookie(),
        ...json,
      };
    },
  };
}
async function login(email, password, superAdmin = false) {
  const c = client();
  const r = await c.call("POST", superAdmin ? "/api/auth/admin-login" : "/api/auth/login", {
    email,
    password,
  });
  assert.equal(r.status, 200, "test login");
  return c;
}
const code = (secret, invalid = false) =>
  execFileSync(
    "C:/xampp/php/php.exe",
    [
      "C:/xampp/htdocs/nexus-tst-loyalty-main/audit/mfa-fixture-code.php",
      ...(invalid ? ["invalid"] : []),
    ],
    { input: secret, encoding: "utf8" },
  ).trim();
const studentEmail = "student@example.com";
const password = "Student@123";
const uid = Number(sql("SELECT id FROM users WHERE email='student@example.com'"));
const freshLogin = (c, factor, pass = password) =>
  c.call("POST", "/api/auth/login", { email: studentEmail, password: pass, secondFactor: factor });
let r = await client().call("GET", "/api/auth/mfa");
ok(r.status === 401, "anonymous enrollment status denied");
const learner = await login(studentEmail, password);
const otherDevice = await login(studentEmail, password);
r = await learner.call("GET", "/api/auth/mfa");
ok(
  r.status === 200 && r.data.available && !r.data.enabled && r.data.recoveryRemaining === 0,
  "real unenrolled status and test-key readiness",
);
r = await learner.call("POST", "/api/auth/mfa/enroll", { password }, false);
ok(r.status === 419 || r.status === 403, "enrollment requires CSRF");
r = await learner.call("POST", "/api/auth/mfa/enroll", { password: "wrong" });
ok(r.status === 422, "enrollment requires current password");
r = await learner.call("POST", "/api/auth/mfa/enroll", { password });
ok(
  r.status === 200 &&
    /^[A-Z2-7]{32}$/.test(r.data.secret) &&
    r.data.uri.startsWith("otpauth://totp/") &&
    r.headers["cache-control"] === "no-store",
  "authenticated manual enrollment and noncacheable response",
);
const firstSecret = r.data.secret;
ok(
  sql(`SELECT pending_cipher FROM user_mfa WHERE user_id=${uid}`).startsWith("v1:") &&
    !sql(`SELECT pending_cipher FROM user_mfa WHERE user_id=${uid}`).includes(firstSecret),
  "pending secret stored encrypted",
);
r = await learner.call("POST", "/api/auth/mfa/confirm", {
  password,
  code: code(firstSecret, true),
});
ok(r.status === 422, "invalid first code cannot activate");
ok(
  Number(sql(`SELECT COUNT(*) FROM login_attempts WHERE email='${studentEmail}' AND success=0`)) ===
    2,
  "failed verification accounting survives transaction",
);
r = await learner.call("POST", "/api/auth/mfa/enroll", { password });
ok(
  r.status === 200 && r.data.secret !== firstSecret,
  "restarting enrollment replaces pending secret",
);
sql(
  `UPDATE user_mfa SET pending_expires_at=UTC_TIMESTAMP()-INTERVAL 1 SECOND WHERE user_id=${uid}`,
);
r = await learner.call("POST", "/api/auth/mfa/confirm", { password, code: code(r.data.secret) });
ok(r.status === 422, "expired enrollment cannot activate");
r = await learner.call("POST", "/api/auth/mfa/cancel", { password });
ok(
  r.status === 200 &&
    sql(
      `SELECT pending_cipher IS NULL AND pending_expires_at IS NULL FROM user_mfa WHERE user_id=${uid}`,
    ) === "1",
  "cancel clears pending secret",
);
r = await learner.call("POST", "/api/auth/mfa/enroll", { password });
assert.equal(r.status, 200);
const secret = r.data.secret;
const activationCode = code(secret);
r = await learner.call("POST", "/api/auth/mfa/confirm", {
  password,
  code: activationCode,
  userId: 1,
});
ok(
  r.status === 200 &&
    r.data.enabled &&
    r.data.recoveryCodes.length === 8 &&
    new Set(r.data.recoveryCodes).size === 8,
  "first verified code activates owner enrollment and returns eight distinct recovery codes",
);
const recovery = r.data.recoveryCodes;
const stored = sql(
  `SELECT CONCAT(secret_cipher,'|',recovery_hashes) FROM user_mfa WHERE user_id=${uid}`,
);
ok(
  !stored.includes(secret) &&
    recovery.every((value) => !stored.includes(value.replaceAll("-", ""))),
  "active secret and recovery codes not stored plaintext",
);
r = await otherDevice.call("GET", "/api/auth/me");
ok(r.status === 401, "enrollment revokes other existing session");
r = await learner.call("GET", "/api/auth/mfa?userId=1");
ok(
  r.status === 200 &&
    r.data.enabled &&
    r.data.recoveryRemaining === 8 &&
    !JSON.stringify(r.data).includes(secret) &&
    !Object.hasOwn(r.data, "recoveryCodes"),
  "owner state ignores forged id and never retrieves secrets or codes",
);
r = await learner.call("GET", "/api/account/security");
ok(
  r.status === 200 && r.data.twoFactor.available && r.data.twoFactor.enabled,
  "account security status reflects real enrollment",
);
let beforeSessions = Number(sql(`SELECT COUNT(*) FROM user_sessions WHERE user_id=${uid}`));
r = await freshLogin(client(), "");
ok(
  r.status === 428 &&
    r.code === "mfa_required" &&
    !r.cookies.some((value) => value.startsWith("tst_session=")) &&
    Number(sql(`SELECT COUNT(*) FROM user_sessions WHERE user_id=${uid}`)) === beforeSessions,
  "password alone creates no cookie or session",
);
r = await freshLogin(client(), code(secret, true));
ok(r.status === 401 && r.code === "mfa_invalid", "incorrect second factor denied");
r = await freshLogin(client(), activationCode);
ok(r.status === 401, "activation code cannot be replayed for login");
// Fixture histories remain retained; move earlier failed fixture attempts outside the window
// before the independent recovery/login scenarios, rather than waiting fifteen minutes.
sql(
  `UPDATE login_attempts SET attempted_at=UTC_TIMESTAMP()-INTERVAL 16 MINUTE WHERE email='${studentEmail}' AND success=0`,
);
const recovered = client();
r = await freshLogin(recovered, recovery[0]);
ok(
  r.status === 200 && r.data.user.role === "student",
  "unused recovery code authenticates a real session",
);
r = await recovered.call("GET", "/api/auth/mfa");
ok(r.status === 200 && r.data.recoveryRemaining === 7, "recovery code consumed in persisted state");
beforeSessions = Number(sql(`SELECT COUNT(*) FROM user_sessions WHERE user_id=${uid}`));
r = await freshLogin(client(), recovery[0]);
ok(
  r.status === 401 &&
    Number(sql(`SELECT COUNT(*) FROM user_sessions WHERE user_id=${uid}`)) === beforeSessions,
  "used recovery code cannot create another session",
);
ok(
  sql(
    `SELECT COUNT(*) FROM user_activity_logs WHERE action='auth.mfa_recovery_used' AND user_id=${uid}`,
  ) === "1",
  "successful recovery consumption audited once",
);
const consumedSlice = Number(sql(`SELECT last_time_slice FROM user_mfa WHERE user_id=${uid}`));
while (Math.floor(Date.now() / 30000) <= consumedSlice)
  await new Promise((resolve) => setTimeout(resolve, 200));
const totpClient = client();
const currentCode = code(secret);
r = await freshLogin(totpClient, currentCode);
ok(
  r.status === 200 &&
    Number(sql(`SELECT last_time_slice FROM user_mfa WHERE user_id=${uid}`)) > consumedSlice,
  "new real time slice authenticates and persists",
);
r = await freshLogin(client(), currentCode);
ok(r.status === 401, "same TOTP slice cannot authenticate twice");
r = await recovered.call("POST", "/api/auth/mfa/recovery-codes", { password, code: recovery[1] });
ok(
  r.status === 200 &&
    r.data.recoveryCodes.length === 8 &&
    r.data.recoveryCodes.every((value) => !recovery.includes(value)),
  "password plus factor rotates all recovery codes",
);
const replacement = r.data.recoveryCodes;
ok(
  (await totpClient.call("GET", "/api/auth/me")).status === 401 &&
    (await learner.call("GET", "/api/auth/me")).status === 401,
  "rotation revokes all other sessions",
);
r = await freshLogin(client(), recovery[2]);
ok(r.status === 401, "old unused code rejected after rotation");
r = await recovered.call("POST", "/api/auth/mfa/disable", { password, code: replacement[0] });
ok(
  r.status === 200 &&
    !r.data.enabled &&
    sql(
      `SELECT secret_cipher IS NULL AND enabled_at IS NULL AND recovery_hashes='[]' FROM user_mfa WHERE user_id=${uid}`,
    ) === "1",
  "password and current factor remove stored enrollment",
);
r = await freshLogin(client(), "");
ok(r.status === 200, "password-only login restored only after verified removal");
// Private portal retains its existing account boundary, with its own factor requirement.
const sa = await login("admin@tstpartner.com", "Admin@123", true);
r = await sa.call("POST", "/api/auth/mfa/enroll", { password: "Admin@123" });
assert.equal(r.status, 200);
const saSecret = r.data.secret;
r = await sa.call("POST", "/api/auth/mfa/confirm", { password: "Admin@123", code: code(saSecret) });
assert.equal(r.status, 200);
const saRecovery = r.data.recoveryCodes;
r = await client().call("POST", "/api/auth/login", {
  email: "admin@tstpartner.com",
  password: "Admin@123",
  secondFactor: saRecovery[0],
});
ok(
  r.status === 401 && r.code === "invalid_credentials",
  "private owner remains hidden from common login even with a correct factor",
);
r = await client().call("POST", "/api/auth/admin-login", {
  email: "admin@tstpartner.com",
  password: "Admin@123",
});
ok(r.status === 428 && r.code === "mfa_required", "private login also requires enrolled factor");
r = await client().call("POST", "/api/auth/admin-login", {
  email: "admin@tstpartner.com",
  password: "Admin@123",
  secondFactor: saRecovery[0],
});
ok(
  r.status === 200 && r.data.user.session.portal === "super_admin",
  "factor verified in correct private portal",
);
// Real password-reset endpoint with a disposable token fixture, independent of mailbox delivery.
r = await recovered.call("POST", "/api/auth/mfa/enroll", { password });
assert.equal(r.status, 200);
const resetSecret = r.data.secret;
r = await recovered.call("POST", "/api/auth/mfa/confirm", { password, code: code(resetSecret) });
assert.equal(r.status, 200);
const resetRecovery = r.data.recoveryCodes;
const token = "a".repeat(64);
sql(
  `INSERT INTO password_reset_tokens (user_id,token_hash,expires_at,created_at) VALUES (${uid},SHA2('${token}',256),UTC_TIMESTAMP()+INTERVAL 10 MINUTE,UTC_TIMESTAMP())`,
);
r = await client().call("POST", "/api/auth/reset-password", {
  token,
  password: "NewStudent@123",
  confirmPassword: "NewStudent@123",
});
ok(
  r.status === 200 &&
    sql(`SELECT enabled_at IS NOT NULL FROM user_mfa WHERE user_id=${uid}`) === "1",
  "actual password reset retains MFA enrollment",
);
ok(
  (await recovered.call("GET", "/api/auth/me")).status === 401,
  "reset revokes previous verified session",
);
r = await freshLogin(client(), "", "NewStudent@123");
ok(r.status === 428 && r.code === "mfa_required", "new password does not bypass second factor");
const resetClient = client();
r = await freshLogin(resetClient, resetRecovery[0], "NewStudent@123");
ok(r.status === 200, "new password plus retained recovery factor works");
sql(
  `UPDATE login_attempts SET attempted_at=UTC_TIMESTAMP()-INTERVAL 16 MINUTE WHERE email='${studentEmail}' AND success=0`,
);
for (let n = 0; n < 5; n++)
  assert.equal((await freshLogin(client(), "invalid", "NewStudent@123")).status, 401);
r = await freshLogin(client(), resetRecovery[1], "NewStudent@123");
ok(
  r.status === 429 && r.code === "too_many_attempts",
  "sixth attempt throttled despite correct password and valid recovery factor",
);
const raceResults = [];
for (const reverse of [false, true]) {
  // Each independent scenario starts from a documented disposable fixture state.
  sql(
    `UPDATE login_attempts SET attempted_at=UTC_TIMESTAMP()-INTERVAL 16 MINUTE WHERE email='${studentEmail}' AND success=0`,
  );
  sql(`UPDATE user_mfa SET last_time_slice=0 WHERE user_id=${uid}`);
  raceResults.push(
    await runMfaRace({
      name: "Concurrent TOTP consumption",
      uid,
      email: studentEmail,
      password: "NewStudent@123",
      factor: code(resetSecret),
      reverse,
    }),
  );
  ok(true, "independent-PDO TOTP race: two waiting workers, one persisted session");
  sql(
    `UPDATE login_attempts SET attempted_at=UTC_TIMESTAMP()-INTERVAL 16 MINUTE WHERE email='${studentEmail}' AND success=0`,
  );
  raceResults.push(
    await runMfaRace({
      name: "Concurrent recovery consumption",
      uid,
      email: studentEmail,
      password: "NewStudent@123",
      factor: resetRecovery[reverse ? 2 : 1],
      reverse,
    }),
  );
  ok(true, "independent-PDO recovery race: two waiting workers, one persisted session");
}
sql(
  `UPDATE login_attempts SET attempted_at=UTC_TIMESTAMP()-INTERVAL 16 MINUTE WHERE email='${studentEmail}' AND success=0`,
);
r = await resetClient.call("POST", "/api/auth/mfa/disable", {
  password: "NewStudent@123",
  code: resetRecovery[3],
});
assert.equal(r.status, 200);
const sessionId = Number(
  sql(
    `SELECT id FROM user_sessions WHERE user_id=${uid} AND revoked_at IS NULL ORDER BY id DESC LIMIT 1`,
  ),
);
for (const reverse of [false, true]) {
  if (reverse)
    sql(
      `UPDATE user_mfa SET enabled_at=NULL,secret_cipher=NULL,pending_cipher=NULL,pending_expires_at=NULL,recovery_hashes='[]',last_time_slice=NULL WHERE user_id=${uid}`,
    );
  r = await resetClient.call("POST", "/api/auth/mfa/enroll", { password: "NewStudent@123" });
  assert.equal(r.status, 200);
  raceResults.push(
    await runMfaRace({
      name: "Password-only login versus enrollment",
      uid,
      email: studentEmail,
      password: "NewStudent@123",
      factor: code(r.data.secret),
      reverse,
      enrollment: { sessionId },
    }),
  );
  ok(true, "independent-PDO enrollment race: no unverified session survives activation");
}
writeFileSync(
  "C:/xampp/htdocs/nexus-tst-loyalty-main/audit/mfa-concurrency-current-results.json",
  JSON.stringify(
    {
      scenarios: raceResults.length,
      passed: raceResults.length,
      failed: 0,
      boundary:
        "Independent PDO workers; actual waiting and persisted service readback. Included within API assertion counts, not added again.",
      results: raceResults,
    },
    null,
    2,
  ) + "\n",
);
ok(
  sql("SELECT COUNT(*) FROM schema_migrations WHERE migration='026_user_mfa.sql'") === "1",
  "forward MFA migration rehearsed",
);
console.log(`${passed} passed, 0 failed`);
