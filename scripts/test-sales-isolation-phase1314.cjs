/**
 * Stage 1.3.14 — Sales Agent data isolation (including Stage 1.3.13 finding S1).
 *
 * The staff LMS views GET /api/lms/enrollments and GET /api/lms/log are guarded by `enrollments.view`,
 * which Sales Agents hold by default (for their own, scoped enrollment pages). Those two views are not
 * scoped to an agent's customers, so they must refuse Sales Agents; staff keep them. The test also
 * re-checks that the staff enrollment and order endpoints only ever show an agent their own records.
 *
 * Runs against a throwaway TEST stack only (APP_ENV=testing with demo data, e.g. the KPI stack):
 *   BASE_URL=http://127.0.0.1:3171 KPI_FIXTURES=<security-fixtures portals json> DB_DATABASE=tst_… \
 *     node scripts/test-sales-isolation-phase1314.cjs
 *
 * It plants two LMS hand-off rows (one for another agent's customer, one for the fixture agent's own
 * customer, if any) plus two sync-log rows, all marked "S1 probe", and removes them at the end.
 * Writes docs/architecture/phase-1-3-14-isolation-results.json. Never prints passwords or cookies.
 */
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const BASE = process.env.BASE_URL || '';
const DB = process.env.DB_DATABASE || '';
const MYSQL = process.env.MYSQL_BIN || 'C:/xampp/mysql/bin/mysql.exe';
if (!/^http:\/\/127\.0\.0\.1:\d+$/.test(BASE) || /:(3000|8000|5173)$/.test(BASE)) { console.error('refusing: BASE_URL must be a local test gateway (not the dev servers)'); process.exit(2); }
if (!/^tst_[a-z0-9_]+$/.test(DB) || /^tst_partner_platform/.test(DB)) { console.error('refusing: DB_DATABASE must be a throwaway tst_* test database'); process.exit(2); }
const fx = JSON.parse(fs.readFileSync(process.env.KPI_FIXTURES || '', 'utf8'));
const MARK = 'S1 probe (Stage 1.3.14 test)';

let pass = 0, fail = 0;
const results = [];
function check(name, ok, detail = '') {
  results.push({ name, result: ok ? 'PASS' : 'FAIL', detail: String(detail).slice(0, 300) });
  if (ok) { pass++; console.log('  PASS  ' + name); } else { fail++; console.log('  FAIL  ' + name + (detail ? '  -> ' + String(detail).slice(0, 300) : '')); }
}
const sql = (q) => execFileSync(MYSQL, ['-u', 'root', '-h', '127.0.0.1', '-N', '-B', DB, '-e', q], { encoding: 'utf8' }).trim();
// mysql.exe on Windows ends lines with \r\n: split on both so no value keeps a trailing \r.
const rows = (q) => { const out = sql(q); return out ? out.split(/\r?\n/).map((l) => l.split('\t')) : []; };

function client() {
  const jar = {};
  const cookie = () => Object.entries(jar).map(([k, v]) => `${k}=${v}`).join('; ');
  async function call(method, p, body) {
    const headers = { Accept: 'application/json', Origin: BASE, Cookie: cookie() };
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    if (method !== 'GET' && jar.tst_csrf) headers['X-CSRF-Token'] = decodeURIComponent(jar.tst_csrf);
    const res = await fetch(BASE + p, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    for (const c of res.headers.getSetCookie ? res.headers.getSetCookie() : []) { const [kv] = c.split(';'); const i = kv.indexOf('='); jar[kv.slice(0, i)] = kv.slice(i + 1); }
    let json = null; try { json = await res.json(); } catch { /* not json */ }
    return { status: res.status, json };
  }
  return { call };
}
async function signIn(email) {
  const c = client();
  const r = await c.call('POST', '/api/auth/login', { email, password: fx.password, entry: 'common' });
  if (r.status !== 200) throw new Error(`sign-in failed (${r.status}) for a fixture account`);
  return c;
}
const items = (r) => { const d = r.json && r.json.data; return Array.isArray(d) ? d : (d && (d.items || d.rows || d.data)) || []; };

(async () => {
  console.log(`Stage 1.3.14 Sales Agent isolation check against ${BASE} (DB ${DB})`);
  const A = fx.accounts;
  const agentId = Number(sql(`SELECT id FROM users WHERE email = '${String(A.agent).replace(/'/g, "''")}'`));
  const owned = rows(`SELECT e.id, e.enrollment_code FROM enrollments e JOIN order_items oi ON oi.id = e.order_item_id
                      JOIN sales_orders so ON so.order_id = oi.order_id WHERE so.sales_agent_id = ${agentId}
                      AND NOT EXISTS (SELECT 1 FROM lms_enrollments l WHERE l.enrollment_id = e.id) ORDER BY e.id LIMIT 1`);
  const other = rows(`SELECT e.id, e.enrollment_code FROM enrollments e WHERE NOT EXISTS (SELECT 1 FROM order_items oi JOIN sales_orders so ON so.order_id = oi.order_id
                      WHERE oi.id = e.order_item_id AND so.sales_agent_id = ${agentId})
                      AND NOT EXISTS (SELECT 1 FROM lms_enrollments l WHERE l.enrollment_id = e.id) ORDER BY e.id LIMIT 1`);
  const otherOrder = sql(`SELECT o.order_number FROM orders o WHERE NOT EXISTS (SELECT 1 FROM sales_orders so WHERE so.order_id = o.id AND so.sales_agent_id = ${agentId}) ORDER BY o.id LIMIT 1`);
  check('setup: the fixture agent exists, and the test DB has an enrollment and an order belonging to someone else', agentId > 0 && other.length === 1 && otherOrder !== '',
    `agent ${agentId > 0}, other enrollment ${other.length}, other order ${otherOrder !== ''}, own enrollment ${owned.length}`);
  const probes = [...other, ...owned];
  for (const [id, code] of probes) {
    sql(`INSERT INTO lms_enrollments (enrollment_id, external_ref, lms_provider, status, attempts, last_error, last_attempt_at)
         VALUES (${Number(id)}, 'tst-enrollment-${Number(id)}', 'custom', 'failed', 1, '${MARK}', UTC_TIMESTAMP())`);
    sql(`INSERT INTO lms_sync_log (operation, entity_type, entity_id, status, message, created_at) VALUES ('enroll', 'enrollment', '${code}', 'failed', '${MARK}', UTC_TIMESTAMP())`);
  }
  const otherCode = other[0][1];

  try {
    // ---------------------------------------------------------------- Sales Agent
    console.log('\nSales Agent: staff LMS views are refused (S1)');
    const agent = await signIn(A.agent);
    for (const p of ['/api/lms/enrollments?status=all', '/api/lms/enrollments', '/api/lms/log']) {
      const r = await agent.call('GET', p);
      const leaked = JSON.stringify(r.json || {}).includes(otherCode) || JSON.stringify(r.json || {}).includes(MARK);
      check(`agent GET ${p} -> 403, no other learner's hand-off data`, r.status === 403 && !leaked, `status ${r.status}, leaked ${leaked}`);
    }
    for (const p of ['/api/lms/overview', '/api/lms/courses', '/api/lms/mappings', '/api/lms/settings']) {
      const r = await agent.call('GET', p);
      check(`agent GET ${p} -> 403`, r.status === 403, `status ${r.status}`);
    }
    for (const p of ['/api/lms/enrollments/sync', `/api/lms/enrollments/${encodeURIComponent(otherCode)}/retry`]) {
      const r = await agent.call('POST', p, {});
      check(`agent POST ${p.replace(otherCode, '{other}')} -> 403, nothing changed`, r.status === 403
        && sql(`SELECT status FROM lms_enrollments WHERE external_ref = 'tst-enrollment-${Number(other[0][0])}'`) === 'failed', `status ${r.status}`);
    }

    console.log('\nSales Agent: staff enrollment / order endpoints show only their own records');
    const ownCodes = new Set(rows(`SELECT e.enrollment_code FROM enrollments e JOIN order_items oi ON oi.id = e.order_item_id JOIN sales_orders so ON so.order_id = oi.order_id
                                   WHERE so.sales_agent_id = ${agentId}`).map((r) => r[0]));
    let r = await agent.call('GET', '/api/enrollments?per_page=100');
    const seen = items(r).map((e) => e.id || e.code || e.enrollment || e.enrollmentCode);
    check('agent GET /api/enrollments -> 200 and every row is one of their own customers\' enrollments', r.status === 200 && seen.every((c) => ownCodes.has(c)),
      `status ${r.status}, rows ${seen.length}, own ${ownCodes.size}, foreign ${seen.filter((c) => !ownCodes.has(c)).length}`);
    r = await agent.call('GET', `/api/enrollments/${encodeURIComponent(otherCode)}`);
    check('agent GET another agent\'s enrollment -> 404 (reported like a missing one)', r.status === 404, `status ${r.status}`);
    r = await agent.call('GET', '/api/orders?per_page=100');
    const ownOrders = new Set(rows(`SELECT o.order_number FROM orders o JOIN sales_orders so ON so.order_id = o.id WHERE so.sales_agent_id = ${agentId}`).map((x) => x[0]));
    const seenOrders = items(r).map((o) => o.id || o.orderNumber || o.number);
    check('agent GET /api/orders -> 200 and every row is their own sale', r.status === 200 && seenOrders.every((n) => ownOrders.has(n)),
      `status ${r.status}, rows ${seenOrders.length}, own ${ownOrders.size}`);
    r = await agent.call('GET', `/api/orders/${encodeURIComponent(otherOrder)}`);
    check('agent GET another agent\'s order -> 404', r.status === 404, `status ${r.status}`);
    for (const p of ['/api/students', '/api/enquiries', '/api/team', '/api/sales-agents']) {
      r = await agent.call('GET', p);
      check(`agent GET ${p} -> 403 (no such permission)`, r.status === 403, `status ${r.status}`);
    }
    r = await agent.call('GET', '/api/sales/enrollments');
    check('agent\'s own portal page GET /api/sales/enrollments still works (200)', r.status === 200, `status ${r.status}`);

    // ---------------------------------------------------------------- staff keep the views
    console.log('\nStaff keep the LMS views');
    for (const role of ['admin', 'support', 'sa']) {
      const c = await signIn(A[role]);
      r = await c.call('GET', '/api/lms/enrollments?status=all');
      const list = items(r);
      const hasOther = list.some((x) => x.enrollment === otherCode);
      check(`${role} GET /api/lms/enrollments -> 200 with the planted hand-off rows`, r.status === 200 && hasOther, `status ${r.status}, rows ${list.length}`);
      r = await c.call('GET', '/api/lms/log');
      check(`${role} GET /api/lms/log -> 200 with the planted log rows`, r.status === 200 && items(r).some((x) => x.message === MARK), `status ${r.status}`);
    }
    for (const role of ['finance', 'marketing']) {
      const c = await signIn(A[role]);
      r = await c.call('GET', '/api/lms/enrollments?status=all');
      check(`${role} GET /api/lms/enrollments -> 403 (no enrollments.view)`, r.status === 403, `status ${r.status}`);
    }
    const sa = await signIn(A.sa);
    r = await sa.call('GET', '/api/lms/settings');
    const body = JSON.stringify(r.json || {});
    check('Super Admin GET /api/lms/settings -> 200 and never returns an API key value', r.status === 200 && !/apiKey"\s*:\s*"[^"]{8,}/.test(body) && !/api_key_encrypted/.test(body), `status ${r.status}`);

    console.log('\nAudit trail');
    const denied = Number(sql(`SELECT COUNT(*) FROM lms_enrollments WHERE last_error = '${MARK}' AND status = 'failed' AND attempts = 1`));
    check('refused requests changed no hand-off row (status and attempts as planted)', denied === probes.length, `${denied} of ${probes.length}`);
  } finally {
    sql(`DELETE FROM lms_enrollments WHERE last_error = '${MARK}'`);
    sql(`DELETE FROM lms_sync_log WHERE message = '${MARK}'`);
    const left = Number(sql(`SELECT (SELECT COUNT(*) FROM lms_enrollments WHERE last_error = '${MARK}') + (SELECT COUNT(*) FROM lms_sync_log WHERE message = '${MARK}')`));
    check('clean-up: every planted row removed', left === 0, `${left} left`);
  }

  console.log(`\n${pass} passed, ${fail} failed.`);
  fs.writeFileSync(path.join(__dirname, '..', 'docs', 'architecture', 'phase-1-3-14-isolation-results.json'),
    JSON.stringify({ suite: 'Stage 1.3.14 Sales Agent isolation', ranAt: new Date().toISOString(), pass, fail, results }, null, 2));
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error('ERROR', e.message); process.exit(1); });
