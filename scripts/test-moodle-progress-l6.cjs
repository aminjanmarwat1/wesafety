/**
 * Stage L6 — Moodle completion tracking & learner progress: API end to end on a THROWAWAY test database, against a FAKE
 * Moodle on loopback (core_webservice_get_site_info, core_course_get_courses_by_field, core_user_get_users_by_field and
 * core_enrol_get_users_courses with the Moodle 5.0 structure). No real Moodle, no staging, no production. The fake
 * records every request, so the suite can prove that only the two read functions were sent during progress syncs.
 *   DB_DATABASE=tst_… APP_ENV=testing (+ DB_* and key variables of the test stack) node scripts/test-moodle-progress-l6.cjs
 * PHP API servers: 8481 (LMS traffic allowed), 8482 (traffic allowed, LMS_PROGRESS_MAX_LEARNERS=2), 8483 (traffic OFF).
 * Course enrolment is switched on only in the throwaway database and switched off again at the end; suite-owned platform
 * courses, learners and enrolments are removed at the end.
 * Writes docs/architecture/phase-l6-moodle-progress-results.json (or MOODLE_L6_RESULTS).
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
const PORT_ON = 8481, PORT_CAP = 8482, PORT_OFF = 8483;

// Made-up tokens (never real).
const T = { full: 'l6ProgressToken0123456789abcdefABCDE', noident: 'l6NoIdentToken0123456789abcdefABCDEF' };
const SECRETS = Object.values(T);
const DOMAIN = '@l6-test.invalid';
const LASTACCESS = 1767225611; // a last-access time the fake sends: it must never be stored or returned
const MOODLE_PERSONAL = ['Moodle Person', 'moodleuser', 'Service Account', 'service.account@lms.invalid', 'someone.else', 'PRIVATE-EXTRA'];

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

// ------------------------------------------------------------------ fake Moodle
const F = {
  site: 'core_webservice_get_site_info', userCourses: 'core_enrol_get_users_courses', methods: 'core_enrol_get_course_enrolment_methods',
  enrolled: 'core_enrol_get_enrolled_users', enrol: 'enrol_manual_enrol_users', courses: 'core_course_get_courses_by_field', users: 'core_user_get_users_by_field',
};
const PROFILES = {
  [T.full]: { username: 'ws_progress', userid: 401, fns: [F.site, F.userCourses, F.methods, F.enrolled, F.enrol, F.courses, F.users] },
  [T.noident]: { username: 'ws_noident', userid: 402, fns: [F.site, F.userCourses, F.methods, F.enrolled, F.enrol, F.courses] },
};
const NOW = Math.floor(Date.now() / 1000);
const course = (id, o = {}) => ({
  id, fullname: `L6 Moodle course ${id}`, displayname: `L6 Moodle course ${id}`, shortname: `L6C${id}`, categoryid: 3, categoryname: 'Safety', summary: '', summaryformat: 1,
  summaryfiles: [], overviewfiles: [], contacts: [], enrollmentmethods: ['manual'], format: 'topics', showgrades: 1, newsitems: 5, startdate: NOW - 30 * 86400,
  enddate: 0, maxbytes: 0, showreports: 0, visible: 1, groupmode: 0, groupmodeforce: 0, defaultgroupingid: 0, enablecompletion: 1, completionnotify: 0,
  lang: '', theme: '', marker: 0, filters: [], courseformatoptions: [], ...o,
});
// One course of a core_enrol_get_users_courses answer (Moodle 5.0 fields; the platform keeps only the completion ones).
const uc = (id, o = {}) => ({
  id, shortname: `L6C${id}`, fullname: `L6 Moodle course ${id}`, displayname: `L6 Moodle course ${id}`, idnumber: '', visible: 1, summary: 'x', summaryformat: 1,
  format: 'topics', showgrades: true, lang: '', enablecompletion: true, completionhascriteria: true, completionusertracked: true, category: 3, progress: 0,
  completed: false, startdate: NOW - 30 * 86400, enddate: 0, marker: 0, lastaccess: LASTACCESS, isfavourite: false, hidden: false, overviewfiles: [],
  showactivitydates: true, showcompletionconditions: true, timemodified: NOW, extra_private_field: 'PRIVATE-EXTRA', ...o,
});
const off = { enablecompletion: false, completed: null, progress: null, completionhascriteria: false, completionusertracked: false };
const U = { A: 91001, B: 91002, C: 91003, D: 91004, F: 91006, G: 91007, H: 91008, I: 91009, J: 91010, K: 91011, L: 91012, N: 91014, O: 91015, P: 91016, Q: 91017, R: 91018, S: 91019, T: 91020 };
const mUser = (id, key, o = {}) => ({ id, username: `moodleuser${id}`, firstname: 'Moodle', lastname: `Person ${id}`, fullname: `Moodle Person ${id}`,
  email: `L6.LEARNER.${key}${DOMAIN}`, suspended: false, auth: 'manual', confirmed: true, ...o });
const M = {
  catalogue: { 1: course(1, { fullname: 'Fake TST LMS', shortname: 'tstlms', format: 'site', categoryid: 0 }), 301: course(301), 302: course(302, { enablecompletion: 0 }), 303: course(303), 305: course(305) },
  users: Object.fromEntries(Object.entries(U).filter(([k]) => k !== 'G').map(([k, id]) => [id, k === 'F' ? mUser(id, k, { email: 'someone.else' + DOMAIN }) : mUser(id, k, k === 'D' ? { suspended: true } : {})])),
  plans: {
    [U.A]: { list: [uc(301, { completed: true, progress: 100 }), uc(999, { completed: true, progress: 100 })] },
    [U.B]: { list: [uc(301, { progress: 40 })] },
    [U.C]: { list: [uc(301, { completed: null, progress: null, completionhascriteria: false, completionusertracked: false })] },
    [U.D]: { list: [uc(302, off)] },
    [U.F]: { list: [uc(301, { completed: true, progress: 100 })] },
    [U.H]: { list: [uc(999)] },
    [U.I]: { list: [uc(301, { completionusertracked: false, progress: null })] },
    [U.J]: { list: [uc(301, { completionhascriteria: false, progress: null })] },
    [U.N]: { list: [uc(301, { completed: true, progress: 100 })] },
    [U.O]: { list: [uc(301, { progress: 20 })] },
    [U.P]: { list: [uc(301, { progress: 150 })] },
    [U.Q]: { list: [uc(301, { completed: true, progress: 100 })], mode: 'timeout_once' },
    [U.S]: { list: [uc(301, { progress: 60 }), uc(302, off)] },
    [U.T]: { list: [uc(301, { progress: 10 })] },
  },
  down: false,
  denyCourses: false,
  slowMs: 0,
};
const seen = [];
let siteUrl = '';
function handler(req, res) {
  const chunks = [];
  req.on('data', (c) => chunks.push(c));
  req.on('end', () => {
    const form = new URLSearchParams(Buffer.concat(chunks).toString('utf8'));
    const token = form.get('wstoken');
    const fn = form.get('wsfunction');
    const keys = [...form.keys()];
    const values = keys.filter((k) => /^values\[\d+\]$/.test(k)).map((k) => Number(form.get(k)));
    seen.push({ fn, userid: form.get('userid'), values, keys, at: Date.now() });
    const json = (b, status = 200) => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(b)); };
    if (M.down) return; // unreachable: times out
    const p = PROFILES[token];
    if (!p) return json({ exception: 'moodle_exception', errorcode: 'invalidtoken', message: 'Invalid token - token not found', debuginfo: 'debug ' + token });
    if (!p.fns.includes(fn)) return json({ exception: 'webservice_access_exception', errorcode: 'accessexception', message: 'Access control exception' });
    if (fn === F.site) {
      return json({ sitename: 'Fake TST LMS', siteurl: siteUrl, siteid: 1, username: p.username, firstname: 'Service', lastname: 'Account', fullname: 'Service Account',
        lang: 'en', userid: p.userid, userissiteadmin: false, release: '4.5.3 (Build: 20250303)', version: '2024100703', email: 'service.account@lms.invalid',
        functions: p.fns.map((name) => ({ name, version: '2024100700' })) });
    }
    if (fn === F.courses) {
      if ((form.get('field') || '') === '') return json({ courses: Object.values(M.catalogue), warnings: [] });
      const c = M.catalogue[Number(form.get('value'))];
      return json({ courses: c ? [c] : [], warnings: [] });
    }
    if (fn === F.users) {
      if (form.get('field') !== 'id') return json({ exception: 'invalid_parameter_exception', errorcode: 'invalidparameter', message: 'Invalid parameter' });
      return json(values.map((id) => M.users[id]).filter(Boolean));
    }
    if (fn === F.userCourses) {
      const uid = Number(form.get('userid'));
      if (uid === p.userid) return json([]); // the capability test reads the service account's own courses
      if (M.denyCourses) return json({ exception: 'webservice_access_exception', errorcode: 'accessexception', message: 'Access control exception' });
      const plan = M.plans[uid];
      const answer = () => {
        if (!plan) return json({ exception: 'invalid_parameter_exception', errorcode: 'invaliduser', message: 'Invalid user ' + uid });
        if (plan.mode === 'timeout_once') { plan.mode = null; return undefined; } // no answer this time: the client times out and retries
        if (plan.mode === 'nopermissions') return json({ exception: 'required_capability_exception', errorcode: 'nopermissions', message: 'Sorry, but you do not currently have permissions to do that (user ' + uid + ').' });
        if (plan.mode === 'object') return json({ courses: plan.list });
        return json(plan.list);
      };
      if (M.slowMs) return void setTimeout(answer, M.slowMs);
      return answer();
    }
    return json({ exception: 'moodle_exception', errorcode: 'unexpected', message: 'Unexpected function in this fake' });
  });
}
const sockets = new Set();
const track = (s) => { sockets.add(s); s.on('close', () => sockets.delete(s)); };

// ------------------------------------------------------------------ PHP servers
const procs = [];
let phpLog = '';
function startPhp(port, allowed, maxLearners = 200) {
  const p = spawn(PHP, ['-S', `127.0.0.1:${port}`, '-t', 'public', 'public/index.php'], {
    cwd: API,
    env: { ...process.env, LMS_INTEGRATION_ALLOWED: allowed ? 'true' : 'false', LMS_ENROLMENT_EXECUTION_ALLOWED: 'false', LMS_TIMEOUT_SECONDS: '2',
      LMS_REPORT_ATTEMPTS: '2', LMS_REPORT_RETRY_DELAY_MS: '200', LMS_PROGRESS_MAX_LEARNERS: String(maxLearners) },
    stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true,
  });
  p.stdout.on('data', (d) => { phpLog += d; });
  p.stderr.on('data', (d) => { phpLog += d; });
  procs.push(p);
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
  console.log(`Stage L6 Moodle learner progress (DB ${DB}; fake Moodle only)`);
  const server = http.createServer(handler);
  server.on('connection', track);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const SITE = `http://127.0.0.1:${server.address().port}/ok`;
  siteUrl = SITE;
  // Fresh Moodle state on the throwaway DB.
  const resetLms = () => {
    sql('DELETE FROM lms_moodle_progress');
    sql('DELETE FROM lms_moodle_progress_syncs');
    sql('DELETE FROM lms_moodle_learner_links');
    sql('UPDATE lms_moodle_progress_settings SET retention_days = 365, set_by = NULL, set_at = NULL');
  };
  resetLms();
  sql('DELETE FROM lms_moodle_settings');
  sql('UPDATE lms_moodle_capabilities SET enabled = 0, enabled_at = NULL, enabled_by = NULL, token_encrypted = NULL, token_last4 = NULL, token_updated_at = NULL, last_test_at = NULL, last_test_ok = NULL, last_test_message = NULL, missing_functions = NULL, excess_functions = NULL, token_state = NULL, account_username = NULL, account_userid = NULL, account_is_admin = NULL, site_release = NULL, site_functions = NULL, last_test_errorcode = NULL, last_checks = NULL');
  sql('DELETE FROM lms_moodle_course_map');
  sql('DELETE FROM lms_moodle_courses');
  const teardownPlatform = () => {
    sql("DELETE FROM enrollments WHERE enrollment_code LIKE 'L6ENR-%'");
    sql("DELETE FROM students WHERE student_code LIKE 'L6S-%'");
    sql("DELETE FROM courses WHERE code LIKE 'L6TEST-%'");
  };
  teardownPlatform();
  // Suite-owned platform data: course 1 → Moodle 301, 2 → 302 (completion off), 3 → 303 (mapping deactivated later),
  // 4 unmapped, 5 → 305 (no longer in the Moodle catalogue later).
  for (const n of [1, 2, 3, 4, 5]) sql(`INSERT INTO courses (uuid, code, title, slug, status) VALUES (UUID(), 'L6TEST-${n}', 'L6 test course ${n}', 'l6test-${n}', 'published')`);
  const P = Object.fromEntries(rows("SELECT code, id FROM courses WHERE code LIKE 'L6TEST-%'").map(([c, id]) => [c.slice(-1), Number(id)]));
  const S = {};
  const learner = (key) => {
    const code = `L6S-${key}`;
    if (!S[key]) {
      sql(`INSERT INTO students (student_code, full_name, email, status) VALUES ('${code}', 'L6 Learner ${key}', 'l6.learner.${key.toLowerCase()}${DOMAIN}', 'active')`);
      S[key] = Number(sql(`SELECT id FROM students WHERE student_code = '${code}'`));
    }
    return S[key];
  };
  const enrol = (key, courseNo, status = 'active', tag = '') => {
    const sid = learner(key);
    sql(`INSERT INTO enrollments (uuid, enrollment_code, student_id, course_id, status, source, enrolled_at) VALUES (UUID(), 'L6ENR-${key}${courseNo}${tag}', ${sid}, ${P[courseNo]}, '${status}', 'admin', UTC_TIMESTAMP())`);
  };
  for (const k of ['A', 'B', 'C', 'E', 'F', 'G', 'H', 'I', 'N', 'O', 'P', 'Q', 'T']) enrol(k, 1);
  enrol('J', 1, 'completed'); // the platform calls it completed; Moodle has no completion criteria
  enrol('D', 2);
  enrol('K', 3);
  enrol('L', 5);
  enrol('M', 4); // unmapped course: out of scope
  enrol('S', 1); enrol('S', 2);
  enrol('R', 1, 'cancelled'); // cancelled: out of scope
  enrol('V', 1, 'pending'); // pending: out of scope
  const enrolBefore = sql("SELECT GROUP_CONCAT(CONCAT_WS(':', enrollment_code, status, progress, IFNULL(completed_at, '-')) ORDER BY enrollment_code) FROM enrollments WHERE enrollment_code LIKE 'L6ENR-%'");

  let checksBefore = {};
  const logStart = Number(sql('SELECT IFNULL(MAX(id), 0) FROM lms_sync_log'));
  const auditStart = Number(sql('SELECT IFNULL(MAX(id), 0) FROM user_activity_logs'));
  startPhp(PORT_ON, true);
  startPhp(PORT_CAP, true, 2);
  startPhp(PORT_OFF, false);
  try {
    await waitFor(PORT_ON); await waitFor(PORT_CAP); await waitFor(PORT_OFF);
    const fx = JSON.parse(execFileSync(PHP, [path.join(ROOT, 'scripts/moodle-l1-fixtures.php'), 'setup'], { cwd: ROOT, encoding: 'utf8' }));
    const SA = fx.superAdmin, ADMIN = fx.admin, AGENT = fx.agent;
    const saId = sql("SELECT id FROM users WHERE username LIKE 'l1test_sa_%' ORDER BY id DESC LIMIT 1");
    checksBefore = platformChecksums();
    const ON = (m, p, w, b) => api(PORT_ON, m, p, w, b);
    const view = async (port = PORT_ON, state = '') => (await api(port, 'GET', '/api/lms/moodle/progress' + (state ? `?state=${state}` : ''), SA)).json?.data;
    const sync = (port = PORT_ON) => api(port, 'POST', '/api/lms/moodle/progress/sync', SA);
    const link = (key, moodleUserId) => ON('POST', '/api/lms/moodle/progress/links', SA, { studentId: learner(key), moodleUserId });
    const prog = (key, courseNo = 1) => {
      const [r] = rows(`SELECT state, IFNULL(reason, ''), IFNULL(percentage, ''), IFNULL(state_at, ''), IFNULL(state_sync_id, ''), IFNULL(last_error, ''), checked_at, id FROM lms_moodle_progress WHERE student_id = ${S[key]} AND platform_course_id = ${P[courseNo]}`);
      return r ? { state: r[0], reason: r[1], pct: r[2], stateAt: r[3], syncId: r[4], error: r[5], checkedAt: r[6], id: r[7] } : null;
    };
    const progressCalls = (from) => seen.slice(from).filter((s) => s.fn === F.userCourses && ![401, 402].includes(Number(s.userid)));
    const identityCalls = (from) => seen.slice(from).filter((s) => s.fn === F.users);
    const lastSyncRow = () => { const [r] = rows("SELECT status, source, IFNULL(site_url, ''), IFNULL(site_release, ''), rows_total, rows_read, rows_failed, rows_remaining, learners_read, count_complete, count_incomplete, count_unavailable, count_unknown, requests, retries, IFNULL(message, ''), IFNULL(actor_user_id, ''), id FROM lms_moodle_progress_syncs WHERE status <> 'running' ORDER BY id DESC LIMIT 1"); return r ? { status: r[0], source: r[1], site: r[2], release: r[3], total: +r[4], read: +r[5], failed: +r[6], remaining: +r[7], learners: +r[8], complete: +r[9], incomplete: +r[10], unavailable: +r[11], unknown: +r[12], requests: +r[13], retries: +r[14], message: r[15], actor: r[16], id: r[17] } : null; };

    // ---------------------------------------------------------- access: Super Admin only
    const routes = [
      ['GET', '/api/lms/moodle/progress'], ['POST', '/api/lms/moodle/progress/sync'], ['PUT', '/api/lms/moodle/progress/settings', { retentionDays: 90 }],
      ['POST', '/api/lms/moodle/progress/links', { studentId: learner('A'), moodleUserId: U.A }], ['DELETE', '/api/lms/moodle/progress/links/1'],
    ];
    const anon = [];
    for (const [m, p, b] of routes) anon.push((await ON(m, p, null, b)).status);
    check('unauthenticated: every progress route refused (401)', anon.every((s) => s === 401), anon.join(','));
    for (const [label, who] of [['staff Admin', ADMIN], ['Sales Agent', AGENT]]) {
      const got = [];
      for (const [m, p, b] of routes) got.push((await ON(m, p, who, b)).status);
      check(`${label}: every progress route refused (403), including the global learner progress list`, got.every((s) => s === 403), got.join(','));
    }
    const nc = [];
    for (const [m, p, b] of routes.filter(([m]) => m !== 'GET')) nc.push((await ON(m, p, { token: SA.token }, b)).status);
    check('Super Admin without the CSRF token: every change refused (419)', nc.every((s) => s === 419), nc.join(','));
    check('refused requests created nothing, changed nothing and sent nothing to Moodle', seen.length === 0 && sql('SELECT COUNT(*) FROM lms_moodle_learner_links') === '0'
      && sql('SELECT COUNT(*) FROM lms_moodle_progress_syncs') === '0' && sql('SELECT retention_days FROM lms_moodle_progress_settings') === '365');

    // ---------------------------------------------------------- defaults
    let v = await view();
    check('Super Admin access: 200; source "Moodle LMS"; nothing stored yet; sync not possible (Course enrolment off)', v && v.source.label === 'Moodle LMS' && v.rows.length === 0 && v.canSync === false
      && v.cannotSyncCode === 'capability_unusable' && Object.values(v.counts).every((n) => n === 0) && v.scope.total === 0 && v.retention.days === 365, JSON.stringify(v && { code: v.cannotSyncCode, scope: v.scope }));
    check('defaults: all five capabilities OFF', rows('SELECT enabled FROM lms_moodle_capabilities').every(([x]) => x === '0') && rows('SELECT capability FROM lms_moodle_capabilities').length === 5);
    let r = await sync();
    check('sync while the capability is off: 409 capability_unusable, nothing sent to Moodle, refusal logged', r.status === 409 && r.json?.code === 'capability_unusable' && /Nothing was sent to Moodle/.test(r.json?.message || '') && seen.length === 0
      && sql('SELECT COUNT(*) FROM lms_moodle_progress_syncs') === '0', `${r.status} ${r.json?.code}`);
    r = await sync(PORT_OFF);
    check('server without LMS traffic (LMS_INTEGRATION_ALLOWED off): 409, nothing sent', r.status === 409 && /LMS_INTEGRATION_ALLOWED/.test(r.json?.message || '') && seen.length === 0, r.json?.message);

    // ---------------------------------------------------------- learner links (platform settings only; no Moodle traffic)
    const badLinks = [await ON('POST', '/api/lms/moodle/progress/links', SA, { moodleUserId: U.A }), await ON('POST', '/api/lms/moodle/progress/links', SA, { studentId: learner('A'), moodleUserId: 'abc' }),
      await ON('POST', '/api/lms/moodle/progress/links', SA, { studentId: learner('A'), moodleUserId: 0 }), await ON('POST', '/api/lms/moodle/progress/links', SA, { studentId: 99999999, moodleUserId: U.A })];
    check('invalid links refused (no learner, non-number, zero, unknown learner: 422)', badLinks.every((x) => x.status === 422), badLinks.map((x) => x.status).join());
    const linked = {};
    for (const k of ['A', 'B', 'C', 'D', 'F', 'G', 'H', 'I', 'J', 'K', 'L', 'N', 'O', 'P', 'Q', 'S', 'T', 'R']) {
      const x = await link(k, U[k]);
      linked[k] = x.status;
    }
    check('links created for 18 learners (201), unverified until the next sync; Moodle not contacted', Object.values(linked).every((s) => s === 201) && seen.length === 0
      && sql("SELECT COUNT(*) FROM lms_moodle_learner_links WHERE verify_state = 'unverified'") === '18', JSON.stringify(linked));
    const dup = [await link('A', 95000), await link('E', U.B)];
    check('one link per learner and one learner per Moodle user ID (409 link_exists)', dup.every((x) => x.status === 409 && x.json?.code === 'link_exists'), dup.map((x) => `${x.status}:${x.json?.message}`).join(' | '));
    check('the database refuses a duplicate link either way', sqlFails(`INSERT INTO lms_moodle_learner_links (student_id, moodle_user_id, created_at, updated_at) VALUES (${S.A}, 95001, UTC_TIMESTAMP(), UTC_TIMESTAMP())`)
      && sqlFails(`INSERT INTO lms_moodle_learner_links (student_id, moodle_user_id, created_at, updated_at) VALUES (${learner('E')}, ${U.A}, UTC_TIMESTAMP(), UTC_TIMESTAMP())`)
      && sqlFails(`UPDATE lms_moodle_learner_links SET verify_state = 'verified', verified_at = NULL WHERE student_id = ${S.A}`));

    // ---------------------------------------------------------- unsupported functions / stale connection test
    await ON('PUT', '/api/lms/moodle/connection', SA, { baseUrl: SITE, token: T.full });
    const ct = await ON('POST', '/api/lms/moodle/test', SA);
    await ON('PUT', '/api/lms/moodle/capabilities/course_enrolment', SA, { token: T.noident });
    const tNo = await ON('POST', '/api/lms/moodle/capabilities/course_enrolment/test', SA);
    const eNo = await ON('PUT', '/api/lms/moodle/capabilities/course_enrolment', SA, { enabled: true });
    let n0 = seen.length;
    v = await view();
    r = await sync();
    check('token without core_user_get_users_by_field (unsupported function): capability on, but sync refused 409 functions_missing, nothing sent', ct.json?.data?.ok === true && tNo.json?.data?.ok === true && eNo.status === 200
      && v.cannotSyncCode === 'functions_missing' && r.status === 409 && r.json?.code === 'functions_missing' && /core_user_get_users_by_field/.test(r.json?.message || '') && seen.length === n0, `${r.status} ${r.json?.code} ${tNo.json?.data?.message}`);
    await ON('PUT', '/api/lms/moodle/capabilities/course_enrolment', SA, { token: T.full });
    const tFull = await ON('POST', '/api/lms/moodle/capabilities/course_enrolment/test', SA);
    const eFull = await ON('PUT', '/api/lms/moodle/capabilities/course_enrolment', SA, { enabled: true });
    sql('UPDATE lms_moodle_settings SET last_test_at = UTC_TIMESTAMP() - INTERVAL 25 HOUR');
    n0 = seen.length;
    r = await sync();
    check('connection test older than 24 hours: sync refused (409 connection_test), nothing sent', tFull.json?.data?.ok === true && eFull.status === 200 && r.status === 409 && r.json?.code === 'connection_test' && seen.length === n0, `${r.status} ${r.json?.code}`);
    await ON('POST', '/api/lms/moodle/test', SA);

    // ---------------------------------------------------------- mappings (L4), one deactivated, one no longer in the catalogue
    const ref = await ON('POST', '/api/lms/moodle/courses/catalogue/refresh', SA);
    const maps = {};
    for (const [n, mc] of [[1, 301], [2, 302], [3, 303], [5, 305]]) maps[n] = await ON('POST', '/api/lms/moodle/courses/mappings', SA, { platformCourseId: P[n], moodleCourseId: mc });
    const deact = await ON('PUT', `/api/lms/moodle/courses/mappings/${maps[3].json?.data?.mapping?.id}`, SA, { active: false });
    sql('UPDATE lms_moodle_courses SET present = 0 WHERE moodle_course_id = 305');
    check('set-up: catalogue refresh, four mappings, course 3 mapping deactivated, Moodle course 305 marked missing', ref.json?.data?.ok === true && Object.values(maps).every((m) => m.status === 201) && deact.status === 200,
      JSON.stringify([ref.json?.data?.message, Object.values(maps).map((m) => m.status), deact.status]));
    v = await view();
    check('gate passes: capability on and tested, connection test fresh, both functions listed', v.canSync === true && v.cannotSyncCode === null && v.capability.enabled === true
      && JSON.stringify(v.capability.functions) === JSON.stringify([F.users, F.userCourses]), v.cannotSyncReason);

    // ---------------------------------------------------------- first sync
    n0 = seen.length;
    r = await sync();
    let ls = lastSyncRow();
    const pc = progressCalls(n0), ic = identityCalls(n0);
    check('first sync: 200 succeeded; source "Moodle LMS", Moodle version and site recorded; who started it recorded', r.status === 200 && r.json?.data?.status === 'succeeded' && r.json.data.ok === true && ls.status === 'succeeded'
      && ls.source === 'Moodle LMS' && ls.release === '4.5.3 (Build: 20250303)' && ls.site === SITE && ls.actor === saId, `${r.status} ${r.json?.data?.status} ${r.json?.data?.message}`);
    check('identity read in one batch (core_user_get_users_by_field, field=id) for the 15 linked learners with active, verified mappings', ic.length === 1 && ic[0].values.length === 15 && !ic[0].values.includes(U.K) && !ic[0].values.includes(U.L) && !ic[0].values.includes(U.R), JSON.stringify(ic.map((c) => c.values.length)));
    check('progress read once per verified learner (13 learners), plus one retry after a timeout', pc.length === 14 && new Set(pc.map((c) => c.userid)).size === 13 && ls.requests === 15 && ls.retries === 1
      && pc.every((c) => c.keys.includes('userid') && c.keys.includes('returnusercount')), `${pc.length} ${ls.requests} ${ls.retries}`);
    check('only the two read functions were sent during the sync (no write, no completion-status or grade call)', seen.slice(n0).every((s) => [F.users, F.userCourses].includes(s.fn)), [...new Set(seen.slice(n0).map((s) => s.fn))].join());
    let x = prog('A');
    check('complete learner: complete, Moodle percentage 100, reported now', x?.state === 'complete' && x.pct === '100.00' && x.reason === '' && x.stateAt !== '' && x.syncId === ls.id, JSON.stringify(x));
    x = prog('B');
    check('incomplete learner: incomplete, Moodle percentage 40', x?.state === 'incomplete' && x.pct === '40.00', JSON.stringify(x));
    x = prog('C');
    check('missing completion data (permission withheld by Moodle): unknown withheld, no percentage', x?.state === 'unknown' && x.reason === 'withheld' && x.pct === '', JSON.stringify(x));
    x = prog('D', 2);
    check('completion tracking disabled for the course: unavailable completion_disabled (suspended Moodle account still identified)', x?.state === 'unavailable' && x.reason === 'completion_disabled' && x.pct === '', JSON.stringify(x));
    x = prog('E');
    check('unknown learner identity (no link): unknown no_link, never matched by name', x?.state === 'unknown' && x.reason === 'no_link' && x.pct === '', JSON.stringify(x));
    x = prog('F');
    check('unknown learner identity (Moodle email differs): unknown identity_unverified; Moodle progress not requested', x?.state === 'unknown' && x.reason === 'identity_unverified' && !pc.some((c) => Number(c.userid) === U.F)
      && sql(`SELECT verify_state FROM lms_moodle_learner_links WHERE student_id = ${S.F}`) === 'failed', JSON.stringify(x));
    x = prog('G');
    check('unknown learner identity (Moodle user does not exist): unknown identity_unverified, nothing created in Moodle', x?.state === 'unknown' && x.reason === 'identity_unverified' && !pc.some((c) => Number(c.userid) === U.G), JSON.stringify(x));
    check('verified links recorded (verified, verified_at set)', sql(`SELECT CONCAT(verify_state, ':', verified_at IS NOT NULL) FROM lms_moodle_learner_links WHERE student_id = ${S.A}`) === 'verified:1');
    x = prog('H');
    check('course not listed by Moodle for the learner: unknown not_listed', x?.state === 'unknown' && x.reason === 'not_listed', JSON.stringify(x));
    check('learner not tracked: unavailable not_tracked; no completion criteria: unavailable no_criteria', prog('I')?.reason === 'not_tracked' && prog('I').state === 'unavailable' && prog('J')?.reason === 'no_criteria' && prog('J').state === 'unavailable');
    x = prog('K', 3);
    check('invalid course mapping (deactivated): unknown not_mapped, Moodle not asked', x?.state === 'unknown' && x.reason === 'not_mapped' && !pc.some((c) => Number(c.userid) === U.K), JSON.stringify(x));
    x = prog('L', 5);
    check('invalid course mapping (Moodle course no longer in the catalogue): unknown mapping_unverified', x?.state === 'unknown' && x.reason === 'mapping_unverified', JSON.stringify(x));
    check('out of scope: unmapped course, cancelled and pending enrolments have no progress row', sql(`SELECT COUNT(*) FROM lms_moodle_progress WHERE student_id IN (${learner('M')}, ${S.R}, ${learner('V')})`) === '0'
      && !pc.some((c) => Number(c.userid) === U.R));
    x = prog('P');
    check('progress out of range (150): incomplete, percentage not shown (never invented)', x?.state === 'incomplete' && x.pct === '', JSON.stringify(x));
    x = prog('Q');
    check('timeout and retry: the learner whose first request timed out was read on the retry (complete)', x?.state === 'complete' && x.pct === '100.00', JSON.stringify(x));
    check('a learner in two mapped courses: both read from one request (incomplete 60 and unavailable)', prog('S')?.state === 'incomplete' && prog('S').pct === '60.00' && prog('S', 2)?.state === 'unavailable'
      && pc.filter((c) => Number(c.userid) === U.S).length === 1);
    check('platform "completed" enrolment is not treated as Moodle completion (Moodle: no criteria)', prog('J')?.state === 'unavailable');
    check('sync counts: 19 rows in scope, all read; 3 complete, 5 incomplete, 4 unavailable, 7 unknown; 13 learners read', ls.total === 19 && ls.read === 19 && ls.failed === 0 && ls.remaining === 0 && ls.learners === 13
      && ls.complete === 3 && ls.incomplete === 5 && ls.unavailable === 4 && ls.unknown === 7, JSON.stringify(ls));
    check('percentages only for complete/incomplete; no completion date stored (column does not exist)', sql("SELECT COUNT(*) FROM lms_moodle_progress WHERE percentage IS NOT NULL AND state NOT IN ('complete','incomplete')") === '0'
      && sql("SELECT COUNT(*) FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = 'lms_moodle_progress' AND column_name REGEXP 'date|completed_at|email|name|grade|lastaccess'") === '0');
    check('the database refuses a percentage on an unknown row, an unknown state and a percentage over 100', sqlFails(`UPDATE lms_moodle_progress SET percentage = 50 WHERE id = ${prog('E').id}`)
      && sqlFails(`UPDATE lms_moodle_progress SET state = 'done' WHERE id = ${prog('A').id}`) && sqlFails(`UPDATE lms_moodle_progress SET percentage = 101 WHERE id = ${prog('A').id}`)
      && sqlFails(`UPDATE lms_moodle_progress SET reason = NULL WHERE id = ${prog('E').id}`));

    // ---------------------------------------------------------- the Super Admin view
    v = await view();
    const row = (code, courseNo = 1) => v.rows.find((x) => x.learner.code === `L6S-${code}` && x.course.id === P[courseNo]);
    check('view: 19 rows with learner reference, mapped course, status, verified percentage, no completion date, last successful sync, source label',
      v.rows.length === 19 && row('A')?.state === 'complete' && row('A').confirmed === true && row('A').percentage === 100 && row('A').completionDate === null && row('A').moodleCourse?.id === 301
      && row('E')?.confirmed === false && row('E').percentage === null && v.lastSuccessfulSync?.id === Number(ls.id) && v.lastSuccessfulSync.siteRelease === '4.5.3 (Build: 20250303)' && v.source.label === 'Moodle LMS', v.rows.length);
    const fv = await view(PORT_ON, 'complete');
    const badF = await ON('GET', '/api/lms/moodle/progress?state=bogus', SA);
    check('status filter works; an unknown filter is refused (422)', fv.rows.length > 0 && fv.rows.every((x) => x.state === 'complete') && badF.status === 422);
    check('view never carries an email address, Moodle name, last access or extra Moodle field', !JSON.stringify(v).includes(DOMAIN) && !JSON.stringify(v).includes(String(LASTACCESS))
      && !MOODLE_PERSONAL.some((p) => JSON.stringify(v).includes(p)));

    // ---------------------------------------------------------- idempotent: the same sync again
    const idsBefore = sql('SELECT GROUP_CONCAT(id ORDER BY id) FROM lms_moodle_progress');
    const stateBefore = sql("SELECT GROUP_CONCAT(CONCAT_WS(':', student_id, platform_course_id, state, IFNULL(percentage, '-')) ORDER BY id) FROM lms_moodle_progress");
    r = await sync();
    check('idempotent: a second sync updates the same rows (same ids, same states, no duplicates)', r.json?.data?.status === 'succeeded' && sql('SELECT GROUP_CONCAT(id ORDER BY id) FROM lms_moodle_progress') === idsBefore
      && sql("SELECT GROUP_CONCAT(CONCAT_WS(':', student_id, platform_course_id, state, IFNULL(percentage, '-')) ORDER BY id) FROM lms_moodle_progress") === stateBefore && sql('SELECT COUNT(*) FROM lms_moodle_progress') === '19');
    check('the database refuses a second row for the same learner and course', sqlFails(`INSERT INTO lms_moodle_progress (student_id, platform_course_id, state, reason, checked_at, created_at) VALUES (${S.A}, ${P[1]}, 'unknown', 'no_link', UTC_TIMESTAMP(), UTC_TIMESTAMP())`));
    const goodSync = lastSyncRow().id;

    // ---------------------------------------------------------- failed synchronisation preserves previous results
    const aBefore = prog('A'), bBefore = prog('B');
    M.down = true;
    n0 = seen.length;
    r = await sync();
    M.down = false;
    ls = lastSyncRow();
    x = prog('A');
    check('Moodle unreachable: sync failed (identity read timed out twice), previous results kept with the error recorded', r.status === 200 && r.json?.data?.status === 'failed' && ls.status === 'failed' && identityCalls(n0).length === 2 && progressCalls(n0).length === 0
      && x.state === 'complete' && x.pct === '100.00' && x.stateAt === aBefore.stateAt && x.syncId === aBefore.syncId && /did not answer in time/.test(x.error) && prog('B').pct === bBefore.pct, JSON.stringify([r.json?.data?.status, x]));
    v = await view();
    check('after the failure the view still shows the last successful sync and flags the failed one', v.lastSuccessfulSync?.id === Number(goodSync) && v.lastSync?.status === 'failed' && v.rows.find((y) => y.learner.code === 'L6S-A')?.lastError);

    // ---------------------------------------------------------- invalid / incomplete answers and a per-learner refusal
    const nBefore = prog('N'), oBefore = prog('O'), tBefore = prog('T');
    M.plans[U.N].mode = 'object';
    const oc = { ...M.plans[U.O].list[0] }; delete oc.completionusertracked; M.plans[U.O].list = [oc];
    M.plans[U.T].mode = 'nopermissions';
    M.plans[U.B].list = [uc(301, { completed: true, progress: 100 })];
    n0 = seen.length;
    r = await sync();
    ls = lastSyncRow();
    check('invalid answer (object, not a list): previous result kept (complete 100) with the error', prog('N').state === nBefore.state && prog('N').pct === nBefore.pct && /not a list/.test(prog('N').error), JSON.stringify(prog('N')));
    check('incomplete answer (tracking flag missing): previous result kept (incomplete 20) with the error', prog('O').state === 'incomplete' && prog('O').pct === oBefore.pct && /incomplete or malformed/.test(prog('O').error), JSON.stringify(prog('O')));
    check('missing permission for one learner (nopermissions): previous result kept, error recorded, the sync went on', prog('T').state === tBefore.state && prog('T').pct === tBefore.pct && /lack of permission \(nopermissions\)/.test(prog('T').error)
      && progressCalls(n0).length === 13, JSON.stringify(prog('T')));
    check('the rest was updated (B now complete), the sync is partial with 3 failed rows', prog('B').state === 'complete' && prog('B').error === '' && r.json?.data?.status === 'partial' && ls.status === 'partial' && ls.failed === 3 && ls.remaining === 0, JSON.stringify(ls));
    check("Moodle's raw error text (with the user ID) is not stored", !sql('SELECT GROUP_CONCAT(IFNULL(last_error, \'\')) FROM lms_moodle_progress').includes(String(U.T)));
    M.plans[U.N].mode = null; M.plans[U.O].list = [uc(301, { progress: 20 })]; M.plans[U.T].mode = null;

    // ---------------------------------------------------------- the token loses the function mid-way (accessexception): sync stops
    M.denyCourses = true;
    n0 = seen.length;
    const resultsBefore = sql("SELECT GROUP_CONCAT(CONCAT_WS(':', id, state, IFNULL(percentage, '-'), IF(state IN ('complete', 'incomplete'), IFNULL(state_at, '-'), 'local')) ORDER BY id) FROM lms_moodle_progress");
    r = await sync();
    M.denyCourses = false;
    ls = lastSyncRow();
    check('accessexception (function no longer allowed): stops after the first learner; the rest are not requested and keep their results', progressCalls(n0).length === 1 && ls.status === 'partial' && ls.remaining >= 11
      && /Stopped/.test(ls.message), JSON.stringify(ls));
    const denied = Number(sql("SELECT COUNT(*) FROM lms_moodle_progress WHERE last_error LIKE '%accessexception%'"));
    check('every result kept as it was (states, percentages; report times of confirmed results); the error recorded only on the learner that was asked', sql("SELECT GROUP_CONCAT(CONCAT_WS(':', id, state, IFNULL(percentage, '-'), IF(state IN ('complete', 'incomplete'), IFNULL(state_at, '-'), 'local')) ORDER BY id) FROM lms_moodle_progress") === resultsBefore
      && denied >= 1 && denied <= 2, denied);

    // ---------------------------------------------------------- learner cap (LMS_PROGRESS_MAX_LEARNERS=2 on 8482)
    n0 = seen.length;
    r = await sync(PORT_CAP);
    ls = lastSyncRow();
    check('learner cap: at most 2 learners requested (identity for those 2 only); the rest wait for the next sync', identityCalls(n0).length === 1 && identityCalls(n0)[0].values.length === 2 && progressCalls(n0).length === 2
      && ls.learners === 2 && ls.remaining > 0 && ls.status === 'partial' && /at most 2 learners/.test(ls.message), JSON.stringify(ls));

    // ---------------------------------------------------------- duplicate synchronisation prevention
    sql("INSERT INTO lms_moodle_progress_syncs (status, running_slot, started_at, lock_expires_at) VALUES ('running', 1, UTC_TIMESTAMP(), UTC_TIMESTAMP() + INTERVAL 5 MINUTE)");
    n0 = seen.length;
    r = await sync();
    v = await view();
    check('a sync already running: 409 sync_running, nothing sent; the view shows it running and Sync unavailable', r.status === 409 && r.json?.code === 'sync_running' && seen.length === n0 && v.running !== null && v.canSync === false && v.cannotSyncCode === 'sync_running', `${r.status} ${r.json?.code}`);
    sql('UPDATE lms_moodle_progress_syncs SET lock_expires_at = UTC_TIMESTAMP() - INTERVAL 1 MINUTE WHERE running_slot = 1');
    r = await sync();
    check('a crashed sync (lock expired) is closed as abandoned and a new sync runs', r.status === 200 && sql("SELECT COUNT(*) FROM lms_moodle_progress_syncs WHERE message LIKE 'Abandoned%' AND status = 'failed' AND running_slot IS NULL") === '1', `${r.status} ${r.json?.data?.status}`);
    const runIns = "INSERT INTO lms_moodle_progress_syncs (status, running_slot, started_at, lock_expires_at) VALUES ('running', 1, UTC_TIMESTAMP(), UTC_TIMESTAMP() + INTERVAL 5 MINUTE)";
    const firstRun = !sqlFails(runIns), secondRun = sqlFails(runIns);
    sql("DELETE FROM lms_moodle_progress_syncs WHERE status = 'running'");
    check('the database refuses a second running sync (and a running sync without its slot)', firstRun && secondRun
      && sqlFails("INSERT INTO lms_moodle_progress_syncs (status, running_slot, started_at, lock_expires_at) VALUES ('running', NULL, UTC_TIMESTAMP(), UTC_TIMESTAMP())"));
    M.slowMs = 1500;
    const first = sync(PORT_CAP);
    await sleep(700);
    const second = await sync(PORT_ON);
    const firstR = await first;
    M.slowMs = 0;
    check('two Super Admins at once (two servers, one database): the second sync is refused 409 sync_running while the first finishes', second.status === 409 && second.json?.code === 'sync_running' && firstR.status === 200
      && sql("SELECT COUNT(*) FROM lms_moodle_progress_syncs WHERE status = 'running'") === '0', `${second.status} ${firstR.status}`);

    // ---------------------------------------------------------- removing a link
    const gLink = sql(`SELECT id FROM lms_moodle_learner_links WHERE student_id = ${S.G}`);
    r = await ON('DELETE', `/api/lms/moodle/progress/links/${gLink}`, SA);
    const r404 = await ON('DELETE', '/api/lms/moodle/progress/links/99999999', SA);
    check("removing a link deletes that learner's Moodle progress rows (404 for an unknown link)", r.status === 200 && sql(`SELECT COUNT(*) FROM lms_moodle_progress WHERE student_id = ${S.G}`) === '0' && r404.status === 404);
    r = await sync();
    check('after the link is gone the learner is unknown (no_link) at the next sync', prog('G')?.state === 'unknown' && prog('G').reason === 'no_link', JSON.stringify(prog('G')));

    // ---------------------------------------------------------- retention (Super Admin)
    const badR = [await ON('PUT', '/api/lms/moodle/progress/settings', SA, { retentionDays: 29 }), await ON('PUT', '/api/lms/moodle/progress/settings', SA, { retentionDays: 1826 }),
      await ON('PUT', '/api/lms/moodle/progress/settings', SA, { retentionDays: 'abc' })];
    r = await ON('PUT', '/api/lms/moodle/progress/settings', SA, { retentionDays: 30 });
    check('retention: out-of-range values refused (422); 30 days saved with who and when', badR.every((y) => y.status === 422) && r.status === 200 && r.json?.data?.retention?.days === 30 && r.json.data.retention.setAt
      && sql('SELECT set_by FROM lms_moodle_progress_settings') === saId);
    const newest = sql("SELECT MAX(id) FROM lms_moodle_progress_syncs WHERE status = 'succeeded'");
    sql(`UPDATE lms_moodle_progress SET checked_at = UTC_TIMESTAMP() - INTERVAL 40 DAY WHERE student_id = ${S.H}`);
    sql(`UPDATE lms_moodle_progress_syncs SET finished_at = UTC_TIMESTAMP() - INTERVAL 40 DAY WHERE id <> ${newest}`);
    sql(`UPDATE lms_moodle_progress_syncs SET finished_at = UTC_TIMESTAMP() - INTERVAL 40 DAY WHERE id = ${newest}`);
    const syncsBefore = Number(sql('SELECT COUNT(*) FROM lms_moodle_progress_syncs'));
    const out = execFileSync(PHP, ['database/lms-retention.php'], { cwd: API, encoding: 'utf8', env: process.env });
    check('retention job: progress rows not checked for 30+ days and old syncs deleted; the newest successful sync kept', /Moodle progress rows/.test(out) && sql(`SELECT COUNT(*) FROM lms_moodle_progress WHERE student_id = ${S.H}`) === '0'
      && sql(`SELECT COUNT(*) FROM lms_moodle_progress_syncs WHERE id = ${newest}`) === '1' && Number(sql('SELECT COUNT(*) FROM lms_moodle_progress_syncs')) === 1 && syncsBefore > 1, out.trim());
    await ON('PUT', '/api/lms/moodle/progress/settings', SA, { retentionDays: 365 });

    // ---------------------------------------------------------- audit: who viewed and who synchronised
    const audit = rows(`SELECT action, IFNULL(user_id, ''), description, IFNULL(metadata, '') FROM user_activity_logs WHERE id > ${auditStart} AND action LIKE 'lms.moodle\\_progress%'`);
    const views = audit.filter((a) => a[0] === 'lms.moodle_progress_viewed');
    check('every Super Admin view of learner progress is audited (who, row count and filter only)', views.length === 7 && views.every((a) => a[1] === saId && /^\{"rows":\d+,"filter":(null|"\w+")\}$/.test(a[3])), views.length);
    check('syncs (started and refused), link changes and retention changes are audited', ['lms.moodle_progress_sync', 'lms.moodle_progress_link_created', 'lms.moodle_progress_link_deleted', 'lms.moodle_progress_settings_updated'].every((a) => audit.some((y) => y[0] === a))
      && audit.some((y) => y[0] === 'lms.moodle_progress_sync' && /"started":false/.test(y[3])));
    v = await view();
    check('the view lists the latest access history with names', v.access.length === 10 && v.access.every((a) => a.actor && a.at) && v.access[0].action === 'lms.moodle_progress_viewed');

    // ---------------------------------------------------------- privacy: logs, audit, responses
    const logs = sql(`SELECT CONCAT_WS('|', operation, capability, IFNULL(operation_key, ''), message, IFNULL(lms_errorcode, '')) FROM lms_sync_log WHERE id > ${logStart}`);
    const auditText = audit.map((a) => a.join('|')).join('\n');
    check('progress syncs are in the LMS sync log (operation progress_sync, Course enrolment capability)', /progress_sync\|course_enrolment\|moodle-progress-sync:\d+\|/.test(logs) && /progress_sync\|course_enrolment\|\|[^|]*Nothing was sent to Moodle/.test(logs));
    const everything = bodies.join('\n') + logs + auditText + phpLog;
    check('no personal learner data in logs: no learner code, name, email or Moodle user ID in the sync log, audit trail or PHP server log', !/L6S-|L6 Learner/.test(logs + auditText + phpLog)
      && !(logs + auditText + phpLog).includes(DOMAIN) && !/\b9[01]\d{3}\b/.test(logs + auditText + phpLog), (logs + auditText).slice(0, 200));
    check('no token in any response, log or audit entry', !SECRETS.some((t) => everything.includes(t)));
    check('no email address, Moodle name, username, last access or extra Moodle field in any response, log or audit entry', !everything.includes(DOMAIN) && !everything.includes('lms.invalid')
      && !MOODLE_PERSONAL.some((p) => everything.includes(p)) && !everything.includes(String(LASTACCESS)));
    check("Moodle's debug information is not stored", !/debug/i.test(logs + auditText));

    // ---------------------------------------------------------- nothing written to Moodle; platform and KPI data untouched
    const fns = [...new Set(seen.map((c) => c.fn))];
    check('only read functions reached the fake Moodle in the whole suite: no account, enrolment or completion change', fns.every((f) => [F.site, F.userCourses, F.courses, F.users].includes(f))
      && !seen.some((c) => /create|update|delete|enrol_manual|unenrol|completion|grade|message/.test(c.fn || '')), fns.join());
    const checksAfter = platformChecksums();
    const changed = Object.keys(checksBefore).filter((t) => checksBefore[t] !== checksAfter[t]);
    check('platform KPIs unchanged: every platform table (enrolments and their progress, learners, orders, payments, KPI data…) unchanged', changed.length === 0, changed.join());
    check('platform enrolment status, progress and completion untouched', sql("SELECT GROUP_CONCAT(CONCAT_WS(':', enrollment_code, status, progress, IFNULL(completed_at, '-')) ORDER BY enrollment_code) FROM enrollments WHERE enrollment_code LIKE 'L6ENR-%'") === enrolBefore);

    // ---------------------------------------------------------- switched off again
    const offCap = await ON('PUT', '/api/lms/moodle/capabilities/course_enrolment', SA, { enabled: false });
    n0 = seen.length;
    r = await sync();
    check('capability switched off again: sync refused (409), nothing sent; all five capabilities OFF', offCap.status === 200 && r.status === 409 && seen.length === n0
      && rows('SELECT enabled FROM lms_moodle_capabilities').every(([e]) => e === '0'));
  } catch (err) {
    check('suite ran to completion', false, err.stack || err.message);
  } finally {
    try { sql('UPDATE lms_moodle_capabilities SET enabled = 0, enabled_at = NULL, enabled_by = NULL'); } catch { /* best effort */ }
    try { execFileSync(PHP, [path.join(ROOT, 'scripts/moodle-l1-fixtures.php'), 'teardown'], { cwd: ROOT, encoding: 'utf8' }); } catch { /* best effort */ }
    try {
      resetLms();
      sql('DELETE FROM lms_moodle_course_map');
      teardownPlatform();
    } catch (e) { console.log('teardown problem: ' + e.message); }
    for (const p of procs) { try { p.kill(); } catch { /* gone */ } }
    for (const s of sockets) s.destroy();
    server.close();
  }
  const out = path.join(ROOT, process.env.MOODLE_L6_RESULTS || 'docs/architecture/phase-l6-moodle-progress-results.json');
  fs.writeFileSync(out, JSON.stringify({ stage: 'L6', suite: 'test-moodle-progress-l6', db: DB, ranAt: new Date().toISOString(), pass, fail, results }, null, 2));
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
