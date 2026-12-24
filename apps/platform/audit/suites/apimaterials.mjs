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
      if (!(response.headers.get("content-type") ?? "").includes("application/json"))
        return {
          status: response.status,
          bytes: Buffer.from(await response.arrayBuffer()),
          headers: Object.fromEntries(response.headers),
        };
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
const admin = await login("manager@tstpartner.com", "Manager@123");
const affiliate = await login("partners@safetyfirst.pk", "Affiliate@123");
const learner = await login("student@example.com", "Student@123");
const png = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jrXkAAAAASUVORK5CYII=",
  "base64",
);
const input = {
  title: "Material fixture",
  description: "<script>Plain text description</script>",
  status: "draft",
  file: "data:image/png;base64," + png.toString("base64"),
};
let r = await client().call("GET", "/api/materials");
ok(r.status === 401, "anonymous feed denied");
r = await learner.call("GET", "/api/materials");
ok(r.status === 403, "other recipient portal denied");
r = await affiliate.call("GET", "/api/materials?manage=1");
ok(r.status === 403, "affiliate cannot request draft management");
r = await affiliate.call("POST", "/api/materials", input);
ok(r.status === 403, "affiliate cannot upload");
r = await admin.call("POST", "/api/materials", input, false);
ok(r.status === 419 || r.status === 403, "upload requires CSRF");
for (const file of [
  "data:text/html;base64,PHNjcmlwdD4=",
  "data:image/png;base64," + Buffer.from("<?php echo 1; ?>").toString("base64"),
  "data:application/pdf;base64," + png.toString("base64"),
]) {
  r = await admin.call("POST", "/api/materials", { ...input, file });
  ok(r.status === 422, "unsafe or mismatched file rejected");
}
ok(
  sql("SELECT COUNT(*) FROM marketing_materials") === "0",
  "invalid uploads create no asset records",
);
r = await admin.call("POST", "/api/materials", input);
ok(
  r.status === 201 && r.data.mime === "image/png" && r.data.sizeBytes === png.length,
  "valid file creates draft metadata",
);
const id = r.data.id;
ok(
  sql(`SELECT status FROM marketing_materials WHERE id=${Number(id)}`) === "draft",
  "draft persists",
);
r = await affiliate.call("GET", "/api/materials");
ok(r.status === 200 && r.data.total === 0, "draft hidden from affiliate");
r = await affiliate.call("GET", `/api/materials/${id}/download`);
ok(r.status === 404, "draft bytes protected");
r = await admin.call("GET", `/api/materials/${id}/download?manage=1`);
ok(r.status === 200 && r.bytes.equals(png), "authorized staff gets exact stored bytes");
ok(
  r.headers["content-disposition"] === `attachment; filename="marketing-material-${id}.png"` &&
    r.headers["x-content-type-options"] === "nosniff" &&
    r.headers["content-security-policy"].includes("sandbox"),
  "download is attachment with defensive headers",
);
r = await admin.call("PUT", `/api/materials/${id}`, {
  title: input.title,
  description: input.description,
  status: "published",
});
ok(r.status === 200 && r.data.status === "published", "publication succeeds");
r = await affiliate.call("GET", "/api/materials?search=fixture");
ok(
  r.status === 200 && r.data.total === 1 && r.data.items[0].description === input.description,
  "published feed and plain description read back",
);
r = await affiliate.call("GET", `/api/materials/${id}/download`);
ok(r.status === 200 && r.bytes.equals(png), "published recipient gets exact bytes");
r = await learner.call("GET", `/api/materials/${id}/download`);
ok(r.status === 403, "other role cannot download known id");
r = await affiliate.call("GET", `/api/materials/${id}/download?manage=1`);
ok(r.status === 403, "forged management flag cannot bypass publication policy");
r = await admin.call("PUT", `/api/materials/${id}`, {
  title: input.title,
  description: "Archived resource",
  status: "archived",
  file: "data:text/html;base64,PHNjcmlwdD4=",
});
ok(r.status === 200, "archive metadata mutation succeeds without replacing bytes");
r = await affiliate.call("GET", `/api/materials/${id}/download`);
ok(r.status === 404, "archiving withdraws recipient download");
r = await admin.call("GET", `/api/materials/${id}/download?manage=1`);
ok(r.status === 200 && r.bytes.equals(png), "historical bytes retained for staff");
r = await admin.call("GET", "/api/materials/999999999/download?manage=1");
ok(r.status === 404, "unknown asset returns not found");
r = await admin.call("POST", "/api/materials", {
  ...input,
  title: "PDF fixture",
  file:
    "data:application/pdf;base64," +
    Buffer.from(
      "%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\ntrailer\n<< /Root 1 0 R >>\n%%EOF\n",
    ).toString("base64"),
});
ok(
  r.status === 201 && r.data.mime === "application/pdf",
  "PDF accepted as download-only attachment",
);
for (let n = 0; n < 20; n++)
  assert.equal(
    (await admin.call("POST", "/api/materials", { ...input, title: "Page fixture " + n })).status,
    201,
  );
r = await admin.call("GET", "/api/materials?manage=1&page=2");
ok(
  r.status === 200 && r.data.total === 22 && r.data.items.length === 2 && r.data.page === 2,
  "real second page read back",
);
ok(
  Number(
    sql(
      "SELECT COUNT(*) FROM user_activity_logs WHERE action IN ('materials.created','materials.updated')",
    ),
  ) === 24,
  "asset mutations audited",
);
ok(
  sql("SELECT COUNT(*) FROM schema_migrations WHERE migration='025_marketing_materials.sql'") ===
    "1",
  "forward migration rehearsed",
);
console.log(`${passed} passed, 0 failed`);
