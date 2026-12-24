/**
 * Stage L5 — controlled Moodle enrolment execution: API end to end on a THROWAWAY test database, against a FAKE Moodle
 * on loopback (core_webservice_get_site_info, core_course_get_courses_by_field, core_enrol_get_enrolled_users,
 * core_user_get_users_by_field and enrol_manual_enrol_users with the Moodle 5.0 structure). No real Moodle, no staging,
 * no production. The fake records every request, so the suite can prove exactly which writes were sent.
 *   DB_DATABASE=tst_… APP_ENV=testing (+ DB_* and key variables of the test stack) node scripts/test-moodle-enrolment-l5.cjs
 * PHP API servers: 8471 (LMS traffic + enrolment execution allowed, reconcile delay 3 s), 8472 (traffic allowed,
 * execution OFF), 8473 (traffic OFF). Course enrolment is switched on only in the throwaway database and switched off
 * again at the end; suite-owned platform courses, learners, orders and enrolments are removed at the end.
 * Writes docs/architecture/phase-l5-moodle-enrolment-results.json (or MOODLE_L5_RESULTS).
 */
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const { spawn, execFileSync } = require('node:child_process');

const DB = process.env.DB_DATABASE || '';
if (!/^tst_[a-z0-9_]+$/.test(DB) || /^tst_partner_platform/.test(DB)) { console.error('refusing: DB_DATABASE must be a throwaway tst_* test database'); process.exit(2); }
if ((process.env.APP_ENV || '') !== 'testing') { console.error('refusing: APP_ENV must be testing'); process.exit(2); }
const PHP = process.env.TEST_PHP || 'C:/xampp/php/php.exe';
const MYSQL = process.env.MYSQL_BIN || 'C:/xampp/mysql/bin/mysql.exe';
const ROOT = path.resolve(__dirname, '..');
const API = path.join(ROOT, 'apps/platform/api');
const PORT_ON = 8471, PORT_NOEXEC = 8472, PORT_OFF = 8473;
const DELAY = 3; // LMS_RECONCILE_DELAY_SECONDS for this suite
const SETTLE_MS = (2 + DELAY) * 1000 + 600; // LMS_TIMEOUT_SECONDS (2) + the delay, from the moment the attempt started
const ROLE = 5;

// Made-up tokens (never real).
const T = {
  enrol: 'l5EnrolToken0123456789abcdefABCDEFgh',
  noident: 'l5NoIdentToken0123456789abcdefABCDE',
  nocap: 'l5NoEnrolFnToken0123456789abcdefABC',
};
const SECRETS = Object.values(T);
const DOMAIN = '@l5-test.invalid';
const MOODLE_PERSONAL = ['Moodle Person', 'moodleuser', 'Service Account', 'service.account@lms.invalid', 'someone.else'];

let pass = 0, fail = 0;
const results = [];
function check(name, ok, detail = '') {
  results.push({ name, result: ok ? 'PASS' : 'FAIL', detail: String(detail).slice(0, 300) });
  if (ok) { pass++; console.log('  PASS  ' + name); } else { fail++; console.log('  FAIL  ' + name + (detail ? '  -> ' + String(detail).slice(0, 300) : '')); }
}
const sql = (q) => execFileSync(MYSQL, ['-u', 'root', '-h', '127.0.0.1', '-N', '-B', DB, '-e', q], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const sqlFails = (q) => { try { sql(q); return false; } catch { return true; } };
const rows = (q) => { const out = sql(q); return out ? out.split(/\r?\n/).map((l) => l.split('\t')) : []; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const esc = (s) => String(s).replace(/'/g, "''");

// ------------------------------------------------------------------ fake Moodle
const F = {
  site: 'core_webservice_get_site_info', userCourses: 'core_enrol_get_users_courses', methods: 'core_enrol_get_course_enrolment_methods',
  enrolled: 'core_enrol_get_enrolled_users', enrol: 'enrol_manual_enrol_users', courses: 'core_course_get_courses_by_field', users: 'core_user_get_users_by_field',
};
const PROFILES = {
  [T.enrol]: { username: 'ws_enrol', userid: 301, fns: [F.site, F.userCourses, F.methods, F.enrolled, F.enrol, F.courses, F.users] },
  [T.noident]: { username: 'ws_noident', userid: 302, fns: [F.site, F.userCourses, F.methods, F.enrolled, F.enrol, F.courses] },
  [T.nocap]: { username: 'ws_nocap', userid: 303, fns: [F.site, F.userCourses, F.methods, F.enrolled, F.courses, F.users] },
};
const NOW = Math.floor(Date.now() / 1000);
const course = (id, o = {}) => ({
  id, fullname: `Course ${id}`, displayname: `Course ${id}`, shortname: `C${id}`, categoryid: 3, categoryname: 'Safety', summary: '', summaryformat: 1,
  summaryfiles: [], overviewfiles: [], contacts: [], enrollmentmethods: ['manual'], format: 'topics', showgrades: 1, newsitems: 5, startdate: NOW - 30 * 86400,
  enddate: 0, maxbytes: 0, showreports: 0, visible: 1, groupmode: 0, groupmodeforce: 0, defaultgroupingid: 0, enablecompletion: 1, completionnotify: 0,
  lang: '', theme: '', marker: 0, filters: [], courseformatoptions: [], ...o,
});
const range = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i);
// Moodle accounts (core_user_get_users_by_field). Emails mirror the platform learners' (case changed on purpose).
const mUser = (id, key, o = {}) => ({ id, username: `moodleuser${id}`, firstname: 'Moodle', lastname: `Person ${id}`, fullname: `Moodle Person ${id}`,
  email: `L5.Learner.${key}${DOMAIN}`.toUpperCase().replace('@L5-TEST.INVALID', DOMAIN), suspended: false, auth: 'manual', confirmed: true, ...o });
const U = { A: 71001, B: 71002, B2: 71003, D: 71004, E: 71005, Fh: 71006, L: 71010, M: 71011, N: 71012, O: 71013, P: 71014, Q: 71015, S: 71016, C: 71999, G: 72001, H: 72002, I: 72003, J: 72004, K: 73001 };
const M = {
  catalogue: { 1: course(1, { fullname: 'Fake TST LMS', shortname: 'tstlms', format: 'site', categoryid: 0 }), 201: course(201, { fullname: 'NEBOSH IGC' }), 202: course(202, { fullname: 'IOSH MS' }), 203: course(203, { fullname: 'No participant permission' }) },
  rosters: {
    201: range(81001, 81006).map((id) => ({ id, active: true })),
    // existing enrolments: active, suspended, expired, and one user with two records (listed once, as active)
    202: [{ id: U.G, active: true }, { id: U.H, active: false }, { id: U.I, active: false }, { id: U.J, active: true }, ...range(81001, 81003).map((id) => ({ id, active: true }))],
    203: 'noperm',
  },
  users: {
    [U.A]: mUser(U.A, 'A'), [U.B]: mUser(U.B, 'B'), [U.B2]: mUser(U.B2, 'B2'), [U.D]: mUser(U.D, 'D', { suspended: true }),
    [U.E]: mUser(U.E, 'E', { email: 'someone.else' + DOMAIN }), [U.Fh]: (() => { const u = mUser(U.Fh, 'F'); delete u.email; return u; })(),
    [U.L]: mUser(U.L, 'L'), [U.M]: mUser(U.M, 'M'), [U.N]: mUser(U.N, 'N'), [U.O]: mUser(U.O, 'O'), [U.P]: mUser(U.P, 'P'), [U.Q]: mUser(U.Q, 'Q'), [U.S]: mUser(U.S, 'S'),
    [U.G]: mUser(U.G, 'G'), [U.H]: mUser(U.H, 'H'), [U.I]: mUser(U.I, 'I'), [U.J]: mUser(U.J, 'J'), [U.K]: mUser(U.K, 'K'),
  },
  // What the fake does with an enrol request, per Moodle user.
  plan: {},
  down: false,
};
const roster202Before = JSON.stringify(M.rosters[202]);
const seen = [];
let siteUrl = '';
function handler(req, res) {
  const chunks = [];
  req.on('data', (c) => chunks.push(c));
  req.on('end', () => {
    const form = new URLSearchParams(Buffer.concat(chunks).toString('utf8'));
    const token = form.get('wstoken');
    const fn = form.get('wsfunction');
    const opts = {};
    for (let i = 0; form.has(`options[${i}][name]`); i++) opts[form.get(`options[${i}][name]`)] = form.get(`options[${i}][value]`);
    const keys = [...form.keys()];
    seen.push({ fn, courseid: form.get('courseid'), keys, enrol: fn === F.enrol ? { roleid: form.get('enrolments[0][roleid]'), userid: form.get('enrolments[0][userid]'), courseid: form.get('enrolments[0][courseid]') } : null, at: Date.now() });
    const json = (b, status = 200) => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(b)); };
    const raw = (text, status = 200) => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(text); };
    if (M.down) return; // unreachable: times out
    const p = PROFILES[token];
    if (!p) return json({ exception: 'moodle_exception', errorcode: 'invalidtoken', message: 'Invalid token - token not found', debuginfo: 'debug ' + token });
    if (!p.fns.includes(fn)) return json({ exception: 'webservice_access_exception', errorcode: 'accessexception', message: 'Access control exception' });
    if (fn === F.site) {
      return json({ sitename: 'Fake TST LMS', siteurl: siteUrl, siteid: 1, username: p.username, firstname: 'Service', lastname: 'Account', fullname: 'Service Account',
        lang: 'en', userid: p.userid, userissiteadmin: false, release: '4.5.3 (Build: 20250303)', version: '2024100703', email: 'service.account@lms.invalid',
        functions: p.fns.map((name) => ({ name, version: '2024100700' })) });
    }
    if (fn === F.userCourses) return json([]);
    if (fn === F.courses) {
      if ((form.get('field') || '') === '') return json({ courses: Object.values(M.catalogue), warnings: [] });
      const c = M.catalogue[Number(form.get('value'))];
      return json({ courses: c ? [c] : [], warnings: [] });
    }
    if (fn === F.users) {
      if (form.get('field') !== 'id') return json({ exception: 'invalid_parameter_exception', errorcode: 'invalidparameter', message: 'Invalid parameter' });
      const ids = keys.filter((k) => /^values\[\d+\]$/.test(k)).map((k) => Number(form.get(k)));
      return json(ids.map((id) => M.users[id]).filter(Boolean));
    }
    if (fn === F.enrolled) {
      const cid = Number(form.get('courseid'));
      const r = M.rosters[cid];
      if (r === undefined) return json({ exception: 'moodle_exception', errorcode: 'invalidrecord', message: "Can't find data record in database table course." });
      if (r === 'noperm') return json({ exception: 'required_capability_exception', errorcode: 'nopermissions', message: 'Sorry, but you do not currently have permissions to do that (View participants).' });
      let list = [...r].sort((a, b) => a.id - b.id);
      if (opts.onlyactive === '1') list = list.filter((x) => x.active);
      const from = Number(opts.limitfrom || 0), num = Number(opts.limitnumber || 0);
      list = num > 0 ? list.slice(from, from + num) : list.slice(from);
      return json(list.map((x) => ({ id: x.id, fullname: 'Moodle Person ' + x.id })));
    }
    if (fn === F.enrol) {
      const uid = Number(form.get('enrolments[0][userid]')), cid = Number(form.get('enrolments[0][courseid]'));
      const apply = () => { if (Array.isArray(M.rosters[cid]) && !M.rosters[cid].some((x) => x.id === uid)) M.rosters[cid].push({ id: uid, active: true }); };
      switch (M.plan[uid]) {
        case 'success': apply(); return raw('null');
        case 'success_unseen': return raw('null'); // Moodle says yes, but the read-back does not see it (yet)
        case 'refuse': return json({ exception: 'moodle_exception', errorcode: 'wsnoinstance', message: 'Manual enrolment plugin instance doesn\'t exist or is disabled for the course (id = ' + cid + ')' });
        case 'timeout_applied': apply(); return undefined; // applied, but no answer: the client times out
        case 'timeout_lost': return undefined; // never applied, no answer
        case '5xx_applied': apply(); return raw('<html>Service unavailable</html>', 503);
        default: return json({ exception: 'moodle_exception', errorcode: 'unexpectedcall', message: 'The suite did not expect this enrolment' });
      }
    }
    return json({ exception: 'moodle_exception', errorcode: 'unexpected', message: 'Unexpected function in this fake' });
  });
}
const sockets = new Set();
const track = (s) => { sockets.add(s); s.on('close', () => sockets.delete(s)); };

// ------------------------------------------------------------------ PHP servers
const procs = [];
function startPhp(port, allowed, execution) {
  procs.push(spawn(PHP, ['-S', `127.0.0.1:${port}`, '-t', 'public', 'public/index.php'], {
    cwd: API,
    env: { ...process.env, LMS_INTEGRATION_ALLOWED: allowed ? 'true' : 'false', LMS_ENROLMENT_EXECUTION_ALLOWED: execution ? 'true' : 'false', LMS_RECONCILE_DELAY_SECONDS: String(DELAY),
      LMS_TIMEOUT_SECONDS: '2', LMS_REPORT_ATTEMPTS: '2', LMS_REPORT_RETRY_DELAY_MS: '200', LMS_INSPECT_PAGE_SIZE: '5' },
    stdio: 'ignore', windowsHide: true,
  }));
}
async function waitFor(port) {
  for (let i = 0; i < 60; i++) {
    try { const r = await fetch(`http://127.0.0.1:${port}/api/lms/moodle`); if (r.status === 401) return; } catch { /* not up */ }
    await sleep(250);
  }
  throw new Error(`PHP server ${port} did not start`);
}
const bodies = [];
async function api(port, method, p, who, body) {
  const headers = { Accept: 'application/json' };
  if (who) { headers.Cookie = 'tst_session=' + who.token; if (method !== 'GET' && who.csrf) headers['X-CSRF-Token'] = who.csrf; }
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await fetch(`http://127.0.0.1:${port}${p}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await res.text();
  bodies.push(text);
  let json = null; try { json = JSON.parse(text); } catch { /* not json */ }
  return { status: res.status, json, text };
}
function platformChecksums() {
  const tables = rows("SELECT table_name FROM information_schema.tables WHERE table_schema = DATABASE() AND table_type = 'BASE TABLE' AND table_name NOT LIKE 'lms\\_%' AND table_name NOT IN ('user_activity_logs', 'user_sessions', 'login_attempts', 'schema_migrations') ORDER BY table_name").map(([t]) => t);
  return Object.fromEntries(rows('CHECKSUM TABLE ' + tables.map((t) => '`' + t + '`').join(', ')).map(([t, c]) => [t.split('.').pop(), c]));
}

(async () => {
  console.log(`Stage L5 controlled Moodle enrolment (DB ${DB}; fake Moodle only)`);
  const server = http.createServer(handler);
  server.on('connection', track);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const SITE = `http://127.0.0.1:${server.address().port}/ok`;
  siteUrl = SITE;
  // Fresh Moodle state on the throwaway DB.
  // Order matters: requests and ownership rows reference lms_operations.
  sql('DELETE FROM lms_moodle_enrolment_requests');
  sql('DELETE FROM lms_moodle_enrolment_ownership');
  sql("DELETE FROM lms_operations WHERE operation_key LIKE 'course_enrolment:moodle_enrol:%'");
  sql('UPDATE lms_moodle_enrolment_settings SET role_id = NULL, role_set_by = NULL, role_set_at = NULL');
  sql('DELETE FROM lms_moodle_settings');
  sql('UPDATE lms_moodle_capabilities SET enabled = 0, enabled_at = NULL, enabled_by = NULL, token_encrypted = NULL, token_last4 = NULL, token_updated_at = NULL, last_test_at = NULL, last_test_ok = NULL, last_test_message = NULL, missing_functions = NULL, excess_functions = NULL, token_state = NULL, account_username = NULL, account_userid = NULL, account_is_admin = NULL, site_release = NULL, site_functions = NULL, last_test_errorcode = NULL, last_checks = NULL');
  sql('DELETE FROM lms_moodle_course_map');
  sql('DELETE FROM lms_moodle_courses');
  sql('UPDATE lms_moodle_course_settings SET visibility_confirmed_at = NULL, visibility_confirmed_by = NULL, visibility_site_url = NULL, visibility_token_ref = NULL, catalogue_refreshed_at = NULL, catalogue_refresh_ok = NULL, catalogue_message = NULL, catalogue_success_at = NULL, catalogue_courses = NULL');
  const teardownPlatform = () => {
    sql("DELETE r FROM lms_moodle_enrolment_requests r JOIN students s ON s.id = r.student_id WHERE s.student_code LIKE 'L5S-%'");
    sql("DELETE w FROM lms_moodle_enrolment_ownership w JOIN students s ON s.id = w.student_id WHERE s.student_code LIKE 'L5S-%'");
    sql("DELETE FROM enrollments WHERE enrollment_code LIKE 'L5ENR-%'");
    sql("DELETE oi FROM order_items oi JOIN orders o ON o.id = oi.order_id WHERE o.order_number LIKE 'L5ORD-%'");
    sql("DELETE FROM orders WHERE order_number LIKE 'L5ORD-%'");
    sql("DELETE FROM students WHERE student_code LIKE 'L5S-%'");
    sql("DELETE FROM courses WHERE code LIKE 'L5TEST-%'");
  };
  teardownPlatform();
  // Suite-owned platform data: three mapped courses, one unmapped, learners, orders and enrolments.
  for (const n of [1, 2, 3, 4]) sql(`INSERT INTO courses (uuid, code, title, slug, status) VALUES (UUID(), 'L5TEST-${n}', 'L5 test course ${n}', 'l5test-${n}', 'published')`);
  const P = Object.fromEntries(rows("SELECT code, id FROM courses WHERE code LIKE 'L5TEST-%'").map(([c, id]) => [c.slice(-1), Number(id)]));
  const FX = {};
  const mk = (key, { courseNo = 1, order = 'paid', enrStatus = 'active', source = 'order', studentKey = key } = {}) => {
    const code = `L5S-${studentKey}`;
    if (!sql(`SELECT id FROM students WHERE student_code = '${code}'`)) {
      sql(`INSERT INTO students (student_code, full_name, email, status) VALUES ('${code}', 'L5 Learner ${esc(studentKey)}', 'l5.learner.${studentKey.toLowerCase()}${DOMAIN}', 'active')`);
    }
    const sid = Number(sql(`SELECT id FROM students WHERE student_code = '${code}'`));
    let itemId = 'NULL', oid = null;
    if (order) {
      const [status, pay] = { paid: ['confirmed', 'paid'], unpaid: ['pending', 'unpaid'], refunded: ['refunded', 'refunded'] }[order];
      sql(`INSERT INTO orders (uuid, order_number, student_id, status, payment_status, placed_at, total) VALUES (UUID(), 'L5ORD-${key}', ${sid}, '${status}', '${pay}', UTC_TIMESTAMP(), 100)`);
      oid = Number(sql(`SELECT id FROM orders WHERE order_number = 'L5ORD-${key}'`));
      sql(`INSERT INTO order_items (order_id, course_id, unit_price, total) VALUES (${oid}, ${P[courseNo]}, 100, 100)`);
      itemId = sql(`SELECT id FROM order_items WHERE order_id = ${oid}`);
    }
    sql(`INSERT INTO enrollments (uuid, enrollment_code, student_id, course_id, order_item_id, status, source, enrolled_at) VALUES (UUID(), 'L5ENR-${key}', ${sid}, ${P[courseNo]}, ${itemId}, '${enrStatus}', '${source}', UTC_TIMESTAMP())`);
    FX[key] = { sid, oid, eid: Number(sql(`SELECT id FROM enrollments WHERE enrollment_code = 'L5ENR-${key}'`)), courseNo };
  };
  for (const k of ['A', 'D', 'E', 'F', 'C', 'L', 'M', 'N', 'O', 'P', 'S']) mk(k);
  mk('B', { order: 'unpaid' });
  mk('B2', { order: 'refunded' });
  mk('Q', { order: null, source: 'admin' });
  mk('R', { studentKey: 'A' }); // a second platform enrolment of learner A in the same course (duplicate attempt)
  mk('G', { courseNo: 2 }); mk('H', { courseNo: 2 }); mk('I', { courseNo: 2 }); mk('J', { courseNo: 2 });
  mk('K', { courseNo: 3 });
  mk('X', { courseNo: 4 }); // course without a Moodle mapping
  const MOODLE_COURSE = { 1: 201, 2: 202, 3: 203 };

  let checksBefore = {};
  const logStart = Number(sql('SELECT IFNULL(MAX(id), 0) FROM lms_sync_log'));
  const auditStart = Number(sql('SELECT IFNULL(MAX(id), 0) FROM user_activity_logs'));
  startPhp(PORT_ON, true, true);
  startPhp(PORT_NOEXEC, true, false);
  startPhp(PORT_OFF, false, true);
  try {
    await waitFor(PORT_ON); await waitFor(PORT_NOEXEC); await waitFor(PORT_OFF);
    const fx = JSON.parse(execFileSync(PHP, [path.join(ROOT, 'scripts/moodle-l1-fixtures.php'), 'setup'], { cwd: ROOT, encoding: 'utf8' }));
    const SA = fx.superAdmin, ADMIN = fx.admin, AGENT = fx.agent;
    checksBefore = platformChecksums();
    const ON = (m, p, w, b) => api(PORT_ON, m, p, w, b);
    const view = async (port = PORT_ON, state = '') => (await api(port, 'GET', '/api/lms/moodle/enrolments' + (state ? `?state=${state}` : ''), SA)).json?.data;
    const prepare = (key, moodleUserId, port = PORT_ON) => api(port, 'POST', '/api/lms/moodle/enrolments', SA, { enrollmentId: FX[key].eid, moodleUserId });
    const act = (id, what, port = PORT_ON) => api(port, 'POST', `/api/lms/moodle/enrolments/${id}/${what}`, SA);
    const reqRow = (id) => { const [r] = rows(`SELECT state, IFNULL(live_pair, ''), attempts, IFNULL(ownership_id, ''), IFNULL(moodle_confirmed_at, ''), operation_key FROM lms_moodle_enrolment_requests WHERE id = ${id}`); return r ? { state: r[0], live: r[1], attempts: Number(r[2]), ownership: r[3], confirmed: r[4] !== '', key: r[5] } : null; };
    const ledger = (key) => sql(`SELECT status FROM lms_operations WHERE operation_key = '${key}'`);
    const owned = () => Number(sql('SELECT COUNT(*) FROM lms_moodle_enrolment_ownership'));
    const enrolCalls = () => seen.filter((s) => s.fn === F.enrol);
    const checkOf = (r, id) => (r.json?.data?.request?.checks || []).find((c) => c.id === id);
    const enableCap = async (token) => {
      await ON('PUT', '/api/lms/moodle/capabilities/course_enrolment', SA, { token });
      const t = await ON('POST', '/api/lms/moodle/capabilities/course_enrolment/test', SA);
      const e = await ON('PUT', '/api/lms/moodle/capabilities/course_enrolment', SA, { enabled: true });
      await ON('PUT', '/api/lms/moodle/courses/inspection', SA, { participantVisibilityConfirmed: true });
      return { t, e };
    };

    // ---------------------------------------------------------- access: Super Admin only
    const routes = [
      ['GET', '/api/lms/moodle/enrolments'], ['PUT', '/api/lms/moodle/enrolments/settings', { roleId: ROLE }],
      ['POST', '/api/lms/moodle/enrolments', { enrollmentId: FX.A.eid, moodleUserId: U.A }], ['POST', '/api/lms/moodle/enrolments/1/validate'],
      ['POST', '/api/lms/moodle/enrolments/1/execute'], ['POST', '/api/lms/moodle/enrolments/1/reconcile'],
    ];
    const anon = [];
    for (const [m, p, b] of routes) anon.push((await ON(m, p, null, b)).status);
    check('unauthenticated: every enrolment route refused (401)', anon.every((s) => s === 401), anon.join(','));
    for (const [label, who] of [['staff Admin', ADMIN], ['Sales Agent', AGENT]]) {
      const got = [];
      for (const [m, p, b] of routes) got.push((await ON(m, p, who, b)).status);
      check(`${label}: every enrolment route refused (403), including the global enrolment operations list`, got.every((s) => s === 403), got.join(','));
    }
    check('Sales Agent: the LMS synchronisation log stays refused (403)', (await ON('GET', '/api/lms/log', AGENT)).status === 403);
    const nc = [];
    for (const [m, p, b] of routes.filter(([m]) => m !== 'GET')) nc.push((await ON(m, p, { token: SA.token }, b)).status);
    check('Super Admin without the CSRF token: every change refused (419)', nc.every((s) => s === 419), nc.join(','));
    check('refused requests created nothing and sent nothing to Moodle', seen.length === 0 && sql('SELECT COUNT(*) FROM lms_moodle_enrolment_requests') === '0' && sql('SELECT COUNT(role_id) FROM lms_moodle_enrolment_settings') === '0');

    // ---------------------------------------------------------- defaults
    let v = await view();
    const vNo = await view(PORT_NOEXEC);
    check('defaults: execution switch read from the server (on for the test server 8471, OFF on 8472); role not set; no requests', v?.execution?.allowed === true && vNo?.execution?.allowed === false
      && v.execution.setting === 'LMS_ENROLMENT_EXECUTION_ALLOWED' && v.role.id === null && v.requests.length === 0 && Object.values(v.counts).every((n) => n === 0), JSON.stringify(v?.execution));
    check('defaults: all five capabilities OFF, Course enrolment not usable', rows('SELECT enabled FROM lms_moodle_capabilities').every(([x]) => x === '0') && v.capability.usable === false);
    let r = await prepare('X', 75000);
    check('invalid course mapping: a platform enrolment whose course has no active Moodle mapping is refused (422 not_mapped)', r.status === 422 && r.json?.code === 'not_mapped' || (r.status === 422 && /mapping/i.test(r.json?.message || '')), `${r.status} ${r.json?.message}`);
    r = await prepare('A', U.A);
    check('before any mapping exists nothing can be prepared (422)', r.status === 422, r.status);
    const ri = [await ON('POST', '/api/lms/moodle/enrolments', SA, { moodleUserId: U.A }), await ON('POST', '/api/lms/moodle/enrolments', SA, { enrollmentId: FX.A.eid, moodleUserId: 'abc' }),
      await ON('POST', '/api/lms/moodle/enrolments', SA, { enrollmentId: 99999999, moodleUserId: U.A }), await ON('POST', '/api/lms/moodle/enrolments', SA, { enrollmentId: FX.A.eid, moodleUserId: 0 })];
    check('invalid preparation input refused (missing enrolment, non-number, unknown enrolment, zero user: 422)', ri.every((x) => x.status === 422), ri.map((x) => x.status).join());

    // ---------------------------------------------------------- connect, map (fake Moodle, throwaway DB only)
    await ON('PUT', '/api/lms/moodle/connection', SA, { baseUrl: SITE, token: T.enrol });
    const ct = await ON('POST', '/api/lms/moodle/test', SA);
    let en = await enableCap(T.enrol);
    const ref = await ON('POST', '/api/lms/moodle/courses/catalogue/refresh', SA);
    const maps = [];
    for (const n of [1, 2, 3]) maps.push(await ON('POST', '/api/lms/moodle/courses/mappings', SA, { platformCourseId: P[n], moodleCourseId: MOODLE_COURSE[n] }));
    check('set-up: connection test, Course enrolment test + switch on, catalogue refresh, three mappings, participant visibility confirmed',
      ct.json?.data?.ok === true && en.t.json?.data?.ok === true && en.e.status === 200 && ref.json?.data?.ok === true && maps.every((m) => m.status === 201 || m.status === 200)
      && sql('SELECT COUNT(visibility_confirmed_at) FROM lms_moodle_course_settings') === '1', JSON.stringify([ct.json?.data?.ok, en.t.json?.data?.message, ref.json?.data?.message, maps.map((m) => m.status)]));
    v = await view();
    check('the prepare list offers only active platform enrolments of mapped courses (not the unmapped course)', v.candidates.some((c) => c.enrollmentId === FX.A.eid && c.moodleCourseId === 201)
      && !v.candidates.some((c) => c.enrollmentId === FX.X.eid), v.candidates.length);

    // ---------------------------------------------------------- preparation
    let n0 = seen.length;
    r = await prepare('A', U.A);
    const idA = r.json?.data?.request?.id;
    check('valid enrolment preparation: 201, pending, operation ID course_enrolment:moodle_enrol:<hash>, order reference kept', r.status === 201 && r.json.data.created === true && r.json.data.request.state === 'pending'
      && /^course_enrolment:moodle_enrol:[0-9a-f]{40}$/.test(r.json.data.request.operationId) && r.json.data.request.order?.number === 'L5ORD-A' && r.json.data.request.moodleCourseId === 201, `${r.status} ${r.json?.data?.request?.operationId}`);
    check('preparing sends nothing to Moodle', seen.length === n0);
    const r2 = await prepare('A', U.A);
    check('duplicate operation ID: preparing the same enrolment again returns the same request (200, not created)', r2.status === 200 && r2.json?.data?.created === false && r2.json.data.request.id === idA
      && sql(`SELECT COUNT(*) FROM lms_moodle_enrolment_requests WHERE enrollment_id = ${FX.A.eid}`) === '1');
    const keyA = reqRow(idA).key;
    check('duplicate operation ID: the database refuses a second row with the same operation ID', sqlFails(`INSERT INTO lms_moodle_enrolment_requests (operation_key, student_id, enrollment_id, platform_course_id, moodle_user_id, moodle_course_id, prepared_at, updated_at) VALUES ('${keyA}', ${FX.A.sid}, ${FX.A.eid}, ${P[1]}, ${U.A}, 201, UTC_TIMESTAMP(), UTC_TIMESTAMP())`));
    const ID = { A: idA };
    for (const [k, u] of [['B', U.B], ['B2', U.B2], ['C', U.C], ['D', U.D], ['E', U.E], ['F', U.Fh], ['G', U.G], ['H', U.H], ['I', U.I], ['J', U.J], ['K', U.K], ['L', U.L], ['M', U.M], ['N', U.N], ['O', U.O], ['P', U.P], ['Q', U.Q], ['S', U.S], ['R', U.A]]) {
      const x = await prepare(k, u);
      ID[k] = x.json?.data?.request?.id;
    }
    check('every scenario prepared (19 more requests), all pending', Object.values(ID).every(Boolean) && sql("SELECT COUNT(*) FROM lms_moodle_enrolment_requests WHERE state = 'pending'") === '20', JSON.stringify(ID));

    // ---------------------------------------------------------- role
    n0 = seen.length;
    r = await act(ID.Q, 'validate');
    check('role not configured: blocked (role), Moodle not read', r.status === 200 && r.json.data.request.state === 'blocked' && checkOf(r, 'role')?.status === 'fail'
      && checkOf(r, 'identity')?.status === 'skip' && checkOf(r, 'inspection')?.status === 'skip' && seen.length === n0, JSON.stringify(checkOf(r, 'role')));
    const bad = [await ON('PUT', '/api/lms/moodle/enrolments/settings', SA, { roleId: 0 }), await ON('PUT', '/api/lms/moodle/enrolments/settings', SA, { roleId: 'student' })];
    r = await ON('PUT', '/api/lms/moodle/enrolments/settings', SA, { roleId: ROLE });
    check('role ID: invalid values refused (422); the Super Admin sets it (who and when recorded)', bad.every((x) => x.status === 422) && r.status === 200 && r.json.data.role.id === ROLE && r.json.data.role.setAt !== null
      && sql('SELECT role_set_by IS NOT NULL FROM lms_moodle_enrolment_settings') === '1');

    // ---------------------------------------------------------- eligibility and identity
    n0 = seen.length;
    r = await act(ID.B, 'validate');
    check('unpaid order: blocked (eligibility), Moodle not read at all', r.json?.data?.request?.state === 'blocked' && checkOf(r, 'eligibility')?.status === 'fail' && /not confirmed|not fully paid/.test(checkOf(r, 'eligibility').message) && seen.length === n0, checkOf(r, 'eligibility')?.message);
    r = await act(ID.B2, 'validate');
    check('refunded order: blocked (eligibility)', r.json?.data?.request?.state === 'blocked' && checkOf(r, 'eligibility')?.status === 'fail', checkOf(r, 'eligibility')?.message);
    r = await act(ID.C, 'validate');
    check('missing Moodle user: blocked (identity); accounts are never created', r.json?.data?.request?.state === 'blocked' && checkOf(r, 'identity')?.status === 'fail' && /never creates/.test(checkOf(r, 'identity').message), checkOf(r, 'identity')?.message);
    r = await act(ID.D, 'validate');
    check('suspended Moodle account: blocked (identity), never reactivated', r.json?.data?.request?.state === 'blocked' && /suspended/.test(checkOf(r, 'identity')?.message || ''), checkOf(r, 'identity')?.message);
    r = await act(ID.E, 'validate');
    check('Moodle account of someone else (email mismatch): blocked (identity)', r.json?.data?.request?.state === 'blocked' && /does not match/.test(checkOf(r, 'identity')?.message || ''), checkOf(r, 'identity')?.message);
    r = await act(ID.F, 'validate');
    check('Moodle email hidden from the service account: identity not verified, blocked', r.json?.data?.request?.state === 'blocked' && /did not show/.test(checkOf(r, 'identity')?.message || ''), checkOf(r, 'identity')?.message);

    // ---------------------------------------------------------- existing enrolments
    r = await act(ID.G, 'validate');
    check('existing ACTIVE enrolment: blocked (inspection EXISTING, active)', r.json?.data?.request?.state === 'blocked' && /^EXISTING \(active\)/.test(checkOf(r, 'inspection')?.message || ''), checkOf(r, 'inspection')?.message);
    r = await act(ID.H, 'validate');
    check('existing SUSPENDED enrolment: blocked (EXISTING, not active)', r.json?.data?.request?.state === 'blocked' && /^EXISTING \(not_active\)/.test(checkOf(r, 'inspection')?.message || ''), checkOf(r, 'inspection')?.message);
    r = await act(ID.I, 'validate');
    check('existing EXPIRED enrolment: blocked (EXISTING, not active)', r.json?.data?.request?.state === 'blocked' && /^EXISTING \(not_active\)/.test(checkOf(r, 'inspection')?.message || ''), checkOf(r, 'inspection')?.message);
    r = await act(ID.J, 'validate');
    check('multiple enrolment records of one user: blocked (EXISTING)', r.json?.data?.request?.state === 'blocked' && /^EXISTING/.test(checkOf(r, 'inspection')?.message || ''), checkOf(r, 'inspection')?.message);
    r = await act(ID.K, 'validate');
    check('unknown enrolment status (participants not readable): UNKNOWN blocks, never treated as NOT_FOUND', r.json?.data?.request?.state === 'blocked' && /^UNKNOWN/.test(checkOf(r, 'inspection')?.message || '') && checkOf(r, 'inspection').status === 'fail', checkOf(r, 'inspection')?.message);
    await ON('PUT', '/api/lms/moodle/courses/inspection', SA, { participantVisibilityConfirmed: false });
    r = await act(ID.Q, 'validate');
    check('participant visibility not confirmed: a user Moodle does not list is UNKNOWN, not NOT_FOUND — blocked', r.json?.data?.request?.state === 'blocked' && /^UNKNOWN/.test(checkOf(r, 'inspection')?.message || ''), checkOf(r, 'inspection')?.message);
    await ON('PUT', '/api/lms/moodle/courses/inspection', SA, { participantVisibilityConfirmed: true });
    r = await act(ID.Q, 'validate');
    check('valid request (staff-added enrolment, no order): every check passes — ready; eligibility labelled "no order"', r.json?.data?.request?.state === 'ready' && /no order/.test(checkOf(r, 'eligibility')?.message || '')
      && ['global', 'capability', 'connection_test', 'functions', 'role', 'eligibility', 'mapping', 'duplicates', 'course_live', 'identity', 'inspection'].every((id) => checkOf(r, id)?.status === 'pass'), JSON.stringify(r.json?.data?.request?.checks?.filter((c) => c.status !== 'pass')));
    check('validation never sends an enrolment', enrolCalls().length === 0);

    // ---------------------------------------------------------- gate failures
    M.down = true;
    const ctFail = await ON('POST', '/api/lms/moodle/test', SA);
    M.down = false;
    n0 = seen.length;
    r = await act(ID.Q, 'validate');
    check('failed connection test: blocked (connection test, capability), nothing read from Moodle', ctFail.json?.data?.ok === false && r.json?.data?.request?.state === 'blocked'
      && checkOf(r, 'connection_test')?.status === 'fail' && checkOf(r, 'capability')?.status === 'fail' && seen.length === n0, JSON.stringify([ctFail.json?.data?.ok, checkOf(r, 'connection_test')?.message]));
    await ON('POST', '/api/lms/moodle/test', SA);
    sql('UPDATE lms_moodle_settings SET last_test_at = UTC_TIMESTAMP() - INTERVAL 25 HOUR');
    n0 = seen.length;
    r = await act(ID.Q, 'validate');
    check('connection test older than 24 hours: blocked, nothing read from Moodle', r.json?.data?.request?.state === 'blocked' && checkOf(r, 'connection_test')?.status === 'fail' && seen.length === n0, checkOf(r, 'connection_test')?.message);
    await ON('POST', '/api/lms/moodle/test', SA);
    en = await enableCap(T.nocap);
    n0 = seen.length;
    r = await act(ID.Q, 'validate');
    check('failed capability test (token without the enrol function): cannot be switched on; blocked, nothing read', en.t.json?.data?.ok === false && en.e.status >= 400
      && r.json?.data?.request?.state === 'blocked' && checkOf(r, 'capability')?.status === 'fail' && seen.length === n0, JSON.stringify([en.t.json?.data?.ok, en.e.status, checkOf(r, 'capability')?.message]));
    en = await enableCap(T.noident);
    n0 = seen.length;
    r = await act(ID.Q, 'validate');
    check('capability test passes but the token cannot read Moodle accounts: blocked (functions), nothing read', en.t.json?.data?.ok === true && r.json?.data?.request?.state === 'blocked'
      && checkOf(r, 'functions')?.status === 'fail' && /core_user_get_users_by_field/.test(checkOf(r, 'functions').message) && seen.length === n0, checkOf(r, 'functions')?.message);
    en = await enableCap(T.enrol);
    r = await act(ID.Q, 'validate');
    check('every gate restored: ready again', en.t.json?.data?.ok === true && r.json?.data?.request?.state === 'ready', r.json?.data?.request?.message);

    // ---------------------------------------------------------- server switches
    n0 = seen.length;
    r = await act(ID.Q, 'validate', PORT_OFF);
    check('LMS_INTEGRATION_ALLOWED=false: blocked (global), nothing sent', r.json?.data?.request?.state === 'blocked' && checkOf(r, 'global')?.status === 'fail' && seen.length === n0, checkOf(r, 'global')?.message);
    r = await act(ID.Q, 'validate', PORT_NOEXEC);
    const ex = await act(ID.Q, 'execute', PORT_NOEXEC);
    const evQ = sql(`SELECT GROUP_CONCAT(action ORDER BY id) FROM lms_moodle_enrolment_request_events WHERE request_id = ${ID.Q}`);
    check('enrolment execution switch OFF: validation still works (ready) but execution is refused (409 execution_off), recorded, nothing sent', r.json?.data?.request?.state === 'ready'
      && r.json.data.request.canExecute === false && ex.status === 409 && ex.json?.code === 'execution_off' && /refused$/.test(evQ) && enrolCalls().length === 0 && reqRow(ID.Q).state === 'ready', `${ex.status} ${ex.json?.code} ${evQ}`);

    // ---------------------------------------------------------- lock
    const holder = spawn(MYSQL, ['-u', 'root', '-h', '127.0.0.1', '-N', '-e', "SELECT GET_LOCK('tst_moodle_enrolment_execution', 0), SLEEP(4)"], { stdio: 'ignore', windowsHide: true });
    await sleep(1200);
    const busy = await act(ID.Q, 'validate');
    const busyX = await act(ID.Q, 'execute');
    await new Promise((res) => holder.on('exit', res));
    check('one operation at a time: while another holds the enrolment lock, validate and execute are refused (409), nothing sent', busy.status === 409 && busy.json?.code === 'enrolment_busy' && busyX.status === 409 && enrolCalls().length === 0, `${busy.status} ${busyX.status}`);

    // ---------------------------------------------------------- confirmed success + ownership
    M.plan[U.A] = 'success';
    r = await act(ID.A, 'validate');
    const exA = await act(ID.A, 'execute');
    const callsA = enrolCalls();
    const rowA = reqRow(ID.A);
    const ownA = rows(`SELECT moodle_user_id, moodle_course_id, student_id, enrollment_id, IFNULL(order_id, ''), operation_key, status FROM lms_moodle_enrolment_ownership WHERE operation_key = '${keyA}'`)[0];
    check('confirmed success: ready -> execute -> succeeded, outcome "succeeded"', r.json?.data?.request?.state === 'ready' && exA.status === 200 && exA.json?.data?.outcome === 'succeeded' && rowA.state === 'succeeded' && rowA.live === `${U.A}:201`, `${exA.status} ${exA.json?.message}`);
    check('exactly one enrol request, with roleid / userid / courseid only (no dates, no suspend flag)', callsA.length === 1 && callsA[0].enrol.roleid === String(ROLE) && callsA[0].enrol.userid === String(U.A) && callsA[0].enrol.courseid === '201'
      && JSON.stringify(callsA[0].keys.filter((k) => k.startsWith('enrolments')).sort()) === JSON.stringify(['enrolments[0][courseid]', 'enrolments[0][roleid]', 'enrolments[0][userid]']), JSON.stringify(callsA[0]?.keys));
    check('ownership recorded after the confirmed success, tied to the operation ID, learner, enrolment and order', ownA && ownA[0] === String(U.A) && ownA[1] === '201' && ownA[2] === String(FX.A.sid) && ownA[3] === String(FX.A.eid) && ownA[4] === String(FX.A.oid)
      && ownA[6] === 'owned' && rowA.ownership !== '' && ledger(keyA) === 'succeeded', JSON.stringify(ownA));
    const evA = sql(`SELECT GROUP_CONCAT(action ORDER BY id) FROM lms_moodle_enrolment_request_events WHERE request_id = ${ID.A}`);
    check('audit history: prepared, validated, submitted (after the re-validation), succeeded, ownership recorded (who and when kept)', evA === 'prepared,validated,submitted,succeeded,ownership_recorded'
      && sql(`SELECT COUNT(*) FROM lms_moodle_enrolment_request_events WHERE request_id = ${ID.A} AND actor_user_id IS NOT NULL AND created_at IS NOT NULL`) === '5', evA);

    // ---------------------------------------------------------- duplicates after success
    const again = await act(ID.A, 'execute');
    const reval = await act(ID.A, 'validate');
    const prep = await prepare('A', U.A);
    check('duplicate successful enrolment: executing again is refused (409 already_enrolled), validation closed, preparing returns the same request; nothing sent', again.status === 409 && again.json?.code === 'already_enrolled'
      && reval.status === 409 && prep.json?.data?.created === false && prep.json.data.request.id === ID.A && enrolCalls().length === 1, `${again.status} ${again.json?.code}`);
    r = await act(ID.R, 'validate');
    const exR = await act(ID.R, 'execute');
    check('another platform enrolment for the same Moodle user and course: blocked (duplicates: ownership + live request), Moodle not even read; execute refused, nothing sent',
      r.json?.data?.request?.state === 'blocked' && /ownership/.test(checkOf(r, 'duplicates')?.message || '') && /already enrolled or is enrolling/.test(checkOf(r, 'duplicates')?.message || '')
      && checkOf(r, 'duplicates').status === 'fail' && checkOf(r, 'inspection')?.status === 'skip'
      && exR.status === 409 && exR.json?.code === 'enrolment_blocked' && enrolCalls().length === 1, `${checkOf(r, 'duplicates')?.message} | ${checkOf(r, 'inspection')?.message} | ${exR.status}`);

    // ---------------------------------------------------------- definite failure: no ownership
    M.plan[U.N] = 'refuse';
    await act(ID.N, 'validate');
    const exN = await act(ID.N, 'execute');
    const rowN = reqRow(ID.N);
    check('Moodle refuses (no enabled manual method): failed, nothing applied, live pair released, ledger failed', exN.json?.data?.outcome === 'failed' && rowN.state === 'failed' && rowN.live === '' && ledger(rowN.key) === 'failed'
      && /manual enrolment method/.test(exN.json.data.request.message || ''), `${exN.json?.data?.outcome} ${exN.json?.data?.request?.message}`);
    check('no ownership record after a failure', rowN.ownership === '' && sql(`SELECT COUNT(*) FROM lms_moodle_enrolment_ownership WHERE operation_key = '${rowN.key}'`) === '0' && owned() === 1);

    // ---------------------------------------------------------- timeout after submission (applied)
    M.plan[U.L] = 'timeout_applied';
    await act(ID.L, 'validate');
    const exL = await act(ID.L, 'execute');
    let rowL = reqRow(ID.L);
    check('Moodle timeout after the request was sent: uncertain (never retried), live pair kept, ledger unknown, no ownership', exL.json?.data?.outcome === 'uncertain' && rowL.state === 'uncertain' && rowL.live === `${U.L}:201`
      && ledger(rowL.key) === 'unknown' && rowL.ownership === '' && enrolCalls().filter((c) => c.enrol.userid === String(U.L)).length === 1, `${exL.json?.data?.outcome} ${exL.json?.data?.request?.message}`);
    const exL2 = await act(ID.L, 'execute');
    const valL = await act(ID.L, 'validate');
    const recSoon = await act(ID.L, 'reconcile');
    check('no blind retry: execute again refused (409 reconcile_first), validation closed, reconciliation refused before the delay (409 too_soon); still one request', exL2.status === 409 && exL2.json?.code === 'reconcile_first'
      && valL.status === 409 && recSoon.status === 409 && recSoon.json?.code === 'too_soon' && enrolCalls().filter((c) => c.enrol.userid === String(U.L)).length === 1, `${exL2.json?.code} ${valL.status} ${recSoon.json?.code}`);
    const att = await view(PORT_ON, 'attention');
    check('Super Admin view: "needs reconciliation" lists the uncertain request with the time it may be reconciled', att.requests.some((x) => x.id === ID.L && x.canReconcile && x.reconcileAfter) && att.requests.every((x) => ['uncertain', 'submitting'].includes(x.state)));
    await sleep(SETTLE_MS);
    n0 = enrolCalls().length;
    const recL = await act(ID.L, 'reconcile');
    rowL = reqRow(ID.L);
    check('uncertain outcome reconciliation: Moodle now shows the enrolment -> reconciled_enrolled, NOT recorded as platform-created, nothing sent', recL.json?.data?.outcome === 'reconciled_enrolled' && rowL.state === 'reconciled_enrolled'
      && rowL.ownership === '' && ledger(rowL.key) === 'unknown' && enrolCalls().length === n0 && owned() === 1, `${recL.status} ${recL.json?.data?.outcome} ${recL.json?.message}`);

    // ---------------------------------------------------------- timeout (not applied) -> reconcile -> retry
    M.plan[U.M] = 'timeout_lost';
    await act(ID.M, 'validate');
    const exM = await act(ID.M, 'execute');
    await sleep(SETTLE_MS);
    const recM = await act(ID.M, 'reconcile');
    let rowM = reqRow(ID.M);
    check('timeout, not applied: reconciliation sees no enrolment -> failed (reconciled_not_enrolled), ledger failed, live pair released', exM.json?.data?.outcome === 'uncertain' && recM.json?.data?.outcome === 'reconciled_not_enrolled'
      && rowM.state === 'failed' && rowM.live === '' && ledger(rowM.key) === 'failed', `${exM.json?.data?.outcome} ${recM.json?.data?.outcome}`);
    M.plan[U.M] = 'success';
    r = await act(ID.M, 'validate');
    const exM2 = await act(ID.M, 'execute');
    rowM = reqRow(ID.M);
    check('after reconciliation the request is validated again and sent once more: succeeded + ownership (attempt 2)', r.json?.data?.request?.state === 'ready' && exM2.json?.data?.outcome === 'succeeded' && rowM.state === 'succeeded'
      && rowM.attempts === 2 && rowM.ownership !== '' && ledger(rowM.key) === 'succeeded' && enrolCalls().filter((c) => c.enrol.userid === String(U.M)).length === 2, `${exM2.json?.data?.outcome} attempts ${rowM.attempts}`);

    // ---------------------------------------------------------- HTTP 5xx after sending
    M.plan[U.O] = '5xx_applied';
    await act(ID.O, 'validate');
    const exO = await act(ID.O, 'execute');
    check('HTTP 5xx after sending: uncertain, no ownership, never retried', exO.json?.data?.outcome === 'uncertain' && reqRow(ID.O).state === 'uncertain' && reqRow(ID.O).ownership === '' && ledger(reqRow(ID.O).key) === 'unknown');

    // ---------------------------------------------------------- confirmed by Moodle but read-back inconclusive
    M.plan[U.P] = 'success_unseen';
    await act(ID.P, 'validate');
    const exP = await act(ID.P, 'execute');
    let rowP = reqRow(ID.P);
    check('Moodle confirms but the read-back does not see an active enrolment: uncertain (Moodle confirmation recorded), no ownership yet', exP.json?.data?.outcome === 'uncertain' && rowP.state === 'uncertain' && rowP.confirmed && rowP.ownership === '');
    await sleep(SETTLE_MS);
    const recP1 = await act(ID.P, 'reconcile');
    check('reconciliation still sees nothing after a confirmation: stays uncertain (inconclusive), never marked failed', recP1.json?.data?.outcome === 'inconclusive' && reqRow(ID.P).state === 'uncertain', recP1.json?.data?.outcome);
    M.rosters[201].push({ id: U.P, active: true });
    const recP2 = await act(ID.P, 'reconcile');
    rowP = reqRow(ID.P);
    check('reconciliation: Moodle had confirmed and now lists it active -> succeeded + ownership', recP2.json?.data?.outcome === 'succeeded' && rowP.state === 'succeeded' && rowP.ownership !== '' && ledger(rowP.key) === 'succeeded', recP2.json?.data?.outcome);

    // ---------------------------------------------------------- an attempt that stopped mid-way
    const keyS = reqRow(ID.S).key;
    sql(`UPDATE lms_moodle_enrolment_requests SET state = 'submitting', live_pair = '${U.S}:201', attempts = 1, last_attempt_at = UTC_TIMESTAMP() - INTERVAL 6 MINUTE WHERE id = ${ID.S}`);
    sql(`INSERT INTO lms_operations (operation_key, capability, operation, subject_ref, status, attempts, first_attempt_at, last_attempt_at) VALUES ('${keyS}', 'course_enrolment', 'moodle_enrol', 'enrolment-request:${ID.S}', 'processing', 1, UTC_TIMESTAMP() - INTERVAL 6 MINUTE, UTC_TIMESTAMP() - INTERVAL 6 MINUTE)`);
    v = await view();
    const exS = await act(ID.S, 'execute');
    const recS = await act(ID.S, 'reconcile');
    check('an attempt that stopped mid-way is shown as stalled, never sent again, and reconciled from Moodle (not found -> failed)', v.requests.find((x) => x.id === ID.S)?.stale === true && exS.status === 409 && exS.json?.code === 'reconcile_first'
      && recS.json?.data?.outcome === 'reconciled_not_enrolled' && reqRow(ID.S).state === 'failed' && ledger(keyS) === 'failed' && !enrolCalls().some((c) => c.enrol.userid === String(U.S)), `${exS.json?.code} ${recS.json?.data?.outcome}`);

    // ---------------------------------------------------------- a blocked request is never sent
    n0 = enrolCalls().length;
    const exB = await act(ID.B, 'execute');
    check('executing a blocked request re-runs the checks and is refused (409 enrolment_blocked), nothing sent', exB.status === 409 && exB.json?.code === 'enrolment_blocked' && enrolCalls().length === n0 && reqRow(ID.B).state === 'blocked');

    // ---------------------------------------------------------- database guards (037)
    const before037 = sql('SELECT GROUP_CONCAT(CONCAT_WS(":", id, state, IFNULL(live_pair, "-")) ORDER BY id) FROM lms_moodle_enrolment_requests');
    const guards = [
      sqlFails(`UPDATE lms_moodle_enrolment_requests SET live_pair = NULL WHERE id = ${ID.A}`),
      sqlFails(`UPDATE lms_moodle_enrolment_requests SET state = 'failed' WHERE id = ${ID.A}`),
      sqlFails(`UPDATE lms_moodle_enrolment_requests SET live_pair = '1:2' WHERE id = ${ID.A}`),
      sqlFails(`UPDATE lms_moodle_enrolment_requests SET state = 'done' WHERE id = ${ID.Q}`),
      sqlFails(`UPDATE lms_moodle_enrolment_requests SET state = 'succeeded', live_pair = '${U.A}:201' WHERE id = ${ID.R}`),
      sqlFails(`UPDATE lms_moodle_enrolment_requests SET moodle_course_id = 1 WHERE id = ${ID.Q}`),
      sqlFails(`INSERT INTO lms_moodle_enrolment_request_events (request_id, action, state_after, created_at) VALUES (${ID.Q}, 'unenrolled', 'ready', UTC_TIMESTAMP())`),
      sqlFails('UPDATE lms_moodle_enrolment_settings SET role_id = 0'),
    ];
    check('database guards: live states need the matching live pair, other states none; one live request per Moodle user + course; known states and actions only; no site course; role ID >= 1',
      guards.every(Boolean) && sql('SELECT GROUP_CONCAT(CONCAT_WS(":", id, state, IFNULL(live_pair, "-")) ORDER BY id) FROM lms_moodle_enrolment_requests') === before037, guards.map((g) => (g ? 'refused' : 'ALLOWED')).join());

    // ---------------------------------------------------------- the Super Admin screen data
    v = await view();
    const st = Object.fromEntries(v.requests.map((x) => [x.id, x]));
    check('operations list: pending, blocked, confirmed successful and uncertain requests with operation ID, order reference, mapping, timestamps and history',
      v.counts.succeeded === 3 && v.counts.uncertain === 1 && v.counts.reconciled_enrolled === 1 && v.counts.failed === 2 && v.counts.blocked >= 10 && v.counts.ready === 1
      && st[ID.A].operationId === keyA && st[ID.A].order.number === 'L5ORD-A' && st[ID.A].mapping?.status === 'active' && st[ID.A].completedAt && st[ID.A].events.length === 5 && st[ID.Q].order === null, JSON.stringify(v.counts));
    const fl = await view(PORT_ON, 'succeeded');
    const badFilter = await ON('GET', '/api/lms/moodle/enrolments?state=bogus', SA);
    check('state filter works; an unknown filter is refused (422)', fl.requests.length === 3 && fl.requests.every((x) => x.state === 'succeeded') && badFilter.status === 422);

    // ---------------------------------------------------------- nothing else written to Moodle; platform untouched
    const fns = [...new Set(seen.map((c) => c.fn))];
    check('only reads and the enrol function reached the fake Moodle: no account creation, update, deletion or unenrolment', fns.every((f) => [F.site, F.userCourses, F.courses, F.enrolled, F.users, F.enrol].includes(f))
      && !seen.some((c) => /create_users|update_users|delete_users|unenrol|submit_user_enrolment|edit_user_enrolment|role_assign/.test(c.fn || '')), fns.join());
    const ec = enrolCalls();
    check('exactly 7 enrol requests in the whole suite (A, N, L, M twice, O, P), each for a verified NOT_FOUND user, none for an existing enrolment', ec.length === 7
      && ec.every((c) => c.enrol.courseid === '201' && c.keys.filter((k) => k.startsWith('enrolments')).length === 3 && !c.keys.some((k) => /time|suspend/.test(k)))
      && !ec.some((c) => [U.G, U.H, U.I, U.J, U.K, U.B, U.C, U.D, U.E, U.Fh, U.Q, U.S].map(String).includes(c.enrol.userid)), ec.map((c) => c.enrol.userid).join());
    check('existing Moodle enrolments untouched (course 202 participants and states exactly as before)', JSON.stringify(M.rosters[202]) === roster202Before);
    const checksAfter = platformChecksums();
    const changed = Object.keys(checksBefore).filter((t) => checksBefore[t] !== checksAfter[t]);
    check('every platform table (orders, order lines, enrolments, learners, payments, KPI data…) unchanged: no refund, cancellation or change', changed.length === 0, changed.join());
    check('ownership only for the three confirmed successes', owned() === 3 && sql("SELECT COUNT(*) FROM lms_moodle_enrolment_ownership WHERE status = 'owned'") === '3');

    // ---------------------------------------------------------- logs and responses
    const logs = sql(`SELECT CONCAT_WS('|', operation, capability, IFNULL(operation_key, ''), message, IFNULL(lms_errorcode, '')) FROM lms_sync_log WHERE id > ${logStart}`);
    const audit = sql(`SELECT CONCAT_WS('|', action, description, IFNULL(metadata, '')) FROM user_activity_logs WHERE id > ${auditStart} AND action LIKE 'lms.moodle%'`);
    check('enrolment logged by request and Moodle course (validation, execution, reconciliation, refusal); audit trail written', /enrolment\|course_enrolment\|course_enrolment:moodle_enrol:[0-9a-f]{40}\|Enrolment request #\d+, Moodle course 201: enrolled\./.test(logs)
      && /enrolment_reconcile/.test(logs) && /refused, execution switch off/.test(logs) && ['prepared', 'validated', 'executed', 'reconciled', 'refused', 'settings_updated'].every((a) => audit.includes(`lms.moodle_enrolment_${a}`)), logs.split('\n').length);
    check('no Moodle user ID in any log or audit entry', !/\b(7[123]\d{3}|81\d{3})\b/.test(logs + audit));
    check('no token in any response, log or audit entry', !SECRETS.some((t) => (bodies.join('\n') + logs + audit).includes(t)));
    check('no email address (platform or Moodle), Moodle name or username in any response, log or audit entry', !(bodies.join('\n') + logs + audit).includes(DOMAIN) && !(bodies.join('\n') + logs + audit).includes('lms.invalid')
      && !MOODLE_PERSONAL.some((p) => (bodies.join('\n') + logs + audit).includes(p)));
    check("Moodle's debug information is not stored", !/debug/i.test(logs + audit));

    // ---------------------------------------------------------- switched off again
    const offCap = await ON('PUT', '/api/lms/moodle/capabilities/course_enrolment', SA, { enabled: false });
    const roleOff = await ON('PUT', '/api/lms/moodle/enrolments/settings', SA, { roleId: null });
    r = await act(ID.Q, 'validate');
    check('capability switched off again: validation blocked, role cleared; all five capabilities OFF', offCap.status === 200 && roleOff.json?.data?.role?.id === null && r.json?.data?.request?.state === 'blocked'
      && rows('SELECT enabled FROM lms_moodle_capabilities').every(([e]) => e === '0'));
  } catch (err) {
    check('suite ran to completion', false, err.stack || err.message);
  } finally {
    try { sql('UPDATE lms_moodle_capabilities SET enabled = 0, enabled_at = NULL, enabled_by = NULL'); } catch { /* best effort */ }
    try { sql('UPDATE lms_moodle_enrolment_settings SET role_id = NULL, role_set_by = NULL, role_set_at = NULL'); } catch { /* best effort */ }
    try { execFileSync(PHP, [path.join(ROOT, 'scripts/moodle-l1-fixtures.php'), 'teardown'], { cwd: ROOT, encoding: 'utf8' }); } catch { /* best effort */ }
    try {
      sql('DELETE FROM lms_moodle_enrolment_requests');
      sql('DELETE FROM lms_moodle_enrolment_ownership');
      sql("DELETE FROM lms_operations WHERE operation_key LIKE 'course_enrolment:moodle_enrol:%'");
      sql('DELETE FROM lms_moodle_course_map');
      teardownPlatform();
    } catch (e) { console.log('teardown problem: ' + e.message); }
    for (const p of procs) { try { p.kill(); } catch { /* gone */ } }
    for (const s of sockets) s.destroy();
    server.close();
  }
  const out = path.join(ROOT, process.env.MOODLE_L5_RESULTS || 'docs/architecture/phase-l5-moodle-enrolment-results.json');
  fs.writeFileSync(out, JSON.stringify({ stage: 'L5', suite: 'test-moodle-enrolment-l5', db: DB, ranAt: new Date().toISOString(), pass, fail, results }, null, 2));
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
