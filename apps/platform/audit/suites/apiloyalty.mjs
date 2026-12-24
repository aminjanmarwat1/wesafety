for (const u of [process.env.API, process.env.BASE, process.argv[2]])
  if (u && /:(8000|2026)(?![0-9])/.test(u))
    throw new Error("refusing: points at the dev servers (working database)");
// Loyalty & Rewards API checks. Run after a fresh seed of the TEST database — never the working one.
import { execFileSync, spawn } from "node:child_process";
import { openSync } from "node:fs";
const BASE = process.env.API ?? "http://127.0.0.1:8001";
const ORIGIN = process.env.BASE ?? "http://localhost:2027";
const DB = process.env.TEST_DB ?? "tst_partner_platform_test";
const ROOT = "C:\\xampp\\htdocs\\nexus-tst-loyalty-main";
if (!/_test$/.test(DB)) throw new Error("apiloyalty.mjs only runs against a *_test database");
let pass = 0,
  fail = 0;
const ok = (cond, label, extra) => {
  if (cond) {
    pass++;
    console.log("  ✓", label);
  } else {
    fail++;
    console.log("  ✗", label, extra !== undefined ? JSON.stringify(extra).slice(0, 700) : "");
  }
};
const sql = (q) =>
  execFileSync("C:\\xampp\\mysql\\bin\\mysql.exe", ["-uroot", DB, "-N", "-e", q], {
    stdio: ["ignore", "pipe", "pipe"],
  })
    .toString()
    .replace(/\r/g, "")
    .trim();
const sqlTry = (q) => {
  try {
    sql(q);
    return "ok";
  } catch (e) {
    return String(e.stderr ?? e.message);
  }
};
const n = (q) => Number(sql(q));
const php = (args) => {
  try {
    return {
      code: 0,
      out: execFileSync("C:\\xampp\\php\\php.exe", args, {
        cwd: ROOT,
        env: { ...process.env, DB_DATABASE: DB },
        stdio: ["ignore", "pipe", "pipe"],
      }).toString(),
    };
  } catch (e) {
    return { code: e.status, out: String(e.stdout ?? "") + String(e.stderr ?? "") };
  }
};
const loysync = (kind, id) => php([`${process.cwd()}\\loysync.php`, kind, String(id)]);

function client() {
  const jar = {};
  return {
    jar,
    async call(method, path, body, { csrf = true, at = BASE } = {}) {
      const h = { Origin: ORIGIN };
      if (body !== undefined) h["Content-Type"] = "application/json";
      if (csrf && jar.tst_csrf && method !== "GET") h["X-CSRF-Token"] = jar.tst_csrf;
      const cookie = Object.entries(jar)
        .filter(([, v]) => v)
        .map(([k, v]) => `${k}=${v}`)
        .join("; ");
      if (cookie) h.Cookie = cookie;
      const res = await fetch(at + path, {
        method,
        headers: h,
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      for (const sc of res.headers.getSetCookie?.() ?? []) {
        const [kv] = sc.split(";");
        const [k, v] = kv.split("=");
        jar[k] = /expires=Thu, 01 Jan 1970|Max-Age=0/i.test(sc) || v === "deleted" ? "" : v;
      }
      let json = null;
      try {
        json = await res.json();
      } catch {}
      return { status: res.status, json, data: json?.data, raw: JSON.stringify(json ?? "") };
    },
  };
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
const uniq = Date.now().toString(36).toUpperCase();
let seq = 0;
const phone = () =>
  `+92 304 ${String(1000000 + ((Date.now() + ++seq * 7919) % 8999999)).slice(0, 7)}`;
const key = () => crypto.randomUUID();
const courseId = (code) => n(`SELECT id FROM courses WHERE code='${code}'`);
const acct = (code) => {
  const [bal, res, life, red, exp, tier] = sql(
    `SELECT CONCAT_WS('|', a.points_balance, a.reserved_points, a.lifetime_points, a.lifetime_redeemed, a.lifetime_expired, a.tier) FROM loyalty_accounts a JOIN students s ON s.user_id=a.user_id WHERE s.student_code='${code}'`,
  ).split("|");
  return { balance: +bal, reserved: +res, lifetime: +life, redeemed: +red, expired: +exp, tier };
};
const txCount = (where = "1=1") => n(`SELECT COUNT(*) FROM loyalty_transactions WHERE ${where}`);
const reconcile = () => php(["api/database/reconcile-loyalty.php"]);
const isolation = () =>
  sql(
    "SELECT CONCAT_WS('|', (SELECT COUNT(*) FROM commissions), (SELECT COALESCE(SUM(amount),0) FROM commissions), (SELECT COUNT(*) FROM wallet_transactions), (SELECT COALESCE(SUM(available_balance),0) FROM wallets), (SELECT COUNT(*) FROM payout_requests), (SELECT COUNT(*) FROM payout_transactions))",
  );

const sa = await login("admin@tstpartner.com", "Admin@123", true);
const mgr = await login("manager@tstpartner.com", "Manager@123");
const stu = await login("student@example.com", "Student@123");
const aff = await login("affiliate@tstpartner.com", "Affiliate@123");
const sales = await login("sales@example.com", "Sales@123");
const intakes = (await mgr.call("GET", "/api/enrollments/options")).data?.intakes ?? [];
const intake = intakes[0]?.id ?? intakes[0]?.value ?? intakes[0];

/** A learner who signs up themselves (welcome bonus). */
async function learner() {
  const c = client();
  const email = `loy.${uniq}.${++seq}@example.com`;
  const r = await c.call("POST", "/api/auth/register", {
    firstName: "Loy",
    lastName: `Learner${seq}`,
    email,
    phone: phone(),
    password: "Learner@2026x",
  });
  if (r.status !== 201) throw new Error(`register: ${JSON.stringify(r.json)}`);
  return {
    c,
    code: r.data.user.profile.student.studentCode,
    email,
    userId: n(`SELECT id FROM users WHERE email='${email}'`),
  };
}
async function paidOrder(code, course) {
  const o = await mgr.call("POST", "/api/orders", {
    studentId: code,
    items: [{ courseId: courseId(course) }],
    paymentMethod: "bank_transfer",
  });
  if (o.status !== 201) throw new Error(`order: ${JSON.stringify(o.json)}`);
  const p = await mgr.call("POST", `/api/orders/${o.data.order.id}/payments`, {
    amount: o.data.order.total,
    method: "bank_transfer",
    status: "paid",
    reference: `LOY${uniq}${++seq}`,
  });
  if (p.status !== 201 && p.status !== 200) throw new Error(`pay: ${JSON.stringify(p.json)}`);
  return {
    number: o.data.order.id,
    total: Number(o.data.order.total),
    id: n(`SELECT id FROM orders WHERE order_number='${o.data.order.id}'`),
  };
}
const reward = (slugLike) =>
  `LR-${String(n(`SELECT id FROM loyalty_rewards WHERE name LIKE '${slugLike}%' LIMIT 1`)).padStart(3, "0")}`;
const isoBefore = isolation();
let r;

console.log("1. Authentication / authorization");
for (const p of ["/api/loyalty/stats", "/api/me/loyalty"]) {
  r = await client().call("GET", p);
  ok(r.status === 401, `anonymous → 401 on ${p}`);
}
for (const [who, c] of [
  ["learner", stu],
  ["affiliate", aff],
  ["sales agent", sales],
]) {
  r = await c.call("GET", "/api/loyalty/members");
  ok(r.status === 403, `${who} → 403 on the staff member list`);
}
for (const [who, c] of [
  ["affiliate", aff],
  ["sales agent", sales],
]) {
  r = await c.call("GET", "/api/me/loyalty");
  ok(
    r.status === 403 && /learners/i.test(r.json?.message ?? ""),
    `${who} has no loyalty account (403)`,
    r.json,
  );
}
r = await mgr.call("GET", "/api/me/loyalty");
ok(r.status === 403, "staff have no own loyalty account (403)");
r = await mgr.call("GET", "/api/loyalty/options");
ok(
  r.status === 200 && Object.values(r.data.can).every((v) => v === false),
  "admin: view only (no adjust/create/edit/delete/redemptions)",
  r.data?.can,
);
r = await sa.call("GET", "/api/loyalty/options");
ok(
  r.status === 200 &&
    Object.values(r.data.can).every((v) => v === true) &&
    r.data.tiers.map((t) => t.name).join() === "Bronze,Silver,Gold,Platinum" &&
    r.data.limits.adjust === null,
  "super admin: all actions, four tiers, no limits",
  r.data,
);
const adminPerms = sql(
  "SELECT GROUP_CONCAT(p.name ORDER BY p.name) FROM role_permissions rp JOIN roles r ON r.id=rp.role_id JOIN permissions p ON p.id=rp.permission_id WHERE r.slug='admin' AND p.name LIKE 'loyalty.%'",
);
ok(adminPerms === "loyalty.view", "admin holds loyalty.view only", adminPerms);
// Reviewed override: forward migrations 023 (announcements) and 025 (materials) each add three named
// permissions to the 112 seeded ones; the loyalty set itself is unchanged.
ok(
  n("SELECT COUNT(*) FROM permissions WHERE name LIKE 'loyalty.%'") === 6 &&
    n("SELECT COUNT(*) FROM permissions") === 118 &&
    n(
      "SELECT COUNT(*) FROM permissions WHERE name IN ('announcements.view','announcements.create','announcements.edit','materials.view','materials.create','materials.edit')",
    ) === 6,
  "6 loyalty permissions; 118 in total = 112 seeded + the six named announcement/material permissions",
);

console.log("2. Account + welcome bonus");
const A = await learner();
let a = acct(A.code);
ok(
  a.balance === 50 && a.lifetime === 50 && a.tier === "Bronze",
  "self-registration: account opened with the 50-point welcome bonus",
  a,
);
ok(
  txCount(`user_id=${A.userId} AND source='welcome' AND reference='welcome:user:${A.userId}'`) ===
    1,
  "welcome ledger row with deterministic reference",
);
loysync("welcome", A.userId);
ok(
  acct(A.code).balance === 50 && txCount(`user_id=${A.userId}`) === 1,
  "welcome hook repeated → nothing posted twice",
);
r = await A.c.call("GET", "/api/me/loyalty");
ok(
  r.status === 200 &&
    r.data.available === 50 &&
    r.data.tier === "Bronze" &&
    r.data.nextTier === "Silver" &&
    r.data.toNextTier === 950 &&
    r.data.rewards.length === 8,
  "own account: balance, tier, next tier, 8 active rewards",
  r.data,
);
ok(
  r.data.rewards.every((x) => x.status === "locked") && !r.raw.includes("notes"),
  "everything locked at 50 points",
);
r = await A.c.call("GET", "/api/me/loyalty/transactions");
ok(
  r.status === 200 &&
    r.data.total === 1 &&
    r.data.items[0].type === "earned" &&
    r.data.items[0].source === "welcome" &&
    r.data.items[0].balanceAfter === 50,
  "own history",
);
r = await stu.call("GET", "/api/me/loyalty");
ok(
  r.status === 200 && r.data.available === 0,
  "seeded learner: real empty account (no fake points)",
);

console.log("3. Order reward (server-side, idempotent)");
const o1 = await paidOrder(A.code, "iosh-ms"); // PKR 42,000 → 420 points at 1 / PKR 100
a = acct(A.code);
ok(a.balance === 470 && a.lifetime === 470, "paid order → floor(42,000 / 100 × 1) = 420 points", a);
ok(
  txCount(`reference_type='order' AND reference_id=${o1.id}`) === 1 &&
    sql(
      `SELECT reference FROM loyalty_transactions WHERE reference_type='order' AND reference_id=${o1.id}`,
    ) === `order_reward:${sql(`SELECT uuid FROM orders WHERE id=${o1.id}`)}`,
  "one earn row, reference order_reward:{order uuid}",
);
loysync("order", o1.id);
loysync("order", o1.id);
ok(
  txCount(`reference_type='order' AND reference_id=${o1.id}`) === 1 && acct(A.code).balance === 470,
  "hook repeated twice → no duplicate points",
);
ok(
  sqlTry(
    `INSERT INTO loyalty_transactions (uuid, loyalty_account_id, user_id, type, direction, points, balance_before, balance_after, source, reference, description) SELECT UUID(), id, user_id, 'earned', 'credit', 420, 470, 890, 'purchase', 'order_reward:${sql(`SELECT uuid FROM orders WHERE id=${o1.id}`)}', 'dup' FROM loyalty_accounts WHERE user_id=${A.userId}`,
  ).includes("Duplicate"),
  "database refuses a duplicate reference (unique key)",
);
ok(
  isolation() === isoBefore,
  "order points created no commission / wallet / payout records (unattributed learner)",
);

console.log("4. Reversal on refund (history kept)");
r = await sa.call("POST", `/api/orders/${o1.number}/refund`, { amount: 12000, reason: "Other" });
ok(r.status === 200 || r.status === 201, "partial refund PKR 12,000", r.json?.message);
a = acct(A.code);
ok(a.balance === 350 && a.lifetime === 350, "net PKR 30,000 → 300 points: 120 taken back", a);
ok(
  txCount(
    `reference_type='order' AND reference_id=${o1.id} AND type='reversed' AND points=-120`,
  ) === 1 &&
    txCount(`reference_type='order' AND reference_id=${o1.id} AND type='earned' AND points=420`) ===
      1,
  "original earn kept + separate reversal row",
);
loysync("order", o1.id);
ok(
  txCount(`reference_type='order' AND reference_id=${o1.id}`) === 2,
  "repeat after refund → nothing new",
);
r = await sa.call("POST", `/api/orders/${o1.number}/refund`, { amount: 30000, reason: "Other" });
a = acct(A.code);
ok(
  a.balance === 50 &&
    a.lifetime === 50 &&
    txCount(`reference_type='order' AND reference_id=${o1.id}`) === 3,
  "full refund → the rest taken back (welcome bonus kept)",
  a,
);

console.log("5. Completion reward");
r = await mgr.call("POST", "/api/enrollments", {
  studentId: A.code,
  courseId: courseId("first-aid"),
  status: "completed",
  intake,
  source: "admin",
});
ok(
  r.status === 201 || r.status === 200,
  "completed enrollment recorded",
  r.json?.errors ?? r.json?.message,
);
const enrId = n(
  `SELECT MAX(e.id) FROM enrollments e JOIN students s ON s.id=e.student_id WHERE s.student_code='${A.code}' AND e.course_id=${courseId("first-aid")}`,
);
a = acct(A.code);
ok(
  a.balance === 150 &&
    txCount(
      `reference_type='enrollment' AND reference_id=${enrId} AND source='completion' AND points=100`,
    ) === 1,
  "completion → 100 points (course has no own points: rule value)",
  a,
);
loysync("enrollment", enrId);
ok(
  txCount(`reference_type='enrollment' AND reference_id=${enrId}`) === 1,
  "completion hook repeated → once",
);
sql(`UPDATE courses SET loyalty_points=40 WHERE code='fire-safety'`);
r = await mgr.call("POST", "/api/enrollments", {
  studentId: A.code,
  courseId: courseId("fire-safety"),
  status: "completed",
  intake,
  source: "admin",
});
ok(acct(A.code).balance === 190, "course with its own loyalty points → those points (40)");

console.log("6. Manual adjustments");
r = await mgr.call("POST", `/api/loyalty/members/${A.code}/adjustments`, {
  direction: "add",
  points: 100,
  reason: "Goodwill",
  notes: "Sorry for the delay",
});
ok(r.status === 403, "admin can't adjust (403)");
r = await sa.call(
  "POST",
  `/api/loyalty/members/${A.code}/adjustments`,
  { direction: "add", points: 2000, reason: "Goodwill", notes: "Sorry for the delay" },
  { csrf: false },
);
ok(r.status === 403 || r.status === 419, "missing CSRF → refused", r.status);
r = await sa.call("POST", `/api/loyalty/members/${A.code}/adjustments`, {
  direction: "add",
  points: 2000,
  reason: "Nope",
  notes: "x",
});
ok(
  r.status === 422 && r.json.errors.reason && r.json.errors.notes,
  "reason from the list + note required",
);
const k1 = key();
r = await sa.call("POST", `/api/loyalty/members/${A.code}/adjustments`, {
  direction: "add",
  points: 2000,
  reason: "Promotion",
  notes: "Autumn campaign bonus",
  idempotencyKey: k1,
  balance: 999999,
});
a = acct(A.code);
ok(
  r.status === 201 && a.balance === 2190 && a.lifetime === 2190 && a.tier === "Silver",
  "super admin adds 2,000 → balance 2,190, tier Silver (balance computed by the backend)",
  a,
);
r = await sa.call("POST", `/api/loyalty/members/${A.code}/adjustments`, {
  direction: "add",
  points: 2000,
  reason: "Promotion",
  notes: "Autumn campaign bonus",
  idempotencyKey: k1,
});
ok(
  r.status === 200 && r.data.duplicate === true && acct(A.code).balance === 2190,
  "same key → duplicate, posted once",
);
r = await sa.call("POST", `/api/loyalty/members/${A.code}/adjustments`, {
  direction: "remove",
  points: 9999,
  reason: "Correction",
  notes: "Typo correction",
});
ok(
  r.status === 422 && /only has 2,190/.test(r.json.message),
  "can't remove more than the balance (never negative)",
  r.json,
);
r = await sa.call("POST", `/api/loyalty/members/${A.code}/adjustments`, {
  direction: "remove",
  points: 190,
  reason: "Correction",
  notes: "Duplicate points removed",
});
a = acct(A.code);
ok(
  r.status === 201 && a.balance === 2000 && a.lifetime === 2190 && a.tier === "Silver",
  "removed points don't lower lifetime / tier",
  a,
);
ok(
  n(`SELECT COUNT(*) FROM user_activity_logs WHERE action='loyalty.points_adjusted'`) === 2,
  "adjustments activity-logged",
);
const admView = n("SELECT id FROM permissions WHERE name='loyalty.adjust'");
const adminRole = n("SELECT id FROM roles WHERE slug='admin'");
sql(`INSERT INTO role_permissions (role_id, permission_id) VALUES (${adminRole}, ${admView})`);
r = await mgr.call("POST", `/api/loyalty/members/${A.code}/adjustments`, {
  direction: "add",
  points: 1500,
  reason: "Goodwill",
  notes: "Large goodwill credit",
});
ok(
  r.status === 422 && /need a Super Admin/.test(r.json.errors?.points ?? ""),
  "admin with loyalty.adjust: over the 1,000 limit → 422",
  r.json,
);
sql(`DELETE FROM role_permissions WHERE role_id=${adminRole} AND permission_id=${admView}`);

console.log("7. Redemptions");
const voucher = reward("PKR 1,000 course voucher"); // 300 digital → auto-approved
const guide = reward("Printed study guide"); // 450 physical → staff approval
const free = reward("Free short course"); // 3000, Gold
r = await A.c.call("POST", "/api/me/loyalty/redemptions", { reward: free, idempotencyKey: key() });
ok(
  r.status === 422 && /Gold members/.test(r.json.message),
  "tier gate (Gold reward for a Silver member)",
  r.json,
);
r = await A.c.call("POST", "/api/me/loyalty/redemptions", {
  reward: voucher,
  idempotencyKey: key(),
  points: 1,
});
let R1 = r.data?.redemption;
a = acct(A.code);
ok(
  r.status === 201 &&
    R1.status === "completed" &&
    /^TST-[A-Z2-9]{4}-[A-Z2-9]{4}$/.test(R1.code) &&
    a.balance === 1700 &&
    a.redeemed === 300 &&
    a.reserved === 0,
  "digital ≤ 500 points → auto-approved, code issued, 300 redeemed (cost from the catalogue)",
  { R1, a },
);
const kG = key();
r = await A.c.call("POST", "/api/me/loyalty/redemptions", { reward: guide, idempotencyKey: kG });
const R2 = r.data?.redemption;
a = acct(A.code);
ok(
  r.status === 201 && R2.status === "pending" && a.balance === 1250 && a.reserved === 450,
  "physical → pending, 450 reserved",
  { R2, a },
);
r = await A.c.call("POST", "/api/me/loyalty/redemptions", { reward: guide, idempotencyKey: kG });
ok(
  r.status === 200 &&
    r.data.duplicate === true &&
    r.data.redemption.id === R2.id &&
    acct(A.code).reserved === 450,
  "same key → same redemption, no double spend",
);
r = await mgr.call("POST", `/api/loyalty/redemptions/${R2.id}/approve`, {});
ok(r.status === 403, "admin can't approve redemptions (403)");
r = await sa.call("POST", `/api/loyalty/redemptions/${R2.id}/complete`, {});
ok(r.status === 422, "can't deliver before approval");
r = await sa.call("POST", `/api/loyalty/redemptions/${R2.id}/approve`, {
  note: "Address verified",
});
ok(
  r.status === 200 && r.data.status === "approved" && acct(A.code).reserved === 450,
  "approve physical → approved (still reserved)",
);
r = await sa.call("POST", `/api/loyalty/redemptions/${R2.id}/complete`, {
  note: "Delivered by courier",
});
a = acct(A.code);
ok(
  r.status === 200 && r.data.status === "completed" && a.reserved === 0 && a.redeemed === 750,
  "delivered → completed, reserved → redeemed",
  a,
);
r = await sa.call("POST", `/api/loyalty/redemptions/${R2.id}/reject`, { reason: "late" });
ok(r.status === 422, "a completed redemption can't be rejected");
// reject + cancel return the points
r = await A.c.call("POST", "/api/me/loyalty/redemptions", { reward: guide, idempotencyKey: key() });
const R3 = r.data?.redemption;
r = await sa.call("POST", `/api/loyalty/redemptions/${R3.id}/reject`, {});
ok(r.status === 422, "reject needs a reason");
r = await sa.call("POST", `/api/loyalty/redemptions/${R3.id}/reject`, { reason: "Out of stock" });
a = acct(A.code);
ok(
  r.status === 200 && r.data.status === "rejected" && a.balance === 1250 && a.reserved === 0,
  "reject → 450 returned (separate ledger row)",
  a,
);
ok(
  txCount(
    `redemption_id=${n(`SELECT id FROM loyalty_redemptions WHERE id=${Number(R3.id.slice(4))}`)}`,
  ) === 2,
  "redeemed + returned rows kept",
);
// R1 + R2 count this month (R3 was rejected): a third request is allowed, a fourth isn't.
r = await A.c.call("POST", "/api/me/loyalty/redemptions", { reward: guide, idempotencyKey: key() });
const R4 = r.data?.redemption;
ok(
  r.status === 201 && R4.status === "pending",
  "third request this month accepted (rejected ones don't count)",
);
r = await A.c.call("POST", "/api/me/loyalty/redemptions", {
  reward: voucher,
  idempotencyKey: key(),
});
ok(
  r.status === 422 && /up to 3 rewards a month/.test(r.json.message),
  "monthly limit (3 per month)",
  r.json,
);
const B = await learner();
r = await B.c.call("POST", `/api/me/loyalty/redemptions/${R4.id}/cancel`, {});
ok(r.status === 404, "another learner can't cancel it (404)");
r = await B.c.call("GET", `/api/me/loyalty/redemptions/${R4.id}`);
ok(r.status === 404, "…or see it (404)");
r = await A.c.call("POST", `/api/me/loyalty/redemptions/${R4.id}/cancel`, {});
a = acct(A.code);
ok(
  r.status === 200 && r.data.status === "cancelled" && a.balance === 1250 && a.reserved === 0,
  "own pending request cancelled → points back",
  a,
);
sql(`UPDATE loyalty_rewards SET limit_per_member = 1 WHERE id = ${Number(guide.slice(3))}`);
r = await A.c.call("POST", "/api/me/loyalty/redemptions", { reward: guide, idempotencyKey: key() });
ok(
  r.status === 422 && /maximum number of times/.test(r.json.message),
  "limit per member (guide limited to 1, already delivered)",
  r.json,
);
sql(`UPDATE loyalty_rewards SET limit_per_member = 3 WHERE id = ${Number(guide.slice(3))}`);
r = await B.c.call("POST", "/api/me/loyalty/redemptions", {
  reward: voucher,
  idempotencyKey: key(),
});
ok(
  r.status === 422 && /at least 300 points/.test(r.json.message),
  "minimum balance before redeeming",
  r.json,
);
r = await sa.call("POST", `/api/loyalty/members/${B.code}/adjustments`, {
  direction: "add",
  points: 320,
  reason: "Goodwill",
  notes: "Test balance",
});
r = await B.c.call("POST", "/api/me/loyalty/redemptions", {
  reward: reward("Mock exam pack"),
  idempotencyKey: key(),
});
ok(r.status === 422 && /280 points more/.test(r.json.message), "insufficient points → 422", r.json);
r = await B.c.call("POST", "/api/me/loyalty/redemptions", {
  reward: "LR-999",
  idempotencyKey: key(),
});
ok(r.status === 422, "unknown reward → 422");

console.log("8. Concurrency — parallel redemptions never overspend");
const C = await learner();
await sa.call("POST", `/api/loyalty/members/${C.code}/adjustments`, {
  direction: "add",
  points: 950,
  reason: "Goodwill",
  notes: "Concurrency test",
});
ok(acct(C.code).balance === 1000, "balance 1,000");
const servers = [];
for (const port of [8002, 8003]) {
  const log = openSync(`${process.cwd()}\\server-logs\\php${port}.log`, "a");
  servers.push(
    spawn(
      "C:\\xampp\\php\\php.exe",
      ["-S", `127.0.0.1:${port}`, "-t", "api/public", "api/public/index.php"],
      {
        cwd: ROOT,
        env: {
          ...process.env,
          DB_DATABASE: DB,
          FRONTEND_ORIGINS: "http://localhost:2027,http://127.0.0.1:2027",
        },
        stdio: ["ignore", log, log],
        windowsHide: true,
      },
    ),
  );
}
try {
  for (let i = 0; i < 50; i++) {
    try {
      await fetch("http://127.0.0.1:8003/api/health");
      await fetch("http://127.0.0.1:8002/api/health");
      break;
    } catch {
      await new Promise((s) => setTimeout(s, 200));
    }
  }
  const bases = [BASE, "http://127.0.0.1:8002", "http://127.0.0.1:8003"];
  const exam = reward("Exam fee discount"); // 1,000 points (limit 2 per member)
  const mock = reward("Mock exam pack"); // 650
  const res = await Promise.all(
    [exam, mock, mock].map((rw, i) =>
      C.c.call(
        "POST",
        "/api/me/loyalty/redemptions",
        { reward: rw, idempotencyKey: key() },
        { at: bases[i] },
      ),
    ),
  );
  const won = res.filter((x) => x.status === 201).length;
  const after = acct(C.code);
  ok(
    won === 1 && after.balance >= 0 && after.balance + after.reserved + after.redeemed === 1000,
    "3 parallel requests (1,000 + 650 + 650) on 1,000 points: exactly one succeeds",
    { statuses: res.map((x) => x.status), after },
  );
} finally {
  for (const s of servers) s.kill();
}

console.log("9. Earning rules (versioned)");
r = await mgr.call("PUT", "/api/loyalty/rules/purchase", {
  value: 2,
  active: true,
  note: "Double points week",
});
ok(r.status === 403, "admin can't change rules");
r = await sa.call("PUT", "/api/loyalty/rules/purchase", { value: 1.25, active: true, note: "x" });
ok(r.status === 422 && r.json.errors.value && r.json.errors.note, "0.1 steps + a note required");
r = await sa.call("PUT", "/api/loyalty/rules/purchase", {
  value: 2,
  active: true,
  note: "Double points week",
});
ok(
  r.status === 200 && r.data.current.value === 2 && r.data.versions.length === 2,
  "new version in force from now (old one kept)",
  r.data?.current,
);
ok(
  /append-only|versioned/.test(sqlTry("UPDATE loyalty_earning_rules SET value = 5")),
  "rule history can't be edited",
);
const D = await learner();
await paidOrder(D.code, "first-aid"); // 15,000 → 300 at 2 / PKR 100
ok(
  acct(D.code).balance === 350,
  "next order earns at the new rate (50 welcome + 300)",
  acct(D.code),
);
r = await sa.call("PUT", "/api/loyalty/rules/welcome", {
  value: 50,
  active: false,
  note: "Pause the welcome bonus",
});
const E = await learner();
ok(
  acct(E.code).balance === 0 && txCount(`user_id=${E.userId}`) === 0,
  "paused welcome rule → no bonus",
);
r = await sa.call("GET", "/api/loyalty/rules");
ok(
  r.status === 200 && r.data.length === 3 && r.data.every((x) => !/referral/i.test(x.key)),
  "three rules (no learner referral points — referrals are affiliate-only)",
);

console.log("10. Rewards catalogue + settings");
r = await mgr.call("POST", "/api/loyalty/rewards", {
  name: "Admin reward",
  description: "Not allowed for admins",
  category: "exam",
  fulfilment: "digital",
  pointsRequired: 100,
  minTier: "Bronze",
  status: "draft",
});
ok(r.status === 403, "admin can't create rewards");
r = await sa.call("POST", "/api/loyalty/rewards", {
  name: "PKR 1,000 course voucher",
  description: "dup",
  category: "nope",
  fulfilment: "digital",
  pointsRequired: 10,
  status: "active",
});
ok(
  r.status === 422 &&
    r.json.errors.name &&
    r.json.errors.description &&
    r.json.errors.category &&
    r.json.errors.pointsRequired,
  "validation (duplicate name, description, category, points)",
);
r = await sa.call("POST", "/api/loyalty/rewards", {
  name: `Revision webinar ${uniq}`,
  description: "A live 60-minute revision webinar with Q&A.",
  category: "session",
  fulfilment: "digital",
  pointsRequired: 6000,
  valuePkr: null,
  stock: 25,
  minTier: "Bronze",
  limitPerMember: 1,
  status: "draft",
});
const NEW = r.data?.id;
ok(
  r.status === 201 &&
    /^LR-\d{3}$/.test(NEW) &&
    r.data.stockLeft === 25 &&
    r.data.status === "draft",
  "super admin creates a reward (no price limit)",
  r.json,
);
r = await sa.call("POST", `/api/loyalty/rewards/${NEW}/status`, { status: "active" });
ok(r.status === 200 && r.data.status === "active", "activate");
r = await sa.call("DELETE", `/api/loyalty/rewards/${NEW}`);
ok(r.status === 422, "only drafts can be deleted");
r = await sa.call("POST", `/api/loyalty/rewards/${NEW}/status`, { status: "draft" });
r = await sa.call("DELETE", `/api/loyalty/rewards/${NEW}`);
ok(
  r.status === 200 &&
    n(`SELECT COUNT(*) FROM loyalty_rewards WHERE id=${Number(NEW.slice(3))}`) === 0,
  "never-redeemed draft deleted",
);
r = await sa.call("DELETE", `/api/loyalty/rewards/${guide}`);
ok(r.status === 422, "a redeemed reward can't be deleted");
r = await sa.call("GET", "/api/loyalty/rewards?status=active&sort=redemptions&direction=desc");
ok(
  r.status === 200 &&
    r.data.items.length === 8 &&
    r.data.items[0].redemptions >= 1 &&
    r.data.stats.draft === 1,
  "catalogue list with redemption counts",
  r.data?.stats,
);
r = await sa.call("PUT", "/api/loyalty/settings", {
  minBalance: 5000,
  autoApproveUpTo: 500,
  maxPerMonth: 0,
  physicalNeedsApproval: true,
});
ok(r.status === 422 && r.json.errors.minBalance && r.json.errors.maxPerMonth, "settings validated");
r = await sa.call("PUT", "/api/loyalty/settings", {
  minBalance: 300,
  autoApproveUpTo: 500,
  maxPerMonth: 3,
  physicalNeedsApproval: true,
});
ok(
  r.status === 200 &&
    r.data.settings.maxPerMonth === 3 &&
    r.data.locked.length === 4 &&
    r.data.tiers.length === 4,
  "settings saved",
);

console.log("11. Expiry (24 months without activity)");
sql(
  `UPDATE loyalty_accounts a JOIN students s ON s.user_id=a.user_id SET a.last_activity_at = DATE_SUB(UTC_TIMESTAMP(), INTERVAL 25 MONTH) WHERE s.student_code='${D.code}'`,
);
let ex = php(["api/database/expire-loyalty.php"]);
a = acct(D.code);
ok(
  ex.code === 0 &&
    /Expired 350 points on 1 account/.test(ex.out) &&
    a.balance === 0 &&
    a.expired === 350 &&
    a.lifetime === 350,
  "inactive balance expired (immutable expired row; lifetime/tier kept)",
  { out: ex.out, a },
);
ex = php(["api/database/expire-loyalty.php"]);
ok(
  /Expired 0 points/.test(ex.out) && txCount(`type='expired'`) === 1,
  "running it again expires nothing twice",
);

console.log("12. Staff views");
r = await mgr.call("GET", `/api/loyalty/members?search=${A.code}`);
ok(
  r.status === 200 &&
    r.data.items.length === 1 &&
    r.data.items[0].balance === 1250 &&
    r.data.items[0].tier === "Silver" &&
    r.data.items[0].lifetime === 2190 &&
    r.data.items[0].redeemed === 750,
  "member list (admin view)",
  r.data?.items?.[0],
);
r = await mgr.call("GET", "/api/loyalty/members?tier=Silver&per_page=50");
ok(
  r.status === 200 &&
    r.data.items.every((m) => m.tier === "Silver") &&
    r.data.items.length === n("SELECT COUNT(*) FROM loyalty_accounts WHERE tier='Silver'"),
  "tier filter",
);
r = await mgr.call("GET", `/api/loyalty/members/${A.code}`);
ok(
  r.status === 200 &&
    r.data.activity.length > 5 &&
    r.data.redemptions.length === 4 &&
    r.data.reconciliation.ok === true,
  "member detail: activity, redemptions, reconciles",
);
r = await mgr.call("GET", `/api/loyalty/transactions?member=${A.code}&type=reversed`);
ok(
  r.status === 200 &&
    r.data.total === 2 &&
    r.data.items.every((x) => x.type === "reversed" && x.ref.kind === "order"),
  "activity filters (member + type)",
);
r = await mgr.call("GET", "/api/loyalty/transactions?source=adjustment&per_page=100");
ok(
  r.status === 200 &&
    r.data.items.every((x) => x.source === "adjustment" && x.actor === "TST Super Admin"),
  "adjustments show who made them",
);
r = await A.c.call("GET", "/api/me/loyalty/transactions?type=adjusted");
ok(
  r.status === 200 &&
    r.data.items.every((x) => x.actor === "TST") &&
    !r.raw.includes("TST Super Admin"),
  "learner sees their adjustments without staff names",
);
r = await mgr.call("GET", "/api/loyalty/stats");
const issued = n(
  "SELECT COALESCE(SUM(points),0) FROM loyalty_transactions WHERE type='earned' OR (type='adjusted' AND points>0)",
);
ok(
  r.status === 200 &&
    r.data.kpis.issued === issued &&
    r.data.kpis.expired === 350 &&
    r.data.kpis.members === n("SELECT COUNT(*) FROM loyalty_accounts") &&
    r.data.tiers.length === 4 &&
    r.data.monthly.length === 12,
  "overview from the ledger",
  r.data?.kpis,
);
r = await mgr.call("GET", "/api/loyalty/redemptions?status=completed");
ok(
  r.status === 200 &&
    r.data.items.every((x) => x.status === "completed") &&
    r.data.counts.rejected === 1 &&
    r.data.counts.cancelled === 1,
  "redemption list + status counts",
);
r = await mgr.call("GET", `/api/loyalty/redemptions/${R2.id}`);
ok(
  r.status === 200 &&
    r.data.history.map((h) => h.action).join() === "requested,approved,completed" &&
    Object.values(r.data.actions).every((v) => !v),
  "redemption detail (admin: no actions)",
);

console.log("13. Immutability + rollback");
ok(
  /append-only/.test(sqlTry("UPDATE loyalty_transactions SET points = 1 LIMIT 1")),
  "ledger rows can't be updated",
);
ok(
  /append-only/.test(sqlTry("DELETE FROM loyalty_transactions LIMIT 1")),
  "ledger rows can't be deleted",
);
ok(
  /never deleted/.test(sqlTry("DELETE FROM loyalty_redemptions LIMIT 1")),
  "redemptions can't be deleted",
);
ok(
  /never change/.test(
    sqlTry(`UPDATE loyalty_redemptions SET points = 1 WHERE id=${Number(R2.id.slice(4))}`),
  ),
  "a redemption's points can't change",
);
ok(
  /chk_loyalty_accounts_points|CONSTRAINT/i.test(
    sqlTry(`UPDATE loyalty_accounts SET points_balance = -1 LIMIT 1`),
  ),
  "balance can't go negative (CHECK)",
);
const before13 = [acct(A.code).balance, n("SELECT COUNT(*) FROM loyalty_redemptions"), txCount()];
sql(
  "CREATE TRIGGER trg_test_loyalty_fail BEFORE INSERT ON loyalty_transactions FOR EACH ROW SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'test failure'",
);
try {
  r = await A.c.call("POST", "/api/me/loyalty/redemptions", {
    reward: voucher,
    idempotencyKey: key(),
  });
  ok(
    r.status >= 500 && !/test failure/.test(r.raw),
    "ledger insert fails → 5xx without internals",
    r.status,
  );
} finally {
  sql("DROP TRIGGER IF EXISTS trg_test_loyalty_fail");
}
ok(
  JSON.stringify([
    acct(A.code).balance,
    n("SELECT COUNT(*) FROM loyalty_redemptions"),
    txCount(),
  ]) === JSON.stringify(before13),
  "redemption + ledger + balance all rolled back",
);

console.log("14. Reconciliation");
let rc = reconcile();
ok(rc.code === 0 && /mismatched: 0/.test(rc.out), "every account reconciles", rc.out.slice(0, 500));
r = await sa.call("GET", "/api/loyalty/reconciliation");
ok(r.status === 200 && r.data.mismatched === 0, "reconciliation endpoint clean");
const aid = n(
  `SELECT a.id FROM loyalty_accounts a JOIN students s ON s.user_id=a.user_id WHERE s.student_code='${A.code}'`,
);
sql(`UPDATE loyalty_accounts SET points_balance = points_balance + 5 WHERE id=${aid}`);
rc = reconcile();
ok(
  rc.code === 1 && /ledger adds up to/.test(rc.out),
  "tampered balance → detected (not repaired)",
  rc.out.slice(0, 400),
);
sql(`UPDATE loyalty_accounts SET points_balance = points_balance - 5 WHERE id=${aid}`);
ok(reconcile().code === 0, "restored → reconciles");

console.log("15. Financial isolation");
ok(
  isolation() === isoBefore,
  "commissions, wallets and payouts unchanged by every loyalty operation",
  [isoBefore, isolation()],
);
ok(
  n(
    "SELECT COUNT(*) FROM loyalty_transactions WHERE source NOT IN ('purchase','completion','welcome','adjustment','redemption','expiry')",
  ) === 0,
  "only programme sources in the ledger",
);

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) {
  console.log("FAILED");
  process.exitCode = 1;
}
