/**
 * Stage L1 — Moodle integration foundation: API, storage, switches, logs, health and retention.
 *
 * Runs against a THROWAWAY test database and a FAKE Moodle only (mocks; no real Moodle is ever contacted):
 *   DB_DATABASE=tst_… (+ the DB_*, APP_ENV=testing and key variables of the test stack) node scripts/test-moodle-foundation-l1.cjs
 *
 * It starts its own fake Moodle REST server (loopback, random port) and two PHP API servers on the test database:
 * 8431 with LMS_INTEGRATION_ALLOWED=true and 8432 with it false. Fixture accounts come from
 * scripts/moodle-l1-fixtures.php (session tokens stay in memory and are never printed).
 * Writes docs/architecture/phase-l1-moodle-foundation-results.json (or MOODLE_L1_RESULTS, for regression runs).
 *
 * Stage L2 adjustments (PHASE_L2_IMPLEMENTATION_REPORT.md): the fake answers the read-only permission probes for
 * functions in the token's service (Moodle's accessexception otherwise); a capability is enabled only after its OWN
 * test (the general connection test no longer passes capabilities); a capability test's `ok` is the capability's
 * overall result; a refused token shows the connection status "auth_failed"; Moodle calls are site info plus probes.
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
const PORT_ON = 8431, PORT_OFF = 8432;

const TOKEN = 'connTokenL1fixture0123456789abcdef';
const KPI_TOKEN = 'kpiTokenL1fixture0123456789abcdef0';
const EXCESS_TOKEN = 'excessTokenL1fixture0123456789abcd';
const BAD_TOKEN = 'badTokenL1fixture0123456789abcdef0';
const SECRETS = [TOKEN, KPI_TOKEN, EXCESS_TOKEN, BAD_TOKEN];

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
const seen = [];
const FUNCS = {
  [TOKEN]: ['core_webservice_get_site_info', 'core_user_get_users_by_field'],
  [KPI_TOKEN]: ['core_webservice_get_site_info', 'core_reportbuilder_list_reports', 'core_reportbuilder_retrieve_report'],
  [EXCESS_TOKEN]: ['core_webservice_get_site_info', 'core_reportbuilder_list_reports', 'core_reportbuilder_retrieve_report', 'core_user_create_users'],
};
const sockets = new Set();
const moodle = http.createServer((req, res) => {
  const chunks = [];
  req.on('data', (c) => chunks.push(c));
  req.on('end', () => {
    const raw = Buffer.concat(chunks).toString('utf8');
    const form = new URLSearchParams(raw);
    seen.push({ url: req.url, method: req.method, type: req.headers['content-type'] || '', fn: form.get('wsfunction'), token: form.get('wstoken') });
    if (req.url.startsWith('/hang/')) return; // never answers
    const json = (b) => { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(b)); };
    const fns = FUNCS[form.get('wstoken')];
    if (!fns) return json({ exception: 'moodle_exception', errorcode: 'invalidtoken', message: 'Invalid token - token not found', debuginfo: 'debug ' + form.get('wstoken') });
    const fn = form.get('wsfunction');
    if (fn !== 'core_webservice_get_site_info') {
      if (!fns.includes(fn)) return json({ exception: 'webservice_access_exception', errorcode: 'accessexception', message: 'Access control exception' });
      return json(fn === 'core_reportbuilder_list_reports' ? { reports: [], warnings: [] } : []); // read-only permission probes (L2)
    }
    return json({ sitename: 'Fake TST LMS', username: 'integration.account', userid: 9, release: '5.0.2 (Build: 20250811)', version: '2025041402', functions: fns.map((name) => ({ name, version: '1' })) });
  });
});
moodle.on('connection', (s) => { sockets.add(s); s.on('close', () => sockets.delete(s)); });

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
async function api(port, method, p, who, body) {
  const headers = { Accept: 'application/json' };
  if (who) { headers.Cookie = 'tst_session=' + who.token; if (method !== 'GET' && who.csrf) headers['X-CSRF-Token'] = who.csrf; }
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const t0 = Date.now();
  const res = await fetch(`http://127.0.0.1:${port}${p}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await res.text();
  let json = null; try { json = JSON.parse(text); } catch { /* not json */ }
  return { status: res.status, json, text, ms: Date.now() - t0 };
}
const phpCli = (script, extraEnv = {}) => execFileSync(PHP, [script], { cwd: API, env: { ...process.env, ...extraEnv }, encoding: 'utf8' });
// Async: a synchronous child blocks Node's event loop, so the in-process fake Moodle could not answer it.
const phpCliAsync = (script, extraEnv = {}) => new Promise((resolve) => {
  const p = spawn(PHP, [script], { cwd: API, env: { ...process.env, ...extraEnv }, windowsHide: true });
  let out = '';
  p.stdout.on('data', (d) => { out += d; });
  p.on('close', (code) => resolve({ code, out }));
});

(async () => {
  console.log(`Stage L1 Moodle foundation check (DB ${DB}; fake Moodle only)`);
  await new Promise((r) => moodle.listen(0, '127.0.0.1', r));
  const MP = moodle.address().port;
  const SITE = `http://127.0.0.1:${MP}/ok`;
  startPhp(PORT_ON, true);
  startPhp(PORT_OFF, false);
  let fx;
  try {
    await waitFor(PORT_ON); await waitFor(PORT_OFF);
    fx = JSON.parse(execFileSync(PHP, [path.join(ROOT, 'scripts/moodle-l1-fixtures.php'), 'setup'], { cwd: ROOT, encoding: 'utf8' }));
    const SA = fx.superAdmin, ADMIN = fx.admin, AGENT = fx.agent;
    const ON = (m, p, w, b) => api(PORT_ON, m, p, w, b), OFF = (m, p, w, b) => api(PORT_OFF, m, p, w, b);

    // ---------------------------------------------------------- Super Admin only
    check('unauthenticated: GET /api/lms/moodle refused (401)', (await ON('GET', '/api/lms/moodle')).status === 401);
    const adminOk = await ON('GET', '/api/lms/overview', ADMIN);
    check('setup: the staff Admin session is valid (GET /api/lms/overview 200)', adminOk.status === 200, adminOk.status);
    for (const [label, who] of [['staff Admin', ADMIN], ['Sales Agent', AGENT]]) {
      const routes = [['GET', '/api/lms/moodle'], ['PUT', '/api/lms/moodle/connection', { baseUrl: SITE }], ['POST', '/api/lms/moodle/test'],
        ['PUT', '/api/lms/moodle/capabilities/learner_lookup', { enabled: true }], ['POST', '/api/lms/moodle/capabilities/learner_lookup/test']];
      const st = [];
      for (const [m, p, b] of routes) st.push((await ON(m, p, who, b)).status);
      check(`${label}: every Moodle route refused (403)`, st.every((s) => s === 403), st.join(','));
    }
    check('Super Admin: a change without the CSRF token is refused (419)', (await ON('PUT', '/api/lms/moodle/connection', { token: SA.token }, { baseUrl: SITE })).status === 419);

    // ---------------------------------------------------------- defaults
    let g = await ON('GET', '/api/lms/moodle', SA);
    const caps = (r) => Object.fromEntries((r.json?.data?.capabilities || r.json?.data?.settings?.capabilities || []).map((c) => [c.key, c]));
    let C = caps(g);
    check('defaults: exactly the five capabilities, every one OFF', g.status === 200 && JSON.stringify(Object.keys(C)) === JSON.stringify(['contact_subscription', 'learner_lookup', 'course_enrolment', 'kpi_reporting', 'wesafety_reporting'])
      && Object.values(C).every((c) => c.enabled === false), JSON.stringify(Object.values(C).map((c) => [c.key, c.enabled])));
    check('defaults: migration 033 stored every switch as 0', rows('SELECT enabled FROM lms_moodle_capabilities').every(([e]) => e === '0') && rows('SELECT COUNT(*) FROM lms_moodle_capabilities')[0][0] === '5');
    check('defaults: connection "not_configured"; this server allows LMS traffic, the other does not',
      g.json.data.connection.status === 'not_configured' && g.json.data.integrationAllowed === true && (await OFF('GET', '/api/lms/moodle', SA)).json.data.integrationAllowed === false);

    // ---------------------------------------------------------- credentials
    check('validation: a site address with a query string is refused (422)', (await ON('PUT', '/api/lms/moodle/connection', SA, { baseUrl: SITE + '?wstoken=x' })).status === 422);
    check('validation: a token with spaces is refused (422)', (await ON('PUT', '/api/lms/moodle/connection', SA, { baseUrl: SITE, token: 'has spaces in it 1234' })).status === 422);
    let s = await ON('PUT', '/api/lms/moodle/connection', SA, { baseUrl: SITE, token: TOKEN, expectedVersion: '5.0' });
    check('save connection: 200; the response never contains the token, only a mask with the last 4 characters',
      s.status === 200 && noSecret(s.text) && s.json.data.connection.maskedToken === '••••••••' + TOKEN.slice(-4) && s.json.data.connection.hasToken === true, s.status);
    const stored = rows('SELECT token_encrypted, token_last4 FROM lms_moodle_settings WHERE id = 1')[0];
    check('storage: the token is encrypted at rest (v1: AES-256-GCM), never in clear text', stored[0].startsWith('v1:') && !stored[0].includes(TOKEN) && stored[1] === TOKEN.slice(-4));
    check('nothing was sent to Moodle by saving settings', seen.length === 0, seen.length);

    // ---------------------------------------------------------- global switch off
    let t = await OFF('POST', '/api/lms/moodle/test', SA);
    check('LMS_INTEGRATION_ALLOWED=false: the test sends NOTHING to Moodle', t.status === 200 && t.json.data.ok === false && t.json.data.sent === false && seen.length === 0, JSON.stringify(t.json?.data?.message));
    let e = await OFF('PUT', '/api/lms/moodle/capabilities/learner_lookup', SA, { enabled: true });
    check('LMS_INTEGRATION_ALLOWED=false: a capability cannot be enabled (422)', e.status === 422 && /LMS_INTEGRATION_ALLOWED/.test(e.json?.message || ''), e.status);

    // ---------------------------------------------------------- enable only after a passing test
    e = await ON('PUT', '/api/lms/moodle/capabilities/learner_lookup', SA, { enabled: true });
    check('before any test: enabling refused (422, "successful connection test first")', e.status === 422 && /connection test/.test(e.json?.message || ''), e.json?.message);
    t = await ON('POST', '/api/lms/moodle/test', SA);
    const req = seen[seen.length - 1] || {};
    check('connection test against the fake Moodle passes and reports the release', t.status === 200 && t.json.data.ok === true && /5\.0\.2/.test(t.json.data.message), JSON.stringify(t.json?.data?.message));
    check('the test request: POST, form-encoded, token in the body, no query string', req.method === 'POST' && req.url === '/ok/webservice/rest/server.php' && /x-www-form-urlencoded/.test(req.type) && req.token === TOKEN && req.fn === 'core_webservice_get_site_info');
    await ON('POST', '/api/lms/moodle/capabilities/learner_lookup/test', SA); // L2: a capability needs its own test
    g = await ON('GET', '/api/lms/moodle', SA); C = caps(g);
    const conn = g.json.data.connection;
    check('status: connected, version matches 5.0, last successful connection recorded', conn.status === 'connected' && conn.versionMatches === true && !!conn.lastSuccessAt && conn.siteRelease.startsWith('5.0.2'));
    check('capabilities re-evaluated: lookup passes; KPI lists missing report functions; subscription not testable',
      C.learner_lookup.lastTest?.ok === true && C.learner_lookup.canEnable === true && C.kpi_reporting.lastTest?.ok === false
      && C.kpi_reporting.missingFunctions.includes('core_reportbuilder_retrieve_report') && C.contact_subscription.testable === false && C.contact_subscription.canEnable === false);
    check('nothing is enabled by a test alone', Object.values(C).every((c) => c.enabled === false));
    check('enable: a non-boolean value is refused (422)', (await ON('PUT', '/api/lms/moodle/capabilities/learner_lookup', SA, { enabled: '1' })).status === 422);
    e = await ON('PUT', '/api/lms/moodle/capabilities/learner_lookup', SA, { enabled: true });
    check('explicit enable after a passing test: learner lookup ON', e.status === 200 && caps(e).learner_lookup.enabled === true && caps(e).learner_lookup.inUse === false, e.status);
    check('enable refused for KPI reporting (its test failed) and contact subscription (blocked)',
      (await ON('PUT', '/api/lms/moodle/capabilities/kpi_reporting', SA, { enabled: true })).status === 422 && (await ON('PUT', '/api/lms/moodle/capabilities/contact_subscription', SA, { enabled: true })).status === 422);
    check('switches are independent: only learner lookup is on', rows("SELECT capability FROM lms_moodle_capabilities WHERE enabled = 1").map((r) => r[0]).join() === 'learner_lookup');
    e = await ON('PUT', '/api/lms/moodle/capabilities/learner_lookup', SA, { enabled: false });
    check('switch off works at any time', e.status === 200 && caps(e).learner_lookup.enabled === false);
    await ON('PUT', '/api/lms/moodle/capabilities/learner_lookup', SA, { enabled: true });

    // ---------------------------------------------------------- capability's own token (least privilege)
    s = await ON('PUT', '/api/lms/moodle/capabilities/kpi_reporting', SA, { token: KPI_TOKEN });
    check('own capability token saved: masked, never returned', s.status === 200 && noSecret(s.text) && caps(s).kpi_reporting.maskedToken === '••••••••' + KPI_TOKEN.slice(-4));
    t = await ON('POST', '/api/lms/moodle/capabilities/kpi_reporting/test', SA);
    check('KPI reporting test with its own token passes', t.json?.data?.ok === true && seen[seen.length - 1].token === KPI_TOKEN, t.json?.data?.message);
    e = await ON('PUT', '/api/lms/moodle/capabilities/kpi_reporting', SA, { enabled: true });
    check('KPI reporting can now be enabled', e.status === 200 && caps(e).kpi_reporting.enabled === true);
    s = await ON('PUT', '/api/lms/moodle/capabilities/wesafety_reporting', SA, { token: EXCESS_TOKEN });
    t = await ON('POST', '/api/lms/moodle/capabilities/wesafety_reporting/test', SA);
    g = await ON('GET', '/api/lms/moodle', SA); C = caps(g);
    check('a token that can also create Moodle accounts fails the test (excess function) and cannot be enabled',
      t.json?.data?.ok === false && C.wesafety_reporting.lastTest?.ok === false && C.wesafety_reporting.excessFunctions.includes('core_user_create_users')
      && (await ON('PUT', '/api/lms/moodle/capabilities/wesafety_reporting', SA, { enabled: true })).status === 422, JSON.stringify(C.wesafety_reporting.lastTest));

    // ---------------------------------------------------------- invalid credentials
    s = await ON('PUT', '/api/lms/moodle/connection', SA, { baseUrl: SITE, token: BAD_TOKEN, expectedVersion: '5.0' });
    C = caps(s);
    check('changing the connection token switches off the capabilities that use it (learner lookup) and clears their test',
      C.learner_lookup.enabled === false && C.learner_lookup.lastTest === null && C.kpi_reporting.enabled === true, JSON.stringify([C.learner_lookup.enabled, C.kpi_reporting.enabled]));
    t = await ON('POST', '/api/lms/moodle/test', SA);
    const lastLog = rows("SELECT status, lms_errorcode, http_status, message FROM lms_sync_log WHERE capability = 'connection' AND operation = 'test_connection' ORDER BY id DESC LIMIT 1")[0] || [];
    check('invalid token (Moodle error in an HTTP 200 answer): test fails, logged with errorcode invalidtoken',
      t.json?.data?.ok === false && t.json.data.sent === true && lastLog[0] === 'failed' && lastLog[1] === 'invalidtoken' && lastLog[2] === '200', JSON.stringify(lastLog));
    check('the debuginfo Moodle sent (it echoed the token) is not stored', noSecret(lastLog[3]) && !/debug/.test(lastLog[3] || ''), lastLog[3]);
    check('after a failed test the lookup capability cannot be enabled', (await ON('PUT', '/api/lms/moodle/capabilities/learner_lookup', SA, { enabled: true })).status === 422);
    g = await ON('GET', '/api/lms/moodle', SA);
    check('error summary counts the failure and shows the Moodle error code', g.json.data.errors.last24h >= 1 && g.json.data.errors.recent.some((x) => x.errorcode === 'invalidtoken') && ['failed', 'auth_failed'].includes(g.json.data.connection.status));

    // ---------------------------------------------------------- timeout
    await ON('PUT', '/api/lms/moodle/connection', SA, { baseUrl: `http://127.0.0.1:${MP}/hang`, token: TOKEN, expectedVersion: '5.0' });
    t = await ON('POST', '/api/lms/moodle/test', SA);
    const hl = rows("SELECT ok, message FROM lms_health_checks WHERE capability = 'connection' ORDER BY id DESC LIMIT 1")[0] || [];
    check('timeout: the test gives up after LMS_TIMEOUT_SECONDS (2 s) and fails safely', t.json?.data?.ok === false && t.ms < 9000 && /No answer from Moodle/.test(t.json.data.message), `${t.ms} ms: ${t.json?.data?.message}`);
    check('timeout recorded as a failed health check', hl[0] === '0', JSON.stringify(hl));

    // ---------------------------------------------------------- health job
    s = await ON('PUT', '/api/lms/moodle/connection', SA, { baseUrl: SITE, token: TOKEN, expectedVersion: '5.0' });
    check('changing the site address switched off every capability, including those with their own token', Object.values(caps(s)).every((c) => c.enabled === false && c.lastTest === null));
    await ON('POST', '/api/lms/moodle/capabilities/kpi_reporting/test', SA);
    await ON('PUT', '/api/lms/moodle/capabilities/kpi_reporting', SA, { enabled: true });
    const n0 = seen.length;
    const offOut = phpCli('database/lms-health.php', { LMS_INTEGRATION_ALLOWED: 'false' });
    check('health job with LMS traffic not allowed: nothing checked, nothing sent', /Nothing checked/.test(offOut) && seen.length === n0, offOut.trim());
    const on = await phpCliAsync('database/lms-health.php', { LMS_INTEGRATION_ALLOWED: 'true', LMS_TIMEOUT_SECONDS: '2' });
    check('health job re-tests the enabled capability (KPI reporting) with its own token', on.code === 0 && /kpi_reporting: ok/.test(on.out) && seen[seen.length - 1].token === KPI_TOKEN, on.out.trim());
    check('a health check is recorded for the capability', rows("SELECT ok FROM lms_health_checks WHERE capability = 'kpi_reporting' ORDER BY id DESC LIMIT 1")[0]?.[0] === '1');
    sql("UPDATE lms_moodle_settings SET base_url = 'http://127.0.0.1:" + MP + "/hang' WHERE id = 1");
    sql("UPDATE lms_moodle_capabilities SET enabled = 1 WHERE capability = 'kpi_reporting'");
    const down = await phpCliAsync('database/lms-health.php', { LMS_INTEGRATION_ALLOWED: 'true', LMS_TIMEOUT_SECONDS: '2' });
    check('health job: a capability whose check fails (timeout) is switched off automatically', down.code === 1 && rows("SELECT enabled FROM lms_moodle_capabilities WHERE capability = 'kpi_reporting'")[0][0] === '0', down.out.trim());
    sql("UPDATE lms_moodle_settings SET base_url = '" + SITE + "' WHERE id = 1");

    // ---------------------------------------------------------- retry-safe identifiers
    const ledger = JSON.parse(execFileSync(PHP, [path.join(ROOT, 'scripts/moodle-l1-fixtures.php'), 'ledger'], { cwd: ROOT, encoding: 'utf8' }));
    for (const l of ledger) check('ledger: ' + l.name, l.ok, l.detail);
    const opKeys = rows("SELECT COUNT(*), COUNT(DISTINCT operation_key) FROM lms_sync_log WHERE operation = 'test_connection' AND operation_key IS NOT NULL")[0];
    check('every Moodle test call is logged with its own operation identifier', Number(opKeys[0]) > 0 && opKeys[0] === opKeys[1], JSON.stringify(opKeys));

    // ---------------------------------------------------------- retention
    sql(`INSERT INTO lms_sync_log (operation, capability, entity_type, status, message, created_at) VALUES ('l1_old', 'connection', 'moodle', 'ok', 'L1 retention probe', UTC_TIMESTAMP() - INTERVAL 400 DAY), ('l1_recent', 'connection', 'moodle', 'ok', 'L1 retention probe', UTC_TIMESTAMP() - INTERVAL 300 DAY)`);
    sql(`INSERT INTO lms_health_checks (capability, checked_at, ok, message) VALUES ('l1probe', UTC_TIMESTAMP() - INTERVAL 100 DAY, 1, 'old'), ('l1probe', UTC_TIMESTAMP() - INTERVAL 80 DAY, 1, 'recent')`);
    sql(`INSERT INTO lms_operations (operation_key, capability, operation, status, attempts, first_attempt_at, last_attempt_at) VALUES ('l1ret:done', 'x', 'y', 'succeeded', 1, UTC_TIMESTAMP() - INTERVAL 400 DAY, UTC_TIMESTAMP() - INTERVAL 400 DAY), ('l1ret:unknown', 'x', 'y', 'unknown', 1, UTC_TIMESTAMP() - INTERVAL 400 DAY, UTC_TIMESTAMP() - INTERVAL 400 DAY)`);
    const retOut = phpCli('database/lms-retention.php');
    const left = [sql("SELECT GROUP_CONCAT(operation ORDER BY operation) FROM lms_sync_log WHERE message = 'L1 retention probe'"), sql("SELECT GROUP_CONCAT(message) FROM lms_health_checks WHERE capability = 'l1probe'"), sql("SELECT GROUP_CONCAT(operation_key) FROM lms_operations WHERE operation_key LIKE 'l1ret:%'")];
    check('retention: sync log > 365 days deleted, 300 days kept; health > 90 days deleted, 80 days kept; unfinished operations kept',
      left[0] === 'l1_recent' && left[1] === 'recent' && left[2] === 'l1ret:unknown', JSON.stringify(left) + ' ' + retOut.trim());
    sql("DELETE FROM lms_sync_log WHERE message = 'L1 retention probe'"); sql("DELETE FROM lms_health_checks WHERE capability = 'l1probe'"); sql("DELETE FROM lms_operations WHERE operation_key LIKE 'l1ret:%'");

    // ---------------------------------------------------------- no secrets, no personal data in stored logs
    const dump = [sql('SELECT CONCAT_WS(\'|\', operation, capability, operation_key, message, lms_errorcode) FROM lms_sync_log'), sql('SELECT CONCAT_WS(\'|\', capability, message) FROM lms_health_checks'),
      sql('SELECT CONCAT_WS(\'|\', operation_key, subject_ref, last_error, result_ref) FROM lms_operations'), sql("SELECT CONCAT_WS('|', action, description, metadata) FROM user_activity_logs WHERE action LIKE 'lms.moodle%'"),
      sql('SELECT CONCAT_WS(\'|\', base_url, token_last4, site_release, last_test_message) FROM lms_moodle_settings')].join('\n');
    check('no token in any log, health, ledger, audit or settings column (only last 4 characters)', noSecret(dump));
    check('no email address in the LMS sync log, health checks or ledger', !/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i.test(dump.split('\n').slice(0, 3).join('\n')));
    const READS = ['core_webservice_get_site_info', 'core_user_get_users_by_field', 'core_enrol_get_users_courses', 'core_reportbuilder_list_reports'];
    check('only read-only calls reached the fake Moodle (site info and permission probes); no account or enrolment function', seen.every((x) => READS.includes(x.fn)), [...new Set(seen.map((x) => x.fn))].join());

    // ---------------------------------------------------------- existing LMS connector unchanged
    const legacy = await ON('GET', '/api/lms/settings', SA);
    const keys = Object.keys(legacy.json?.data || {}).sort().join(',');
    check('existing GET /api/lms/settings keeps its response shape', legacy.status === 200 && keys === 'adapterAvailable,configured,enabled,encryptionReady,hasApiKey,keyReadable,lastTest,maskedApiKey,provider,providers,baseUrl,updatedAt'.split(',').sort().join(','), keys);
    const ov = await ON('GET', '/api/lms/overview', SA);
    check('existing GET /api/lms/overview still answers 200', ov.status === 200);
  } catch (err) {
    check('suite ran to completion', false, err.message);
  } finally {
    try { execFileSync(PHP, [path.join(ROOT, 'scripts/moodle-l1-fixtures.php'), 'teardown'], { cwd: ROOT, encoding: 'utf8' }); } catch { /* best effort */ }
    for (const p of procs) { try { p.kill(); } catch { /* gone */ } }
    for (const s of sockets) s.destroy();
    moodle.close();
  }
  const out = process.env.MOODLE_L1_RESULTS ? path.resolve(ROOT, process.env.MOODLE_L1_RESULTS) : path.join(ROOT, 'docs/architecture/phase-l1-moodle-foundation-results.json');
  fs.writeFileSync(out, JSON.stringify({ stage: 'L1', suite: 'test-moodle-foundation-l1', db: DB, ranAt: new Date().toISOString(), pass, fail, results }, null, 2));
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
