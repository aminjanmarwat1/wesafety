/**
 * Stage L3 — Moodle read-only reporting (Moodle Analytics): API end to end, on a THROWAWAY test database, against a
 * FAKE Moodle on loopback that answers core_reportbuilder_retrieve_report with the Moodle 5.0 structure. No real Moodle
 * is ever contacted, no account or enrolment function is ever called. The suite switches the KPI reporting capability
 * on only in its throwaway database (needed to sync) and switches it off again at the end.
 *   DB_DATABASE=tst_… APP_ENV=testing (+ DB_* and key variables of the test stack) node scripts/test-moodle-reporting-l3.cjs
 * Starts PHP API servers 8451 and 8453 (LMS_INTEGRATION_ALLOWED=true, same DB: for the overlap check) and 8452 (false).
 * Fixture accounts come from scripts/moodle-l1-fixtures.php (session tokens stay in memory).
 * Writes docs/architecture/phase-l3-moodle-reporting-results.json.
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
const PORT_ON = 8451, PORT_OFF = 8452, PORT_ON2 = 8453;

// Made-up tokens (never real).
const T = {
  kpi: 'l3KpiToken0123456789abcdefABCDEFgh',
  noretrieve: 'l3NoRetrieveToken0123456789abcdef',
  noperm: 'l3NoPermToken0123456789abcdefABCD',
};
const SECRETS = Object.values(T);
// Personal data a wrongly built report (202) or Moodle's report details (modifiedby) would carry: must never be kept.
const PERSONAL = ['Nguyen Van A', 'Tran Thi B', 'Le Van C', 'a.learner@example.invalid', 'b.learner@example.invalid', 'c.learner@example.invalid', 'LMS Admin Person', 'lms.admin@lms.invalid', 'Service Account', 'service.account@lms.invalid'];

let pass = 0, fail = 0;
const results = [];
function check(name, ok, detail = '') {
  results.push({ name, result: ok ? 'PASS' : 'FAIL', detail: String(detail).slice(0, 300) });
  if (ok) { pass++; console.log('  PASS  ' + name); } else { fail++; console.log('  FAIL  ' + name + (detail ? '  -> ' + String(detail).slice(0, 300) : '')); }
}
const sql = (q) => execFileSync(MYSQL, ['-u', 'root', '-h', '127.0.0.1', '-N', '-B', DB, '-e', q], { encoding: 'utf8' }).trim();
const rows = (q) => { const out = sql(q); return out ? out.split(/\r?\n/).map((l) => l.split('\t')) : []; };
// Raw output (-r): batch mode escapes backslashes, which breaks stored JSON such as \" in a message.
const rawJson = (q) => execFileSync(MYSQL, ['-u', 'root', '-h', '127.0.0.1', '-N', '-B', '-r', DB, '-e', q], { encoding: 'utf8' }).trim().split(/\r?\n/).filter(Boolean).map((l) => JSON.parse(l));
const noSecret = (s) => !SECRETS.some((t) => String(s).includes(t));
const noPersonal = (s) => !PERSONAL.some((p) => String(s).includes(p));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ------------------------------------------------------------------ fake Moodle
const F = { site: 'core_webservice_get_site_info', list: 'core_reportbuilder_list_reports', retrieve: 'core_reportbuilder_retrieve_report' };
const USERS = 'core_user\\reportbuilder\\datasource\\users';
const COURSES = 'core_course\\reportbuilder\\datasource\\courses';
const PART = 'core_course\\reportbuilder\\datasource\\participants';
const PROFILES = {
  [T.kpi]: { username: 'ws_reports', userid: 201, fns: [F.site, F.list, F.retrieve] },
  [T.noretrieve]: { username: 'ws_list_only', userid: 202, fns: [F.site, F.list] },
  [T.noperm]: { username: 'ws_noperm', userid: 203, fns: [F.site, F.list, F.retrieve], noperm: true },
};
const state = { revoked: false, dropRetrieve: false, flaky: {} };
// Moodle 5.0 retrieve_report answer: {details: custom_report_details_exporter, data: {headers, rows[{columns}], totalrowcount}, warnings}
const details = (id, source) => ({ id, name: `TST KPI ${id}`, source, type: 0, uniquerows: false, conditiondata: '{}', settingsdata: null, contextid: 1,
  component: '', area: '', itemid: 0, usercreated: 2, timecreated: 1735000000, timemodified: 1735000000, usermodified: 2, sourcename: 'x', tags: [], customfields: { data: [] },
  modifiedby: { id: 2, email: 'lms.admin@lms.invalid', fullname: 'LMS Admin Person', fullnamedisplay: 'LMS Admin Person', profileimageurl: 'https://lms.invalid/pic.png' } });
const agg = (id, source, value, header = 'User ID (Count distinct)') => ({ details: details(id, source), data: { headers: [header], rows: [{ columns: [value] }], totalrowcount: 1 }, warnings: [] });
const REPORTS = {
  101: () => agg(101, USERS, 1250), 102: () => agg(102, USERS, 1200), 103: () => agg(103, USERS, 50),
  104: () => agg(104, COURSES, 32, 'Course ID (Count distinct)'), 105: () => agg(105, COURSES, 30), 106: () => agg(106, COURSES, 2),
  107: () => agg(107, PART, 4800, 'Enrolment (Count)'), 108: () => agg(108, PART, 0, 'Course completion (Count)'),
  201: () => ({ error: ['core_reportbuilder\\exception\\report_access_exception', 'errorreportview', 'You cannot view this report'] }),
  202: () => ({ details: details(202, USERS), data: { headers: ['Full name', 'Email address'], rows: [
    { columns: ['Nguyen Van A', 'a.learner@example.invalid'] }, { columns: ['Tran Thi B', 'b.learner@example.invalid'] }, { columns: ['Le Van C', 'c.learner@example.invalid'] }], totalrowcount: 3 }, warnings: [] }),
  203: () => ({ details: { id: 203, source: USERS }, warnings: [] }),
  204: () => agg(204, USERS, 32),
  205: () => ({ delay: 1500, body: agg(205, USERS, 1250) }),
  206: () => ({ hang: true }),
  207: () => ((state.flaky[207] = (state.flaky[207] || 0) + 1) === 1 ? { hang: true } : agg(207, USERS, 1250)),
  208: () => agg(208, USERS, '12.5'),
  209: () => ((state.flaky[209] = (state.flaky[209] || 0) + 1) === 1 ? { status: 502 } : agg(209, USERS, 1250)),
  210: () => ({ details: details(210, USERS), data: { headers: ['User ID (Count distinct)'], rows: [], totalrowcount: 0 }, warnings: [] }),
  211: () => agg(211, USERS, 60),
  299: () => ({ error: ['dml_missing_record_exception', 'invalidrecord', "Can't find data record in database table reportbuilder."] }),
};
const seen = [];
let siteUrl = '';
function handler(req, res) {
  const chunks = [];
  req.on('data', (c) => chunks.push(c));
  req.on('end', () => {
    const raw = Buffer.concat(chunks).toString('utf8');
    const form = new URLSearchParams(raw);
    const token = form.get('wstoken');
    const fn = form.get('wsfunction');
    seen.push({ url: req.url, method: req.method, type: req.headers['content-type'] || '', fn, token, raw, report: form.get('reportid'), at: Date.now() });
    const json = (b, status = 200) => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(b)); };
    const p = PROFILES[token];
    if (!p || (state.revoked && token === T.kpi)) return json({ exception: 'moodle_exception', errorcode: 'invalidtoken', message: 'Invalid token - token not found', debuginfo: 'debug ' + token });
    const fns = state.dropRetrieve && token === T.kpi ? p.fns.filter((f) => f !== F.retrieve) : p.fns;
    if (!fns.includes(fn)) return json({ exception: 'webservice_access_exception', errorcode: 'accessexception', message: 'Access control exception' });
    if (fn === F.site) {
      return json({ sitename: 'Fake TST LMS', siteurl: siteUrl, siteid: 1, username: p.username, firstname: 'Service', lastname: 'Account', fullname: 'Service Account',
        lang: 'en', userid: p.userid, userissiteadmin: false, release: '4.5.3 (Build: 20250303)', version: '2024100703', email: 'service.account@lms.invalid',
        functions: fns.map((name) => ({ name, version: '2024100700' })) });
    }
    if (fn === F.list) return p.noperm
      ? json({ exception: 'required_capability_exception', errorcode: 'nopermissions', message: 'Sorry, but you do not currently have permissions to do that (View custom reports).' })
      : json({ reports: [], warnings: [] });
    if (fn === F.retrieve) {
      const make = REPORTS[Number(form.get('reportid'))];
      if (!make) return json({ exception: 'dml_missing_record_exception', errorcode: 'invalidrecord', message: "Can't find data record in database table reportbuilder." });
      const r = make();
      if (r.hang) return; // never answers: the client times out
      if (r.status) { res.writeHead(r.status, { 'Content-Type': 'text/html' }); return res.end('<html>Bad gateway</html>'); }
      if (r.error) return json({ exception: r.error[0], errorcode: r.error[1], message: r.error[2], debuginfo: 'debug token ' + token });
      if (r.delay) return setTimeout(() => json(r.body), r.delay);
      return json(r);
    }
    return json({ exception: 'moodle_exception', errorcode: 'unexpected', message: 'Unexpected function in this fake' });
  });
}
const sockets = new Set();
const track = (s) => { sockets.add(s); s.on('close', () => sockets.delete(s)); };

// ------------------------------------------------------------------ PHP servers
const procs = [];
function startPhp(port, allowed) {
  const p = spawn(PHP, ['-S', `127.0.0.1:${port}`, '-t', 'public', 'public/index.php'], {
    cwd: API, env: { ...process.env, LMS_INTEGRATION_ALLOWED: allowed ? 'true' : 'false', LMS_TIMEOUT_SECONDS: '2', LMS_REPORT_ATTEMPTS: '2', LMS_REPORT_RETRY_DELAY_MS: '200' },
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
  const t0 = Date.now();
  const res = await fetch(`http://127.0.0.1:${port}${p}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await res.text();
  bodies.push(text);
  let json = null; try { json = JSON.parse(text); } catch { /* not json */ }
  return { status: res.status, json, text, ms: Date.now() - t0 };
}
// Platform tables a Moodle sync must never touch: everything except the LMS tables, the audit log and sessions.
function platformChecksums() {
  const tables = rows("SELECT table_name FROM information_schema.tables WHERE table_schema = DATABASE() AND table_type = 'BASE TABLE' AND table_name NOT LIKE 'lms\\_%' AND table_name NOT IN ('user_activity_logs', 'user_sessions', 'login_attempts', 'schema_migrations') ORDER BY table_name").map(([t]) => t);
  return Object.fromEntries(rows('CHECKSUM TABLE ' + tables.map((t) => '`' + t + '`').join(', ')).map(([t, c]) => [t.split('.').pop(), c]));
}
// Stage L7 (decision D12): `minutesAgo` ("5 minutes ago" in the dashboard's recent lists) is worked out from the clock
// when the answer is built, so it changes whenever a minute passes between two readings. It is ignored like the other
// time stamps; every substantive value (counts, totals, ids, statuses, amounts, the lists themselves) is still compared.
const stripVolatile = (o) => JSON.parse(JSON.stringify(o, (k, v) => (/^(generatedAt|asOf|serverTime|now|minutesAgo)$/i.test(k) ? undefined : v)));

(async () => {
  console.log(`Stage L3 Moodle read-only reporting (DB ${DB}; fake Moodle only)`);
  const server = http.createServer(handler);
  server.on('connection', track);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const SITE = `http://127.0.0.1:${server.address().port}/ok`;
  siteUrl = SITE;
  // Fresh Moodle state on the throwaway DB.
  sql('DELETE FROM lms_moodle_settings');
  sql('UPDATE lms_moodle_capabilities SET enabled = 0, enabled_at = NULL, enabled_by = NULL, token_encrypted = NULL, token_last4 = NULL, token_updated_at = NULL, last_test_at = NULL, last_test_ok = NULL, last_test_message = NULL, missing_functions = NULL, excess_functions = NULL, token_state = NULL, account_username = NULL, account_userid = NULL, account_is_admin = NULL, site_release = NULL, site_functions = NULL, last_test_errorcode = NULL, last_checks = NULL');
  sql('DELETE FROM lms_moodle_report_syncs');
  sql('UPDATE lms_moodle_report_metrics SET report_id = NULL, confirmed_at = NULL, confirmed_by = NULL');
  const logStart = Number(sql('SELECT IFNULL(MAX(id), 0) FROM lms_sync_log'));
  startPhp(PORT_ON, true);
  startPhp(PORT_OFF, false);
  startPhp(PORT_ON2, true);
  let fx;
  try {
    await waitFor(PORT_ON); await waitFor(PORT_OFF); await waitFor(PORT_ON2);
    fx = JSON.parse(execFileSync(PHP, [path.join(ROOT, 'scripts/moodle-l1-fixtures.php'), 'setup'], { cwd: ROOT, encoding: 'utf8' }));
    const SA = fx.superAdmin, ADMIN = fx.admin, AGENT = fx.agent;
    const ON = (m, p, w, b) => api(PORT_ON, m, p, w, b), OFF = (m, p, w, b) => api(PORT_OFF, m, p, w, b), ON2 = (m, p, w, b) => api(PORT_ON2, m, p, w, b);
    const view = async () => (await ON('GET', '/api/lms/moodle/reporting', SA)).json?.data;
    const metric = (snap, k) => (snap?.metrics || []).find((m) => m.key === k) || {};
    const last = (v, k) => (v?.lastSync?.metrics || []).find((m) => m.key === k) || {};
    const reports = (r) => ON('PUT', '/api/lms/moodle/reporting/reports', SA, r);
    const sync = () => ON('POST', '/api/lms/moodle/reporting/sync', SA);
    const caps = (r) => Object.fromEntries((r.json?.data?.capabilities || r.json?.data?.settings?.capabilities || []).map((c) => [c.key, c]));

    // ---------------------------------------------------------- defaults: OFF, nothing configured, no data
    let v = await view();
    check('KPI reporting capability is OFF by default; Sync Now unavailable; no snapshot', v?.capability?.enabled === false && v.canSync === false && v.snapshot === null && v.lastSync === null
      && sql("SELECT enabled FROM lms_moodle_capabilities WHERE capability = 'kpi_reporting'") === '0', JSON.stringify([v?.capability, v?.canSync]));
    check('eight Moodle metrics, none configured; source labelled "Moodle LMS"', v.reports.length === 8 && v.reports.every((r) => r.reportId === null) && v.source.label === 'Moodle LMS');

    // ---------------------------------------------------------- Super Admin only
    const routes = [['GET', '/api/lms/moodle/reporting'], ['PUT', '/api/lms/moodle/reporting/reports', { reports: { learners_total: 101 } }], ['POST', '/api/lms/moodle/reporting/sync']];
    const anon = [];
    for (const [m, p, b] of routes) anon.push((await ON(m, p, null, b)).status);
    check('unauthenticated: every reporting route refused (401)', anon.every((s) => s === 401), anon.join(','));
    for (const [label, who] of [['staff Admin', ADMIN], ['Sales Agent', AGENT]]) {
      const got = [];
      for (const [m, p, b] of routes) got.push((await ON(m, p, who, b)).status);
      check(`${label}: every reporting route refused (403), including Sync Now`, got.every((s) => s === 403), got.join(','));
    }
    const noCsrf = { token: SA.token };
    check('Super Admin without the CSRF token: set-up save and Sync Now refused (419)',
      (await ON('PUT', '/api/lms/moodle/reporting/reports', noCsrf, { reports: {} })).status === 419 && (await ON('POST', '/api/lms/moodle/reporting/sync', noCsrf)).status === 419);
    check('the refused set-up changes were not stored, and nothing reached Moodle', sql('SELECT COUNT(*) FROM lms_moodle_report_metrics WHERE report_id IS NOT NULL') === '0' && seen.length === 0, seen.length);

    // ---------------------------------------------------------- set-up validation (one report per metric)
    let r = await reports({ reports: { learners_total: 101, learners_active: 102, learners_suspended: 103, courses_total: 104, courses_active: 105, enrolments_total: 107, completions_total: 108 } });
    check('report IDs saved (platform set-up only: nothing sent to Moodle)', r.status === 200 && r.json.data.reports.find((x) => x.key === 'learners_total').reportId === 101 && seen.length === 0, r.status);
    r = await reports({ reports: { courses_inactive: 101 } });
    check('duplicate counting prevented at set-up: the same report for two metrics is refused (422)', r.status === 422 && /already used/.test(r.json?.errors?.['reports.courses_inactive'] || ''), r.text.slice(0, 200));
    r = await reports({ reports: { learners_total: 'abc' } });
    const r2 = await reports({ reports: { no_such_metric: 5 } });
    const r3 = await reports({ reports: [101] });
    check('invalid report IDs, unknown metrics and malformed set-up refused (422)', r.status === 422 && r2.status === 422 && r3.status === 422, [r.status, r2.status, r3.status].join(','));
    const ids = Object.fromEntries(rows("SELECT metric, IFNULL(report_id, 'null') FROM lms_moodle_report_metrics"));
    check('refused set-up changed nothing (learners_total still 101, courses_inactive still empty)', ids.learners_total === '101' && ids.courses_inactive === 'null', JSON.stringify(ids));

    // ---------------------------------------------------------- the sync gates (nothing sent until all pass)
    let n0 = seen.length;
    let s = await OFF('POST', '/api/lms/moodle/reporting/sync', SA);
    check('LMS_INTEGRATION_ALLOWED=false: Sync Now not started, nothing sent', s.status === 200 && s.json.data.started === false && /LMS_INTEGRATION_ALLOWED/.test(s.json.data.message) && seen.length === n0, s.json?.data?.message);
    await ON('PUT', '/api/lms/moodle/connection', SA, { baseUrl: SITE, token: T.kpi });
    const ct = await ON('POST', '/api/lms/moodle/test', SA);
    n0 = seen.length;
    s = await sync();
    check('connection test passed but the capability is OFF: Sync Now not started, nothing sent', ct.json?.data?.ok === true && s.json.data.started === false && /Switch on the KPI reporting capability/.test(s.json.data.message) && seen.length === n0, s.json?.data?.message);
    check('a passing general connection test does not switch reporting on', (await view()).capability.enabled === false);

    // missing reporting functions
    await ON('PUT', '/api/lms/moodle/capabilities/kpi_reporting', SA, { token: T.noretrieve });
    let t = await ON('POST', '/api/lms/moodle/capabilities/kpi_reporting/test', SA);
    let e = await ON('PUT', '/api/lms/moodle/capabilities/kpi_reporting', SA, { enabled: true });
    check('missing reporting function (core_reportbuilder_retrieve_report not in the service): capability test fails, cannot be enabled',
      t.json?.data?.ok === false && caps(t).kpi_reporting.missingFunctions.includes(F.retrieve) && e.status === 422, JSON.stringify([caps(t).kpi_reporting?.missingFunctions, e.status]));
    // missing report permission
    await ON('PUT', '/api/lms/moodle/capabilities/kpi_reporting', SA, { token: T.noperm });
    t = await ON('POST', '/api/lms/moodle/capabilities/kpi_reporting/test', SA);
    e = await ON('PUT', '/api/lms/moodle/capabilities/kpi_reporting', SA, { enabled: true });
    check('missing report permission (moodle/reportbuilder:view): capability test fails as missing_permission, cannot be enabled',
      t.json?.data?.ok === false && caps(t).kpi_reporting.problem === 'missing_permission' && e.status === 422, caps(t).kpi_reporting?.problem);
    n0 = seen.length;
    s = await sync();
    check('with a failing capability test Sync Now is not started; nothing sent', s.json.data.started === false && seen.length === n0, s.json?.data?.message);
    await ON('PUT', '/api/lms/moodle/capabilities/kpi_reporting', SA, { removeToken: true }); // back to the connection token
    t = await ON('POST', '/api/lms/moodle/capabilities/kpi_reporting/test', SA);
    e = await ON('PUT', '/api/lms/moodle/capabilities/kpi_reporting', SA, { enabled: true });
    check('separate capability test passes, then KPI reporting is switched on explicitly (throwaway DB only)', t.json?.data?.ok === true && e.status === 200 && caps(e).kpi_reporting.enabled === true && caps(e).kpi_reporting.inUse === true);

    // ---------------------------------------------------------- platform KPI baseline (before any sync)
    const kpiBefore = platformChecksums();
    const analyticsBefore = await ON('GET', '/api/analytics', SA);
    const dashBefore = await ON('GET', '/api/analytics/dashboard', SA);

    // ---------------------------------------------------------- valid aggregate reports
    n0 = seen.length;
    s = await sync();
    let calls = seen.slice(n0);
    v = s.json?.data?.reporting;
    let snap = v?.snapshot;
    check('valid aggregate reports: sync succeeds and becomes the snapshot', s.status === 200 && s.json.data.ok === true && s.json.data.started === true && snap?.syncId === s.json.data.syncId, s.json?.data?.message);
    check('values stored as read: learners 1250 / 1200 / 50, courses 32 / 30, enrolments 4800',
      metric(snap, 'learners_total').value === 1250 && metric(snap, 'learners_active').value === 1200 && metric(snap, 'learners_suspended').value === 50
      && metric(snap, 'courses_total').value === 32 && metric(snap, 'courses_active').value === 30 && metric(snap, 'enrolments_total').value === 4800,
      JSON.stringify((snap?.metrics || []).map((m) => [m.key, m.value, m.status])));
    check('unconfigured metric is unavailable (null, "not_configured"), never 0', metric(snap, 'courses_inactive').status === 'not_configured' && metric(snap, 'courses_inactive').value === null);
    check('completions not confirmed: "not_verified", value null, and report 108 never requested', metric(snap, 'completions_total').status === 'not_verified' && metric(snap, 'completions_total').value === null && !calls.some((c) => c.report === '108'));
    check('only core_reportbuilder_retrieve_report was called: 6 requests, POST form-encoded, token only in the body, page 0 / perpage 1',
      calls.length === 6 && calls.every((c) => c.fn === F.retrieve && c.method === 'POST' && /x-www-form-urlencoded/.test(c.type) && c.url === '/ok/webservice/rest/server.php' && c.token === T.kpi
        && new URLSearchParams(c.raw).get('page') === '0' && new URLSearchParams(c.raw).get('perpage') === '1'), calls.map((c) => c.fn + ':' + c.report).join());
    check('reporting period and source recorded: totals as at the sync time, site address, Moodle release',
      snap?.period?.type === 'as_at' && !!snap.period.end && snap.siteUrl === SITE && /^4\.5\.3/.test(snap.siteRelease || '') && !!snap.capturedAt);
    check('consistency: learners add up (1200 + 50 = 1250); courses checked as far as configured', (snap.checks || []).find((c) => c.id === 'learners_add_up')?.status === 'pass' && (snap.checks || []).find((c) => c.id === 'courses_add_up')?.status === 'pass');
    const snap1 = snap;

    // ---------------------------------------------------------- zero values
    r = await reports({ reports: { courses_inactive: 106 }, completionsConfirmed: true });
    s = await sync();
    snap = s.json?.data?.reporting?.snapshot;
    check('zero is a value: confirmed completions report answers 0 → status ok, value 0 (shown as 0, not unavailable)',
      s.json?.data?.ok === true && metric(snap, 'completions_total').status === 'ok' && metric(snap, 'completions_total').value === 0, JSON.stringify(metric(snap, 'completions_total')));
    check('courses add up (30 + 2 = 32) and completions are within enrolments', (snap.checks || []).every((c) => c.status === 'pass'), JSON.stringify((snap.checks || []).map((c) => [c.id, c.status])));
    const snap2 = snap;
    const sameSnapshot = (v2, base) => v2?.snapshot?.syncId === base.syncId && JSON.stringify(v2.snapshot.metrics) === JSON.stringify(base.metrics);

    // ---------------------------------------------------------- invalid responses: rejected, previous snapshot kept
    const failWith = async (key, rid, problem, label) => {
      const original = (await view()).reports.find((x) => x.key === key).reportId;
      await reports({ reports: { [key]: rid } });
      const x = await sync();
      const v2 = x.json?.data?.reporting;
      check(`${label}: sync fails (${problem}); the previous snapshot stays`, x.json?.data?.started === true && x.json.data.ok === false && v2.lastSync.status === 'failed'
        && last(v2, key).problem === problem && sameSnapshot(v2, snap2), JSON.stringify([x.json?.data?.message, last(v2, key)]));
      await reports({ reports: { [key]: original } });
      return v2;
    };
    const v202 = await failWith('learners_total', 202, 'not_aggregate', 'a report that lists learners (names, email addresses)');
    check('a failed sync keeps no values (every metric of the failed run has value null in storage)',
      (() => { const [m] = rawJson("SELECT metrics FROM lms_moodle_report_syncs WHERE status = 'failed' ORDER BY id DESC LIMIT 1"); return Object.values(m).every((x) => x.value === null); })());
    check('the learner names and email addresses of that report are in no response, log or table', noPersonal(JSON.stringify(v202)) && noPersonal(sql('SELECT CONCAT_WS(\'|\', metrics, checks, message) FROM lms_moodle_report_syncs')));
    await failWith('learners_total', 203, 'malformed', 'malformed answer (no data section)');
    await failWith('courses_total', 204, 'wrong_source', 'report built on the wrong source (Users for courses)');
    await failWith('learners_total', 208, 'bad_value', 'value that is not a whole number ("12.5")');
    await failWith('learners_total', 210, 'not_aggregate', 'report that returns no rows');

    // ---------------------------------------------------------- Moodle HTTP 200 errors
    const vPerm = await failWith('learners_suspended', 201, 'missing_permission', 'missing report permission (HTTP 200 errorreportview)');
    check("the permission message tells the administrator to add the account to the report's audience", /audience/.test(last(vPerm, 'learners_suspended').message || ''));
    await failWith('learners_suspended', 299, 'report_missing', 'report that does not exist (HTTP 200 invalidrecord)');
    const lastLog = rows("SELECT status, http_status, lms_errorcode FROM lms_sync_log WHERE operation = 'report_sync' ORDER BY id DESC LIMIT 1")[0] || [];
    check('failed sync logged as failed with HTTP 200 and the Moodle error code', lastLog[0] === 'failed' && lastLog[1] === '200' && lastLog[2] === 'invalidrecord', JSON.stringify(lastLog));

    // ---------------------------------------------------------- duplicate counting: totals must add up
    await reports({ reports: { learners_suspended: 211 } });
    s = await sync();
    v = s.json?.data?.reporting;
    check("totals that don't add up (1200 + 60 ≠ 1250: double counting): sync fails, nothing saved, previous snapshot stays",
      s.json?.data?.ok === false && (v.lastSync.checks || []).find((c) => c.id === 'learners_add_up')?.status === 'fail' && /don't add up/.test(v.lastSync.message || '') && sameSnapshot(v, snap2), v?.lastSync?.message);
    await reports({ reports: { learners_suspended: 103 } });

    // ---------------------------------------------------------- timeout and retry
    n0 = seen.length;
    await reports({ reports: { learners_total: 207 } });
    s = await sync();
    v = s.json?.data?.reporting;
    check('timeout then answer: the read is retried once and the sync succeeds (retries = 1)', s.json?.data?.ok === true && v.lastSync.retries === 1 && metric(v.snapshot, 'learners_total').value === 1250 && seen.slice(n0).filter((c) => c.report === '207').length === 2, JSON.stringify([s.json?.data?.message, v?.lastSync?.retries]));
    const snap3 = v.snapshot;
    await reports({ reports: { learners_total: 206 } });
    s = await sync();
    v = s.json?.data?.reporting;
    check('no answer twice: fails after 2 attempts within the time limits (2 s timeout each); previous snapshot stays',
      s.json?.data?.ok === false && /tried 2 times/.test(last(v, 'learners_total').message || '') && s.ms < 15000 && sameSnapshot(v, snap3), `${s.ms} ms; ${last(v, 'learners_total').message}`);
    await reports({ reports: { learners_total: 209 } });
    s = await sync();
    v = s.json?.data?.reporting;
    check('HTTP 502 then answer: retried once, sync succeeds', s.json?.data?.ok === true && v.lastSync.retries === 1, s.json?.data?.message);
    await reports({ reports: { learners_total: 101 } });

    // ---------------------------------------------------------- overlapping syncs
    sql("INSERT INTO lms_moodle_report_syncs (status, running_slot, trigger_type, started_at, lock_expires_at) VALUES ('running', 1, 'manual', UTC_TIMESTAMP(), UTC_TIMESTAMP() + INTERVAL 5 MINUTE)");
    n0 = seen.length;
    s = await sync();
    v = await view();
    check('a sync already running: Sync Now answers 409 (sync_running) and sends nothing', s.status === 409 && s.json?.code === 'sync_running' && seen.length === n0 && v.running !== null && v.canSync === false, `${s.status} ${s.text.slice(0, 160)}`);
    sql("UPDATE lms_moodle_report_syncs SET lock_expires_at = UTC_TIMESTAMP() - INTERVAL 1 MINUTE WHERE running_slot = 1");
    s = await sync();
    const abandoned = rows("SELECT status, IFNULL(running_slot, 'null'), message FROM lms_moodle_report_syncs WHERE message LIKE 'Abandoned%'");
    check('a crashed sync (lock expired) is closed as failed and a new sync runs', s.json?.data?.ok === true && abandoned.length === 1 && abandoned[0][0] === 'failed' && abandoned[0][1] === 'null', JSON.stringify(abandoned));
    // Real concurrency: two API servers on the same database, the first sync held up by a slow report.
    await reports({ reports: { learners_total: 205 } });
    const before = Number(sql('SELECT COUNT(*) FROM lms_moodle_report_syncs'));
    const first = sync();
    await sleep(700);
    const second = await ON2('POST', '/api/lms/moodle/reporting/sync', SA);
    const firstDone = await first;
    check('two Sync Now at the same time (two servers): the second gets 409 while the first runs, the first succeeds; one sync row',
      second.status === 409 && firstDone.json?.data?.ok === true && Number(sql('SELECT COUNT(*) FROM lms_moodle_report_syncs')) === before + 1, `${second.status} / ${firstDone.json?.data?.message}`);
    check('no sync left running', sql('SELECT COUNT(*) FROM lms_moodle_report_syncs WHERE running_slot IS NOT NULL') === '0');
    await reports({ reports: { learners_total: 101 } });
    s = await sync();
    const snapGood = s.json?.data?.reporting?.snapshot;

    // ---------------------------------------------------------- whole-connection failures stop the sync
    state.revoked = true;
    n0 = seen.length;
    s = await sync();
    v = s.json?.data?.reporting;
    check('token revoked in Moodle: first report fails (invalidtoken), the rest are not requested; previous snapshot stays',
      s.json?.data?.ok === false && seen.slice(n0).length === 1 && last(v, 'learners_active').status === 'skipped' && sameSnapshot(v, snapGood), `${seen.slice(n0).length} requests; ${s.json?.data?.message}`);
    state.revoked = false;
    state.dropRetrieve = true;
    n0 = seen.length;
    s = await sync();
    v = s.json?.data?.reporting;
    check('reporting function removed from the service (accessexception): sync fails at once, previous snapshot stays', s.json?.data?.ok === false && seen.slice(n0).length === 1 && last(v, 'learners_total').problem === 'missing_permission' && sameSnapshot(v, snapGood), s.json?.data?.message);
    state.dropRetrieve = false;

    // ---------------------------------------------------------- the gates are re-checked at every sync
    sql("UPDATE lms_moodle_capabilities SET last_test_at = UTC_TIMESTAMP() - INTERVAL 25 HOUR WHERE capability = 'kpi_reporting'");
    n0 = seen.length;
    s = await sync();
    check('capability test older than 24 hours: Sync Now not started, nothing sent', s.json?.data?.started === false && /older than 24 hours/.test(s.json.data.message) && seen.length === n0, s.json?.data?.message);
    sql("UPDATE lms_moodle_capabilities SET last_test_at = UTC_TIMESTAMP() WHERE capability = 'kpi_reporting'");
    sql('UPDATE lms_moodle_settings SET last_test_ok = 0 WHERE id = 1');
    s = await sync();
    check('last connection test failed: Sync Now not started, nothing sent', s.json?.data?.started === false && /connection test did not pass/.test(s.json.data.message) && seen.length === n0, s.json?.data?.message);
    sql('UPDATE lms_moodle_settings SET last_test_ok = 1 WHERE id = 1');

    // ---------------------------------------------------------- platform KPI data unchanged
    const kpiAfter = platformChecksums();
    const changed = Object.keys(kpiBefore).filter((k) => kpiBefore[k] !== kpiAfter[k]);
    check(`platform tables unchanged by every sync (${Object.keys(kpiBefore).length} tables checksummed, LMS tables / audit log / sessions excluded)`, changed.length === 0 && Object.keys(kpiBefore).length > 20, changed.join(','));
    const analyticsAfter = await ON('GET', '/api/analytics', SA);
    const dashAfter = await ON('GET', '/api/analytics/dashboard', SA);
    check('platform analytics and dashboard KPIs answer exactly as before the syncs', analyticsBefore.status === 200 && dashBefore.status === 200
      && JSON.stringify(stripVolatile(analyticsBefore.json)) === JSON.stringify(stripVolatile(analyticsAfter.json)) && JSON.stringify(stripVolatile(dashBefore.json)) === JSON.stringify(stripVolatile(dashAfter.json)));
    check('platform analytics carry no Moodle figure or Moodle source (Moodle data lives only in the Moodle reporting API)', !/moodle/i.test(JSON.stringify(analyticsAfter.json)) && !/moodle/i.test(JSON.stringify(dashAfter.json)));

    // ---------------------------------------------------------- logs, redaction, no personal data
    const syncLog = rows(`SELECT status, operation_key, message FROM lms_sync_log WHERE operation = 'report_sync' AND id > ${logStart}`);
    check('every Sync Now logged (ok, failed, skipped) with its own operation identifier for started syncs', syncLog.some((x) => x[0] === 'ok') && syncLog.some((x) => x[0] === 'failed') && syncLog.some((x) => x[0] === 'skipped')
      && syncLog.filter((x) => x[0] !== 'skipped').every((x) => /^moodle-report-sync:\d+$/.test(x[1])), syncLog.length);
    const dump = [
      sql(`SELECT CONCAT_WS('|', operation, capability, operation_key, message, lms_errorcode) FROM lms_sync_log WHERE id > ${logStart}`),
      sql("SELECT CONCAT_WS('|', status, site_url, site_release, metrics, checks, message, lms_errorcode) FROM lms_moodle_report_syncs"),
      sql("SELECT CONCAT_WS('|', action, description, metadata) FROM user_activity_logs WHERE action LIKE 'lms.moodle%'"),
    ].join('\n');
    check('no token in any API response, sync log, snapshot or audit entry', noSecret(bodies.join('\n')) && noSecret(dump));
    check('no learner name or email, no report-editor name or email, no service-account name in any reporting response or log',
      noPersonal(bodies.join('\n')) && noPersonal(dump) && !/@/.test(sql("SELECT CONCAT_WS('|', metrics, checks, message) FROM lms_moodle_report_syncs")) && !dump.includes('ws_reports'));
    check("Moodle's debuginfo (which echoed the token) is not stored", !/debug/i.test(dump));
    const stored = rawJson("SELECT metrics FROM lms_moodle_report_syncs WHERE metrics IS NOT NULL");
    check('snapshots hold only status, count, report ID, problem and message per metric', stored.every((m) => Object.values(m).every((x) => Object.keys(x).every((k) => ['status', 'value', 'reportId', 'problem', 'message'].includes(k)))));
    const reportingBodies = bodies.filter((b) => b.includes('"snapshot"'));
    check('reporting responses carry no learner-level fields (no userid, username, email, fullname)', reportingBodies.length > 10 && reportingBodies.every((b) => !/"(userid|username|email|fullname|firstname|lastname)"/i.test(b)));
    check('only read-only functions reached the fake Moodle (site info, report list, report retrieve)', seen.every((c) => [F.site, F.list, F.retrieve].includes(c.fn)), [...new Set(seen.map((c) => c.fn))].join());

    // ---------------------------------------------------------- switched off again
    e = await ON('PUT', '/api/lms/moodle/capabilities/kpi_reporting', SA, { enabled: false });
    n0 = seen.length;
    s = await sync();
    v = await view();
    check('KPI reporting switched off again: Sync Now refused, nothing sent, the last snapshot is still shown', e.status === 200 && s.json?.data?.started === false && seen.length === n0 && v.snapshot?.syncId === snapGood.syncId);
    check('all five capabilities are OFF at the end', rows('SELECT enabled FROM lms_moodle_capabilities').every(([x]) => x === '0') && rows('SELECT COUNT(*) FROM lms_moodle_capabilities')[0][0] === '5');
    const g = await ON('GET', '/api/lms/moodle', SA);
    check('the L1/L2 Moodle view keeps its shape; KPI reporting is now marked "in use"', g.status === 200 && ['integrationAllowed', 'encryptionReady', 'connection', 'capabilities', 'lastSync', 'errors', 'health', 'retention'].every((k) => k in g.json.data) && caps(g).kpi_reporting.inUse === true && caps(g).learner_lookup.inUse === false);
    check('first and second snapshots were real, separate syncs', snap1.syncId < snap2.syncId);
  } catch (err) {
    check('suite ran to completion', false, err.stack || err.message);
  } finally {
    try { execFileSync(PHP, [path.join(ROOT, 'scripts/moodle-l1-fixtures.php'), 'teardown'], { cwd: ROOT, encoding: 'utf8' }); } catch { /* best effort */ }
    try { sql("UPDATE lms_moodle_capabilities SET enabled = 0, enabled_at = NULL, enabled_by = NULL"); } catch { /* best effort */ }
    for (const p of procs) { try { p.kill(); } catch { /* gone */ } }
    for (const s of sockets) s.destroy();
    server.close();
  }
  const out = path.join(ROOT, process.env.MOODLE_L3_RESULTS || 'docs/architecture/phase-l3-moodle-reporting-results.json');
  fs.writeFileSync(out, JSON.stringify({ stage: 'L3', suite: 'test-moodle-reporting-l3', db: DB, ranAt: new Date().toISOString(), pass, fail, results }, null, 2));
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
