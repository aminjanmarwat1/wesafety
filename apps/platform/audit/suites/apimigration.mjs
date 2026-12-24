import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
// Forward-only migration rehearsal (020 → 027 on populated data), then the real API on the upgraded schema.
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
const output = execFileSync(
  "C:/xampp/php/php.exe",
  ["C:/xampp/htdocs/nexus-tst-loyalty-main/audit/migration-rehearsal.php"],
  { encoding: "utf8", timeout: 300000 },
);
process.stdout.write(output);
const result = output.match(/(\d+) passed, 0 failed/);
assert.ok(result, "migration rehearsal incomplete");
passed += Number(result[1]);

function client() {
  const jar = {};
  return async (method, path, body) => {
    const headers = {
      Origin: "http://localhost:2027",
      "Content-Type": "application/json",
      Cookie: Object.entries(jar)
        .map(([k, v]) => `${k}=${v}`)
        .join("; "),
    };
    if (jar.tst_csrf && method !== "GET") headers["X-CSRF-Token"] = jar.tst_csrf;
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
  };
}
const manager = client();
let r = await manager("POST", "/api/auth/login", {
  email: "manager@tstpartner.com",
  password: "Manager@123",
});
check(r.status === 200, "seeded credentials still sign in after the upgrade");
r = await manager("GET", "/api/orders");
check(r.status === 200 && r.data.items.length > 0, "existing orders list on the upgraded schema");
// Staff manage materials through ?manage=1 (the plain list is the affiliate feed), as the UI does.
for (const path of [
  "/api/announcements",
  "/api/materials?manage=1",
  "/api/notifications/preferences",
]) {
  r = await manager("GET", path);
  check(r.status === 200, `${path} answers on the upgraded schema`);
}
check(
  r.data.preferences.sound === false &&
    r.data.preferences.soundVersion === 0 &&
    r.data.preferences.digest === "off",
  "upgraded accounts are not silently opted into sound or digests",
);
const sa = client();
r = await sa("POST", "/api/auth/admin-login", {
  email: "admin@tstpartner.com",
  password: "Admin@123",
});
check(r.status === 200, "Super Admin signs in after the upgrade");
r = await sa("GET", "/api/settings/platform");
check(
  r.status === 200 && r.data.editable.values.maintenance.enabled === false,
  "platform settings readable; maintenance off after the upgrade",
);
console.log(`${passed} passed, 0 failed`);
