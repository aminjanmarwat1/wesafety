import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

if (
  process.env.TEST_DB !== "tst_partner_platform_test" ||
  process.env.API !== "http://127.0.0.1:8001"
)
  throw new Error("Explicit isolated runner required");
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
      return { status: response.status, ...json };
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
const sa = await login("admin@tstpartner.com", "Admin@123", true);
const admin = await login("manager@tstpartner.com", "Manager@123");
const learner = await login("student@example.com", "Student@123");
const affiliate = await login("partners@safetyfirst.pk", "Affiliate@123");
const input = {
  title: "Announcement fixture",
  body: "<script>alert('fixture')</script> Plain text",
  audience: "student",
  status: "draft",
};
let r = await client().call("GET", "/api/announcements");
ok(r.status === 401, "anonymous denied");
for (const c of [learner, affiliate]) {
  r = await c.call("GET", "/api/announcements?manage=1");
  ok(r.status === 403, "recipient cannot inspect drafts");
  r = await c.call("POST", "/api/announcements", input);
  ok(r.status === 403, "recipient cannot publish");
}
r = await admin.call("POST", "/api/announcements", input, false);
ok(r.status === 419 || r.status === 403, "CSRF required");
r = await admin.call("POST", "/api/announcements", { ...input, title: "", audience: "foreign" });
ok(r.status === 422, "invalid title/audience rejected");
r = await admin.call("POST", "/api/announcements", input);
ok(r.status === 201, "admin creates draft with fresh-install grant");
const id = r.data.id;
ok(sql(`SELECT status FROM announcements WHERE id=${Number(id)}`) === "draft", "draft persisted");
r = await learner.call("GET", "/api/announcements");
ok(r.data.items.length === 0, "draft hidden from recipient");
r = await admin.call("PUT", `/api/announcements/${id}`, { ...input, status: "published" });
ok(r.status === 200 && r.data.publishedAt, "publication confirmed and timestamped");
r = await learner.call("GET", "/api/announcements?audience=affiliate&student_id=99999");
ok(
  r.data.items.length === 1 && r.data.items[0].id === id,
  "audience derives from session; forged filters ignored",
);
ok(r.data.items[0].body === input.body, "plain text persists without invented HTML rendering");
r = await affiliate.call("GET", "/api/announcements");
ok(r.data.items.length === 0, "other audience cannot read learner message");
r = await learner.call("PUT", `/api/announcements/${id}`, { ...input, status: "archived" });
ok(r.status === 403, "recipient cannot archive");
r = await admin.call("PUT", `/api/announcements/${id}`, { ...input, status: "archived" });
ok(r.status === 200, "archive succeeds");
r = await learner.call("GET", "/api/announcements");
ok(r.data.items.length === 0, "archive removed from feed after reload");
ok(
  Number(
    sql(
      `SELECT COUNT(*) FROM user_activity_logs WHERE target_type='announcement' AND target_id=${Number(id)}`,
    ),
  ) === 3,
  "each mutation audited",
);
ok(
  sql(`SELECT COUNT(*) FROM schema_migrations WHERE migration='023_announcements.sql'`) === "1",
  "forward migration rehearsed",
);
for (let i = 0; i < 21; i++) {
  r = await sa.call("POST", "/api/announcements", {
    ...input,
    title: `Paged ${i}`,
    audience: "all",
    status: "published",
  });
  assert.equal(r.status, 201);
}
r = await affiliate.call("GET", "/api/announcements?page=1");
ok(
  r.data.items.length === 20 && r.data.total === 21 && r.data.totalPages === 2,
  "real paging beyond default limit",
);
const firstIds = r.data.items.map((row) => row.id);
r = await affiliate.call("GET", "/api/announcements?page=2");
ok(r.data.items.length === 1 && !firstIds.includes(r.data.items[0].id), "second page distinct");
r = await affiliate.call("GET", "/api/announcements?search=Paged%2020");
ok(r.data.total === 1 && r.data.items[0].title === "Paged 20", "search filters persisted data");
r = await sa.call("PUT", "/api/announcements/999999999", input);
ok(r.status === 404, "unknown announcement clean 404");
console.log(`${passed} passed, 0 failed`);
