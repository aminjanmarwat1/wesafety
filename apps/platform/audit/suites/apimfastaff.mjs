import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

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

const staff = await login("manager@tstpartner.com", "Manager@123");
const learner = await login("student@example.com", "Student@123");
const affiliate = await login("affiliate@tstpartner.com", "Affiliate@123");
const sa = await login("admin@tstpartner.com", "Admin@123", true);
let r = await sa.call("PUT", "/api/settings/platform", {
  section: "mfa",
  value: { requiredForStaff: true },
  password: "Admin@123",
  code: "000000",
});
ok(r.status === 422 && r.errors.code, "unenrolled Super Admin cannot enable staff enforcement");
r = await sa.call("POST", "/api/auth/mfa/enroll", { password: "Admin@123" });
assert.equal(r.status, 200);
const saSecret = r.data.secret;
r = await sa.call("POST", "/api/auth/mfa/confirm", { password: "Admin@123", code: code(saSecret) });
assert.equal(r.status, 200);
export const saRecovery = r.data.recoveryCodes;
r = await staff.call("PUT", "/api/settings/platform", {
  section: "mfa",
  value: { requiredForStaff: true },
  password: "Manager@123",
  code: saRecovery[0],
});
ok(r.status === 403, "ordinary staff cannot alter the platform MFA policy");
const policy = (requiredForStaff, password = "Admin@123", factor = saRecovery[0]) => ({
  section: "mfa",
  value: { requiredForStaff },
  password,
  code: factor,
});
r = await sa.call("PUT", "/api/settings/platform", policy(true), false);
ok(r.status === 419, "staff policy requires CSRF before factor verification");
r = await sa.call("PUT", "/api/settings/platform", policy(true, "Wrong@123"));
ok(r.status === 422, "staff policy requires current password");
r = await sa.call("PUT", "/api/settings/platform", policy(true, "Admin@123", code(saSecret, true)));
ok(r.status === 422, "staff policy requires a valid one-time factor");
r = await sa.call("PUT", "/api/settings/platform", policy(true));
ok(
  r.status === 200 && r.data.editable.values.mfa.requiredForStaff,
  "verified Super Admin enables persisted enforcement",
);
ok(
  JSON.parse(sql("SELECT settings FROM platform_settings WHERE id=1")).sections.mfa
    .requiredForStaff === true,
  "enforcement is read back from actual storage",
);
r = await staff.call("GET", "/api/students");
ok(
  r.status === 403 && r.code === "mfa_enrollment_required",
  "existing unenrolled staff session loses business access",
);
r = await staff.call("GET", "/api/auth/me");
ok(r.status === 200, "restricted session can inspect its own authentication state");
r = await staff.call("GET", "/api/account/security");
ok(r.status === 200, "restricted session retains own security status");
r = await staff.call("GET", "/api/auth/mfa");
ok(
  r.status === 200 && r.data.enrollmentRequired && r.data.requiredForStaff,
  "real status exposes required staff enrollment",
);
await sa.call("PUT", "/api/settings/platform", {
  section: "maintenance",
  value: { enabled: true },
});
r = await staff.call("GET", "/api/auth/mfa");
ok(
  r.status === 200 && r.data.enrollmentRequired,
  "maintenance retains own required-enrollment recovery status",
);
await sa.call("PUT", "/api/settings/platform", {
  section: "maintenance",
  value: { enabled: false },
});
const sales = await login("sales@example.com", "Sales@123");
sql("UPDATE users SET must_change_password=1 WHERE email='sales@example.com'");
r = await sales.call("GET", "/api/auth/mfa");
ok(
  r.status === 403 && r.code === "password_change_required",
  "forced password change precedes mandatory enrollment",
);
r = await sales.call("POST", "/api/auth/change-password", {
  currentPassword: "Sales@123",
  newPassword: "SalesFixture@2026",
  confirmPassword: "SalesFixture@2026",
});
ok(r.status === 200, "restricted staff can actually complete forced password change");
r = await sales.call("GET", "/api/sales/customers");
ok(
  r.status === 403 && r.code === "mfa_enrollment_required",
  "password change alone does not bypass enrollment restriction",
);
const newStaff = await login("manager@tstpartner.com", "Manager@123");
r = await newStaff.call("GET", "/api/students");
ok(
  r.status === 403 && r.code === "mfa_enrollment_required",
  "new password-only staff session is restricted",
);
r = await learner.call("GET", "/api/auth/mfa");
ok(r.status === 200 && !r.data.requiredForStaff, "learner remains outside staff enforcement");
r = await affiliate.call("GET", "/api/auth/mfa");
ok(r.status === 200 && !r.data.requiredForStaff, "affiliate remains outside staff enforcement");
r = await sa.call("POST", "/api/auth/mfa/disable", { password: "Admin@123", code: saRecovery[1] });
ok(
  r.status === 409 && r.code === "mfa_required_for_staff",
  "enforcing Super Admin cannot remove its factor",
);
r = await staff.call("POST", "/api/auth/mfa/enroll", { password: "Manager@123" });
assert.equal(r.status, 200);
const staffSecret = r.data.secret;
r = await staff.call("POST", "/api/auth/mfa/confirm", {
  password: "Manager@123",
  code: code(staffSecret),
});
ok(
  r.status === 200 && r.data.recoveryCodes.length === 8,
  "restricted staff can complete verified enrollment",
);
const staffRecovery = r.data.recoveryCodes;
r = await staff.call("GET", "/api/students");
ok(r.status === 200, "enrolled staff resumes business APIs");
r = await newStaff.call("GET", "/api/auth/me");
ok(r.status === 401, "enrollment revokes other password-only staff sessions");
r = await staff.call("POST", "/api/auth/mfa/disable", {
  password: "Manager@123",
  code: staffRecovery[0],
});
ok(r.status === 409, "ordinary enrolled staff factor removal is refused while required");
r = await sa.call("PUT", "/api/settings/platform", policy(false, "Admin@123", saRecovery[1]));
ok(
  r.status === 200 && !r.data.editable.values.mfa.requiredForStaff,
  "refused factor removal did not consume recovery code and verified policy removal succeeds",
);
r = await staff.call("POST", "/api/auth/mfa/disable", {
  password: "Manager@123",
  code: staffRecovery[0],
});
ok(
  r.status === 200 && !r.data.enabled,
  "staff can remove factor after policy removal without losing its code",
);
console.log(`${passed} passed, 0 failed`);
