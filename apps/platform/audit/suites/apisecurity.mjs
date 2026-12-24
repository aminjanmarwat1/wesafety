for (const u of [process.env.API, process.env.BASE, process.argv[2]])
  if (u && /:(8000|2026)(?![0-9])/.test(u))
    throw new Error("refusing: points at the dev servers (working database)");
// Phase 5 API security matrix, per group: 401 (anonymous), 403 (wrong role / wrong portal),
// 404 (another owner's real record), 422 (invalid input), CSRF (419) and foreign-Origin (403)
// refusals, forged identifiers in bodies and query strings (always ignored — identity comes from
// the session), the per-IP sign-up cap, read-only reconciliation (clean + tamper detection) and
// response headers. Victims' ids are read from their OWN listings, then replayed by someone else.
// Run after a fresh seed of the TEST database.
import { execFileSync } from "node:child_process";
const BASE = process.env.API ?? "http://127.0.0.1:8001";
const ORIGIN = process.env.BASE ?? "http://localhost:2027";
const DB = process.env.TEST_DB ?? "tst_partner_platform_test";
if (!/_test$/.test(DB)) throw new Error("apisecurity.mjs only runs against a *_test database");
const ROOT = "C:\\xampp\\htdocs\\nexus-tst-loyalty-main";
let pass = 0,
  fail = 0;
const ok = (cond, label, extra) => {
  if (cond) {
    pass++;
    console.log("  ✓", label);
  } else {
    fail++;
    console.log("  ✗", label, extra !== undefined ? JSON.stringify(extra).slice(0, 600) : "");
  }
};
const sql = (q) =>
  execFileSync(
    "C:\\xampp\\mysql\\bin\\mysql.exe",
    ["-uroot", DB, "-N", "-e", `SET time_zone = '+00:00'; ${q}`],
    { stdio: ["ignore", "pipe", "pipe"] },
  )
    .toString()
    .replace(/\r/g, "")
    .trim();
const n = (q) => Number(sql(q));
const php = (script, args = [], env = {}) => {
  try {
    const out = execFileSync("C:\\xampp\\php\\php.exe", [script, ...args], {
      env: { ...process.env, DB_DATABASE: DB, ...env },
      stdio: ["ignore", "pipe", "pipe"],
    }).toString();
    return { code: 0, out };
  } catch (e) {
    return { code: e.status, out: (e.stdout ?? "").toString() + (e.stderr ?? "").toString() };
  }
};

function client(origin = ORIGIN) {
  const jar = {};
  const c = {
    jar,
    headers: null,
    async call(method, path, body, { csrf = true, headers = {} } = {}) {
      const h = { Origin: origin, ...headers };
      if (body !== undefined) h["Content-Type"] = "application/json";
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
      for (const sc of res.headers.getSetCookie?.() ?? []) {
        const [kv] = sc.split(";");
        const [k, v] = kv.split("=");
        jar[k] = v;
      }
      c.headers = res.headers;
      let json = null;
      try {
        json = await res.json();
      } catch {}
      return { status: res.status, json, data: json?.data, headers: res.headers };
    },
  };
  return c;
}
const login = async (email, password, admin = false) => {
  const c = client();
  const r = await c.call("POST", admin ? "/api/auth/admin-login" : "/api/auth/login", {
    email,
    password,
  });
  if (r.status !== 200) throw new Error(`login ${email}: ${JSON.stringify(r.json)}`);
  return c;
};
const uid = (email) => n(`SELECT id FROM users WHERE email='${email}'`);
const uniq = Date.now().toString(36);
const items = (d) => d?.items ?? d?.rows ?? d?.data ?? (Array.isArray(d) ? d : []);
const pick = (o, ...keys) => {
  for (const k of keys) if (o && o[k] !== undefined && o[k] !== null) return o[k];
  return undefined;
};
const expect = async (c, method, path, statuses, label, body) => {
  const r = await c.call(method, path, body);
  ok(statuses.includes(r.status), `${label} → ${statuses.join("/")}`, {
    status: r.status,
    msg: r.json?.message,
  });
  return r;
};

const sa = await login("admin@tstpartner.com", "Admin@123", true);
const admin = await login("manager@tstpartner.com", "Manager@123");
const kamran = await login("affiliate@tstpartner.com", "Affiliate@123"); // victim affiliate
const safe = await login("partners@safetyfirst.pk", "Affiliate@123"); // attacker affiliate
const ali = await login("sales@example.com", "Sales@123"); // victim agent
const fahad = await login("fahad.iqbal@tstpartner.com", "Team@12345!"); // attacker agent
const mAli = await login("m.ali@example.com", "Student@123"); // victim learner (orders + enrollments)
const stu = await login("student@example.com", "Student@123"); // attacker learner
const anon = client();
let r;

// ------------------------------------------------------------------------------------------
console.log("1. 401 — every group refuses anonymous callers");
const anonGets = [
  "/api/auth/me",
  "/api/account/security",
  "/api/students",
  "/api/courses",
  "/api/enrollments",
  "/api/orders",
  "/api/affiliates",
  "/api/affiliates/me",
  "/api/affiliate-links",
  "/api/referrals",
  "/api/commissions",
  "/api/affiliates/me/commissions",
  "/api/wallet",
  "/api/wallets",
  "/api/payouts",
  "/api/affiliates/me/payouts",
  "/api/me/loyalty",
  "/api/loyalty/members",
  "/api/sales/leads",
  "/api/sales/orders",
  "/api/sales/commissions",
  "/api/sales/wallet",
  "/api/sales/payouts",
  "/api/sales-agents",
  "/api/reports/overview",
  "/api/analytics",
  "/api/notifications",
  "/api/activity",
  "/api/transactions",
  "/api/learner/dashboard",
  "/api/learner/orders",
  "/api/learner/enrollments",
  "/api/help",
  "/api/support/requests",
  "/api/support/inbox",
  "/api/lms/settings",
  "/api/lms/overview",
  "/api/team",
  "/api/roles",
  "/api/settings/platform",
];
const anonFails = [];
for (const p of anonGets) {
  r = await anon.call("GET", p);
  if (r.status !== 401) anonFails.push([p, r.status]);
}
ok(anonFails.length === 0, `anonymous GET → 401 on ${anonGets.length} endpoints`, anonFails);
const anonPosts = [
  ["POST", "/api/affiliate-links"],
  ["POST", "/api/sales/leads"],
  ["POST", "/api/affiliates/me/payouts"],
  ["POST", "/api/me/loyalty/redemptions"],
  ["POST", "/api/orders"],
  ["PUT", "/api/account/preferences"],
  ["POST", "/api/notifications/read-all"],
];
const anonPostFails = [];
for (const [m, p] of anonPosts) {
  r = await anon.call(m, p, {});
  if (r.status !== 401) anonPostFails.push([p, r.status]);
}
ok(
  anonPostFails.length === 0,
  `anonymous writes → 401 on ${anonPosts.length} endpoints`,
  anonPostFails,
);
r = await anon.call("GET", "/api/auth/me", undefined, {
  headers: { Cookie: "tst_session=" + "a".repeat(64) },
});
ok(r.status === 401, "forged session cookie → 401");

// ------------------------------------------------------------------------------------------
console.log("2. CSRF and Origin");
r = await kamran.call(
  "PUT",
  "/api/account/preferences",
  { section: "display", value: {} },
  { csrf: false },
);
ok(
  r.status === 419 && r.json?.code === "csrf_mismatch",
  "write without X-CSRF-Token → 419",
  r.status,
);
r = await kamran.call(
  "PUT",
  "/api/account/preferences",
  { section: "display", value: {} },
  { csrf: false, headers: { "X-CSRF-Token": "f".repeat(64) } },
);
ok(r.status === 419, "write with a wrong CSRF token → 419", r.status);
const evil = client("https://evil.example");
Object.assign(evil.jar, kamran.jar);
r = await evil.call("POST", "/api/notifications/read-all", {});
ok(
  r.status === 403 && !r.headers.get("access-control-allow-origin"),
  "write from a foreign Origin (with valid cookies) → 403, no CORS grant",
  r.status,
);
r = await evil.call("GET", "/api/auth/me");
ok(
  !r.headers.get("access-control-allow-origin"),
  "foreign Origin never gets Access-Control-Allow-Origin",
);
r = await anon.call(
  "POST",
  "/api/auth/login",
  { email: "affiliate@tstpartner.com", password: "Affiliate@123" },
  { headers: { Origin: "https://evil.example" } },
);
ok(r.status === 403, "login CSRF from a foreign Origin → 403", r.status);

// ------------------------------------------------------------------------------------------
console.log("3. 403 — wrong role / wrong portal");
const roleMatrix = [
  [
    stu,
    "learner",
    [
      "/api/students",
      "/api/orders",
      "/api/enrollments",
      "/api/commissions",
      "/api/payouts",
      "/api/wallets",
      "/api/loyalty/members",
      "/api/affiliates",
      "/api/sales-agents",
      "/api/sales/leads",
      "/api/sales/orders",
      "/api/support/inbox",
      "/api/lms/overview",
      "/api/analytics",
    ],
  ],
  [
    kamran,
    "affiliate",
    [
      "/api/students",
      "/api/orders",
      "/api/commissions",
      "/api/payouts",
      "/api/wallets",
      "/api/loyalty/members",
      "/api/affiliates",
      "/api/sales/leads",
      "/api/sales/wallet",
      "/api/sales-agents",
      "/api/support/inbox",
      "/api/courses",
    ],
  ],
  [
    ali,
    "sales agent",
    [
      "/api/students",
      "/api/payouts",
      "/api/wallets",
      "/api/loyalty/members",
      "/api/affiliates",
      "/api/sales-agents",
      "/api/support/inbox",
    ],
  ],
];
for (const [c, who, paths] of roleMatrix) {
  const bad = [];
  for (const p of paths) {
    r = await c.call("GET", p);
    if (r.status !== 403) bad.push([p, r.status]);
  }
  ok(bad.length === 0, `${who} → 403 on ${paths.length} staff endpoints`, bad);
}
const saOnly = [
  "/api/team",
  "/api/roles",
  "/api/permissions",
  "/api/lms/settings",
  "/api/reports/reconciliation",
];
const adminBad = [];
for (const p of saOnly) {
  r = await admin.call("GET", p);
  if (r.status !== 403) adminBad.push([p, r.status]);
}
ok(
  adminBad.length === 0,
  `Admin (not Super Admin) → 403 on ${saOnly.length} Super Admin endpoints`,
  adminBad,
);
r = await admin.call("PUT", "/api/lms/settings", {
  provider: "mock",
  baseUrl: "http://127.0.0.1:1",
  enabled: true,
});
ok(r.status === 403, "Admin cannot change LMS settings → 403", r.status);
r = await sa.call("GET", "/api/team");
ok(r.status === 200, "Super Admin (own sign-in) reaches the team → 200", r.status);
for (const [c, who] of [
  [stu, "learner"],
  [ali, "sales agent"],
]) {
  r = await c.call("GET", "/api/affiliates/me");
  ok([403, 404].includes(r.status), `${who} has no affiliate profile → 403/404`, r.status);
}
r = await kamran.call("GET", "/api/learner/dashboard");
ok([403, 404].includes(r.status), "affiliate has no learner portal → 403/404", r.status);
r = await ali.call("GET", "/api/wallet");
ok(r.status === 403, "sales agent can't use the affiliate wallet endpoints → 403", r.status);
r = await stu.call("POST", "/api/wallets/1/adjustments", {
  type: "credit",
  amount: 100000,
  reason: "free money",
});
ok(r.status === 403, "learner cannot post a wallet adjustment → 403", r.status);
r = await kamran.call("POST", "/api/commissions/COM-000001/approve", {});
ok(r.status === 403, "affiliate cannot approve a commission → 403", r.status);
r = await fahad.call("POST", "/api/payouts/PAY-000001/approve", {});
ok(r.status === 403, "sales agent cannot approve payouts → 403", r.status);

// ------------------------------------------------------------------------------------------
console.log("4. Affiliates — 404 on another affiliate's records, forged ids ignored");
const kLinks = items((await kamran.call("GET", "/api/affiliate-links")).data);
const kLink = pick(kLinks[0] ?? {}, "code", "id");
ok(Boolean(kLink), "victim has a link", kLinks[0]);
await expect(safe, "GET", `/api/affiliate-links/${kLink}`, [404], "other affiliate's link");
await expect(safe, "PUT", `/api/affiliate-links/${kLink}`, [404], "edit other affiliate's link", {
  name: "hijack",
});
await expect(
  safe,
  "POST",
  `/api/affiliate-links/${kLink}/deactivate`,
  [404],
  "deactivate other affiliate's link",
  {},
);
const kComms = items((await kamran.call("GET", "/api/affiliates/me/commissions")).data);
const kCom = pick(kComms[0] ?? {}, "id", "number", "commissionId");
ok(/^COM-\d+$/.test(String(kCom)), "victim has a commission", kComms[0]);
await expect(
  safe,
  "GET",
  `/api/affiliates/me/commissions/${kCom}`,
  [404],
  "other affiliate's commission",
);
await expect(
  safe,
  "GET",
  `/api/transactions/${kCom}`,
  [404],
  "other affiliate's commission as a transaction",
);
const kRefs = items((await kamran.call("GET", "/api/referrals")).data);
const kRef = pick(kRefs[0] ?? {}, "id", "number");
ok(/^REF-\d+$/.test(String(kRef)), "victim has a referral", kRefs[0]);
await expect(safe, "GET", `/api/referrals/${kRef}`, [404], "other affiliate's referral");
const kWallet = (await kamran.call("GET", "/api/wallet")).data;
const kWalletId = pick(kWallet?.wallet ?? kWallet ?? {}, "id", "number", "walletId");
ok(Boolean(kWalletId), "victim's wallet id from their own wallet", kWallet && Object.keys(kWallet));
await expect(safe, "GET", `/api/wallet/${kWalletId}`, [404], "other affiliate's wallet");
// Forged ids in a link create: the link belongs to the caller.
const safeAff = n("SELECT id FROM affiliates WHERE user_id = " + uid("partners@safetyfirst.pk"));
const kamAff = n("SELECT id FROM affiliates WHERE user_id = " + uid("affiliate@tstpartner.com"));
const kamLinksBefore = n(`SELECT COUNT(*) FROM affiliate_links WHERE affiliate_id=${kamAff}`);
r = await safe.call("POST", "/api/affiliate-links", {
  name: `Forged ${uniq}`,
  landing: "register",
  affiliate_id: kamAff,
  affiliateId: kamAff,
  user_id: uid("affiliate@tstpartner.com"),
  userId: uid("affiliate@tstpartner.com"),
});
ok(
  [200, 201].includes(r.status) &&
    n(`SELECT COUNT(*) FROM affiliate_links WHERE affiliate_id=${kamAff}`) === kamLinksBefore &&
    n(
      `SELECT COUNT(*) FROM affiliate_links WHERE affiliate_id=${safeAff} AND name='Forged ${uniq}'`,
    ) === 1,
  "forged affiliate_id / user_id on a new link → created for the caller only",
  { status: r.status, msg: r.json?.message, errors: r.json?.errors },
);
// Forged query filters: lists stay the caller's own.
r = await safe.call(
  "GET",
  `/api/affiliates/me/commissions?affiliate_id=${kamAff}&affiliateId=${kamAff}&user_id=${uid("affiliate@tstpartner.com")}`,
);
const safeComIds = items(r.data).map((x) =>
  Number(String(pick(x, "id", "number")).replace(/\D/g, "")),
);
ok(
  r.status === 200 &&
    safeComIds.length > 0 &&
    safeComIds.every((id) => n(`SELECT affiliate_id FROM commissions WHERE id=${id}`) === safeAff),
  "forged affiliate_id in the commission list → still own commissions only",
  safeComIds.slice(0, 5),
);
r = await safe.call("GET", `/api/wallet?wallet_id=${kWalletId}&affiliate_id=${kamAff}`);
ok(
  r.status === 200 &&
    JSON.stringify(r.data).includes("111") &&
    !JSON.stringify(r.data).includes(String(kWalletId) + '"'),
  "forged wallet_id in /api/wallet → own wallet",
  pick(r.data?.wallet ?? r.data ?? {}, "id", "number"),
);

console.log("5. Payouts — owner only; forged wallet / affiliate / amount fields");
r = await kamran.call("PUT", "/api/affiliates/me", {
  payout: {
    method: "bank_transfer",
    bank: "Meezan Bank",
    accountTitle: "Kamran Ali",
    account: "PK36SCBL0000001123456702",
  },
});
ok(r.status === 200, "victim saves payout details", { status: r.status, errors: r.json?.errors });
r = await kamran.call("POST", "/api/affiliates/me/payouts", {
  amount: 5000,
  method: "bank_transfer",
  requestKey: `sec-${uniq}`,
});
const kPay = pick(r.data?.payout?.payout ?? r.data?.payout ?? {}, "id", "number");
ok(
  [200, 201].includes(r.status) && /^PAY-\d+$/.test(String(kPay)),
  "victim requests a payout of their own",
  { status: r.status, msg: r.json?.message, errors: r.json?.errors },
);
if (kPay) {
  await expect(
    safe,
    "GET",
    `/api/affiliates/me/payouts/${kPay}`,
    [404],
    "other affiliate's payout",
  );
  await expect(
    safe,
    "POST",
    `/api/affiliates/me/payouts/${kPay}/cancel`,
    [404],
    "cancel other affiliate's payout",
    {},
  );
  await expect(
    fahad,
    "GET",
    `/api/sales/payouts/${kPay}`,
    [404],
    "affiliate payout through the sales endpoint",
  );
  await expect(
    fahad,
    "POST",
    `/api/sales/payouts/${kPay}/cancel`,
    [404],
    "cancel an affiliate payout as a sales agent",
    {},
  );
  ok(
    n(
      `SELECT COUNT(*) FROM payout_requests WHERE id=${String(kPay).replace(/\D/g, "")} AND status='pending'`,
    ) === 1,
    "victim's payout untouched by the attempts",
  );
}
const safeWallet = n(`SELECT id FROM wallets WHERE affiliate_id=${safeAff}`);
const kamWallet = n(`SELECT id FROM wallets WHERE affiliate_id=${kamAff}`);
const kamReservedBefore = sql(`SELECT reserved_balance FROM wallets WHERE id=${kamWallet}`);
r = await safe.call("POST", "/api/affiliates/me/payouts", {
  amount: 5000,
  method: "bank_transfer",
  requestKey: `forge-${uniq}`,
  wallet_id: kamWallet,
  walletId: kamWallet,
  affiliate_id: kamAff,
  user_id: uid("affiliate@tstpartner.com"),
});
const forgedPay = Number(
  String(pick(r.data?.payout?.payout ?? r.data?.payout ?? {}, "id", "number") ?? "").replace(
    /\D/g,
    "",
  ),
);
ok(
  [200, 201].includes(r.status) &&
    forgedPay > 0 &&
    n(`SELECT wallet_id FROM payout_requests WHERE id=${forgedPay}`) === safeWallet &&
    sql(`SELECT reserved_balance FROM wallets WHERE id=${kamWallet}`) === kamReservedBefore,
  "forged wallet_id / affiliate_id on a payout → drawn on the caller's wallet only",
  {
    status: r.status,
    forgedPay,
    data: r.data && Object.keys(r.data),
    wallet: forgedPay ? sql(`SELECT wallet_id FROM payout_requests WHERE id=${forgedPay}`) : null,
    safeWallet,
    kam: [kamReservedBefore, sql(`SELECT reserved_balance FROM wallets WHERE id=${kamWallet}`)],
  },
);
for (const [amount, label] of [
  [-5000, "negative"],
  [0, "zero"],
  ["abc", "non-numeric"],
  [999999999, "above the balance"],
]) {
  r = await kamran.call("POST", "/api/affiliates/me/payouts", {
    amount,
    method: "bank_transfer",
    requestKey: `bad-${label}-${uniq}`,
  });
  ok(r.status === 422, `payout amount ${label} → 422`, r.status);
}

console.log("6. Sales agents — another agent's records → 404; forged sales_agent_id ignored");
const course = sql("SELECT title FROM courses WHERE status='active' ORDER BY id LIMIT 1");
r = await ali.call("POST", "/api/sales/leads", {
  name: `Victim Lead ${uniq}`,
  phone: `0300${String(Date.now()).slice(-7)}`,
  course,
  source: "Website",
});
const aLead = pick(r.data?.lead ?? r.data ?? {}, "id", "number");
ok([200, 201].includes(r.status) && /^LD-\d+$/.test(String(aLead)), "victim agent creates a lead", {
  status: r.status,
  msg: r.json?.message,
  errors: r.json?.errors,
});
await expect(fahad, "GET", `/api/sales/leads/${aLead}`, [404], "other agent's lead");
await expect(fahad, "PUT", `/api/sales/leads/${aLead}`, [404], "edit other agent's lead", {
  name: "Hijacked",
});
await expect(fahad, "POST", `/api/sales/leads/${aLead}/move`, [404], "move other agent's lead", {
  status: "contacted",
});
await expect(
  fahad,
  "POST",
  `/api/sales/leads/${aLead}/lost`,
  [404],
  "mark other agent's lead lost",
  { reason: "Fee too high" },
);
await expect(
  fahad,
  "POST",
  "/api/sales/follow-ups",
  [404, 422],
  "follow-up on other agent's lead",
  {
    leadId: aLead,
    date: new Date(Date.now() + 86400000).toISOString().slice(0, 10),
    time: "10:00",
    priority: "low",
    note: "x",
  },
);
const mAliOrder = sql(
  "SELECT o.order_number FROM orders o JOIN students s ON s.id=o.student_id JOIN users u ON u.id=s.user_id WHERE u.email='m.ali@example.com' LIMIT 1",
);
const mAliEnr = sql(
  "SELECT e.enrollment_code FROM enrollments e JOIN students s ON s.id=e.student_id JOIN users u ON u.id=s.user_id WHERE u.email='m.ali@example.com' LIMIT 1",
);
await expect(
  fahad,
  "GET",
  `/api/sales/orders/${mAliOrder}`,
  [404],
  "a non-agent order (real ORD id)",
);
await expect(
  fahad,
  "POST",
  `/api/sales/orders/${mAliOrder}/mark-paid`,
  [404],
  "mark someone else's order paid",
  { method: "bank_transfer", reference: "X" },
);
await expect(
  fahad,
  "GET",
  `/api/sales/enrollments/${mAliEnr}`,
  [404],
  "an enrollment that isn't the agent's (real ENR id)",
);
await expect(
  fahad,
  "GET",
  `/api/sales/commissions/${kCom}`,
  [404],
  "an affiliate commission through the sales endpoint (real COM id)",
);
await expect(
  fahad,
  "GET",
  `/api/sales/transactions/${kCom}`,
  [404],
  "an affiliate commission as a sales transaction",
);
await expect(
  fahad,
  "GET",
  `/api/commissions/${kCom}`,
  [404],
  "an affiliate commission through the staff endpoint (agent scope)",
);
r = await fahad.call("GET", "/api/commissions");
ok(
  r.status === 200 && items(r.data).length === 0,
  "the staff commission list is scoped to the agent (no affiliate rows)",
  items(r.data).length,
);
const fahadId = uid("fahad.iqbal@tstpartner.com"),
  aliId = uid("sales@example.com");
r = await fahad.call("POST", "/api/sales/leads", {
  name: `Forged Lead ${uniq}`,
  phone: `0301${String(Date.now()).slice(-7)}`,
  course,
  source: "Website",
  sales_agent_id: aliId,
  salesAgentId: aliId,
  user_id: aliId,
  agentId: aliId,
});
ok(
  [200, 201].includes(r.status) &&
    n(`SELECT sales_agent_id FROM sales_leads WHERE full_name='Forged Lead ${uniq}'`) === fahadId,
  "forged sales_agent_id on a lead → owned by the caller",
  { status: r.status },
);
r = await fahad.call("GET", `/api/sales/leads?sales_agent_id=${aliId}&salesAgentId=${aliId}`);
ok(
  r.status === 200 && !JSON.stringify(r.data).includes(`Victim Lead ${uniq}`),
  "forged sales_agent_id in the lead list → own leads only",
);
r = await fahad.call(
  "GET",
  `/api/sales/commissions?sales_agent_id=${aliId}&affiliate_id=${kamAff}`,
);
ok(
  r.status === 200 && items(r.data).length === 0,
  "forged ids in the commission list → own (none)",
  items(r.data).length,
);
for (const [body, label] of [
  [{}, "empty lead"],
  [{ name: "A", phone: "1", course: "Nope", source: "" }, "invalid lead"],
]) {
  r = await ali.call("POST", "/api/sales/leads", body);
  ok(r.status === 422, `${label} → 422`, r.status);
}
r = await ali.call("POST", "/api/sales/payouts", { amount: -1, method: "bank_transfer" });
ok(r.status === 422, "sales payout with a negative amount → 422", r.status);

console.log(
  "7. Learners — another learner's orders / enrollments / courses → 404; forged student_id ignored",
);
const mAliCourse = sql(
  "SELECT c.code FROM enrollments e JOIN courses c ON c.id=e.course_id JOIN students s ON s.id=e.student_id JOIN users u ON u.id=s.user_id WHERE u.email='m.ali@example.com' LIMIT 1",
);
await expect(
  stu,
  "GET",
  `/api/learner/courses/${mAliCourse}`,
  [404],
  "a course only another learner is enrolled in",
);
await expect(
  stu,
  "GET",
  `/api/learner/courses/${mAliCourse}/launch`,
  [404],
  "launch another learner's course",
);
const mAliStudent = n("SELECT id FROM students WHERE user_id=" + uid("m.ali@example.com"));
for (const p of ["orders", "enrollments", "certificates", "activity"]) {
  r = await stu.call(
    "GET",
    `/api/learner/${p}?student_id=${mAliStudent}&studentId=${mAliStudent}&user_id=${uid("m.ali@example.com")}`,
  );
  const body = JSON.stringify(r.data ?? {});
  ok(
    (p === "certificates"
      ? r.status === 503 && r.json?.code === "lms_certificates_unavailable" && r.data === undefined
      : r.status === 200) &&
      !body.includes(mAliOrder) &&
      !body.includes(mAliEnr),
    `forged student_id on /api/learner/${p} → own data only`,
    r.status,
  );
}
r = await mAli.call("GET", "/api/learner/orders");
ok(
  r.status === 200 && JSON.stringify(r.data).includes(mAliOrder),
  "the victim sees their own order (control)",
);
r = await stu.call("PUT", "/api/learner/profile", {
  user_id: uid("m.ali@example.com"),
  studentId: mAliStudent,
  firstName: "Hijack",
});
ok(
  sql(`SELECT first_name FROM students WHERE id=${mAliStudent}`) !== "Hijack",
  "forged ids on a profile update never touch another learner",
  r.status,
);

console.log("8. Loyalty, notifications, support, transactions — owner only");
const stuUser = uid("student@example.com");
r = await mAli.call("GET", "/api/notifications");
const mNote = items(r.data)[0]?.id;
if (mNote) {
  await expect(stu, "GET", `/api/notifications/${mNote}`, [404], "another user's notification");
  await expect(
    stu,
    "POST",
    `/api/notifications/${mNote}/read`,
    [404],
    "mark another user's notification read",
    {},
  );
  await expect(
    stu,
    "DELETE",
    `/api/notifications/${mNote}`,
    [404],
    "delete another user's notification",
  );
} else ok(true, "victim has no notifications to probe (skipped)");
r = await stu.call("GET", `/api/notifications?user_id=${uid("m.ali@example.com")}`);
ok(
  r.status === 200 && items(r.data).every((x) => !mNote || x.id !== mNote),
  "forged user_id on notifications → own only",
);
r = await stu.call("POST", "/api/me/loyalty/redemptions", {});
ok(r.status === 422, "empty loyalty redemption → 422", r.status);
r = await stu.call("GET", `/api/me/loyalty?user_id=${uid("m.ali@example.com")}`);
ok(
  r.status === 200 &&
    Number(pick(r.data?.account ?? r.data ?? {}, "userId", "user_id") ?? stuUser) === stuUser,
  "forged user_id on /api/me/loyalty → own account",
);
await expect(
  stu,
  "GET",
  "/api/me/loyalty/redemptions/RDM-99999",
  [404],
  "unknown / foreign redemption",
);
r = await mAli.call("POST", "/api/support/requests", {
  subject: `Private ${uniq}`,
  category: "payments",
  priority: "normal",
  message: "Please check my payment, it shows pending since yesterday.",
});
const mReq = pick(r.data?.request ?? r.data ?? {}, "id", "number");
ok(/^SUP-\d+$/.test(String(mReq)), "victim opens a support request", r.status);
await expect(
  stu,
  "GET",
  `/api/support/requests/${mReq}`,
  [404],
  "another learner's support request",
);
await expect(
  stu,
  "POST",
  `/api/support/requests/${mReq}/messages`,
  [404],
  "reply on another learner's request",
  { message: "hijack message text here" },
);
r = await stu.call("POST", "/api/support/requests", { subject: "", message: "" });
ok(r.status === 422, "empty support request → 422", r.status);
await expect(
  stu,
  "GET",
  `/api/transactions/${kCom}`,
  [403, 404],
  "learner opening an affiliate's commission as a transaction",
);

console.log("9. Admin-side writes validate input (422) and unknown ids (404)");
for (const [m, p, body, label] of [
  ["POST", "/api/students", {}, "empty student"],
  ["POST", "/api/orders", {}, "empty order"],
  ["POST", "/api/courses", {}, "empty course"],
  ["POST", "/api/enrollments", {}, "empty enrollment"],
  ["POST", "/api/commission-rules", {}, "empty commission rule"],
  ["POST", "/api/loyalty/rewards", {}, "empty loyalty reward"],
]) {
  r = await sa.call(m, p, body);
  ok(r.status === 422, `${label} → 422`, r.status);
}
for (const p of [
  "/api/students/STU-99999999",
  "/api/orders/ORD-99999999",
  "/api/enrollments/ENR-99999999",
  "/api/commissions/COM-99999999",
  "/api/payouts/PAY-99999999",
  "/api/affiliates/AFF-9999",
  "/api/referrals/REF-99999999",
]) {
  r = await sa.call("GET", p);
  ok(r.status === 404, `unknown ${p.split("/")[2]} id → 404`, r.status);
}
r = await sa.call("POST", `/api/wallets/${kamWallet}/adjustments`, {
  type: "credit",
  amount: -50,
  reason: "",
});
ok(r.status === 422 || r.status === 404, "invalid wallet adjustment → 422", r.status);

console.log("10. Sign-up cap per network (checked directly against the test database)");
const ip = "198.51.100.77";
sql(`DELETE FROM user_activity_logs WHERE ip_address='${ip}'`);
sql(
  `INSERT INTO user_activity_logs (action, module, description, ip_address, created_at) VALUES ${Array.from({ length: 3 }, () => `('auth.registered','auth','test sign-up','${ip}',UTC_TIMESTAMP())`).join(",")}`,
);
const { fileURLToPath } = await import("node:url");
const probe = fileURLToPath(new URL("./sec-probe.php", import.meta.url)); // test folder, never the project
const fs = await import("node:fs");
fs.writeFileSync(
  probe,
  `<?php
if (PHP_SAPI !== 'cli') { http_response_code(404); exit; }
require '${ROOT.replace(/\\/g, "/")}/api/bootstrap.php';
$_SERVER['REMOTE_ADDR'] = $argv[1];
try { App\\Services\\AuthService::signupThrottle(App\\Core\\Request::capture()); echo "allowed"; }
catch (App\\Core\\HttpException $e) { echo $e->status . ':' . $e->errorCode; }
`,
);
try {
  const blocked = php(probe, [ip], { SIGNUP_MAX_PER_IP_PER_HOUR: "3" }).out.trim();
  const allowedHigher = php(probe, [ip], { SIGNUP_MAX_PER_IP_PER_HOUR: "4" }).out.trim();
  const other = php(probe, ["198.51.100.78"], { SIGNUP_MAX_PER_IP_PER_HOUR: "3" }).out.trim();
  ok(blocked === "429:too_many_attempts", "4th sign-up in an hour from one network → 429", blocked);
  ok(
    allowedHigher === "allowed" && other === "allowed",
    "below the cap, and other networks, are not affected",
    { allowedHigher, other },
  );
} finally {
  fs.unlinkSync(probe);
  sql(`DELETE FROM user_activity_logs WHERE ip_address='${ip}'`);
}

console.log("11. Reconciliation (read-only) — clean, then detects tampering");
let rec = php(`${ROOT}\\api\\database\\reconcile-all.php`);
ok(
  rec.code === 0 && /all checks pass/.test(rec.out),
  "reconcile-all: every ledger reconciles",
  rec.out.split("\n").filter((l) => /FAIL/.test(l)),
);
const paidOrder = sql("SELECT id FROM orders WHERE payment_status='paid' AND total > 0 LIMIT 1");
sql(`UPDATE orders SET payment_status='unpaid' WHERE id=${paidOrder}`);
rec = php(`${ROOT}\\api\\database\\reconcile-all.php`);
sql(`UPDATE orders SET payment_status='paid' WHERE id=${paidOrder}`);
ok(
  rec.code === 1 && /FAIL\] Payment status matches the payments/.test(rec.out),
  "a tampered payment status is reported (exit 1)",
  rec.code,
);
const com = sql(
  "SELECT CONCAT(id,'|',beneficiary_user_id) FROM commissions WHERE source_type='affiliate' LIMIT 1",
).split("|");
sql(`UPDATE commissions SET beneficiary_user_id=${uid("sales@example.com")} WHERE id=${com[0]}`);
rec = php(`${ROOT}\\api\\database\\reconcile-all.php`, ["--quiet"]);
sql(`UPDATE commissions SET beneficiary_user_id=${com[1]} WHERE id=${com[0]}`);
ok(rec.code === 1, "a commission moved to the wrong beneficiary is reported (exit 1)", rec.code);
rec = php(`${ROOT}\\api\\database\\reconcile-all.php`, ["--quiet"]);
ok(rec.code === 0, "restored: reconciles again");
r = await sa.call("GET", "/api/reports/reconciliation");
ok(
  r.status === 200 &&
    r.data.ok === true &&
    r.data.checks.some((c) => c.id === "orders_payment_status") &&
    r.data.checks.some((c) => c.id === "commissions_beneficiary"),
  "the Reports reconciliation endpoint includes the new checks",
  r.data?.checks?.map((c) => c.id),
);

console.log("12. Scheduled jobs (CLI only; safe to run repeatedly)");
for (const job of [
  "release-commissions.php",
  "lms-sync.php",
  "notify-due.php",
  "expire-loyalty.php",
]) {
  const a = php(`${ROOT}\\api\\database\\${job}`);
  const b = php(`${ROOT}\\api\\database\\${job}`);
  ok(a.code === 0 && b.code === 0, `${job} runs and re-runs cleanly`, [a.out.trim(), b.out.trim()]);
}
r = await fetch(BASE + "/api/database/release-commissions.php");
ok(r.status === 404, "job scripts aren't reachable over HTTP", r.status);

console.log("13. Response headers and error hygiene");
r = await kamran.call("GET", "/api/auth/me");
const h = r.headers;
ok(
  h.get("x-content-type-options") === "nosniff" &&
    h.get("x-frame-options") === "DENY" &&
    /frame-ancestors 'none'/.test(h.get("content-security-policy") ?? "") &&
    h.get("cache-control") === "no-store",
  "API security headers present",
  Object.fromEntries(h),
);
r = await anon.call("GET", "/api/does-not-exist");
ok(
  r.status === 404 && !/(\.php|stack|trace|SQLSTATE)/i.test(JSON.stringify(r.json)),
  "unknown route → clean 404 JSON",
  r.json,
);
r = await kamran.call("GET", "/api/affiliate-links/' OR 1=1 --");
ok(
  r.status === 404 && !/SQLSTATE|syntax/i.test(JSON.stringify(r.json)),
  "SQL-looking id → 404, no SQL error",
  r.status,
);
r = await kamran.call(
  "GET",
  "/api/affiliates/me/commissions?sort=id;DROP TABLE users&direction=asc;--",
);
ok(
  r.status === 200 && n("SELECT COUNT(*) FROM users") > 0,
  "injected sort / direction are ignored (whitelisted)",
  r.status,
);
const me = (await kamran.call("GET", "/api/auth/me")).data;
ok(
  !/password_hash|"password"|token_hash|csrf_hash|"api_?key"|encryption/i.test(JSON.stringify(me)),
  "/api/auth/me exposes no secrets",
  Object.keys(me?.user ?? me ?? {}),
);

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) {
  console.log("FAILED");
  process.exit(1);
}
