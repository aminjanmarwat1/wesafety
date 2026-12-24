for (const u of [process.env.API, process.env.BASE, process.argv[2]])
  if (u && /:(8000|2026)(?![0-9])/.test(u))
    throw new Error("refusing: points at the dev servers (working database)");
if (!/_test$/.test(process.env.TEST_DB ?? "tst_partner_platform_test"))
  throw new Error("only runs against a *_test database (TEST_DB)");
// End-to-end checks against the Core PHP API. Usage: node apitest.mjs [baseUrl]
import { execFileSync } from "node:child_process";
const BASE = process.argv[2] ?? process.env.API ?? "http://127.0.0.1:8001";
const ORIGIN = process.env.BASE ?? "http://localhost:2027";
let pass = 0,
  fail = 0;
const ok = (cond, label, extra) => {
  if (cond) {
    pass++;
    console.log("  âœ“", label);
  } else {
    fail++;
    console.log("  âœ—", label, extra !== undefined ? JSON.stringify(extra).slice(0, 400) : "");
  }
};

function client() {
  const jar = {};
  return {
    jar,
    async call(method, path, body, { headers = {}, csrf = true } = {}) {
      const h = { Origin: ORIGIN, ...headers };
      if (body !== undefined && !h["Content-Type"]) h["Content-Type"] = "application/json";
      if (csrf && jar.tst_csrf && method !== "GET") h["X-CSRF-Token"] = jar.tst_csrf;
      const cookie = Object.entries(jar)
        .filter(([, v]) => v)
        .map(([k, v]) => `${k}=${v}`)
        .join("; ");
      if (cookie) h.Cookie = cookie;
      const res = await fetch(BASE + path, {
        method,
        headers: h,
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      for (const c of res.headers.getSetCookie?.() ?? []) {
        const [kv] = c.split(";");
        const [k, v] = kv.split("=");
        jar[k] = /expires=Thu, 01 Jan 1970|Max-Age=0/i.test(c) || v === "deleted" ? "" : v;
      }
      let json = null;
      try {
        json = await res.json();
      } catch {}
      return { status: res.status, json, headers: res.headers };
    },
  };
}

const sa = client();
console.log("System");
let r = await sa.call("GET", "/api/health");
ok(r.status === 200 && r.json.data.database === true, "health ok", r.json);
r = await sa.call("GET", "/api/nope");
ok(r.status === 404 && r.json.success === false, "unknown route 404");
r = await sa.call("GET", "/api/team");
ok(r.status === 401, "team requires auth", r.status);

console.log("Auth");
r = await sa.call("POST", "/api/auth/admin-login", { email: "", password: "" });
ok(
  r.status === 422 && r.json.errors.email && r.json.errors.password,
  "login validation 422",
  r.json,
);
r = await sa.call("POST", "/api/auth/admin-login", {
  email: "manager@tstpartner.com",
  password: "Manager@123",
});
ok(
  r.status === 403 && r.json.code === "wrong_portal",
  "admin-login rejects non super admin with 403",
  r.json,
);
r = await sa.call("POST", "/api/auth/login", {
  email: "admin@tstpartner.com",
  password: "Admin@123",
});
ok(
  r.status === 401 && r.json.message === "Invalid email or password.",
  "common login hides super admin (generic 401)",
  r.json,
);
r = await sa.call("POST", "/api/auth/admin-login", {
  email: "admin@tstpartner.com",
  password: "wrong-one",
});
ok(r.status === 401, "wrong password 401");
r = await sa.call(
  "POST",
  "/api/auth/admin-login",
  { email: "admin@tstpartner.com", password: "Admin@123" },
  { headers: { Origin: "https://evil.example" } },
);
ok(r.status === 403, "foreign origin refused", r.status);
r = await sa.call("POST", "/api/auth/admin-login", "x", {
  headers: { "Content-Type": "text/plain" },
});
ok(r.status === 415, "non-JSON body rejected", r.status);
r = await sa.call("POST", "/api/auth/admin-login", {
  email: "admin@tstpartner.com",
  password: "Admin@123",
});
ok(r.status === 200 && r.json.data.user.role === "super_admin", "super admin login", r.json);
ok(r.headers.get("access-control-allow-origin") === ORIGIN, "CORS echoes the allowed origin only");
ok(
  !JSON.stringify(r.json).includes("password_hash") && !JSON.stringify(r.json).includes("$2y$"),
  "no hash in response",
);
ok(
  sa.jar.tst_session?.length === 64 && sa.jar.tst_csrf?.length === 64,
  "session + csrf cookies set",
);
ok(
  Array.isArray(r.json.data.user.permissions) &&
    r.json.data.user.permissions.includes("team.create"),
  "permissions returned",
);
r = await sa.call("GET", "/api/auth/me");
ok(r.status === 200 && r.json.data.user.email === "admin@tstpartner.com", "me", r.json);

console.log("Team list");
r = await sa.call("GET", "/api/team");
ok(
  r.status === 200 && r.json.data.items.length === 10 && r.json.data.pagination.total === 26,
  "list paginated (26 members)",
  r.json?.data?.pagination,
);
ok(
  r.json.data.summary.byStatus.active > 0 && r.json.data.summary.byRole.sales_agent >= 8,
  "summary",
  r.json.data.summary,
);
ok(!r.json.data.items.some((m) => m.email === "admin@tstpartner.com"), "super admin not listed");
r = await sa.call("GET", "/api/team?q=hina&per_page=20");
ok(
  r.json.data.items.length === 1 && r.json.data.items[0].name === "Hina Malik",
  "search",
  r.json.data.items.map((m) => m.name),
);
r = await sa.call("GET", "/api/team?role=finance&status=pending");
ok(
  r.json.data.items.length === 1 && r.json.data.items[0].name === "Shoaib Anwar",
  "role + status filter",
);
r = await sa.call("GET", "/api/team?department=Customer%20Support&per_page=50");
ok(
  r.json.data.items.every((m) => m.department === "Customer Support") &&
    r.json.data.items.length === 5,
  "department filter",
  r.json.data.items.length,
);
r = await sa.call("GET", "/api/team?sort=joined&dir=desc&per_page=50");
ok(
  r.json.data.items[0].name === "Laiba Kamran" ||
    r.json.data.items[0].joinedAt >= r.json.data.items[1].joinedAt,
  "sort joined desc",
);
r = await sa.call("GET", "/api/team?sort=lastLogin&dir=desc&per_page=50");
const ll = r.json.data.items;
ok(
  ll[ll.length - 1].lastLoginAt === null && ll[0].lastLoginAt !== null,
  "never-signed-in sorts last",
);
r = await sa.call("GET", "/api/team?page=3&per_page=10");
ok(
  r.json.data.pagination.page === 3 && r.json.data.items.length === 6,
  "page 3",
  r.json.data.pagination,
);

console.log("Team create");
r = await sa.call("POST", "/api/team", {
  name: "Te",
  email: "bad",
  phone: "1",
  department: "",
  jobTitle: "",
  role: "super_admin",
  status: "active",
  username: "A!",
  password: "weak",
});
ok(
  r.status === 422 &&
    ["name", "email", "phone", "department", "jobTitle", "role", "username", "password"].every(
      (k) => r.json.errors[k],
    ),
  "field validation",
  r.json.errors,
);
ok(r.json.errors.role === "That role can't be assigned.", "cannot create super admin");
r = await sa.call("POST", "/api/team", {
  name: "Test Person",
  email: "hina.malik@tstpartner.com",
  phone: "+92 300 1234567",
  department: "Sales",
  jobTitle: "Tester",
  role: "support",
  status: "active",
  username: "hina_malik",
  password: "Strong@Pass123",
});
ok(
  r.status === 422 && r.json.errors.email && r.json.errors.username,
  "duplicate email + username",
  r.json.errors,
);
r = await sa.call(
  "POST",
  "/api/team",
  {
    name: "Api Tester",
    email: "api.tester@tstpartner.com",
    phone: "+92 300 1234567",
    department: "Sales",
    jobTitle: "QA Agent",
    role: "sales_agent",
    status: "active",
    username: "api_tester",
    password: "Strong@Pass123",
  },
  { csrf: false },
);
ok(r.status === 419, "csrf required", r.status);
r = await sa.call("POST", "/api/team", {
  name: "Api Tester",
  email: "Api.Tester@tstpartner.com",
  phone: "+92 300 1234567",
  department: "Sales",
  jobTitle: "QA Agent",
  role: "sales_agent",
  status: "active",
  username: "api_tester",
  password: "Strong@Pass123",
});
ok(
  r.status === 201 &&
    r.json.data.email === "api.tester@tstpartner.com" &&
    r.json.data.role === "sales_agent",
  "created",
  r.json,
);
const id = r.json.data.id;

console.log("Team show / update");
r = await sa.call("GET", `/api/team/${id}`);
ok(
  r.status === 200 && r.json.data.activity.some((a) => a.title === "Account created"),
  "show + activity",
  r.json.data?.activity,
);
r = await sa.call("GET", `/api/team/not-a-uuid`);
ok(r.status === 404, "bad id 404");
r = await sa.call("PUT", `/api/team/${id}`, {
  name: "Api Tester Two",
  email: "api.tester@tstpartner.com",
  phone: "+92 300 1234567",
  department: "Operations",
  jobTitle: "QA Lead",
  role: "support",
  status: "active",
  photo: null,
});
ok(
  r.status === 200 && r.json.data.role === "support" && r.json.data.department === "Operations",
  "updated",
  r.json,
);
r = await sa.call("PUT", `/api/team/${id}`, {
  name: "Api Tester Two",
  email: "api.tester@tstpartner.com",
  phone: "+92 300 1234567",
  department: "Operations",
  jobTitle: "QA Lead",
  role: "super_admin",
  status: "active",
});
ok(r.status === 422 && r.json.errors.role, "cannot promote to super admin");
const png =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
r = await sa.call("PUT", `/api/team/${id}`, {
  name: "Api Tester Two",
  email: "api.tester@tstpartner.com",
  phone: "+92 300 1234567",
  department: "Operations",
  jobTitle: "QA Lead",
  role: "sales_agent",
  status: "active",
  photo: png,
});
ok(
  r.status === 200 && r.json.data.photo?.startsWith("/api/files/avatars/"),
  "photo stored",
  r.json.data?.photo,
);
const photo = r.json.data.photo;
const img = await sa.call("GET", photo);
ok(img.status === 200 || img.json === null, "photo served to signed-in user", img.status);
r = await sa.call("GET", `/api/team/${id}`);
ok(
  r.json.data.activity.some((a) => a.title === "Role changed"),
  "role change logged",
  r.json.data.activity.map((a) => a.title),
);

console.log("Status / password / delete");
const member = client();
r = await member.call("POST", "/api/auth/login", {
  email: "api.tester@tstpartner.com",
  password: "Strong@Pass123",
});
ok(r.status === 200 && r.json.data.user.role === "sales_agent", "new member can sign in", r.json);
r = await sa.call("POST", `/api/team/${id}/deactivate`);
ok(r.status === 200 && r.json.data.status === "inactive", "deactivated");
r = await member.call("GET", "/api/auth/me");
ok(r.status === 401, "deactivated member's session ended", r.status);
r = await member.call("POST", "/api/auth/login", {
  email: "api.tester@tstpartner.com",
  password: "Strong@Pass123",
});
ok(r.status === 403 && r.json.code === "account_inactive", "inactive cannot sign in", r.json);
r = await sa.call("POST", `/api/team/${id}/activate`);
ok(r.status === 200 && r.json.data.status === "active", "activated");
// A second device signed in before the reset — the reset must end it.
const memberDevice2 = client();
r = await memberDevice2.call("POST", "/api/auth/login", {
  email: "api.tester@tstpartner.com",
  password: "Strong@Pass123",
});
ok(r.status === 200, "member signed in on a second device");
r = await sa.call("POST", `/api/team/${id}/reset-password`, {});
ok(r.status === 422 && r.json.errors.temporaryPassword, "reset needs a temporary password", r.json);
r = await sa.call("POST", `/api/team/${id}/reset-password`, { temporaryPassword: "short" });
ok(r.status === 422 && r.json.errors.temporaryPassword, "weak temporary password rejected");
const temp = "Temp#Reset2026";
r = await sa.call("POST", `/api/team/${id}/reset-password`, { temporaryPassword: temp });
ok(
  r.status === 200 && r.json.data.mustChangePassword === true && r.json.data.sessionsRevoked >= 1,
  "reset password",
  r.json,
);
ok(
  !JSON.stringify(r.json).includes(temp) && !("temporaryPassword" in r.json.data),
  "reset response contains no password",
);
r = await memberDevice2.call("GET", "/api/auth/me");
ok(r.status === 401, "reset ends existing sessions", r.status);
r = await sa.call("GET", `/api/team/${id}`);
ok(
  r.json.data.activity.some((a) => a.title === "Password reset by administrator") &&
    !JSON.stringify(r.json).includes(temp),
  "reset logged without the password",
);
r = await member.call("POST", "/api/auth/login", {
  email: "api.tester@tstpartner.com",
  password: "Strong@Pass123",
});
ok(r.status === 401, "old password stops working");
r = await member.call("POST", "/api/auth/login", {
  email: "api.tester@tstpartner.com",
  password: temp,
});
ok(
  r.status === 200 && r.json.data.user.mustChangePassword === true,
  "temp password works + must change",
  r.json?.data?.user?.mustChangePassword,
);

console.log("Forced password change");
r = await member.call("GET", "/api/auth/me");
ok(
  r.status === 200 && r.json.data.user.mustChangePassword === true,
  "me allowed while change required",
);
for (const path of ["/api/departments", "/api/team", "/api/roles"]) {
  r = await member.call("GET", path);
  ok(
    r.status === 403 && r.json.code === "password_change_required",
    `${path} blocked until password changed`,
    r.json,
  );
}
r = await member.call("POST", "/api/auth/verify-password", { password: temp });
ok(r.status === 403 && r.json.code === "password_change_required", "verify-password blocked too");
r = await member.call("POST", "/api/auth/change-password", {
  currentPassword: temp,
  newPassword: "Brand#New2026",
  confirmPassword: "Brand#New2027",
});
ok(r.status === 422 && r.json.errors.confirm, "confirmation mismatch", r.json);
r = await member.call("POST", "/api/auth/change-password", {
  currentPassword: temp,
  newPassword: temp,
  confirmPassword: temp,
});
ok(r.status === 422 && r.json.errors.next, "must differ from temporary password", r.json);
r = await member.call("POST", "/api/auth/change-password", {
  currentPassword: "nope",
  newPassword: "Brand#New2026",
  confirmPassword: "Brand#New2026",
});
ok(r.status === 422 && /temporary/.test(r.json.errors.current), "wrong temporary password", r.json);
r = await member.call("POST", "/api/auth/change-password", {
  currentPassword: temp,
  newPassword: "Brand#New2026",
  confirmPassword: "Brand#New2026",
});
ok(
  r.status === 200 &&
    r.json.data.user.mustChangePassword === false &&
    r.json.message === "Password changed successfully.",
  "forced change completed",
  r.json,
);
ok(
  !JSON.stringify(r.json).includes("Brand#New2026") && !JSON.stringify(r.json).includes("$2y$"),
  "no password or hash in response",
);
r = await member.call("GET", "/api/departments");
ok(r.status === 200, "current session continues after change", r.status);
r = await member.call("GET", "/api/team");
ok(
  r.status === 403 && r.json.code !== "password_change_required",
  "sales agent cannot open Team API",
  r.json,
);
r = await sa.call("GET", `/api/team/${id}`);
ok(
  r.json.data.activity.some((a) => a.title === "Forced password change completed"),
  "forced change logged",
  r.json.data.activity.map((a) => a.title),
);
ok(r.json.data.member.mustChangePassword === false, "flag cleared on member");
r = await sa.call("DELETE", `/api/team/${id}`);
ok(r.status === 200, "soft deleted");
r = await sa.call("GET", `/api/team/${id}`);
ok(r.status === 404, "deleted member hidden");
r = await member.call("GET", "/api/auth/me");
ok(r.status === 401, "deleted member signed out");
r = await sa.call("POST", `/api/team/${id}/restore`);
ok(r.status === 200 && r.json.data.status === "active", "restored (undo)");
r = await sa.call("GET", "/api/auth/me");
const saId = r.json.data.user.id;
r = await sa.call("DELETE", `/api/team/${saId}`);
ok(r.status === 403, "primary super admin cannot be deleted", r.json);
r = await sa.call("POST", `/api/team/${saId}/deactivate`);
ok(r.status === 404, "super admin cannot be deactivated via Team", r.status);

console.log("Roles & permissions");
r = await sa.call("GET", "/api/roles");
ok(r.status === 200 && r.json.data.length === 8, "roles list");
const salesRole = r.json.data.find((x) => x.slug === "sales_agent");
ok(salesRole.permissions.includes("leads.delete"), "default permissions seeded");
r = await sa.call("GET", "/api/permissions");
// 78 module permissions + students.import/groups + courses.archive + enrollments.complete/cancel
ok(
  r.status === 200 &&
    r.json.data.length === 118 &&
    [
      "announcements.view",
      "announcements.create",
      "announcements.edit",
      "materials.view",
      "materials.create",
      "materials.edit",
    ].every((name) => r.json.data.some((permission) => permission.name === name)),
  "permissions list",
  r.json.data?.length,
);
r = await sa.call("GET", "/api/roles/super_admin/permissions");
ok(
  r.status === 200 &&
    r.json.data.permissions.length === 118 &&
    [
      "announcements.view",
      "announcements.create",
      "announcements.edit",
      "materials.view",
      "materials.create",
      "materials.edit",
    ].every((name) => r.json.data.permissions.includes(name)),
  "role permissions by slug",
);
r = await sa.call("PUT", "/api/roles/super_admin/permissions", { permissions: [] });
ok(r.status === 403, "protected role locked", r.json);
r = await sa.call("PUT", "/api/roles/marketing/permissions", { permissions: ["team.create"] });
ok(r.status === 422, "team perms reserved");
r = await sa.call("PUT", "/api/roles/marketing/permissions", {
  permissions: ["campaigns.edit", "reports.view", "nope.view"],
});
ok(r.status === 422, "unknown permission rejected");
r = await sa.call("PUT", `/api/roles/${salesRole.id}/permissions`, {
  permissions: [...salesRole.permissions, "reports.view"],
});
ok(r.status === 200 && r.json.data.permissions.includes("reports.view"), "permissions saved by id");
r = await sa.call("PUT", "/api/roles/marketing/permissions", { permissions: ["campaigns.edit"] });
ok(r.json.data.permissions.includes("campaigns.view"), "view implied");
// put marketing back to defaults
await sa.call("PUT", "/api/roles/marketing/permissions", {
  permissions: [
    "affiliates.view",
    "affiliates.create",
    "affiliates.edit",
    "referrals.view",
    "referrals.edit",
    "campaigns.view",
    "campaigns.create",
    "campaigns.edit",
    "campaigns.delete",
    "reports.view",
  ],
});
await sa.call("PUT", `/api/roles/${salesRole.id}/permissions`, {
  permissions: salesRole.permissions,
});

console.log("Portals via common login");
for (const [email, pw, role] of [
  ["manager@tstpartner.com", "Manager@123", "admin"],
  ["affiliate@tstpartner.com", "Affiliate@123", "affiliate"],
  ["sales@example.com", "Sales@123", "sales_agent"],
  ["student@example.com", "Student@123", "student"],
]) {
  const c = client();
  r = await c.call("POST", "/api/auth/login", { email, password: pw });
  ok(r.status === 200 && r.json.data.user.role === role, `${role} signs in`, r.json);
  if (role === "admin") {
    r = await c.call("GET", "/api/team");
    ok(r.status === 403, "admin/manager cannot use Team API", r.status);
  }
  if (role === "affiliate")
    ok(r.json.data?.user?.profile?.affiliate?.partnerCode === "KAMRAN31", "affiliate profile");
}
r = await client().call("POST", "/api/auth/login", {
  email: "pending@tstpartner.com",
  password: "Affiliate@123",
});
ok(r.status === 403 && /under review/.test(r.json.message), "pending affiliate message", r.json);
r = await client().call("POST", "/api/auth/login", {
  email: "hina.malik@tstpartner.com",
  password: "Team@12345!",
});
ok(r.status === 403 && r.json.code === "no_portal", "support role has no portal yet", r.json);

console.log("Register + change password");
const learner = client();
r = await learner.call("POST", "/api/auth/register", {
  firstName: "New",
  lastName: "Learner",
  email: "student@example.com",
  phone: "+92 300 1112222",
  password: "Learner@12345",
  referralCode: "KAMRAN31",
});
ok(r.status === 422 && r.json.errors.email, "duplicate email on register", r.json);
r = await learner.call("POST", "/api/auth/register", {
  firstName: "New",
  lastName: "Learner",
  email: "new.learner@example.com",
  phone: "+92 300 1112222",
  password: "Learner@12345",
  referralCode: "KAMRAN31",
});
ok(
  r.status === 201 &&
    r.json.data.user.role === "student" &&
    r.json.data.user.profile.student.studentCode.startsWith("STU-"),
  "registered + signed in",
  r.json,
);
r = await client().call("GET", "/api/auth/password-policy");
ok(
  r.status === 200 && r.json.data.minLength === 10 && r.json.data.requireSymbol === true,
  "password policy published",
  r.json,
);
r = await client().call(
  "POST",
  "/api/auth/change-password",
  { currentPassword: "x", newPassword: "y", confirmPassword: "y" },
  { headers: {} },
);
ok(r.status === 401, "change-password requires authentication", r.status);
r = await learner.call(
  "POST",
  "/api/auth/change-password",
  {
    currentPassword: "Learner@12345",
    newPassword: "Newpass@12345",
    confirmPassword: "Newpass@12345",
  },
  { csrf: false },
);
ok(r.status === 419, "change-password requires CSRF token", r.status);
r = await learner.call("POST", "/api/auth/change-password", {
  currentPassword: "wrong",
  newPassword: "Newpass@12345",
  confirmPassword: "Newpass@12345",
});
ok(r.status === 422 && r.json.errors.current, "wrong current password");
r = await learner.call("POST", "/api/auth/change-password", {
  currentPassword: "Learner@12345",
  newPassword: "weak",
  confirmPassword: "weak",
});
ok(
  r.status === 422 && r.json.errors.next && /10 characters/.test(r.json.errors.next),
  "weak new password (policy message)",
  r.json,
);
r = await learner.call("POST", "/api/auth/change-password", {
  currentPassword: "Learner@12345",
  newPassword: "Newpass@12345",
  confirmPassword: "Different@123",
});
ok(r.status === 422 && r.json.errors.confirm, "password mismatch");
r = await learner.call("POST", "/api/auth/change-password", {
  currentPassword: "Learner@12345",
  newPassword: "Newpass@12345",
});
ok(r.status === 422 && r.json.errors.confirm, "confirmation required");
const learner2 = client();
r = await learner2.call("POST", "/api/auth/login", {
  email: "new.learner@example.com",
  password: "Learner@12345",
});
ok(r.status === 200, "learner signed in on a second device");
r = await learner.call("POST", "/api/auth/change-password", {
  currentPassword: "Learner@12345",
  newPassword: "Newpass@12345",
  confirmPassword: "Newpass@12345",
});
ok(r.status === 200 && r.json.data.user.email === "new.learner@example.com", "password changed");
r = await learner2.call("GET", "/api/auth/me");
ok(r.status === 401, "other sessions signed out after change", r.status);
r = await learner.call("GET", "/api/auth/me");
ok(r.status === 200, "current session stays valid after change", r.status);
r = await client().call("POST", "/api/auth/login", {
  email: "new.learner@example.com",
  password: "Learner@12345",
});
ok(r.status === 401, "old password no longer works");
r = await client().call("POST", "/api/auth/login", {
  email: "new.learner@example.com",
  password: "Newpass@12345",
});
ok(r.status === 200, "new password works");

console.log("Verify password + change for team member (logged)");
const mgr = client();
r = await mgr.call("POST", "/api/auth/login", {
  email: "manager@tstpartner.com",
  password: "Manager@123",
});
r = await mgr.call("POST", "/api/auth/verify-password", { password: "nope" });
ok(r.status === 422 && r.json.errors.password, "verify-password rejects wrong password");
r = await mgr.call("POST", "/api/auth/verify-password", { password: "Manager@123" });
ok(r.status === 200 && r.json.data.verified === true, "verify-password accepts right password");
r = await mgr.call("POST", "/api/auth/change-password", {
  currentPassword: "Manager@123",
  newPassword: "Manager#2026x",
  confirmPassword: "Manager#2026x",
});
ok(r.status === 200, "manager changes password");
r = await mgr.call("POST", "/api/auth/change-password", {
  currentPassword: "Manager#2026x",
  newPassword: "Manager@123x!",
  confirmPassword: "Manager@123x!",
});
ok(r.status === 200, "manager changes it again");
const nadia = (await sa.call("GET", "/api/team?q=nadia")).json.data.items[0];
r = await sa.call("GET", `/api/team/${nadia.id}`);
const titles = r.json.data.activity.map((a) => a.title);
ok(
  titles.filter((t) => t === "Password changed").length === 2 &&
    titles.includes("Incorrect password entered"),
  "password events logged",
  titles,
);
ok(!JSON.stringify(r.json).includes("Manager#2026x"), "log has no passwords");

console.log("Change-password brute force");
const bf = client();
await bf.call("POST", "/api/auth/login", { email: "student@example.com", password: "Student@123" });
let lastBf;
for (let i = 0; i < 6; i++)
  lastBf = await bf.call("POST", "/api/auth/change-password", {
    currentPassword: `wrong${i}`,
    newPassword: "Another#Pass2026",
    confirmPassword: "Another#Pass2026",
  });
ok(lastBf.status === 429, "repeated wrong current passwords are rate-limited", lastBf.status);

console.log("Session expiry");
const sql = (q) =>
  execFileSync("C:\\xampp\\mysql\\bin\\mysql.exe", [
    "-uroot",
    process.env.TEST_DB ?? "tst_partner_platform_test",
    "-e",
    q,
  ]);
const idle = client();
await idle.call("POST", "/api/auth/login", {
  email: "affiliate@tstpartner.com",
  password: "Affiliate@123",
});
sql(
  "UPDATE user_sessions s JOIN users u ON u.id = s.user_id SET s.last_activity_at = UTC_TIMESTAMP() - INTERVAL 3 HOUR WHERE u.email = 'affiliate@tstpartner.com' AND s.revoked_at IS NULL",
);
r = await idle.call("GET", "/api/auth/me");
ok(
  r.status === 401 && r.json.code === "session_expired",
  "idle timeout (2 h) ends session",
  r.json,
);
const remembered = client();
await remembered.call("POST", "/api/auth/login", {
  email: "affiliate@tstpartner.com",
  password: "Affiliate@123",
  rememberMe: true,
});
sql(
  "UPDATE user_sessions s JOIN users u ON u.id = s.user_id SET s.last_activity_at = UTC_TIMESTAMP() - INTERVAL 3 HOUR WHERE u.email = 'affiliate@tstpartner.com' AND s.revoked_at IS NULL",
);
r = await remembered.call("GET", "/api/auth/me");
ok(r.status === 200, "remember-me session survives idle period", r.status);
sql(
  "UPDATE user_sessions s JOIN users u ON u.id = s.user_id SET s.expires_at = UTC_TIMESTAMP() - INTERVAL 1 MINUTE WHERE u.email = 'affiliate@tstpartner.com' AND s.revoked_at IS NULL",
);
r = await remembered.call("GET", "/api/auth/me");
ok(r.status === 401, "expired session refused", r.status);

console.log("Logout + rate limit");
r = await sa.call("POST", "/api/auth/logout");
ok(r.status === 200, "logout");
r = await sa.call("GET", "/api/auth/me");
ok(r.status === 401, "session gone after logout");
const rl = client();
let last;
for (let i = 0; i < 6; i++)
  last = await rl.call("POST", "/api/auth/login", {
    email: "ratelimit.test@example.com",
    password: "nope",
  });
ok(
  last.status === 429 && last.headers.get("retry-after"),
  "6th failed attempt rate-limited",
  last.status,
);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
