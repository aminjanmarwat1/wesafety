import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
if (
  process.env.TEST_DB !== "tst_partner_platform_test" ||
  process.env.API !== "http://127.0.0.1:8001"
)
  throw new Error("Guarded isolated API runner required");
process.env.DB_DATABASE = "tst_partner_platform_test";
let passed = 0;
const check = (value, label) => {
  assert.ok(value, label);
  passed++;
  console.log("PASS " + label);
};
const jar = {};
async function call(method, path, body, csrf = true) {
  const headers = {
    Origin: "http://localhost:2027",
    "Content-Type": "application/json",
    Cookie: Object.entries(jar)
      .map(([k, v]) => `${k}=${v}`)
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
  return { status: response.status, ...(await response.json()) };
}
let r = await call("GET", "/api/notifications/unread-count");
check(r.status === 401, "anonymous notification cursor denied");
r = await call("POST", "/api/auth/login", {
  email: "manager@tstpartner.com",
  password: "Manager@123",
});
assert.equal(r.status, 200);
r = await call("GET", "/api/notifications/preferences");
const p = r.data.preferences;
check(
  p.sound === false && p.soundVersion === 0,
  "new staff account has sound off without consent marker",
);
r = await call(
  "PUT",
  "/api/notifications/preferences",
  { preferences: { ...p, sound: true } },
  false,
);
check(r.status === 419, "sound consent requires CSRF");
r = await call("PUT", "/api/notifications/preferences", { preferences: { ...p, sound: "yes" } });
check(r.status === 422 && r.errors.sound, "non-boolean sound value rejected");
r = await call("PUT", "/api/notifications/preferences", {
  preferences: { ...p, sound: true },
  userId: 999999,
});
check(
  r.status === 200 && r.data.preferences.sound === true && r.data.preferences.soundVersion === 1,
  "real API saves explicit owner sound consent and ignores forged user target",
);
r = await call("GET", "/api/notifications/preferences");
check(r.data.preferences.sound === true, "sound consent survives reload");
r = await call("GET", "/api/notifications/unread-count?latest=6");
check(
  r.status === 200 &&
    "newestAt" in r.data &&
    "newestUnreadAt" in r.data &&
    (r.data.newestAt === null || !Number.isNaN(Date.parse(r.data.newestAt))),
  "summary exposes server-time cursor fields",
);
const output = execFileSync(
  "C:/xampp/php/php.exe",
  ["C:/xampp/htdocs/nexus-tst-loyalty-main/audit/sound-db-checks.php"],
  { encoding: "utf8", timeout: 120000 },
);
process.stdout.write(output);
const result = output.match(/(\d+) passed, 0 failed/);
assert.ok(result, "PHP service/readback acceptance incomplete");
passed += Number(result[1]);
r = await call("PUT", "/api/notifications/preferences", {
  preferences: { ...p, sound: false },
});
check(r.status === 200 && r.data.preferences.sound === false, "sound opt-out persists");
console.log(`${passed} passed, 0 failed`);
