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
      return { status: response.status, ...(await response.json()) };
    },
  };
}
async function login(email, password) {
  const c = client();
  assert.equal((await c.call("POST", "/api/auth/login", { email, password })).status, 200);
  return c;
}
const own = await login("partners@safetyfirst.pk", "Affiliate@123");
const other = await login("affiliate@tstpartner.com", "Affiliate@123");
const learner = await login("student@example.com", "Student@123");
const ownerId = Number(
  sql(
    "SELECT a.id FROM affiliates a JOIN users u ON u.id=a.user_id WHERE u.email='partners@safetyfirst.pk'",
  ),
);
const otherId = Number(
  sql(
    "SELECT a.id FROM affiliates a JOIN users u ON u.id=a.user_id WHERE u.email='affiliate@tstpartner.com'",
  ),
);
let r = await client().call("GET", "/api/campaigns");
ok(r.status === 401, "anonymous denied");
r = await learner.call("GET", "/api/campaigns");
ok(r.status === 403, "wrong portal denied");
const link = await own.call("POST", "/api/affiliate-links", {
  name: "Campaign fixture link",
  landing: "register",
});
assert.equal(link.status, 201);
const foreignLink = await other.call("POST", "/api/affiliate-links", {
  name: "Foreign campaign fixture link",
  landing: "register",
});
assert.equal(foreignLink.status, 201);
const input = {
  name: "Campaign fixture",
  description: "Real grouped link history",
  status: "active",
  linkCodes: [link.data.code],
  affiliateId: otherId,
};
r = await own.call("POST", "/api/campaigns", input, false);
ok(r.status === 419 || r.status === 403, "CSRF required");
r = await own.call("POST", "/api/campaigns", { ...input, name: "", status: "invented" });
ok(r.status === 422, "invalid name/status refused");
r = await own.call("POST", "/api/campaigns", { ...input, linkCodes: [foreignLink.data.code] });
ok(r.status === 422, "foreign link refused without attaching it");
r = await own.call("POST", "/api/campaigns", input);
ok(r.status === 201, "campaign created from own link");
const id = r.data.id;
ok(
  Number(sql(`SELECT affiliate_id FROM campaigns WHERE id=${Number(id)}`)) === ownerId,
  "forged affiliate id ignored; session owner persisted",
);
ok(
  sql(`SELECT campaign_id FROM affiliate_links WHERE code='${link.data.code}'`) === id,
  "existing link campaign field reused",
);
ok(
  r.data.stats.clicks === 0 && r.data.stats.commission === 0,
  "successful zero activity remains zero",
);
r = await own.call("POST", "/api/campaigns", { ...input, name: "Competing fixture" });
ok(r.status === 409 && r.code === "campaign_link_in_use", "existing membership cannot be stolen");
r = await other.call("PUT", `/api/campaigns/${id}`, input);
ok(r.status === 404, "cross-owner campaign edit indistinguishable from missing");
r = await other.call("GET", `/api/campaigns?affiliate_id=${ownerId}&affiliateId=${ownerId}`);
ok(!r.data.items.some((row) => row.id === id), "forged owner list remains scoped");
const linkId = Number(sql(`SELECT id FROM affiliate_links WHERE code='${link.data.code}'`));
sql(
  `INSERT INTO referral_clicks (affiliate_link_id,visitor_hash,created_at) VALUES (${linkId},REPEAT('a',64),UTC_TIMESTAMP())`,
);
r = await own.call("GET", "/api/campaigns?search=Campaign%20fixture");
ok(r.data.items[0].stats.clicks === 1, "grouped clicks read actual link history");
r = await own.call("PUT", `/api/campaigns/${id}`, {
  ...input,
  status: "ended",
  description: "Ended without disabling links",
});
ok(r.status === 200 && r.data.status === "ended", "ending campaign persists");
ok(
  sql(`SELECT status FROM affiliate_links WHERE id=${linkId}`) === "active",
  "campaign status does not alter referral link behavior",
);
ok(
  Number(sql(`SELECT COUNT(*) FROM referral_clicks WHERE affiliate_link_id=${linkId}`)) === 1,
  "history retained",
);
r = await own.call("PUT", `/api/campaigns/${id}`, { ...input, linkCodes: [] });
ok(r.status === 200 && r.data.links.length === 0, "membership removal succeeds");
ok(
  sql(`SELECT COALESCE(campaign_id,'NONE') FROM affiliate_links WHERE id=${linkId}`) === "NONE",
  "grouping cleared without deleting link",
);
r = await own.call("POST", "/api/campaigns", { ...input, name: "Reassigned fixture" });
ok(r.status === 201 && r.data.stats.clicks === 1, "link history follows explicit new grouping");
const defaultCode = sql(
  `SELECT code FROM affiliate_links WHERE affiliate_id=${ownerId} AND is_default=1 LIMIT 1`,
);
r = await own.call("POST", "/api/campaigns", {
  ...input,
  name: "Default grouping",
  linkCodes: [defaultCode],
});
ok(r.status === 422, "shared default-code link not silently reattributed");
ok(
  Number(
    sql(
      `SELECT COUNT(*) FROM user_activity_logs WHERE target_type='campaign' AND target_id=${Number(id)}`,
    ),
  ) === 3,
  "successful mutations audited",
);
ok(
  sql("SELECT COUNT(*) FROM schema_migrations WHERE migration='024_affiliate_campaigns.sql'") ===
    "1",
  "corrected forward migration rehearsed",
);
console.log(`${passed} passed, 0 failed`);
