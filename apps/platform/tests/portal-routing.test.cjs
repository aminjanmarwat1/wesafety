const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const test = require("node:test");
const ts = require("typescript");

// Phase 1.3.1: data-driven portal routing on the client. The real portalAuth.ts and
// adminNavigation.ts run with stubbed API/session modules; no DOM, network or session.
// The permission sets are the seeded defaults (api/database/seeds/DatabaseSeeder.php DEFAULTS).
function transpile(file) {
  return ts.transpileModule(fs.readFileSync(path.join(__dirname, "..", file), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS },
  }).outputText;
}

function run(file, resolve) {
  const module = { exports: {} };
  vm.runInNewContext(transpile(file), { module, exports: module.exports, require: resolve, console });
  return module.exports;
}

const nav = run("src/config/adminNavigation.ts", (name) => {
  if (name === "lucide-react") return require(name);
  throw new Error(`unexpected import ${name}`);
});

const SUPPORT = ["students.view", "students.edit", "orders.view", "enrollments.view", "enrollments.edit",
  "support.view", "support.create", "support.edit"];
const FINANCE = ["orders.view", "commissions.view", "commissions.edit", "wallets.view", "payouts.view",
  "payouts.create", "payouts.edit", "transactions.view", "financial_reports.view", "payments.view", "payments.create"];
const MARKETING = ["affiliates.view", "affiliates.create", "affiliates.edit", "referrals.view", "referrals.edit",
  "campaigns.view", "campaigns.create", "campaigns.edit", "campaigns.delete", "reports.view"];
const ADMIN = ["students.view", "students.create", "students.edit", "students.delete", "courses.view", "courses.create",
  "courses.edit", "courses.delete", "orders.view", "orders.create", "orders.edit", "enrollments.view", "enrollments.create",
  "enrollments.edit", "affiliates.view", "affiliates.create", "affiliates.edit", "referrals.view", "referrals.edit",
  "sales_agents.view", "sales_agents.create", "sales_agents.edit", "commissions.view", "commissions.edit", "wallets.view",
  "payouts.view", "loyalty.view", "reports.view", "support.view", "support.edit", "announcements.view",
  "announcements.create", "announcements.edit", "materials.view", "materials.create", "materials.edit",
  "students.import", "students.groups", "payments.view", "payments.create"];
const canWith = (perms) => (p) => perms.includes(p);
// Array.from: arrays built inside the vm context have another realm's prototype.
const visibleTitles = (perms) =>
  Array.from(nav.visibleAdminNavSections(canWith(perms)).flatMap((s) => s.items.map((i) => i.title)));

test("Admin keeps every Admin-portal module with its default permissions", () => {
  const all = Array.from(nav.adminNavSections.flatMap((s) => s.items.map((i) => i.title)));
  assert.deepEqual(visibleTitles(ADMIN), all);
});

test("Support sees only its own modules", () => {
  assert.deepEqual(visibleTitles(SUPPORT), [
    "Dashboard", "Students", "Orders", "Enrollments", "Notifications", "Support Requests", "Profile", "Settings",
  ]);
});

test("Finance sees only its own modules", () => {
  assert.deepEqual(visibleTitles(FINANCE), [
    "Dashboard", "Orders", "Commissions", "Wallets", "Payouts", "Transactions", "Reports", "Notifications",
    "Profile", "Settings",
  ]);
});

test("Marketing sees only its own modules", () => {
  assert.deepEqual(visibleTitles(MARKETING), [
    "Dashboard", "Affiliates", "Referrals", "Reports", "Analytics", "Notifications", "Profile", "Settings",
  ]);
});

test("a role with no permissions (deny by default) sees only the open pages", () => {
  assert.deepEqual(visibleTitles([]), ["Dashboard", "Notifications", "Profile", "Settings"]);
});

test("page access follows the module and gated-page permissions", () => {
  const support = canWith(SUPPORT), finance = canWith(FINANCE), marketing = canWith(MARKETING);
  assert.equal(nav.canOpenAdminPath("/admin/students", support), true);
  assert.equal(nav.canOpenAdminPath("/admin/students/STU-10001", support), true);
  assert.equal(nav.canOpenAdminPath("/admin/students/add", support), false, "needs students.create");
  assert.equal(nav.canOpenAdminPath("/admin/payouts", support), false);
  assert.equal(nav.canOpenAdminPath("/admin/payouts/PO-000001", support), false);
  assert.equal(nav.canOpenAdminPath("/admin/payouts", finance), true);
  assert.equal(nav.canOpenAdminPath("/admin/students", finance), false);
  assert.equal(nav.canOpenAdminPath("/admin/reports", finance), true, "financial_reports.view opens Reports");
  assert.equal(nav.canOpenAdminPath("/admin/analytics", finance), false, "Analytics needs reports.view");
  assert.equal(nav.canOpenAdminPath("/admin/loyalty/points/activity", finance), false);
  assert.equal(nav.canOpenAdminPath("/admin/affiliates", marketing), true);
  assert.equal(nav.canOpenAdminPath("/admin/orders", marketing), false);
  assert.equal(nav.canOpenAdminPath("/admin/transactions", marketing), false);
  for (const open of ["/admin/dashboard", "/admin/dashboard/activity", "/admin/profile", "/admin/settings", "/admin/help", "/admin/notifications"]) {
    assert.equal(nav.canOpenAdminPath(open, canWith([])), true, open);
  }
});

function loadPortalAuth({ start = "/admin/dashboard", permissions = [], login }) {
  const calls = { login: [], adminLogin: 0, logout: 0 };
  const store = {};
  const session = (key) => ({
    [`start${key}Session`]: (user) => { store[key] = user; return { name: user.name }; },
    [`get${key}Session`]: () => store[key] ?? null,
    [`clear${key}Session`]: () => { delete store[key]; },
  });
  class ApiError extends Error {
    constructor(status, message, code) { super(message); this.status = status; this.code = code; this.firstField = null; }
  }
  const stubs = {
    "@/api/auth": {
      authApi: {
        login: async (...args) => { calls.login.push(args); return login(...args); },
        adminLogin: async () => { calls.adminLogin++; throw new Error("adminLogin must not be called"); },
        logout: async () => { calls.logout++; },
      },
    },
    "@/api/client": { ApiError },
    "@/api/settings": { accountApi: { preferences: async () => ({ preferences: { general: { landingPage: start } } }) } },
    "@/config/adminNavigation": nav,
    "@/services/adminSettingsApi": { readAdminStartPage: () => start, rememberAdminStartPage() {} },
    "./adminAuth": session("Admin"),
    "./affiliateAuth": session("Affiliate"),
    "./salesAgentAuth": session("SalesAgent"),
    "./studentAuth": session("Student"),
    "./superAdminAuth": session("SuperAdmin"),
    "./passwordChange": { CHANGE_PASSWORD_PATH: "/change-password", isPasswordChangeRequired: () => false, setPasswordChangeRequired() {} },
    "./permissions": { currentCan: () => (p) => permissions.includes(p) },
  };
  const mod = run("src/lib/portalAuth.ts", (name) => {
    if (name in stubs) return stubs[name];
    throw new Error(`unexpected import ${name}`);
  });
  return { mod, calls, ApiError, store };
}

const user = (role, portal, extra = {}) => ({ id: "u", name: "Test", email: "t@example.test", role, roleName: role,
  portal, home: null, permissions: [], mustChangePassword: false, profile: {}, session: null, ...extra });

test("portalOf uses the server's data-driven portal, with the slug mapping only for older responses", () => {
  const { mod } = loadPortalAuth({ login: async () => ({}) });
  assert.equal(mod.portalOf(user("support", "admin")), "admin");
  assert.equal(mod.portalOf(user("finance", "admin")), "admin");
  assert.equal(mod.portalOf(user("marketing", "admin")), "admin");
  assert.equal(mod.portalOf(user("super_admin", "super_admin")), "superAdmin");
  assert.equal(mod.portalOf(user("sales_agent", "sales_agent")), "salesAgent");
  assert.equal(mod.portalOf(user("support", null)), null, "server says: no portal");
  assert.equal(mod.portalOf(user("admin", undefined)), "admin", "older API without portal");
  assert.equal(mod.portalOf(user("support", undefined)), null, "older API: staff had no portal");
  assert.equal(mod.portalOf("affiliate"), "affiliate");
});

test("signInPortal sends ONE request with entry=common, also for the Super Admin", async () => {
  const { mod, calls } = loadPortalAuth({ login: async () => ({ user: user("super_admin", "super_admin") }) });
  const result = await mod.signInPortal("sa@example.test", "pw", { rememberMe: true, secondFactor: "" });
  assert.equal(result.success, true);
  assert.equal(result.role, "superAdmin");
  assert.equal(result.home, "/dashboard");
  assert.equal(calls.login.length, 1);
  assert.equal(calls.login[0][4], "common");
  assert.equal(calls.adminLogin, 0, "no second attempt against /api/auth/admin-login");
});

test("a wrong password is one request, not two", async () => {
  let ApiErrorRef;
  const ctx = loadPortalAuth({ login: async () => { throw new ApiErrorRef(401, "Invalid email or password.", "invalid_credentials"); } });
  ApiErrorRef = ctx.ApiError;
  const result = await ctx.mod.signInPortal("someone@example.test", "wrong", {});
  assert.equal(result.success, false);
  assert.equal(result.code, "invalid_credentials");
  assert.equal(ctx.calls.login.length, 1);
  assert.equal(ctx.calls.adminLogin, 0);
});

test("Support signs in to the Admin portal and lands on a page it can open", async () => {
  const { mod, store } = loadPortalAuth({
    start: "/admin/payouts", // chosen earlier by another account on this browser
    permissions: SUPPORT,
    login: async () => ({ user: user("support", "admin", { roleName: "Support", permissions: SUPPORT }) }),
  });
  const result = await mod.signInPortal("support@example.test", "pw", {});
  assert.equal(result.success, true);
  assert.equal(result.role, "admin");
  assert.equal(result.roleName, "Support");
  assert.equal(result.home, "/admin/dashboard", "a start page Support can't open falls back to the dashboard");
  assert.ok(store.Admin, "the Admin portal's session copy is used");
});

test("Finance keeps a permitted start page", async () => {
  const { mod } = loadPortalAuth({
    start: "/admin/payouts",
    permissions: FINANCE,
    login: async () => ({ user: user("finance", "admin", { roleName: "Finance", permissions: FINANCE }) }),
  });
  const result = await mod.signInPortal("finance@example.test", "pw", {});
  assert.equal(result.home, "/admin/payouts");
});

test("an account the server gives no portal is never opened", async () => {
  const { mod, calls } = loadPortalAuth({ login: async () => ({ user: user("support", null) }) });
  const result = await mod.signInPortal("support@example.test", "pw", {});
  assert.equal(result.success, false);
  assert.equal(result.code, "no_portal");
  assert.equal(calls.logout, 1, "the server session is ended");
});
