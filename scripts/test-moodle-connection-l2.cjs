/**
 * Stage L2 — Moodle connection & authentication: API end to end, on a THROWAWAY test database, against a FAKE Moodle
 * (loopback HTTP and HTTPS with a throwaway self-signed certificate). No real Moodle is ever contacted, no capability
 * is switched on, no account or enrolment function is ever called.
 *   DB_DATABASE=tst_… APP_ENV=testing (+ DB_* and key variables of the test stack) node scripts/test-moodle-connection-l2.cjs
 * Starts PHP API servers 8441 (LMS_INTEGRATION_ALLOWED=true) and 8442 (false). Fixture accounts come from
 * scripts/moodle-l1-fixtures.php (session tokens stay in memory). Writes docs/architecture/phase-l2-moodle-connection-results.json.
 */
'use strict';
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const https = require('node:https');
const { spawn, execFileSync } = require('node:child_process');

const DB = process.env.DB_DATABASE || '';
if (!/^tst_[a-z0-9_]+$/.test(DB) || /^tst_partner_platform/.test(DB)) { console.error('refusing: DB_DATABASE must be a throwaway tst_* test database'); process.exit(2); }
if ((process.env.APP_ENV || '') !== 'testing') { console.error('refusing: APP_ENV must be testing'); process.exit(2); }
const PHP = process.env.TEST_PHP || 'C:/xampp/php/php.exe';
const MYSQL = process.env.MYSQL_BIN || 'C:/xampp/mysql/bin/mysql.exe';
const ROOT = path.resolve(__dirname, '..');
const API = path.join(ROOT, 'apps/platform/api');
const PORT_ON = 8441, PORT_OFF = 8442;

// Made-up tokens, one per scenario (never real).
const T = {
  valid: 'l2ValidToken0123456789abcdefABCDEF',
  noperm: 'l2NoPermToken0123456789abcdefABCDE',
  admin: 'l2AdminToken0123456789abcdefABCDEF',
  old: 'l2OldVersionToken0123456789abcdefA',
  eol: 'l2EndOfLifeToken0123456789abcdefAB',
  enrol: 'l2EnrolToken0123456789abcdefABCDEF',
  expired: 'l2ExpiredToken0123456789abcdefABCD',
  revoked: 'l2RevokedToken0123456789abcdefABCD',
  suspended: 'l2SuspendedToken0123456789abcdefAB',
  maint: 'l2MaintenanceToken0123456789abcdef',
};
const SECRETS = Object.values(T);
const ACCOUNTS = ['ws_platform', 'ws_reports', 'ws_admin', 'ws_old', 'ws_eol', 'ws_enrol'];

let pass = 0, fail = 0;
const results = [];
function check(name, ok, detail = '') {
  results.push({ name, result: ok ? 'PASS' : 'FAIL', detail: String(detail).slice(0, 300) });
  if (ok) { pass++; console.log('  PASS  ' + name); } else { fail++; console.log('  FAIL  ' + name + (detail ? '  -> ' + String(detail).slice(0, 300) : '')); }
}
const sql = (q) => execFileSync(MYSQL, ['-u', 'root', '-h', '127.0.0.1', '-N', '-B', DB, '-e', q], { encoding: 'utf8' }).trim();
const rows = (q) => { const out = sql(q); return out ? out.split(/\r?\n/).map((l) => l.split('\t')) : []; };
const noSecret = (s) => !SECRETS.some((t) => String(s).includes(t));

// ------------------------------------------------------------------ fake Moodle
const F = {
  site: 'core_webservice_get_site_info', lookup: 'core_user_get_users_by_field', list: 'core_reportbuilder_list_reports',
  retrieve: 'core_reportbuilder_retrieve_report', methods: 'core_enrol_get_course_enrolment_methods', courses: 'core_enrol_get_users_courses',
  enrolled: 'core_enrol_get_enrolled_users', enrol: 'enrol_manual_enrol_users',
};
const PROFILES = {
  [T.valid]: { username: 'ws_platform', userid: 101, admin: false, release: '4.5.3 (Build: 20250303)', fns: [F.site, F.lookup, F.list, F.retrieve] },
  [T.noperm]: { username: 'ws_reports', userid: 102, admin: false, release: '4.5.3 (Build: 20250303)', fns: [F.site, F.list, F.retrieve], noperm: true },
  [T.admin]: { username: 'ws_admin', userid: 2, admin: true, release: '4.5.3 (Build: 20250303)', fns: [F.site, F.lookup] },
  [T.old]: { username: 'ws_old', userid: 104, admin: false, release: '4.3.2 (Build: 20231222)', fns: [F.site, F.lookup] },
  [T.eol]: { username: 'ws_eol', userid: 105, admin: false, release: '5.0.2 (Build: 20250811)', fns: [F.site, F.lookup] },
  [T.enrol]: { username: 'ws_enrol', userid: 103, admin: false, release: '4.5.3 (Build: 20250303)', fns: [F.site, F.methods, F.courses, F.enrolled, F.enrol] },
};
const ERRORS = {
  [T.expired]: ['webservice_access_exception', 'accessexception', 'Access control exception'],
  [T.revoked]: ['moodle_exception', 'invalidtoken', 'Invalid token - token not found'],
  [T.suspended]: ['moodle_exception', 'wsaccessusersuspended', 'Refused web service access for suspended username: ws_suspended'],
  [T.maint]: ['moodle_exception', 'sitemaintenance', 'The site is undergoing maintenance and is currently not available'],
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
    seen.push({ url: req.url, method: req.method, type: req.headers['content-type'] || '', fn, token, raw });
    const json = (b, status = 200) => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(b)); };
    const prefix = '/' + (req.url.split('/')[1] || '');
    if (prefix === '/wsoff') { res.writeHead(403); return res.end(); }
    if (prefix === '/redirect') { res.writeHead(302, { Location: 'https://elsewhere.invalid/webservice/rest/server.php' }); return res.end(); }
    if (prefix === '/hang') return;
    if (prefix === '/html') { res.writeHead(200, { 'Content-Type': 'text/html' }); return res.end('<html><body>Log in</body></html>'); }
    if (prefix === '/big') { res.writeHead(200, { 'Content-Type': 'application/json' }); return res.end('{"pad":"' + 'x'.repeat(2_100_000) + '"}'); }
    // Moodle errors: HTTP 200 + JSON; debuginfo deliberately echoes the token (debugging on) to prove it is never stored.
    if (ERRORS[token]) { const [exception, errorcode, message] = ERRORS[token]; return json({ exception, errorcode, message, debuginfo: 'debug: token ' + token }); }
    const p = PROFILES[token];
    if (!p) return json({ exception: 'moodle_exception', errorcode: 'invalidtoken', message: 'Invalid token - token not found', debuginfo: 'debug ' + token });
    if (!p.fns.includes(fn)) return json({ exception: 'webservice_access_exception', errorcode: 'accessexception', message: 'Access control exception' });
    if (fn === F.site) {
      return json({ sitename: 'Fake TST LMS', siteurl: siteUrl, siteid: 1, username: p.username, firstname: 'Service', lastname: 'Account',
        fullname: 'Service Account', lang: 'en', userid: p.userid, userissiteadmin: p.admin, release: p.release, version: '2024100703',
        userprivateaccesskey: 'privatekey-should-not-be-kept', email: 'service.account@lms.invalid',
        functions: p.fns.map((name) => ({ name, version: '2024100700' })) });
    }
    if (fn === F.list) return p.noperm
      ? json({ exception: 'required_capability_exception', errorcode: 'nopermissions', message: 'Sorry, but you do not currently have permissions to do that (View custom reports).' })
      : json({ reports: [], warnings: [] });
    if (fn === F.courses) return form.get('userid') === String(p.userid) ? json([]) : json({ exception: 'invalid_parameter_exception', errorcode: 'invalidparameter', message: 'wrong user' });
    if (fn === F.lookup) return json([]);
    return json({ exception: 'moodle_exception', errorcode: 'unexpected', message: 'Unexpected function in this fake' });
  });
}
const sockets = new Set();
const track = (s) => { sockets.add(s); s.on('close', () => sockets.delete(s)); };

// ------------------------------------------------------------------ PHP servers
const procs = [];
function startPhp(port, allowed) {
  const p = spawn(PHP, ['-S', `127.0.0.1:${port}`, '-t', 'public', 'public/index.php'], {
    cwd: API, env: { ...process.env, LMS_INTEGRATION_ALLOWED: allowed ? 'true' : 'false', LMS_TIMEOUT_SECONDS: '2' }, stdio: 'ignore', windowsHide: true,
  });
  procs.push(p);
}
async function waitFor(port) {
  for (let i = 0; i < 60; i++) {
    try { const r = await fetch(`http://127.0.0.1:${port}/api/lms/moodle`); if (r.status === 401) return; } catch { /* not up */ }
    await new Promise((r) => setTimeout(r, 250));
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
function opensslBin() {
  for (const c of [process.env.OPENSSL, 'openssl', 'C:/xampp/apache/bin/openssl.exe'].filter(Boolean)) {
    try { execFileSync(c, ['version'], { stdio: 'ignore' }); return c; } catch { /* next */ }
  }
  return null;
}

(async () => {
  console.log(`Stage L2 Moodle connection & authentication (DB ${DB}; fake Moodle only)`);
  const httpServer = http.createServer(handler);
  httpServer.on('connection', track);
  await new Promise((r) => httpServer.listen(0, '127.0.0.1', r));
  const MP = httpServer.address().port;
  let httpsServer = null, HP = 0, certDir = null;
  const openssl = opensslBin();
  if (openssl) {
    certDir = fs.mkdtempSync(path.join(os.tmpdir(), 'moodle-l2-api-tls-'));
    execFileSync(openssl, ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1', '-subj', '/CN=127.0.0.1', '-keyout', path.join(certDir, 'k.pem'), '-out', path.join(certDir, 'c.pem')], { stdio: 'ignore' });
    httpsServer = https.createServer({ key: fs.readFileSync(path.join(certDir, 'k.pem')), cert: fs.readFileSync(path.join(certDir, 'c.pem')) }, handler);
    httpsServer.on('connection', track);
    await new Promise((r) => httpsServer.listen(0, '127.0.0.1', r));
    HP = httpsServer.address().port;
  }
  const SITE = `http://127.0.0.1:${MP}/ok`;
  siteUrl = SITE;
  // Fresh Moodle state on the throwaway DB (earlier suites may have used it).
  sql('DELETE FROM lms_moodle_settings');
  sql('UPDATE lms_moodle_capabilities SET enabled = 0, enabled_at = NULL, enabled_by = NULL, token_encrypted = NULL, token_last4 = NULL, token_updated_at = NULL, last_test_at = NULL, last_test_ok = NULL, last_test_message = NULL, missing_functions = NULL, excess_functions = NULL, token_state = NULL, account_username = NULL, account_userid = NULL, account_is_admin = NULL, site_release = NULL, site_functions = NULL, last_test_errorcode = NULL, last_checks = NULL');
  const logStart = Number(sql('SELECT IFNULL(MAX(id), 0) FROM lms_sync_log'));
  const healthStart = Number(sql('SELECT IFNULL(MAX(id), 0) FROM lms_health_checks'));
  startPhp(PORT_ON, true);
  startPhp(PORT_OFF, false);
  let fx;
  try {
    await waitFor(PORT_ON); await waitFor(PORT_OFF);
    fx = JSON.parse(execFileSync(PHP, [path.join(ROOT, 'scripts/moodle-l1-fixtures.php'), 'setup'], { cwd: ROOT, encoding: 'utf8' }));
    const SA = fx.superAdmin, ADMIN = fx.admin, AGENT = fx.agent;
    const ON = (m, p, w, b) => api(PORT_ON, m, p, w, b), OFF = (m, p, w, b) => api(PORT_OFF, m, p, w, b);
    const caps = (r) => Object.fromEntries((r.json?.data?.capabilities || r.json?.data?.settings?.capabilities || []).map((c) => [c.key, c]));
    const st = (checks, id) => (checks || []).find((c) => c.id === id)?.status;
    const msg = (checks, id) => (checks || []).find((c) => c.id === id)?.message || '';
    const connect = async (base, token, expectedVersion = '') => {
      const s = await ON('PUT', '/api/lms/moodle/connection', SA, { baseUrl: base, token, expectedVersion });
      if (s.status !== 200) throw new Error('save connection failed: ' + s.status + ' ' + s.text.slice(0, 200));
      return ON('POST', '/api/lms/moodle/test', SA);
    };

    // ---------------------------------------------------------- Super Admin access restrictions
    const routes = [['GET', '/api/lms/moodle'], ['PUT', '/api/lms/moodle/connection', { baseUrl: SITE }], ['POST', '/api/lms/moodle/test'],
      ['PUT', '/api/lms/moodle/capabilities/kpi_reporting', { token: T.valid }], ['POST', '/api/lms/moodle/capabilities/kpi_reporting/test']];
    const anon = [];
    for (const [m, p, b] of routes) anon.push((await ON(m, p, null, b)).status);
    check('unauthenticated: every Moodle route refused (401)', anon.every((s) => s === 401), anon.join(','));
    for (const [label, who] of [['staff Admin', ADMIN], ['Sales Agent', AGENT]]) {
      const got = [];
      for (const [m, p, b] of routes) got.push((await ON(m, p, who, b)).status);
      check(`${label}: every Moodle route refused (403), including connection and capability tests`, got.every((s) => s === 403), got.join(','));
    }
    const noCsrf = { token: SA.token };
    check('Super Admin without the CSRF token: connection save and both tests refused (419)',
      (await ON('PUT', '/api/lms/moodle/connection', noCsrf, { baseUrl: SITE })).status === 419 && (await ON('POST', '/api/lms/moodle/test', noCsrf)).status === 419
      && (await ON('POST', '/api/lms/moodle/capabilities/kpi_reporting/test', noCsrf)).status === 419);
    check('none of the refused requests reached Moodle', seen.length === 0, seen.length);

    // ---------------------------------------------------------- valid token, dedicated service account
    let t = await connect(SITE, T.valid, '4.5');
    let g = await ON('GET', '/api/lms/moodle', SA);
    let c = g.json.data.connection;
    const siteReq = seen[seen.length - 1] || {};
    check('valid token: connection test passes; all 8 checks pass', t.json?.data?.ok === true && (t.json.data.checks || []).length === 8 && t.json.data.checks.every((k) => k.status === 'pass'), JSON.stringify((t.json?.data?.checks || []).map((k) => [k.id, k.status])));
    check('request: POST, form-encoded, token only in the body, no query string', siteReq.method === 'POST' && siteReq.url === '/ok/webservice/rest/server.php' && /x-www-form-urlencoded/.test(siteReq.type) && siteReq.token === T.valid);
    check('status connected; token state "valid" (the token itself is never returned)', c.status === 'connected' && c.tokenState === 'valid' && c.maskedToken === '••••••••' + T.valid.slice(-4));
    check('service account identity shown: ws_platform, Moodle user id 101, not a site administrator', c.account?.username === 'ws_platform' && c.account.userId === 101 && c.account.isSiteAdmin === false, JSON.stringify(c.account));
    check('Moodle version verified: 4.5.3, supported, matches the expected 4.5', c.siteRelease.startsWith('4.5.3') && c.versionSupport?.status === 'supported' && c.versionMatches === true);
    check("available functions listed from the token's service (4)", c.functions.length === 4 && c.functions.includes(F.lookup) && c.functionsAvailable === 4, c.functions.join());
    check('site name and Moodle\'s own address recorded', c.siteName === 'Fake TST LMS' && c.siteUrlReported === SITE);
    check('last successful connection recorded', !!c.lastSuccessAt);
    let C = caps(g);
    check('the general connection test passes NO capability (each needs its own test)', Object.values(C).every((k) => k.canEnable === false && k.enabled === false) && C.learner_lookup.lastTest === null);
    check('missing permissions preview from the connection test: course enrolment lacks its functions', C.course_enrolment.missingFunctions.includes(F.courses) && C.learner_lookup.missingFunctions.length === 0, C.course_enrolment.missingFunctions.join());

    // ---------------------------------------------------------- capability permission checks
    const n0 = seen.length;
    t = await ON('POST', '/api/lms/moodle/capabilities/learner_lookup/test', SA);
    const probeReq = seen.slice(n0).find((x) => x.fn === F.lookup);
    const pform = probeReq ? new URLSearchParams(probeReq.raw) : new URLSearchParams();
    check('learner lookup test: functions, least privilege and permission probe pass', t.json?.data?.ok === true && st(t.json.data.checks, 'functions') === 'pass' && st(t.json.data.checks, 'least_privilege') === 'pass' && st(t.json.data.checks, 'permission') === 'pass', t.json?.data?.message);
    check('lookup probe asks for user id 0 only (no learner data requested)', pform.get('field') === 'id' && pform.get('values[0]') === '0');
    g = await ON('GET', '/api/lms/moodle', SA); C = caps(g);
    check('after its own test learner lookup CAN be enabled — but stays OFF (not switched on)', C.learner_lookup.canEnable === true && C.learner_lookup.enabled === false && C.learner_lookup.checks.some((k) => k.id === 'limits' && k.status === 'info'));
    let s = await ON('PUT', '/api/lms/moodle/capabilities/kpi_reporting', SA, { token: T.noperm });
    t = await ON('POST', '/api/lms/moodle/capabilities/kpi_reporting/test', SA);
    g = await ON('GET', '/api/lms/moodle', SA); C = caps(g);
    check('missing permission: KPI reporting probe refused (nopermissions) — fails as "missing_permission", names the permission',
      t.json?.data?.ok === false && C.kpi_reporting.problem === 'missing_permission' && /View custom reports/.test(C.kpi_reporting.lastTest?.message || '') && C.kpi_reporting.lastErrorcode === 'nopermissions', C.kpi_reporting.lastTest?.message);
    check('KPI own token: identity ws_reports and token state shown; cannot be enabled', C.kpi_reporting.account?.username === 'ws_reports' && C.kpi_reporting.tokenState === 'valid' && C.kpi_reporting.canEnable === false);
    const n1 = seen.length;
    s = await ON('PUT', '/api/lms/moodle/capabilities/wesafety_reporting', SA, { token: T.enrol });
    t = await ON('POST', '/api/lms/moodle/capabilities/wesafety_reporting/test', SA);
    C = caps(t);
    check('missing API functions: WeSafety reporting lists the report functions missing from the service; probe not run',
      t.json?.data?.ok === false && C.wesafety_reporting.problem === 'missing_functions' && C.wesafety_reporting.missingFunctions.includes(F.list)
      && st(C.wesafety_reporting.checks, 'permission') === 'skip' && !seen.slice(n1).some((x) => x.fn === F.list), C.wesafety_reporting.missingFunctions.join());
    const n2 = seen.length;
    s = await ON('PUT', '/api/lms/moodle/capabilities/course_enrolment', SA, { token: T.enrol });
    t = await ON('POST', '/api/lms/moodle/capabilities/course_enrolment/test', SA);
    const enrolProbe = seen.slice(n2).find((x) => x.fn === F.courses);
    check("course enrolment: probe reads the service account's own courses (user id 103); enrolment is never called",
      t.json?.data?.ok === true && enrolProbe && new URLSearchParams(enrolProbe.raw).get('userid') === '103' && !seen.some((x) => x.fn === F.enrol), t.json?.data?.message);
    s = await ON('PUT', '/api/lms/moodle/capabilities/learner_lookup', SA, { token: T.admin });
    t = await ON('POST', '/api/lms/moodle/capabilities/learner_lookup/test', SA);
    C = caps(t);
    check('site administrator token: least privilege fails ("too_privileged"); account flagged as administrator',
      t.json?.data?.ok === false && C.learner_lookup.problem === 'too_privileged' && C.learner_lookup.account?.isSiteAdmin === true && C.learner_lookup.canEnable === false);
    const n3 = seen.length;
    t = await ON('POST', '/api/lms/moodle/capabilities/contact_subscription/test', SA);
    check('contact subscription stays blocked: nothing sent, cannot be enabled', t.json?.data?.sent === false && seen.length === n3 && caps(t).contact_subscription.canEnable === false && caps(t).contact_subscription.testable === false);
    await ON('PUT', '/api/lms/moodle/capabilities/learner_lookup', SA, { removeToken: true }); // back to the connection token
    await ON('POST', '/api/lms/moodle/capabilities/learner_lookup/test', SA);

    // ---------------------------------------------------------- authentication failures (Moodle errors in HTTP 200 answers)
    t = await connect(SITE, T.revoked);
    g = await ON('GET', '/api/lms/moodle', SA); c = g.json.data.connection; C = caps(g);
    const log1 = rows(`SELECT status, lms_errorcode, http_status, message FROM lms_sync_log WHERE capability = 'connection' AND operation = 'test_connection' ORDER BY id DESC LIMIT 1`)[0] || [];
    check('invalid / revoked token: status "auth_failed", token state "invalid", token check fails, message explains revocation',
      t.json?.data?.ok === false && c.status === 'auth_failed' && c.tokenState === 'invalid' && c.failedCheck === 'token' && /revoked/.test(c.lastTest?.message || ''), JSON.stringify([c.status, c.tokenState, c.lastTest?.message]));
    check('logged as failed with errorcode invalidtoken and HTTP 200', log1[0] === 'failed' && log1[1] === 'invalidtoken' && log1[2] === '200', JSON.stringify(log1));
    check('checks after the failing one are skipped; site reachable and web services passed', st(c.checks, 'reachable') === 'pass' && st(c.checks, 'webservices') === 'pass' && st(c.checks, 'version') === 'skip');
    check('a capability using the connection token loses its passing test when authentication fails', C.learner_lookup.lastTest?.ok !== true && C.learner_lookup.canEnable === false, JSON.stringify(C.learner_lookup.lastTest));
    t = await connect(SITE, T.expired);
    c = (await ON('GET', '/api/lms/moodle', SA)).json.data.connection;
    check('expired / restricted token (accessexception): token state "refused", message names expiry and IP restriction', c.tokenState === 'refused' && /expired/.test(c.lastTest?.message || '') && /IP/.test(c.lastTest?.message || ''), c.lastTest?.message);
    t = await connect(SITE, T.suspended);
    c = (await ON('GET', '/api/lms/moodle', SA)).json.data.connection;
    check('suspended service account: account check fails, token state "account_blocked", status "auth_failed"', c.failedCheck === 'account' && c.tokenState === 'account_blocked' && c.status === 'auth_failed', JSON.stringify([c.failedCheck, c.tokenState]));
    t = await connect(SITE, T.maint);
    c = (await ON('GET', '/api/lms/moodle', SA)).json.data.connection;
    check('maintenance mode: test fails with a maintenance message', c.failedCheck === 'account' && /maintenance/.test(c.lastTest?.message || ''));

    // ---------------------------------------------------------- site-level failures
    t = await connect(`http://127.0.0.1:${MP}/wsoff`, T.valid);
    c = (await ON('GET', '/api/lms/moodle', SA)).json.data.connection;
    check('web services disabled (HTTP 403, no content): web-services check fails, token "unverified"', c.failedCheck === 'webservices' && c.tokenState === 'unverified' && /disabled/.test(c.lastTest?.message || ''), c.lastTest?.message);
    t = await connect(SITE, T.old);
    c = (await ON('GET', '/api/lms/moodle', SA)).json.data.connection;
    check('unsupported Moodle version (4.3): version check fails', t.json?.data?.ok === false && c.failedCheck === 'version' && c.versionSupport?.status === 'too_old', c.lastTest?.message);
    t = await connect(SITE, T.eol);
    c = (await ON('GET', '/api/lms/moodle', SA)).json.data.connection;
    check('Moodle 5.0 (security support ended 5 Oct 2026): passes with a version warning', t.json?.data?.ok === true && st(c.checks, 'version') === 'warn' && c.versionSupport?.status === 'security_ended');
    t = await connect(SITE, T.valid, '5.0');
    c = (await ON('GET', '/api/lms/moodle', SA)).json.data.connection;
    check('expected version 5.0 but Moodle reports 4.5.3: version check fails', t.json?.data?.ok === false && c.failedCheck === 'version' && /expected version 5\.0/.test(c.lastTest?.message || ''));
    t = await connect(`http://127.0.0.1:${MP}/hang`, T.valid);
    c = (await ON('GET', '/api/lms/moodle', SA)).json.data.connection;
    check('network timeout: fails at "reachable" within LMS_TIMEOUT_SECONDS (2 s)', t.json?.data?.ok === false && c.failedCheck === 'reachable' && /did not answer in time/.test(c.lastTest?.message || '') && t.ms < 9000, `${t.ms} ms`);
    if (httpsServer) {
      const before = seen.length;
      t = await connect(`https://127.0.0.1:${HP}/ok`, T.valid);
      c = (await ON('GET', '/api/lms/moodle', SA)).json.data.connection;
      check('TLS failure (self-signed certificate): fails at "reachable"; the request never reached the server', c.failedCheck === 'reachable' && /certificate/.test(c.lastTest?.message || '') && seen.length === before, c.lastTest?.message);
    } else {
      check('TLS failure (self-signed certificate) — openssl unavailable to make a certificate', false, 'skipped');
    }
    t = await connect(`http://127.0.0.1:${MP}/redirect`, T.valid);
    c = (await ON('GET', '/api/lms/moodle', SA)).json.data.connection;
    check('redirect: refused and never followed', c.failedCheck === 'reachable' && /redirect/.test(c.lastTest?.message || '') && !seen.some((x) => /elsewhere/.test(x.url)));
    t = await connect(`http://127.0.0.1:${MP}/html`, T.valid);
    c = (await ON('GET', '/api/lms/moodle', SA)).json.data.connection;
    check("non-JSON answer: fails at the web-services check", c.failedCheck === 'webservices');
    t = await connect(`http://127.0.0.1:${MP}/big`, T.valid);
    c = (await ON('GET', '/api/lms/moodle', SA)).json.data.connection;
    check('answer over the 2 MB response limit: refused', t.json?.data?.ok === false && /larger than/.test(c.lastTest?.message || ''), c.lastTest?.message);

    // ---------------------------------------------------------- global switch off
    const n4 = seen.length;
    t = await OFF('POST', '/api/lms/moodle/test', SA);
    const t2 = await OFF('POST', '/api/lms/moodle/capabilities/learner_lookup/test', SA);
    check('LMS_INTEGRATION_ALLOWED=false: connection and capability tests send nothing', t.json?.data?.sent === false && t2.json?.data?.sent === false && seen.length === n4);

    // ---------------------------------------------------------- redaction, data minimisation, nothing switched on
    t = await connect(SITE, T.valid, '4.5');
    const allBodies = bodies.join('\n');
    check('no token in any API response (connection, capability, test or error responses)', noSecret(allBodies));
    const dump = [
      sql("SELECT CONCAT_WS('|', operation, capability, operation_key, message, lms_errorcode) FROM lms_sync_log WHERE id > " + logStart),
      sql("SELECT CONCAT_WS('|', capability, message, lms_errorcode) FROM lms_health_checks WHERE id > " + healthStart),
      sql("SELECT CONCAT_WS('|', operation_key, subject_ref, last_error, result_ref) FROM lms_operations"),
      sql("SELECT CONCAT_WS('|', action, description, metadata) FROM user_activity_logs WHERE action LIKE 'lms.moodle%'"),
    ].join('\n');
    const stored = [
      sql("SELECT CONCAT_WS('|', base_url, token_last4, token_state, account_username, site_release, site_name, site_url_reported, last_test_message, last_test_errorcode, last_checks) FROM lms_moodle_settings"),
      sql("SELECT CONCAT_WS('|', capability, token_last4, token_state, account_username, site_release, last_test_message, last_test_errorcode, last_checks) FROM lms_moodle_capabilities"),
    ].join('\n');
    check('no token in any log, health, ledger, audit or settings column (incl. stored checks)', noSecret(dump) && noSecret(stored));
    check("Moodle's debuginfo (which echoed the token) is not stored", !/debug/i.test(dump + stored));
    check('tokens stored encrypted (v1: AES-256-GCM)', rows('SELECT token_encrypted FROM lms_moodle_capabilities WHERE token_encrypted IS NOT NULL').every(([v]) => v.startsWith('v1:') && noSecret(v))
      && sql('SELECT token_encrypted FROM lms_moodle_settings').startsWith('v1:'));
    check('service-account names are kept only in the settings, never in logs or health checks', !ACCOUNTS.some((a) => dump.includes(a)) && stored.includes('ws_platform'));
    check('no email address, name or private key from site info is stored', !/@/.test(dump + stored) && !/privatekey|Service Account/.test(dump + stored));
    check('every test logged with its own operation identifier', (() => { const r = rows("SELECT COUNT(*), COUNT(DISTINCT operation_key) FROM lms_sync_log WHERE operation = 'test_connection' AND operation_key IS NOT NULL AND id > " + logStart)[0]; return Number(r[0]) > 10 && r[0] === r[1]; })());
    const READS = [F.site, F.lookup, F.list, F.courses];
    check('only read-only calls reached the fake Moodle; no account or enrolment function', seen.every((x) => !x.fn || READS.includes(x.fn)), [...new Set(seen.map((x) => x.fn))].join());
    check('all five capabilities are still OFF (the suite never switched one on)', rows('SELECT enabled FROM lms_moodle_capabilities').every(([e]) => e === '0') && rows('SELECT COUNT(*) FROM lms_moodle_capabilities')[0][0] === '5');

    // ---------------------------------------------------------- existing LMS connector unchanged
    const legacy = await ON('GET', '/api/lms/settings', SA);
    const keys = Object.keys(legacy.json?.data || {}).sort().join(',');
    check('existing GET /api/lms/settings keeps its response shape', legacy.status === 200 && keys === 'adapterAvailable,configured,enabled,encryptionReady,hasApiKey,keyReadable,lastTest,maskedApiKey,provider,providers,baseUrl,updatedAt'.split(',').sort().join(','), keys);
  } catch (err) {
    check('suite ran to completion', false, err.stack || err.message);
  } finally {
    try { execFileSync(PHP, [path.join(ROOT, 'scripts/moodle-l1-fixtures.php'), 'teardown'], { cwd: ROOT, encoding: 'utf8' }); } catch { /* best effort */ }
    for (const p of procs) { try { p.kill(); } catch { /* gone */ } }
    for (const s of sockets) s.destroy();
    httpServer.close();
    if (httpsServer) httpsServer.close();
    if (certDir) fs.rmSync(certDir, { recursive: true, force: true });
  }
  const out = path.join(ROOT, 'docs/architecture/phase-l2-moodle-connection-results.json');
  fs.writeFileSync(out, JSON.stringify({ stage: 'L2', suite: 'test-moodle-connection-l2', db: DB, ranAt: new Date().toISOString(), pass, fail, results }, null, 2));
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
