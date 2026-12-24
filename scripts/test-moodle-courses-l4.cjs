/**
 * Stage L4 — Moodle course catalogue, course mapping, read-only enrolment inspection and ownership: API end to end on
 * a THROWAWAY test database, against a FAKE Moodle on loopback that answers core_course_get_courses_by_field and
 * core_enrol_get_enrolled_users with the Moodle 5.0 structure and semantics (verified in the MOODLE_500_STABLE
 * source). No real Moodle is contacted; no account or enrolment function is ever called. The suite switches the
 * Course enrolment capability on only in its throwaway database and switches it off again at the end.
 *   DB_DATABASE=tst_… APP_ENV=testing (+ DB_* and key variables of the test stack) node scripts/test-moodle-courses-l4.cjs
 * Starts PHP API servers 8461 and 8463 (LMS_INTEGRATION_ALLOWED=true, same DB: for the overlap check) and 8462 (false).
 * Fixture accounts come from scripts/moodle-l1-fixtures.php; ownership checks from scripts/moodle-ownership-check-l4.php.
 * Writes docs/architecture/phase-l4-moodle-courses-results.json (or MOODLE_L4_RESULTS).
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
const PORT_ON = 8461, PORT_OFF = 8462, PORT_ON2 = 8463;
const PAGE = 5; // LMS_INSPECT_PAGE_SIZE for this suite: small, so paging and overlaps are exercised

// Made-up tokens (never real).
const T = {
  enrol: 'l4EnrolToken0123456789abcdefABCDEFgh',
  nocourse: 'l4NoCourseFnToken0123456789abcdefAB',
};
const SECRETS = Object.values(T);
// Personal data the fake Moodle sends (teachers' names in course contacts, learners' names in participant lists).
const PERSONAL = ['Teacher Person', 'teacher.person@lms.invalid', 'Learner Person', 'learner.person@lms.invalid', 'Service Account', 'service.account@lms.invalid'];
// Target Moodle user ids: distinctive, so a leak into a log is easy to spot.
const U = { active: 70001, suspended: 70002, expired: 70003, multiple: 70004, absent: 79999, hiddenVisible: 80003 };

let pass = 0, fail = 0;
const results = [];
function check(name, ok, detail = '') {
  results.push({ name, result: ok ? 'PASS' : 'FAIL', detail: String(detail).slice(0, 300) });
  if (ok) { pass++; console.log('  PASS  ' + name); } else { fail++; console.log('  FAIL  ' + name + (detail ? '  -> ' + String(detail).slice(0, 300) : '')); }
}
const sql = (q) => execFileSync(MYSQL, ['-u', 'root', '-h', '127.0.0.1', '-N', '-B', DB, '-e', q], { encoding: 'utf8' }).trim();
const rows = (q) => { const out = sql(q); return out ? out.split(/\r?\n/).map((l) => l.split('\t')) : []; };
const noSecret = (s) => !SECRETS.some((t) => String(s).includes(t));
const noPersonal = (s) => !PERSONAL.some((p) => String(s).includes(p));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ------------------------------------------------------------------ fake Moodle
const F = {
  site: 'core_webservice_get_site_info', userCourses: 'core_enrol_get_users_courses', methods: 'core_enrol_get_course_enrolment_methods',
  enrolled: 'core_enrol_get_enrolled_users', enrol: 'enrol_manual_enrol_users', courses: 'core_course_get_courses_by_field',
};
const PROFILES = {
  [T.enrol]: { username: 'ws_enrol', userid: 301, fns: [F.site, F.userCourses, F.methods, F.enrolled, F.enrol, F.courses] },
  [T.nocourse]: { username: 'ws_nocourse', userid: 302, fns: [F.site, F.userCourses, F.methods, F.enrolled, F.enrol] },
};
const NOW = Math.floor(Date.now() / 1000);
const FULL_ONLY = ['format', 'showgrades', 'newsitems', 'startdate', 'enddate', 'maxbytes', 'showreports', 'visible', 'groupmode', 'groupmodeforce', 'defaultgroupingid', 'enablecompletion', 'completionnotify', 'lang', 'theme', 'marker'];
const course = (id, o = {}) => ({
  id, fullname: `Course ${id}`, displayname: `Course ${id}`, shortname: `C${id}`, categoryid: 3, categoryname: 'Safety', sortorder: 10000 + id,
  summary: '<p>Taught by Teacher Person (teacher.person@lms.invalid)</p>', summaryformat: 1, summaryfiles: [], overviewfiles: [],
  contacts: [{ id: 77, fullname: 'Teacher Person', roles: [{ id: 3, name: 'Teacher', shortname: 'editingteacher', sortorder: 0 }] }],
  enrollmentmethods: ['manual', 'self'], customfields: [], showactivitydates: true, showcompletionconditions: true,
  format: 'topics', showgrades: 1, newsitems: 5, startdate: NOW - 30 * 86400, enddate: 0, maxbytes: 0, showreports: 0, visible: 1,
  groupmode: 0, groupmodeforce: 0, defaultgroupingid: 0, enablecompletion: 1, completionnotify: 0, lang: '', theme: '', marker: 0, filters: [], courseformatoptions: [],
  ...o,
});
const publicOnly = (c) => { const x = { ...c }; for (const k of FULL_ONLY) delete x[k]; delete x.filters; delete x.courseformatoptions; return x; };
const learners = (ids, active = true) => ids.map((id) => ({ id, active }));
const range = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i);
const base = () => ({
  catalogue: {
    1: course(1, { fullname: 'Fake TST LMS', shortname: 'tstlms', format: 'site', categoryid: 0, categoryname: '' }),
    101: course(101, { fullname: 'NEBOSH International General Certificate', shortname: 'NEBOSH-IGC' }),
    102: course(102, { fullname: 'IOSH Managing Safely', shortname: 'IOSH-MS' }),
    103: course(103, { fullname: 'Hidden draft course', shortname: 'DRAFT', visible: 0 }),
    104: course(104, { fullname: 'Ended 2025 cohort', shortname: 'END25', enddate: NOW - 86400 }),
    105: publicOnly(course(105, { fullname: 'Course without access', shortname: 'NOACC' })),
    106: course(106, { fullname: 'OTHM Level 6 Diploma', shortname: 'OTHM6', enddate: NOW + 90 * 86400 }),
    107: course(107, { fullname: 'Separate groups course', shortname: 'SEPGRP', groupmode: 2 }),
    110: course(110, { fullname: 'No participant permission', shortname: 'NOPERM' }),
    111: course(111, { fullname: 'Slow participant list', shortname: 'SLOW' }),
    112: course(112, { fullname: 'Changing participant list', shortname: 'CHANGING' }),
    113: course(113, { fullname: 'Malformed participant list', shortname: 'MALFORMED' }),
    114: course(114, { fullname: 'Flaky participant list', shortname: 'FLAKY' }),
  },
  lookupOnly: { 120: course(120, { fullname: 'Course added after the refresh', shortname: 'NEW120' }) },
  rosters: {
    // 101: active, suspended (not active), expired (not active), a user with two records (one active, one
    // suspended: Moodle lists users DISTINCT, so once, as active), and 20 other active learners.
    101: [{ id: U.active, active: true }, { id: U.suspended, active: false }, { id: U.expired, active: false }, { id: U.multiple, active: true }, ...learners(range(80001, 80020))],
    // 102: two participants the service account may not see (no moodle/user:viewdetails): Moodle drops them AFTER paging.
    102: [...learners(range(80001, 80012))].map((p) => ({ ...p, hidden: [80005, 80006].includes(p.id) })),
    106: [],
    107: [],
    110: 'noperm',
    111: 'hang',
    112: learners(range(80001, 80015)),
    113: 'malformed',
    114: learners(range(80001, 80008)),
  },
  catalogueMode: 'ok', catalogueDelay: 0, enrolledCalls: {}, flaky114: 0, down: false,
});
let M = base();
const seen = [];
let siteUrl = '';
function enrolledAnswer(courseid, opts, json, res) {
  const r = M.rosters[courseid];
  M.enrolledCalls[courseid] = (M.enrolledCalls[courseid] || 0) + 1;
  if (r === undefined) return json({ exception: 'moodle_exception', errorcode: 'invalidrecord', message: "Can't find data record in database table course." });
  if (r === 'noperm') return json({ exception: 'required_capability_exception', errorcode: 'nopermissions', message: 'Sorry, but you do not currently have permissions to do that (View participants).' });
  if (r === 'hang') return; // never answers: the client times out
  if (r === 'malformed') return json({ users: [{ id: 1 }] });
  if (courseid === 114 && ++M.flaky114 === 1) return; // first request only: times out, then retried
  let list = [...r].sort((a, b) => a.id - b.id);
  if (courseid === 112 && M.enrolledCalls[112] === 3) list = list.filter((p) => p.id !== 80002); // someone unenrolled mid-read
  if (opts.onlyactive === '1') list = list.filter((p) => p.active);
  const from = Number(opts.limitfrom || 0), num = Number(opts.limitnumber || 0);
  list = num > 0 ? list.slice(from, from + num) : list.slice(from);
  // userfields=id: Moodle still adds fullname; users the account may not see are dropped after the LIMIT.
  json(list.filter((p) => !p.hidden).map((p) => ({ id: p.id, fullname: 'Learner Person ' + p.id })));
}
function handler(req, res) {
  const chunks = [];
  req.on('data', (c) => chunks.push(c));
  req.on('end', () => {
    const raw = Buffer.concat(chunks).toString('utf8');
    const form = new URLSearchParams(raw);
    const token = form.get('wstoken');
    const fn = form.get('wsfunction');
    const opts = {};
    for (let i = 0; form.has(`options[${i}][name]`); i++) opts[form.get(`options[${i}][name]`)] = form.get(`options[${i}][value]`);
    seen.push({ fn, token, courseid: form.get('courseid'), field: form.get('field'), value: form.get('value'), opts, at: Date.now() });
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
    if (fn === F.userCourses) return json([]); // the service account's own courses (L2 probe)
    if (fn === F.courses) {
      const field = form.get('field') || '';
      if (field === '') {
        const send = () => {
          switch (M.catalogueMode) {
            case 'malformed': return json({ courses: [course(101), { fullname: 'No id' }], warnings: [] });
            case 'error': return json({ exception: 'required_capability_exception', errorcode: 'nopermissions', message: 'Sorry, but you do not currently have permissions to do that.' });
            case 'empty': return json({ courses: [], warnings: [] });
            case 'hang': return undefined;
            default: return json({ courses: Object.values(M.catalogue), warnings: [] });
          }
        };
        return M.catalogueDelay ? setTimeout(send, M.catalogueDelay) : send();
      }
      if (field === 'id') {
        const id = Number(form.get('value'));
        if (id === 109) return; // hangs on lookup
        const c = M.catalogue[id] || M.lookupOnly[id];
        return json({ courses: c ? [c] : [], warnings: [] });
      }
      return json({ exception: 'invalid_parameter_exception', errorcode: 'invalidparameter', message: 'Invalid field name' });
    }
    if (fn === F.enrolled) return enrolledAnswer(Number(form.get('courseid')), opts, json, res);
    return json({ exception: 'moodle_exception', errorcode: 'unexpected', message: 'Unexpected function in this fake' });
  });
}
const sockets = new Set();
const track = (s) => { sockets.add(s); s.on('close', () => sockets.delete(s)); };

// ------------------------------------------------------------------ PHP servers
const procs = [];
function startPhp(port, allowed) {
  const p = spawn(PHP, ['-S', `127.0.0.1:${port}`, '-t', 'public', 'public/index.php'], {
    cwd: API, env: { ...process.env, LMS_INTEGRATION_ALLOWED: allowed ? 'true' : 'false', LMS_TIMEOUT_SECONDS: '2', LMS_REPORT_ATTEMPTS: '2', LMS_REPORT_RETRY_DELAY_MS: '200', LMS_INSPECT_PAGE_SIZE: String(PAGE) },
    stdio: 'ignore', windowsHide: true,
  });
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
const stripVolatile = (o) => JSON.parse(JSON.stringify(o, (k, v) => (/^(generatedAt|asOf|serverTime|now)$/i.test(k) ? undefined : v)));

(async () => {
  console.log(`Stage L4 Moodle courses and enrolment safety (DB ${DB}; fake Moodle only)`);
  const server = http.createServer(handler);
  server.on('connection', track);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const SITE = `http://127.0.0.1:${server.address().port}/ok`;
  siteUrl = SITE;
  // Fresh Moodle state on the throwaway DB, and three suite-owned platform courses (removed at the end).
  sql('DELETE FROM lms_moodle_settings');
  sql('UPDATE lms_moodle_capabilities SET enabled = 0, enabled_at = NULL, enabled_by = NULL, token_encrypted = NULL, token_last4 = NULL, token_updated_at = NULL, last_test_at = NULL, last_test_ok = NULL, last_test_message = NULL, missing_functions = NULL, excess_functions = NULL, token_state = NULL, account_username = NULL, account_userid = NULL, account_is_admin = NULL, site_release = NULL, site_functions = NULL, last_test_errorcode = NULL, last_checks = NULL');
  sql('DELETE FROM lms_moodle_course_map');
  sql('DELETE FROM lms_moodle_courses');
  sql('UPDATE lms_moodle_course_settings SET visibility_confirmed_at = NULL, visibility_confirmed_by = NULL, visibility_site_url = NULL, visibility_token_ref = NULL, catalogue_refreshed_at = NULL, catalogue_refresh_ok = NULL, catalogue_message = NULL, catalogue_success_at = NULL, catalogue_courses = NULL');
  sql("DELETE FROM courses WHERE code LIKE 'L4TEST-%'");
  for (const [n, t] of [[1, 'NEBOSH IGC (L4 test)'], [2, 'IOSH Managing Safely (L4 test)'], [3, 'OTHM Diploma (L4 test)']]) {
    sql(`INSERT INTO courses (uuid, code, title, slug, status) VALUES (UUID(), 'L4TEST-${n}', '${t}', 'l4test-${n}', 'published')`);
  }
  const P = Object.fromEntries(rows("SELECT code, id FROM courses WHERE code LIKE 'L4TEST-%'").map(([c, id]) => [c.slice(-1), Number(id)]));
  const courseIdsBefore = sql('SELECT GROUP_CONCAT(id ORDER BY id) FROM courses');
  let checksBefore = {};
  const logStart = Number(sql('SELECT IFNULL(MAX(id), 0) FROM lms_sync_log'));
  const auditStart = Number(sql('SELECT IFNULL(MAX(id), 0) FROM user_activity_logs'));
  startPhp(PORT_ON, true);
  startPhp(PORT_OFF, false);
  startPhp(PORT_ON2, true);
  try {
    await waitFor(PORT_ON); await waitFor(PORT_OFF); await waitFor(PORT_ON2);
    const fx = JSON.parse(execFileSync(PHP, [path.join(ROOT, 'scripts/moodle-l1-fixtures.php'), 'setup'], { cwd: ROOT, encoding: 'utf8' }));
    const SA = fx.superAdmin, ADMIN = fx.admin, AGENT = fx.agent;
    checksBefore = platformChecksums(); // after the fixture accounts exist (they are removed at teardown)
    const ON = (m, p, w, b) => api(PORT_ON, m, p, w, b), OFF = (m, p, w, b) => api(PORT_OFF, m, p, w, b), ON2 = (m, p, w, b) => api(PORT_ON2, m, p, w, b);
    const view = async () => (await ON('GET', '/api/lms/moodle/courses', SA)).json?.data;
    const refresh = (port = PORT_ON) => api(port, 'POST', '/api/lms/moodle/courses/catalogue/refresh', SA);
    const inspect = (moodleUserId, moodleCourseId, port = PORT_ON) => api(port, 'POST', '/api/lms/moodle/courses/inspect', SA, { moodleUserId, moodleCourseId });
    const mapTo = (platformCourseId, moodleCourseId, note) => ON('POST', '/api/lms/moodle/courses/mappings', SA, { platformCourseId, moodleCourseId, ...(note ? { note } : {}) });
    const putMap = (id, b) => ON('PUT', `/api/lms/moodle/courses/mappings/${id}`, SA, b);
    const catalogueCount = () => Number(sql('SELECT COUNT(*) FROM lms_moodle_courses WHERE present = 1'));
    const enableCap = async (token) => {
      await ON('PUT', '/api/lms/moodle/capabilities/course_enrolment', SA, { token });
      const t = await ON('POST', '/api/lms/moodle/capabilities/course_enrolment/test', SA);
      const e = await ON('PUT', '/api/lms/moodle/capabilities/course_enrolment', SA, { enabled: true });
      return { t, e };
    };

    // ---------------------------------------------------------- defaults
    let v = await view();
    check('defaults: Course enrolment OFF and not usable; empty catalogue, no mappings, no ownership, visibility not confirmed', v && v.capability.enabled === false && v.capability.canUse === false
      && v.catalogue.courses === 0 && v.mappings.length === 0 && v.ownership.owned === 0 && v.inspection.visibility.confirmed === false, JSON.stringify(v?.capability));
    check('defaults: all five capabilities OFF', rows('SELECT enabled FROM lms_moodle_capabilities').every(([x]) => x === '0') && sql('SELECT COUNT(*) FROM lms_moodle_capabilities') === '5');
    check('the three suite platform courses are offered for mapping', [P[1], P[2], P[3]].every((id) => v.platformCourses.some((c) => c.id === id && c.mappingId === null)));

    // ---------------------------------------------------------- Super Admin only
    const routes = [
      ['GET', '/api/lms/moodle/courses'], ['GET', '/api/lms/moodle/courses/catalogue'], ['POST', '/api/lms/moodle/courses/catalogue/refresh'],
      ['POST', '/api/lms/moodle/courses/catalogue/lookup', { moodleCourseId: 101 }], ['POST', '/api/lms/moodle/courses/mappings', { platformCourseId: P[1], moodleCourseId: 101 }],
      ['PUT', '/api/lms/moodle/courses/mappings/1', { active: false }], ['PUT', '/api/lms/moodle/courses/inspection', { participantVisibilityConfirmed: true }],
      ['POST', '/api/lms/moodle/courses/inspect', { moodleUserId: U.active, moodleCourseId: 101 }],
    ];
    const anon = [];
    for (const [m, p, b] of routes) anon.push((await ON(m, p, null, b)).status);
    check('unauthenticated: every Moodle courses route refused (401)', anon.every((s) => s === 401), anon.join(','));
    for (const [label, who] of [['staff Admin', ADMIN], ['Sales Agent', AGENT]]) {
      const got = [];
      for (const [m, p, b] of routes) got.push((await ON(m, p, who, b)).status);
      check(`${label}: every Moodle courses route refused (403), including enrolment inspection and the catalogue`, got.every((s) => s === 403), got.join(','));
    }
    const agentLog = await ON('GET', '/api/lms/log', AGENT);
    check('Sales Agent: the LMS synchronisation log stays refused (403)', agentLog.status === 403, agentLog.status);
    const noCsrf = { token: SA.token };
    const nc = [];
    for (const [m, p, b] of routes.filter(([m]) => m !== 'GET')) nc.push((await ON(m, p, noCsrf, b)).status);
    check('Super Admin without the CSRF token: every change refused (419)', nc.every((s) => s === 419), nc.join(','));
    check('refused requests changed nothing and sent nothing to Moodle', seen.length === 0 && sql('SELECT COUNT(*) FROM lms_moodle_course_map') === '0' && sql('SELECT COUNT(visibility_confirmed_at) FROM lms_moodle_course_settings') === '0');

    // ---------------------------------------------------------- gates: nothing is sent until every lock is open
    let n0 = seen.length;
    let r = await api(PORT_OFF, 'POST', '/api/lms/moodle/courses/catalogue/refresh', SA);
    let i = await api(PORT_OFF, 'POST', '/api/lms/moodle/courses/inspect', SA, { moodleUserId: U.active, moodleCourseId: 101 });
    check('LMS_INTEGRATION_ALLOWED=false: refresh not started, inspection UNKNOWN (not started), nothing sent', r.json?.data?.started === false && /LMS_INTEGRATION_ALLOWED/.test(r.json.data.message)
      && i.json?.data?.status === 'UNKNOWN' && i.json.data.started === false && i.json.data.mayEnrol === false && seen.length === n0, r.json?.data?.message);
    await ON('PUT', '/api/lms/moodle/connection', SA, { baseUrl: SITE, token: T.enrol });
    const ct = await ON('POST', '/api/lms/moodle/test', SA);
    n0 = seen.length;
    r = await refresh();
    i = await inspect(U.active, 101);
    check('connection test passed but the capability is OFF: refresh not started, inspection UNKNOWN, nothing sent', ct.json?.data?.ok === true && r.json.data.started === false
      && /Switch on the Course enrolment capability/.test(r.json.data.message) && i.json.data.status === 'UNKNOWN' && seen.length === n0, r.json?.data?.message);
    // A token without core_course_get_courses_by_field passes the (unchanged) L2 capability test but L4 refuses to use it.
    let en = await enableCap(T.nocourse);
    n0 = seen.length;
    r = await refresh();
    v = await view();
    check('token without core_course_get_courses_by_field: capability test passes (L2 unchanged) but the catalogue is refused, nothing sent',
      en.t.json?.data?.ok === true && en.e.status === 200 && r.json.data.started === false && /core_course_get_courses_by_field/.test(r.json.data.message) && seen.length === n0
      && v.capability.missingFunctions.includes(F.courses), r.json?.data?.message);
    en = await enableCap(T.enrol);
    check('Course enrolment capability: own test passed and switched on (throwaway DB only)', en.t.json?.data?.ok === true && en.e.status === 200 && (await view()).capability.canUse === true, JSON.stringify(en.t.json?.data?.message));

    // ---------------------------------------------------------- catalogue
    n0 = seen.length;
    r = await refresh();
    const calls = seen.slice(n0);
    check('catalogue refresh: one read-only request (core_course_get_courses_by_field, no field)', r.json?.data?.ok === true && calls.length === 1 && calls[0].fn === F.courses && calls[0].field === null, JSON.stringify(r.json?.data));
    check('catalogue: every course stored except the site front page (12 courses)', r.json.data.courses === 12 && catalogueCount() === 12 && sql('SELECT COUNT(*) FROM lms_moodle_courses WHERE moodle_course_id = 1') === '0', r.json.data.courses);
    const cols = rows("SELECT column_name FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = 'lms_moodle_courses' ORDER BY ordinal_position").map(([c]) => c);
    check('catalogue copy holds only id, names, category, visibility, dates (and bookkeeping): no summary, contacts or files',
      JSON.stringify(cols) === JSON.stringify(['moodle_course_id', 'fullname', 'shortname', 'category_id', 'category_name', 'visible', 'start_date', 'end_date', 'details_verified', 'present', 'first_seen_at', 'last_seen_at'])
      && !/Teacher Person|teacher\.person/.test(sql("SELECT GROUP_CONCAT(CONCAT_WS('|', fullname, shortname, category_name)) FROM lms_moodle_courses")), cols.join());
    let cat = (await ON('GET', '/api/lms/moodle/courses/catalogue', SA)).json?.data;
    const st = Object.fromEntries((cat?.items || []).map((c) => [c.id, c.state]));
    check('catalogue states: hidden, ended, unverified (public info only) and available told apart', st[103] === 'hidden' && st[104] === 'ended' && st[105] === 'unverified' && st[101] === 'available' && st[106] === 'available', JSON.stringify(st));
    cat = (await ON('GET', '/api/lms/moodle/courses/catalogue?q=NEBOSH', SA)).json?.data;
    const avail = (await ON('GET', '/api/lms/moodle/courses/catalogue?available=1', SA)).json?.data;
    check('catalogue search by name; "available only" leaves out hidden, ended and unverified courses', cat.items.length === 1 && cat.items[0].id === 101
      && avail.items.every((c) => c.state === 'available') && !avail.items.some((c) => [103, 104, 105].includes(c.id)) && avail.total === 9, `${cat.items.length} / ${avail.total}`);
    check('catalogue responses carry no teacher names or course summaries', bodies.filter((b) => b.includes('"items"')).every((b) => noPersonal(b) && !b.includes('"summary"') && !b.includes('"contacts"')));
    // failures keep the previous catalogue
    for (const [mode, label] of [['malformed', 'malformed answer'], ['error', 'Moodle HTTP-200 error (nopermissions)'], ['empty', 'empty answer'], ['hang', 'timeout (retried)']]) {
      M.catalogueMode = mode;
      const before = seen.length;
      r = await refresh();
      v = await view();
      const tries = seen.slice(before).length;
      check(`catalogue refresh with a ${label}: failed, previous catalogue kept`, r.json?.data?.ok === false && r.json.data.started === true && /previous catalogue is kept/.test(r.json.data.message)
        && catalogueCount() === 12 && v.catalogue.ok === false && (mode !== 'hang' || tries === 2) && (mode === 'hang' || tries === 1), `${r.json?.data?.message} (${tries} requests)`);
    }
    M.catalogueMode = 'ok';
    // one refresh at a time
    M.catalogueDelay = 1500;
    const [ra, rb] = await Promise.all([refresh(PORT_ON), sleep(300).then(() => refresh(PORT_ON2))]);
    M.catalogueDelay = 0;
    check('overlapping catalogue refreshes: the second is refused (409) while the first runs', [ra.status, rb.status].sort().join() === '200,409' && [ra, rb].some((x) => x.json?.code === 'refresh_running' || x.json?.errorCode === 'refresh_running' || /already running/.test(x.json?.message || '')), `${ra.status}/${rb.status}`);
    // lookup by id
    r = await ON('POST', '/api/lms/moodle/courses/catalogue/lookup', SA, { moodleCourseId: 120 });
    check('lookup: a course not in the copy is read live from Moodle and added', r.status === 200 && r.json.data.course.id === 120 && r.json.data.course.state === 'available' && catalogueCount() === 13, r.status);
    r = await ON('POST', '/api/lms/moodle/courses/catalogue/lookup', SA, { moodleCourseId: 999 });
    const r2 = await ON('POST', '/api/lms/moodle/courses/catalogue/lookup', SA, { moodleCourseId: 'abc' });
    check('lookup: a course Moodle does not return is refused (422), never invented; a non-number is refused', r.status === 422 && r2.status === 422 && sql('SELECT COUNT(*) FROM lms_moodle_courses WHERE moodle_course_id = 999') === '0', `${r.status}/${r2.status}`);
    r = await ON('POST', '/api/lms/moodle/courses/catalogue/lookup', SA, { moodleCourseId: 109 });
    check('lookup: Moodle timing out (after a retry) is a clear 409, nothing stored', r.status === 409 && /did not answer in time/.test(r.json?.message || '') && sql('SELECT COUNT(*) FROM lms_moodle_courses WHERE moodle_course_id = 109') === '0', r.json?.message);

    // ---------------------------------------------------------- mapping
    n0 = seen.length;
    r = await mapTo(P[1], 101, 'Main IGC course');
    const m1 = r.json?.data?.mapping;
    check('mapping created after a live check in Moodle (201); created by the Super Admin, with time', r.status === 201 && m1.status === 'active' && m1.moodleCourse.id === 101 && m1.createdBy && m1.createdAt
      && seen.slice(n0).some((c) => c.fn === F.courses && c.field === 'id' && c.value === '101'), r.text.slice(0, 200));
    check('the mapping history records its creation', m1.history.length === 1 && m1.history[0].action === 'created' && m1.history[0].to === 101 && sql(`SELECT COUNT(*) FROM lms_moodle_course_map_events WHERE mapping_id = ${m1.id}`) === '1');
    r = await mapTo(P[1], 102);
    check('duplicate prevented: a platform course already mapped cannot be mapped again (409)', r.status === 409 && /already mapped/.test(r.json?.message || ''), r.json?.message);
    r = await mapTo(P[2], 101);
    check('duplicate prevented: a Moodle course already actively mapped cannot be mapped to a second platform course (409)', r.status === 409 && /already mapped to L4TEST-1/.test(r.json?.message || ''), r.json?.message);
    for (const [cid, word] of [[103, 'hidden'], [104, 'ended'], [105, "can't be confirmed as active"]]) {
      r = await mapTo(P[2], cid);
      check(`inactive course rejected: Moodle course ${cid} (${word}) cannot be mapped (422)`, r.status === 422 && r.json?.message.includes(word) && sql(`SELECT COUNT(*) FROM lms_moodle_course_map WHERE moodle_course_id = ${cid}`) === '0', r.json?.message);
    }
    n0 = seen.length;
    r = await mapTo(P[2], 555);
    check('a Moodle course ID never seen from Moodle is refused before contacting Moodle (no invented IDs)', r.status === 422 && /only accepted from Moodle/.test(r.json?.message || '') && seen.length === n0, r.json?.message);
    // The copy says 102 is available, but it was hidden in Moodle since: the live check catches it.
    M.catalogue[102] = { ...M.catalogue[102], visible: 0 };
    r = await mapTo(P[2], 102);
    check('live check: a course hidden in Moodle since the last refresh is refused, and the copy is updated', r.status === 422 && /hidden/.test(r.json?.message || '') && sql('SELECT visible FROM lms_moodle_courses WHERE moodle_course_id = 102') === '0', r.json?.message);
    M.catalogue[102] = { ...M.catalogue[102], visible: 1 };
    M.down = true;
    r = await mapTo(P[2], 106);
    M.down = false;
    check('Moodle unreachable during mapping: refused (409), nothing stored', r.status === 409 && sql(`SELECT COUNT(*) FROM lms_moodle_course_map WHERE platform_course_id = ${P[2]}`) === '0', r.json?.message);
    r = await mapTo(P[2], 106);
    const m2 = r.json?.data?.mapping;
    check('second mapping created', r.status === 201 && m2.moodleCourse.id === 106);
    r = await putMap(m1.id, { moodleCourseId: 102 });
    check('mapping update: Moodle course changed after a live check; who and when recorded; history "changed 101 → 102"', r.status === 200 && r.json.data.mapping.moodleCourse.id === 102 && r.json.data.mapping.updatedBy && r.json.data.mapping.updatedAt
      && r.json.data.mapping.history.some((h) => h.action === 'changed' && h.from === 101 && h.to === 102), r.text.slice(0, 200));
    r = await putMap(m1.id, { moodleCourseId: 106 });
    check('mapping update to a Moodle course used by another active mapping: refused (409)', r.status === 409, r.status);
    n0 = seen.length;
    r = await putMap(m1.id, { active: false });
    const d1 = r.json?.data?.mapping;
    check('mapping deactivated without contacting Moodle; who and when recorded', r.status === 200 && d1.status === 'inactive' && d1.deactivatedBy && d1.deactivatedAt && seen.length === n0
      && sql(`SELECT IFNULL(active_moodle_course_id, 'null') FROM lms_moodle_course_map WHERE id = ${m1.id}`) === 'null', r.text.slice(0, 200));
    r = await mapTo(P[3], 102);
    check('a Moodle course freed by a deactivated mapping can be mapped again', r.status === 201, r.status);
    r = await putMap(m1.id, { active: true });
    check('reactivation onto a Moodle course now used by another active mapping: refused (409)', r.status === 409, r.status);
    r = await putMap(m1.id, { active: true, moodleCourseId: 101 });
    check('reactivated with another Moodle course after a live check (history: changed + reactivated)', r.status === 200 && r.json.data.mapping.status === 'active' && r.json.data.mapping.moodleCourse.id === 101
      && ['changed', 'reactivated'].every((a) => r.json.data.mapping.history.some((h) => h.action === a)), r.text.slice(0, 200));
    r = await putMap(m1.id, { active: false, moodleCourseId: 104 });
    const r3 = await putMap(999999, { active: false });
    check('invalid mapping updates refused (deactivate + change together 422; unknown mapping 404)', r.status === 422 && r3.status === 404, `${r.status}/${r3.status}`);
    check('database: one row per platform course, one active mapping per Moodle course', sql("SELECT COUNT(*) FROM (SELECT platform_course_id FROM lms_moodle_course_map GROUP BY platform_course_id HAVING COUNT(*) > 1) x") === '0'
      && sql("SELECT COUNT(*) FROM (SELECT moodle_course_id FROM lms_moodle_course_map WHERE status = 'active' GROUP BY moodle_course_id HAVING COUNT(*) > 1) x") === '0');
    let dbRefused = false;
    try { sql(`INSERT INTO lms_moodle_course_map (platform_course_id, moodle_course_id, status, active_moodle_course_id, verified_at, created_at) VALUES (${P[2]}, 101, 'active', 101, NOW(), NOW())`); } catch { dbRefused = true; }
    let chkRefused = false;
    try { sql(`UPDATE lms_moodle_course_map SET active_moodle_course_id = NULL WHERE id = ${m2.id}`); } catch { chkRefused = true; }
    check('the database itself refuses a duplicate mapping and an active mapping without its active key', dbRefused && chkRefused, `duplicate refused: ${dbRefused}, active without key refused: ${chkRefused}`);
    check('TST Platform course IDs unchanged', sql('SELECT GROUP_CONCAT(id ORDER BY id) FROM courses') === courseIdsBefore);
    v = await view();
    check('mapping list shows status, Moodle state, who and when', v.mappings.length === 3 && v.mappings.every((m) => m.createdBy && m.createdAt && m.moodleCourse.state === 'available' && ['active', 'inactive'].includes(m.status)));

    // ---------------------------------------------------------- enrolment inspection
    const res = async (uid, cid) => (await inspect(uid, cid)).json?.data;
    let x = await res(U.active, 101);
    check('existing ACTIVE enrolment: EXISTING (active), enrolment blocked', x?.status === 'EXISTING' && x.state === 'active' && x.mayEnrol === false && x.verified === true, JSON.stringify(x?.message));
    x = await res(U.absent, 101);
    check('user not listed but participant visibility NOT confirmed: UNKNOWN with a warning, blocked', x.status === 'UNKNOWN' && x.mayEnrol === false && /could not be fully verified/.test(x.warning || '')
      && x.checks.find((c) => c.id === 'visibility').status === 'fail', x.message);
    r = await ON('PUT', '/api/lms/moodle/courses/inspection', SA, { participantVisibilityConfirmed: true });
    check('participant visibility confirmed by the Super Admin (tied to the site and token)', r.status === 200 && r.json.data.inspection.visibility.confirmed === true && r.json.data.inspection.visibility.by
      && sql('SELECT COUNT(*) FROM lms_moodle_course_settings WHERE visibility_site_url IS NOT NULL AND visibility_token_ref IS NOT NULL') === '1');
    n0 = seen.length;
    x = await res(U.absent, 101);
    const pages = seen.slice(n0).filter((c) => c.fn === F.enrolled);
    check('NOT_FOUND: both participant lists read completely (paged with overlaps) and consistent; the only status that would allow a later enrolment',
      x.status === 'NOT_FOUND' && x.mayEnrol === true && x.verified === true && x.checks.every((c) => ['pass', 'info', 'skip'].includes(c.status)) && pages.length >= 10
      && pages.every((c) => c.opts.userfields === 'id' && c.opts.sortby === 'id' && c.opts.sortdirection === 'ASC' && Number(c.opts.limitnumber) === PAGE), `${x.status} with ${pages.length} pages`);
    x = await res(U.suspended, 101);
    check('suspended enrolment: EXISTING (not active), blocked — never reactivated', x.status === 'EXISTING' && x.state === 'not_active' && x.mayEnrol === false, x.message);
    x = await res(U.expired, 101);
    check('expired enrolment: EXISTING (not active), blocked', x.status === 'EXISTING' && x.state === 'not_active' && x.mayEnrol === false, x.message);
    x = await res(U.multiple, 101);
    check('multiple enrolment records (one active, one suspended): EXISTING (active), counted once', x.status === 'EXISTING' && x.state === 'active', x.message);
    x = await res(U.absent, 102);
    check('incomplete participant list (participants hidden from the account): UNKNOWN, blocked', x.status === 'UNKNOWN' && x.mayEnrol === false && x.checks.find((c) => c.id === 'all_states').status === 'fail', x.message);
    x = await res(U.hiddenVisible, 102);
    check('incomplete list but the user IS listed: EXISTING (positive evidence still blocks)', x.status === 'EXISTING', x.message);
    x = await res(U.absent, 106);
    check('empty course, visibility confirmed: NOT_FOUND', x.status === 'NOT_FOUND', x.message);
    x = await res(U.absent, 107);
    check('separate-groups course listing nobody: UNKNOWN even when confirmed', x.status === 'UNKNOWN', x.message);
    x = await res(U.absent, 110);
    check('Moodle permission failure (nopermissions): UNKNOWN with a permission message', x.status === 'UNKNOWN' && /lack of permission \(nopermissions\)/.test(x.message), x.message);
    x = await res(U.absent, 111);
    check('Moodle timeout (retried once): UNKNOWN, blocked', x.status === 'UNKNOWN' && x.retries >= 1 && /did not answer in time/.test(x.message), `${x.message} (retries ${x.retries})`);
    x = await res(U.absent, 114);
    check('a timeout followed by a good answer: the retry recovers and the check completes (NOT_FOUND)', x.status === 'NOT_FOUND' && x.retries === 1, `${x.status} (retries ${x.retries})`);
    M.enrolledCalls[112] = 0;
    x = await res(U.absent, 112);
    check('participant list changing while being read: UNKNOWN', x.status === 'UNKNOWN' && /changed while it was being read/.test(x.message), x.message);
    x = await res(U.absent, 113);
    check('malformed participant list: UNKNOWN', x.status === 'UNKNOWN' && /malformed/.test(x.message), x.message);
    x = await res(U.absent, 998);
    check('course Moodle does not return: UNKNOWN, participant lists not read', x.status === 'UNKNOWN' && x.checks.find((c) => c.id === 'course').status === 'fail' && x.checks.find((c) => c.id === 'all_states').status === 'skip', x.message);
    r = await inspect(U.absent, 1);
    const r4 = await inspect('abc', 101);
    const r5 = await inspect(0, 101);
    check('invalid inspection input refused (site front page, non-number, zero: 422)', r.status === 422 && r4.status === 422 && r5.status === 422, [r.status, r4.status, r5.status].join());
    // A changed token voids the confirmation.
    await ON('PUT', '/api/lms/moodle/capabilities/course_enrolment', SA, { token: T.enrol });
    v = await view();
    x = await res(U.absent, 101);
    check('re-saving the capability token switches it off; inspection UNKNOWN (not started)', v.capability.enabled === false && x.status === 'UNKNOWN' && x.started === false);
    en = await enableCap(T.enrol);
    v = await view();
    x = await res(U.absent, 101);
    check('the visibility confirmation lapses with the token: shown as lapsed, NOT_FOUND no longer given', v.inspection.visibility.confirmed === false && v.inspection.visibility.lapsed === true && x.status === 'UNKNOWN', `${v.inspection.visibility.lapsed} ${x.status}`);
    await ON('PUT', '/api/lms/moodle/courses/inspection', SA, { participantVisibilityConfirmed: true });
    x = await res(U.absent, 101);
    check('confirmed again for the new token: NOT_FOUND', x.status === 'NOT_FOUND');

    // ---------------------------------------------------------- ownership
    x = await res(U.active, 101);
    check('an existing Moodle enrolment is never treated as platform-created (no ownership record, none written)', x.platformOwned === false && x.ownershipId === null
      && x.checks.find((c) => c.id === 'ownership')?.message.includes('not created by the TST Platform') && sql('SELECT COUNT(*) FROM lms_moodle_enrolment_ownership') === '0');
    const own = JSON.parse(execFileSync(PHP, [path.join(ROOT, 'scripts/moodle-ownership-check-l4.php')], { cwd: ROOT, encoding: 'utf8' }));
    for (const o of own) check('ownership: ' + o.name, o.ok === true, o.detail);
    check('ownership checks rolled back: the ownership table is empty again', sql('SELECT COUNT(*) FROM lms_moodle_enrolment_ownership') === '0' && sql("SELECT COUNT(*) FROM students WHERE student_code LIKE 'L4OWN%'") === '0');

    // ---------------------------------------------------------- nothing written to Moodle, platform untouched
    const fns = [...new Set(seen.map((c) => c.fn))];
    check('only read-only functions reached the fake Moodle: no account creation, no enrolment, no unenrolment', fns.every((f) => [F.site, F.userCourses, F.courses, F.enrolled].includes(f))
      && !seen.some((c) => /enrol_manual|create_users|update_users|delete_users|unenrol|submit_user_enrolment/.test(c.fn || '')), fns.join());
    const checksAfter = platformChecksums();
    const changed = Object.keys(checksBefore).filter((t) => checksBefore[t] !== checksAfter[t]);
    check('every platform table (courses, students, enrolments, orders, KPI data…) unchanged by the suite', changed.length === 0, changed.join());
    const a1 = await ON('GET', '/api/analytics', SA);
    const a2 = await ON('GET', '/api/analytics/dashboard', SA);
    check('platform analytics carry no Moodle data', a1.status === 200 && a2.status === 200 && !/moodle/i.test(JSON.stringify(stripVolatile(a1.json))) && !/moodle/i.test(JSON.stringify(stripVolatile(a2.json))));

    // ---------------------------------------------------------- logs and responses: no secrets, no personal data
    const logs = sql(`SELECT CONCAT_WS('|', operation, capability, operation_key, entity_id, message, lms_errorcode) FROM lms_sync_log WHERE id > ${logStart}`);
    const audit = sql(`SELECT CONCAT_WS('|', action, description, metadata) FROM user_activity_logs WHERE id > ${auditStart} AND action LIKE 'lms.moodle%'`);
    check('inspections logged with the Moodle course and status only', /enrolment_inspection\|course_enrolment\|course_enrolment\|Moodle course 101: NOT_FOUND\./.test(logs) && /lms\.moodle_enrolment_inspected/.test(audit), logs.split('\n').length);
    const targetIds = Object.values(U).map(String);
    check('no Moodle user ID in any log or audit entry', !targetIds.some((id) => logs.includes(id) || audit.includes(id)) && !/8000\d|8001\d/.test(logs + audit));
    check('no token in any response, log or audit entry', noSecret(bodies.join('\n')) && noSecret(logs) && noSecret(audit));
    check('no learner or teacher name or email, no service-account name in any response, log or audit entry', noPersonal(bodies.join('\n')) && noPersonal(logs) && noPersonal(audit) && !(logs + audit).includes('ws_enrol'));
    const inspectBodies = bodies.filter((b) => b.includes('"mayEnrol"'));
    // The course object carries the Moodle COURSE fullname/shortname: take it out before looking for user-record fields.
    const leaky = inspectBodies.filter((b) => /8000[1-9]|8001\d/.test(b) || /"(ids|users|username|email|fullname|firstname|lastname)"/.test(b.replace(/"course":\{[^{}]*\}/g, '')));
    check('inspection responses never list participants (no other participant id, no user records)', inspectBodies.length >= 20 && leaky.length === 0,
      `${inspectBodies.length} inspection responses, ${leaky.length} with a participant id or user field${leaky.length ? ': ' + leaky[0].replace(/"(fullname|shortname)":"[^"]*"/g, '"$1":"…"').slice(0, 220) : ''}`);
    check("Moodle's debuginfo is not stored", !/debug/i.test(logs + audit));

    // ---------------------------------------------------------- switched off again
    const off = await ON('PUT', '/api/lms/moodle/capabilities/course_enrolment', SA, { enabled: false });
    n0 = seen.length;
    r = await refresh();
    x = await res(U.absent, 101);
    v = await view();
    check('capability switched off again: nothing sent, inspection UNKNOWN; catalogue copy and mappings still viewable', off.status === 200 && r.json.data.started === false && x.status === 'UNKNOWN' && seen.length === n0 && v.catalogue.courses === 13 && v.mappings.length === 3);
    check('all five capabilities OFF at the end', rows('SELECT enabled FROM lms_moodle_capabilities').every(([e]) => e === '0'));
    const g = await ON('GET', '/api/lms/moodle', SA);
    const capsView = Object.fromEntries((g.json?.data?.capabilities || []).map((c) => [c.key, c]));
    check('the L1–L3 Moodle view keeps its shape; Course enrolment is now marked "in use" (read-only)', g.status === 200 && ['integrationAllowed', 'encryptionReady', 'connection', 'capabilities', 'lastSync', 'errors', 'health', 'retention'].every((k) => k in g.json.data)
      && capsView.course_enrolment.inUse === true && capsView.kpi_reporting.inUse === true && capsView.learner_lookup.inUse === false && /read-only enrolment inspection/.test(capsView.course_enrolment.description));
  } catch (err) {
    check('suite ran to completion', false, err.stack || err.message);
  } finally {
    try { execFileSync(PHP, [path.join(ROOT, 'scripts/moodle-l1-fixtures.php'), 'teardown'], { cwd: ROOT, encoding: 'utf8' }); } catch { /* best effort */ }
    try { sql('UPDATE lms_moodle_capabilities SET enabled = 0, enabled_at = NULL, enabled_by = NULL'); } catch { /* best effort */ }
    try { sql("DELETE FROM courses WHERE code LIKE 'L4TEST-%'"); } catch { /* best effort */ }
    for (const p of procs) { try { p.kill(); } catch { /* gone */ } }
    for (const s of sockets) s.destroy();
    server.close();
  }
  const out = path.join(ROOT, process.env.MOODLE_L4_RESULTS || 'docs/architecture/phase-l4-moodle-courses-results.json');
  fs.writeFileSync(out, JSON.stringify({ stage: 'L4', suite: 'test-moodle-courses-l4', db: DB, ranAt: new Date().toISOString(), pass, fail, results }, null, 2));
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
