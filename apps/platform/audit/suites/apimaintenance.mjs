import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
if (
  process.env.TEST_DB !== "tst_partner_platform_test" ||
  process.env.API !== "http://127.0.0.1:8001"
)
  throw new Error("Explicit isolated runner required");
let passed = 0;
const ok = (condition, label) => {
  assert.ok(condition, label);
  passed++;
  console.log("PASS " + label);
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
      return {
        status: response.status,
        retry: response.headers.get("Retry-After"),
        ...(await response.json()),
      };
    },
  };
}
async function login(email, password, privileged = false) {
  const c = client();
  assert.equal(
    (
      await c.call("POST", privileged ? "/api/auth/admin-login" : "/api/auth/login", {
        email,
        password,
      })
    ).status,
    200,
  );
  return c;
}
const sa = await login("admin@tstpartner.com", "Admin@123", true);
const ordinary = [];
for (const [email, password] of [
  ["manager@tstpartner.com", "Manager@123"],
  ["student@example.com", "Student@123"],
  ["partners@safetyfirst.pk", "Affiliate@123"],
  ["sales@example.com", "Sales@123"],
])
  ordinary.push(await login(email, password));
const endpoint = "/api/settings/platform";
const setting = (enabled) => ({ section: "maintenance", value: { enabled } });
let r = await ordinary[0].call("PUT", endpoint, setting(true));
ok(r.status === 403, "ordinary admin cannot toggle maintenance");
r = await sa.call("PUT", endpoint, setting("yes"));
ok(r.status === 422, "maintenance validates boolean");
r = await sa.call("PUT", endpoint, setting(true), false);
ok(r.status === 419 || r.status === 403, "maintenance toggle requires CSRF");
r = await sa.call("PUT", endpoint, setting(true));
ok(
  r.status === 200 && r.data.editable.values.maintenance.enabled,
  "Super Admin enables persistent maintenance",
);
const raw = execFileSync(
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
    "SELECT settings FROM platform_settings WHERE id=1",
  ],
  { encoding: "utf8" },
).trim();
ok(JSON.parse(raw).sections.maintenance.enabled === true, "database readback confirms mode");
for (const c of ordinary) {
  r = await c.call("GET", "/api/announcements");
  ok(
    r.status === 503 && r.code === "maintenance_mode" && r.retry === "300",
    "ordinary business access denied with retry semantics",
  );
  r = await c.call("GET", "/api/auth/me");
  ok(r.status === 200, "account session remains usable for security/recovery");
}
r = await client().call("GET", "/api/settings/public");
ok(
  r.status === 200 &&
    r.data.maintenance &&
    !r.data.learnerRegistration &&
    !r.data.affiliateApplications,
  "public state is honest and new registrations disabled",
);
for (const path of ["/api/auth/register", "/api/affiliates/register"]) {
  r = await client().call("POST", path, {});
  ok(
    r.status === 503 && r.code === "maintenance_mode",
    "public account creation blocked server-side",
  );
}
r = await client().call("POST", "/api/referrals/track", { code: "NO-SUCH-CODE", landingPage: "/" });
ok(
  r.status === 503 && r.code === "maintenance_mode",
  "public referral tracking write blocked server-side",
);
r = await client().call("GET", "/api/announcements");
ok(r.status === 401, "maintenance does not bypass authentication");
r = await sa.call("GET", endpoint);
ok(
  r.status === 200 && r.data.editable.values.maintenance.enabled,
  "private recovery settings remain available",
);
const recovery = await login("admin@tstpartner.com", "Admin@123", true);
r = await recovery.call("PUT", endpoint, setting(false));
ok(
  r.status === 200 && !r.data.editable.values.maintenance.enabled,
  "fresh private session can recover by disabling maintenance",
);
for (const c of ordinary) {
  r = await c.call("GET", "/api/announcements");
  ok(r.status === 200, "existing ordinary session resumes without login reset");
}
r = await client().call("GET", "/api/settings/public");
ok(!r.data.maintenance && r.data.learnerRegistration, "original registration policy restored");
r = await client().call("POST", "/api/referrals/track", { code: "NO-SUCH-CODE", landingPage: "/" });
ok(
  r.status === 200 && r.data.valid === false,
  "public referral tracking resumes after maintenance",
);
console.log(`${passed} passed, 0 failed`);
