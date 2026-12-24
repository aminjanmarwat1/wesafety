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
let r = await call("GET", "/api/notifications/preferences");
check(r.status === 401, "anonymous scheduling preferences denied");
r = await call("POST", "/api/auth/login", {
  email: "manager@tstpartner.com",
  password: "Manager@123",
});
assert.equal(r.status, 200);
r = await call("GET", "/api/notifications/preferences");
const p = r.data.preferences;
check(
  p.digest === "off" && p.schedulingVersion === 0,
  "new accounts do not silently opt into digest scheduling",
);
r = await call("PUT", "/api/notifications/preferences", { preferences: p }, false);
check(r.status === 419, "scheduling save requires CSRF");
const invalid = { ...p, quietHours: true, quietFrom: "08:00", quietTo: "08:00" };
r = await call("PUT", "/api/notifications/preferences", { preferences: invalid });
check(r.status === 422 && r.errors.quietTo, "equal quiet-hour endpoints rejected by real API");
r = await call("PUT", "/api/notifications/preferences", {
  preferences: {
    ...p,
    digest: "daily",
    digestTime: "08:00",
    quietHours: true,
    quietFrom: "22:00",
    quietTo: "07:00",
    emailSuppression: { financial: { eventId: 999999, mailId: 999999 } },
  },
  userId: 999999,
});
check(
  r.status === 200 &&
    r.data.preferences.digest === "daily" &&
    r.data.preferences.quietHours &&
    !r.data.preferences.emailSuppression.financial,
  "real API persists owner scheduling and ignores forged suppression metadata",
);
const output = execFileSync(
  "C:/xampp/php/php.exe",
  ["C:/xampp/htdocs/nexus-tst-loyalty-main/audit/notification-schedule-db-checks.php"],
  { encoding: "utf8", timeout: 120000 },
);
process.stdout.write(output);
const result = output.match(/(\d+) passed, 0 failed/);
assert.ok(result, "PHP service/readback acceptance incomplete");
passed += Number(result[1]);
console.log(`${passed} passed, 0 failed`);
