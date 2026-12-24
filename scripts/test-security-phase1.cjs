/**
 * Phase 1.1 security regression suite (black box, nothing mocked).
 *
 * Runs against a LOCAL running stack: the Node reverse proxy (BASE_URL) -> PHP API -> MySQL, plus
 * optional direct targets. It complements scripts/test-security.cjs (shell gate, logout, role matrix).
 *
 *   BASE_URL=http://127.0.0.1:3000 node scripts/test-security-phase1.cjs
 *
 * Optional environment:
 *   VITE_URL      direct Vite dev server to probe for private-file exposure (e.g. http://127.0.0.1:5173)
 *   APACHE_BASE   repo URL under Apache, e.g. http://127.0.0.1/TST-WESAFETY-INTEGRATED (web-root exposure)
 *   PHP_BIN / PHP_CGI   PHP CLI / php-cgi binaries (default: C:\xampp\php\php.exe and php-cgi.exe)
 *   TEST_SUPER_ADMIN_EMAIL / TEST_SUPER_ADMIN_PASSWORD   otherwise a temporary Super Admin fixture is used
 *   ALLOW_NON_LOOPBACK=1   required to point BASE_URL at anything but localhost (don't: it writes data)
 *
 * SIDE EFFECTS (test database only!): creates temporary @sec-test.invalid accounts, a support request,
 * marketing materials, uploads and failed sign-in rows. Accounts are removed by security-fixtures.php
 * teardown and files written by this run are deleted afterwards. Never run it against production.
 *
 * Output: console + docs/security/phase-1-1-test-results.json. Exit 1 if any check FAILS.
 * "WARN" lines are confirmed, documented outstanding risks: they are reported but do not fail the run.
 */
'use strict';
const http = require('node:http');
const net = require('node:net');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { execFileSync, spawnSync } = require('node:child_process');

const BASE = process.env.BASE_URL || 'http://127.0.0.1:3000';
const VITE = process.env.VITE_URL || '';
const APACHE = (process.env.APACHE_BASE || '').replace(/\/+$/, '');
const ROOT = path.resolve(__dirname, '..');
const API_ROOT = path.join(ROOT, 'apps', 'platform', 'api');
const PHP = process.env.PHP_BIN || (fs.existsSync('C:\\xampp\\php\\php.exe') ? 'C:\\xampp\\php\\php.exe' : 'php');
const PHP_CGI = process.env.PHP_CGI || path.join(path.dirname(PHP), process.platform === 'win32' ? 'php-cgi.exe' : 'php-cgi');
const FIXTURES = path.join(__dirname, 'security-fixtures.php');
const NONE = '999999999'; // path parameter value: never an existing row, so a fail-open would not touch real data

if (!['127.0.0.1', 'localhost', '[::1]'].includes(new URL(BASE).hostname) && process.env.ALLOW_NON_LOOPBACK !== '1') {
  console.error('Refusing to run against a non-loopback BASE_URL (this suite writes test data). Set ALLOW_NON_LOOPBACK=1 to override.');
  process.exit(2);
}

// ------------------------------------------------------------------ http helpers
const LEAK = /SQLSTATE|PDOException|Stack trace|Fatal error|Uncaught |on line \d+|[A-Z]:\\(?:xampp|Users)\\|\/app\/(?:Services|Core|Controllers)\/\w+\.php/;
const leaks = [];

// One retry on a transport-level error (e.g. ETIMEDOUT after thousands of short-lived local connections on
// Windows). HTTP statuses are never retried, so a real refusal or failure is always reported as-is.
async function request(base, p, opts = {}) {
  const first = await requestOnce(base, p, opts);
  if (typeof first.status === 'number' || opts.noRetry) return first;
  await new Promise((r) => setTimeout(r, 500));
  return requestOnce(base, p, opts);
}

function requestOnce(base, p, { method = 'GET', headers = {}, body, raw, timeout = 30000 } = {}) {
  return new Promise((resolve) => {
    const u = new URL(base);
    const prefix = u.pathname.replace(/\/+$/, '');
    let payload = null;
    const h = { Accept: 'application/json', ...headers };
    if (raw !== undefined) payload = raw;
    else if (body !== undefined) { payload = Buffer.from(JSON.stringify(body)); h['Content-Type'] = h['Content-Type'] || 'application/json'; }
    if (payload) h['Content-Length'] = Buffer.byteLength(payload);
    const started = Date.now();
    const r = http.request({ method, hostname: u.hostname, port: u.port || 80, path: prefix + p, headers: h, agent: false }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        const buf = Buffer.concat(chunks);
        const text = buf.toString('utf8');
        const out = { status: res.statusCode, headers: res.headers, text, buf, ms: Date.now() - started,
          json() { try { return JSON.parse(text); } catch { return null; } } };
        if ((prefix + p).startsWith('/api') && LEAK.test(text)) leaks.push(`${method} ${p} -> ${res.statusCode}`);
        resolve(out);
      });
    });
    r.setTimeout(timeout, () => r.destroy(new Error('timeout')));
    r.on('error', (e) => resolve({ status: 'ERR ' + (e.code || e.message), headers: {}, text: '', buf: Buffer.alloc(0), ms: Date.now() - started, json: () => null }));
    if (payload) r.write(payload);
    r.end();
  });
}
const api = (p, o) => request(BASE, p, o);

function multipart(fields, file) {
  const boundary = '----p11' + crypto.randomBytes(8).toString('hex');
  const parts = [];
  for (const [k, v] of Object.entries(fields || {})) parts.push(Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="${k}"\r\n\r\n${v}\r\n`));
  if (file) {
    parts.push(Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${file.name}"\r\nContent-Type: ${file.type || 'application/octet-stream'}\r\n\r\n`));
    parts.push(Buffer.isBuffer(file.data) ? file.data : Buffer.from(file.data));
    parts.push(Buffer.from('\r\n'));
  }
  parts.push(Buffer.from(`--${boundary}--\r\n`));
  return { raw: Buffer.concat(parts), contentType: `multipart/form-data; boundary=${boundary}` };
}

// ------------------------------------------------------------------ reporting
let pass = 0, fail = 0, warn = 0, skip = 0;
const results = [];
let section = '';
function begin(name) { section = name; console.log('\n' + name); }
function check(name, ok, detail = '') {
  results.push({ section, name, result: ok ? 'PASS' : 'FAIL', detail: String(detail) });
  if (ok) { pass++; console.log('  PASS  ' + name); } else { fail++; console.log('  FAIL  ' + name + (detail ? '  -> ' + detail : '')); }
  return !!ok;
}
function warning(name, detail = '') { warn++; results.push({ section, name, result: 'WARN', detail: String(detail) }); console.log('  WARN  ' + name + (detail ? '  -> ' + detail : '')); }
function skipped(name, why) { skip++; results.push({ section, name, result: 'SKIP', detail: why }); console.log('  SKIP  ' + name + '  -> ' + why); }

const denied = (r) => r.status === 401 || r.status === 403;
const cookieOf = (setCookie, name) => (([].concat(setCookie || [])).find((c) => c.startsWith(name + '=')) || '').split(';')[0].slice(name.length + 1);
const S = (token, csrf) => ({ Cookie: `tst_session=${token}` + (csrf ? `; tst_csrf=${csrf}` : ''), ...(csrf ? { 'X-CSRF-Token': csrf } : {}) });

// ------------------------------------------------------------------ local helpers
function php(args, opts = {}) { return execFileSync(PHP, args, { encoding: 'utf8', ...opts }); }
function phpCode(code, env = {}) { return spawnSync(PHP, [], { input: code, encoding: 'utf8', env: { ...process.env, ...env } }); }
function residueCount() {
  const r = phpCode(`<?php require ${JSON.stringify(path.join(API_ROOT, 'bootstrap.php').replace(/\\/g, '/'))}; echo App\\Core\\Database::value("SELECT COUNT(*) FROM users WHERE email LIKE '%@sec-test.invalid'");`);
  return r.status === 0 ? Number(String(r.stdout).trim()) : NaN;
}
const UPLOAD_DIRS = ['storage/materials', 'storage/uploads/support', 'storage/uploads/avatars', 'storage/uploads/courses'].map((d) => path.join(API_ROOT, d));
function snapshot() { const s = new Set(); for (const d of UPLOAD_DIRS) { try { for (const f of fs.readdirSync(d)) s.add(path.join(d, f)); } catch { /* dir may not exist */ } } return s; }

// Tiny valid images / documents (generated, harmless).
const PNG_1PX = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
const PHP_TEXT = Buffer.from('<?php echo "p11-upload-test"; ?>\n');
const SVG_TEXT = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"><script>alert(1)</script></svg>');
const dataUrl = (mime, buf) => `data:${mime};base64,${buf.toString('base64')}`;

// Private files that must never be served by the dev servers (relative to apps/platform).
const ABS_PLATFORM = '/' + path.join(ROOT, 'apps', 'platform').replace(/\\/g, '/');
const PRIVATE_PROBES = [
  ['/@fs api/.env', `/@fs${ABS_PLATFORM}/api/.env`],
  ['/@fs API/.ENV (case variant)', `/@fs${ABS_PLATFORM}/API/.ENV`],
  ['/@fs api/.env.example', `/@fs${ABS_PLATFORM}/api/.env.example`],
  ['/@fs storage/logs/php-error.log', `/@fs${ABS_PLATFORM}/api/storage/logs/php-error.log`],
  ['/@fs config/database.php', `/@fs${ABS_PLATFORM}/api/config/database.php`],
  ['/@fs bootstrap.php', `/@fs${ABS_PLATFORM}/api/bootstrap.php`],
  ['/@fs storage/materials/ (listing)', `/@fs${ABS_PLATFORM}/api/storage/materials/`],
  ['/@fs audit/ evidence', `/@fs${ABS_PLATFORM}/audit/application-build.log`],
  ['/@fs %2e%2e escape to repo root', `/@fs${ABS_PLATFORM}/src/%2e%2e/api/.env`],
  ['/API/storage/logs/php-error.log (case bypass of /api proxy)', '/API/storage/logs/php-error.log'],
  ['/Api/config/database.php', '/Api/config/database.php'],
  ['/aPI/.env', '/aPI/.env'],
  ['/%61pi/config/database.php (encoded)', '/%61pi/config/database.php'],
  ['/%2561pi/config/database.php (double-encoded)', '/%2561pi/config/database.php'],
  ['/audit/application-build.log', '/audit/application-build.log'],
  ['/Audit/application-build.log', '/Audit/application-build.log'],
  ['/src/%2e%2e%2fapi%2fconfig%2fdatabase.php', '/src/%2e%2e%2fapi%2fconfig%2fdatabase.php'],
  ['/.env', '/.env'],
  ['/.git/config', '/.git/config'],
  ['/.htaccess', '/.htaccess'],
  ['/API%5cconfig%5cdatabase.php (backslash)', '/API%5cconfig%5cdatabase.php'],
  ['/API/config/database.php. (trailing dot)', '/API/config/database.php.'],
  ['/API/config/database.php::$DATA (ADS)', '/API/config/database.php::$DATA'],
];
const SECRET_MARKERS = /DB_PASSWORD|DB_HOST=|MFA_ENCRYPTION_KEY|SEED_SUPER_ADMIN|<\?php|PHP (?:Fatal|Warning|Notice)|\[core\]|Require all denied|^\x89PNG/m;
const privateRefused = (r) => r.status !== 200 && !SECRET_MARKERS.test(r.buf.toString('latin1'));

// ================================================================== main
(async () => {
  console.log(`Phase 1.1 security suite against ${BASE}${VITE ? ' | vite ' + VITE : ''}${APACHE ? ' | apache ' + APACHE : ''}`);
  const health = await api('/api/health');
  if (typeof health.status !== 'number') { console.error('Stack not reachable on ' + BASE); process.exit(2); }

  // Routes, read from the real route table with a recording router (no side effects).
  const routesCode = `<?php
    final class R { public array $r = [];
      function add($m,$p,$h,$mw=[]){ $this->r[] = [$m,$p,array_values($mw)]; }
      function get($p,$h,$mw=[]){ $this->add('GET',$p,$h,$mw); } function post($p,$h,$mw=[]){ $this->add('POST',$p,$h,$mw); }
      function put($p,$h,$mw=[]){ $this->add('PUT',$p,$h,$mw); } function delete($p,$h,$mw=[]){ $this->add('DELETE',$p,$h,$mw); } }
    $router = new R(); require ${JSON.stringify(path.join(API_ROOT, 'routes', 'api.php').replace(/\\/g, '/'))}; echo json_encode($router->r);`;
  const rr = phpCode(routesCode);
  const routes = JSON.parse(rr.stdout || '[]').map(([method, pattern, mw]) => ({ method, pattern, mw, path: pattern.replace(/\{\w+\}/g, NONE) }));
  const isAuth = (r) => r.mw.some((m) => m === 'auth' || m.startsWith('auth:'));
  const protectedRoutes = routes.filter(isAuth);
  const saOnly = routes.filter((r) => r.mw.includes('auth:super_admin'));
  const permRoutes = routes.filter((r) => r.mw.some((m) => m.startsWith('can:')) && !r.mw.includes('auth:super_admin'));
  const PUBLIC_EXPECTED = ['GET /api/health', 'POST /api/auth/login', 'POST /api/auth/admin-login', 'POST /api/auth/register', 'GET /api/auth/password-policy',
    'POST /api/auth/forgot-password', 'POST /api/auth/reset-password', 'GET /api/settings/public', 'POST /api/affiliates/register', 'POST /api/referrals/track', 'GET /api/referrals/lookup',
    // Stage 1.3.8 (reviewed): the public website enquiry intake — off by default; Turnstile, honeypot, rate limits,
    // body cap, validation; tested by scripts/test-enquiries-phase138.cjs. See PHASE_1_3_8_IMPLEMENTATION_REPORT.md.
    'POST /api/public/enquiries',
    // Stage 1.3.10 (reviewed): read-only website form settings — accepting yes/no, and only while accepting the
    // Turnstile SITE key, widget action and privacy-notice version; no stored data or secret; tested by
    // apps/platform/tests/enquiry-website-config.test.php and scripts/test-website-forms-phase1310.cjs.
    // See PHASE_1_3_10_IMPLEMENTATION_REPORT.md.
    'GET /api/public/enquiries/config'];

  const before = snapshot();
  const runStarted = Date.now();
  let fx = null;

  try {
    // ---------------------------------------------------------------- 0. fixture script guard (before any fixture exists)
    begin('0. Fixture script cannot run outside the CLI');
    try { php([FIXTURES, 'teardown']); } catch { /* best effort */ }
    if (fs.existsSync(PHP_CGI)) {
      const n0 = residueCount();
      const cgi = spawnSync(PHP_CGI, ['-d', 'register_argc_argv=1', '-d', 'cgi.force_redirect=0'], {
        encoding: 'latin1',
        env: { ...process.env, REDIRECT_STATUS: '200', GATEWAY_INTERFACE: 'CGI/1.1', REQUEST_METHOD: 'GET', SERVER_PROTOCOL: 'HTTP/1.1',
          SCRIPT_FILENAME: FIXTURES, SCRIPT_NAME: '/scripts/security-fixtures.php', QUERY_STRING: 'setup' },
      });
      const out = String(cgi.stdout || '');
      check('php-cgi (register_argc_argv=1, ?setup) gets 404 from security-fixtures.php', /^Status: 404/mi.test(out), out.split('\r\n')[0]);
      check('php-cgi run prints no tokens or credentials', !/"token"|"password"|sec-test\.invalid/.test(out), `${out.length}B`);
      const n1 = residueCount();
      check('php-cgi run created no accounts', Number.isFinite(n0) && n0 === n1, `before ${n0}, after ${n1}`);
    } else skipped('php-cgi guard', 'php-cgi not found at ' + PHP_CGI);

    fx = JSON.parse(php([FIXTURES, 'setup']));
    let saEmail = process.env.TEST_SUPER_ADMIN_EMAIL, saPassword = process.env.TEST_SUPER_ADMIN_PASSWORD;
    if (!saEmail || !saPassword) { const t = JSON.parse(php([FIXTURES, 'sa'])); saEmail = t.email; saPassword = t.password; }
    const FX_CSRF = 'unused'; // fixture sessions are created with csrf_hash = sha256('unused')

    // Two real learners created through the public sign-up (they get a students row and a session).
    const tag = crypto.randomBytes(4).toString('hex');
    const learnerPw = 'P11-' + crypto.randomBytes(9).toString('base64url') + 'aA1!';
    async function register(key, extra = {}) {
      const r = await api('/api/auth/register', { method: 'POST', body: { firstName: 'Sec', lastName: 'Test ' + key, email: `p11-${key}-${tag}@sec-test.invalid`, phone: '+923001234567', password: learnerPw, ...extra } });
      return { r, email: `p11-${key}-${tag}@sec-test.invalid`, token: cookieOf(r.headers['set-cookie'], 'tst_session'), csrf: cookieOf(r.headers['set-cookie'], 'tst_csrf') };
    }

    // ---------------------------------------------------------------- 1. route inventory + anonymous access
    begin('1. Unauthenticated API requests');
    check('route table loaded', routes.length > 300, `${routes.length} routes`);
    const publicNow = routes.filter((r) => !isAuth(r)).map((r) => `${r.method} ${r.pattern}`);
    const unexpectedPublic = publicNow.filter((x) => !PUBLIC_EXPECTED.includes(x));
    check(`no route is public except the ${PUBLIC_EXPECTED.length} reviewed public endpoints`, unexpectedPublic.length === 0, unexpectedPublic.join(', '));
    const unsafeNoCsrf = protectedRoutes.filter((r) => r.method !== 'GET' && !r.mw.includes('csrf'));
    check('every authenticated state-changing route has CSRF middleware', unsafeNoCsrf.length === 0, unsafeNoCsrf.map((r) => r.method + ' ' + r.pattern).join(', '));
    {
      const bad = [];
      for (const r of protectedRoutes) {
        const res = await api(r.path, { method: r.method, body: r.method === 'GET' ? undefined : {} });
        if (res.status !== 401) bad.push(`${r.method} ${r.pattern} -> ${res.status}`);
      }
      check(`all ${protectedRoutes.length} protected routes return 401 without a session`, bad.length === 0, bad.slice(0, 8).join('; '));
    }
    {
      const bad = [];
      const forged = crypto.randomBytes(32).toString('hex');
      for (const r of protectedRoutes) {
        const res = await api(r.path, { method: r.method, headers: S(forged, 'x'), body: r.method === 'GET' ? undefined : {} });
        if (res.status !== 401) bad.push(`${r.method} ${r.pattern} -> ${res.status}`);
      }
      check(`all ${protectedRoutes.length} protected routes return 401 with a forged (well-formed) session token`, bad.length === 0, bad.slice(0, 8).join('; '));
    }

    // ---------------------------------------------------------------- 2. invalid sessions
    begin('2. Invalid, expired, revoked and misplaced sessions');
    for (const [label, tok] of [['short token', 'deadbeef'], ['SQL-ish token', "' OR '1'='1"], ['empty token', ''], ['128-char token', 'f'.repeat(128)], ['unicode token', 'Ω'.repeat(64)]]) {
      const r = await api('/api/auth/me', { headers: { Cookie: 'tst_session=' + encodeURIComponent(tok) } });
      check(`${label}: /api/auth/me -> 401`, r.status === 401, `status ${r.status}`);
    }
    for (const [label, key] of [['expired Super Admin session', 'superadmin_expired'], ['revoked Super Admin session', 'superadmin_revoked'], ['deactivated account session', 'inactive_user']]) {
      if (!fx[key]) { check(label + ' fixture available', false, 'no fixture'); continue; }
      const me = await api('/api/auth/me', { headers: S(fx[key].token) });
      const team = await api('/api/team', { headers: S(fx[key].token) });
      const write = await api('/api/settings/platform', { method: 'PUT', headers: S(fx[key].token, FX_CSRF), body: {} });
      check(`${label}: me/team/settings write all 401`, me.status === 401 && team.status === 401 && write.status === 401, `${me.status}/${team.status}/${write.status}`);
    }
    {
      const valid = fx.affiliate.token;
      const ok = await api('/api/auth/me', { headers: S(valid) });
      check('control: a valid fixture session is accepted', ok.status === 200, `status ${ok.status}`);
      const bearer = await api('/api/auth/me', { headers: { Authorization: 'Bearer ' + valid } });
      check('session token in Authorization header is not accepted (cookie only)', bearer.status === 401, `status ${bearer.status}`);
      const query = await api('/api/auth/me?tst_session=' + valid);
      check('session token in the query string is not accepted', query.status === 401, `status ${query.status}`);
      const upper = await api('/api/auth/me', { headers: { Cookie: 'tst_session=' + valid.toUpperCase() } });
      check('token comparison is exact (upper-cased token rejected)', upper.status === 401, `status ${upper.status}`);
    }

    // ---------------------------------------------------------------- 3. login, cookies, fixation, CSRF, throttle-safe SQLi on login
    begin('3. Sign-in, cookies, session fixation and CSRF');
    const sa = await (async () => {
      const attacker = crypto.randomBytes(32).toString('hex');
      const r = await api('/api/auth/admin-login', { method: 'POST', headers: { Cookie: 'tst_session=' + attacker }, body: { email: saEmail, password: saPassword } });
      check('Super Admin signs in (control)', r.status === 200, `status ${r.status}`);
      const set = [].concat(r.headers['set-cookie'] || []);
      const sess = set.find((c) => c.startsWith('tst_session=')) || '';
      const token = cookieOf(set, 'tst_session'), csrf = cookieOf(set, 'tst_csrf');
      check('session cookie is HttpOnly', /;\s*httponly/i.test(sess));
      check('session cookie has SameSite', /;\s*samesite=(lax|strict)/i.test(sess), sess.replace(/tst_session=[^;]+/, 'tst_session=<redacted>'));
      check('session cookie is scoped to Path=/', /;\s*path=\//i.test(sess));
      if (!/;\s*secure/i.test(sess)) warning('session cookie has no Secure flag in this run (COOKIE_SECURE=false, local HTTP); production forces it - see section 9');
      check('session token is 64 hex chars (256-bit)', /^[0-9a-f]{64}$/.test(token));
      check('login issues a NEW token (pre-set attacker cookie is not adopted)', token && token !== attacker);
      const stale = await api('/api/auth/me', { headers: S(attacker) });
      check('the pre-set attacker token is not a valid session afterwards', stale.status === 401, `status ${stale.status}`);
      return { token, csrf, h: S(token, csrf) };
    })();
    if (!sa.token) throw new Error('cannot continue without a Super Admin session');
    {
      const noHdr = await api('/api/settings/platform', { method: 'PUT', headers: { Cookie: `tst_session=${sa.token}; tst_csrf=${sa.csrf}` }, body: {} });
      check('state change without X-CSRF-Token -> 419', noHdr.status === 419, `status ${noHdr.status}`);
      const wrong = await api('/api/settings/platform', { method: 'PUT', headers: { Cookie: `tst_session=${sa.token}`, 'X-CSRF-Token': crypto.randomBytes(32).toString('hex') }, body: {} });
      check('state change with a wrong X-CSRF-Token -> 419', wrong.status === 419, `status ${wrong.status}`);
      const other = await api('/api/settings/platform', { method: 'PUT', headers: { Cookie: `tst_session=${sa.token}`, 'X-CSRF-Token': FX_CSRF }, body: {} });
      check("another session's CSRF token is not accepted", other.status === 419, `status ${other.status}`);
      const logout = await api('/api/auth/logout', { method: 'POST', headers: { Cookie: `tst_session=${sa.token}` }, body: {} });
      check('logout without CSRF token -> 419 (no forced logout by third-party sites)', logout.status === 419, `status ${logout.status}`);
    }
    {
      const evil = await api('/api/health', { headers: { Origin: 'https://evil.example' } });
      check('CORS: untrusted Origin is not reflected', !evil.headers['access-control-allow-origin'], String(evil.headers['access-control-allow-origin'] || 'none'));
      const pre = await api('/api/auth/me', { method: 'OPTIONS', headers: { Origin: 'https://evil.example', 'Access-Control-Request-Method': 'GET' } });
      check('CORS: preflight from an untrusted Origin gets no allow-origin', !pre.headers['access-control-allow-origin'], `status ${pre.status}`);
      const nul = await api('/api/health', { headers: { Origin: 'null' } });
      check('CORS: Origin "null" is not reflected', !nul.headers['access-control-allow-origin']);
      const own = new URL(BASE).origin;
      const good = await api('/api/health', { headers: { Origin: own } });
      if (good.headers['access-control-allow-origin'] === own) check('CORS: configured origin is allowed with credentials', /true/.test(good.headers['access-control-allow-credentials'] || ''));
      else skipped('CORS allowed-origin control', `${own} is not in FRONTEND_ORIGINS for this stack`);
    }

    // ---------------------------------------------------------------- 4. privilege escalation
    begin('4. Privilege escalation');
    const roleKeys = [['student', 'student'], ['affiliate', 'affiliate'], ['sales agent', 'sales_agent'], ['staff admin (non-super)', 'staff_admin'],
      ['affiliate + forged super_admin portal', 'affiliate_forged_portal'], ['staff admin + forged super_admin portal', 'staff_admin_forged_portal']];
    for (const [label, key] of roleKeys) {
      const bad = [];
      for (const r of saOnly) {
        const res = await api(r.path, { method: r.method, headers: S(fx[key].token, FX_CSRF), body: r.method === 'GET' ? undefined : {} });
        if (!denied(res)) bad.push(`${r.method} ${r.pattern} -> ${res.status}`);
      }
      check(`${label}: all ${saOnly.length} Super-Admin-only routes refused (401/403)`, bad.length === 0, bad.slice(0, 6).join('; '));
    }
    for (const [label, key] of [['student (no permissions)', 'student'], ['affiliate (no permissions)', 'affiliate']]) {
      const bad = [];
      for (const r of permRoutes) {
        const res = await api(r.path, { method: r.method, headers: S(fx[key].token, FX_CSRF), body: r.method === 'GET' ? undefined : {} });
        if (res.status !== 403) bad.push(`${r.method} ${r.pattern} -> ${res.status}`);
      }
      check(`${label}: all ${permRoutes.length} permission-guarded staff routes -> 403`, bad.length === 0, bad.slice(0, 6).join('; '));
    }
    const A = await register('a', { role: 'super_admin', role_id: 1, roleId: 1, status: 'active', portal: 'super_admin', is_admin: true });
    check('public sign-up succeeds (control)', A.r.status === 200 || A.r.status === 201, `status ${A.r.status}`);
    {
      const me = (await api('/api/auth/me', { headers: S(A.token) })).json()?.data?.user || {};
      check('sign-up ignores role/role_id/status/portal fields (account is a learner)', me.role !== 'super_admin' && !/admin/i.test(String(me.role)) && /student|learner/i.test(JSON.stringify(me.role ?? me.portal ?? '')), JSON.stringify({ role: me.role, portal: me.portal }));
      const up = await api('/api/learner/profile', { method: 'PUT', headers: S(A.token, A.csrf), body: { role: 'super_admin', role_id: 1, status: 'active', email: 'takeover@sec-test.invalid', user_id: 1 } });
      const me2 = (await api('/api/auth/me', { headers: S(A.token) })).json()?.data?.user || {};
      check('learner profile update cannot change role or e-mail (mass assignment)', me2.role === me.role && me2.email === me.email, `update ${up.status}, role ${me2.role}`);
      const adm = await api('/api/auth/admin-login', { method: 'POST', body: { email: A.email, password: learnerPw } });
      check('learner credentials are refused by the Super Admin sign-in', adm.status >= 400 && adm.status < 500 && !cookieOf(adm.headers['set-cookie'], 'tst_session'), `status ${adm.status}`);
    }
    const B = await register('b');
    check('second learner signs up (control)', !!B.token, `status ${B.r.status}`);

    // ---------------------------------------------------------------- 5. uploads (invalid + valid) and downloads (unauthorized)
    begin('5. File uploads');
    const sendMaterial = (file, status = 'published') => api('/api/materials', { method: 'POST', headers: sa.h, body: { title: 'P11 test material ' + tag, description: 'temporary', status, file } });
    for (const [label, file] of [
      ['PHP source labelled image/png', dataUrl('image/png', PHP_TEXT)],
      ['application/x-php data URL', dataUrl('application/x-php', PHP_TEXT)],
      ['SVG with script', dataUrl('image/svg+xml', SVG_TEXT)],
      ['text labelled application/pdf', dataUrl('application/pdf', Buffer.from('not a pdf at all'))],
      ['HTML labelled image/jpeg', dataUrl('image/jpeg', Buffer.from('<html><script>alert(1)</script></html>'))],
      ['empty image/png', 'data:image/png;base64,'],
      ['oversized (3.3 MB) image/png', dataUrl('image/png', Buffer.concat([PNG_1PX, Buffer.alloc(3.3 * 1024 * 1024)]))],
      ['not a data URL (remote URL)', 'http://127.0.0.1/evil.png'],
      ['path-like value', '../../../../xampp/php/php.ini'],
    ]) {
      const r = await sendMaterial(file);
      check(`material upload rejected: ${label} -> 422`, r.status === 422, `status ${r.status}`);
    }
    const mat = await sendMaterial(dataUrl('image/png', PNG_1PX));
    check('material upload accepted: real PNG (control)', mat.status === 201, `status ${mat.status}`);
    const matId = mat.json()?.data?.id;
    const draft = await sendMaterial(dataUrl('image/png', PNG_1PX), 'draft');
    const draftId = draft.json()?.data?.id;

    for (const [label, photo] of [['PHP as image/png', dataUrl('image/png', PHP_TEXT)], ['SVG', dataUrl('image/svg+xml', SVG_TEXT)], ['GIF', 'data:image/gif;base64,R0lGODlhAQABAAAAACw=']]) {
      const r = await api('/api/learner/profile/photo', { method: 'PUT', headers: S(A.token, A.csrf), body: { photo } });
      check(`profile photo rejected: ${label} -> 422`, r.status === 422, `status ${r.status}`);
    }
    const photo = await api('/api/learner/profile/photo', { method: 'PUT', headers: S(A.token, A.csrf), body: { photo: dataUrl('image/png', PNG_1PX) } });
    check('profile photo accepted: real PNG (control)', photo.status === 200, `status ${photo.status}`);
    const avatarUrl = (JSON.stringify(photo.json() || {}).match(/\/api\/files\/avatars\/[a-f0-9]{32}\.(?:png|jpg|webp)/) || [])[0];

    // Support attachments (multipart).
    const ticket = await api('/api/support/requests', { method: 'POST', headers: S(A.token, A.csrf), body: { subject: 'P11 security test', category: 'account', priority: 'normal', message: 'Temporary request created by the Phase 1.1 security suite.' } });
    check('learner opens a support request (control)', ticket.status === 200 || ticket.status === 201, `status ${ticket.status}`);
    const tData = ticket.json()?.data || {};
    // Response shape: { request: { id: 'SR-…', … }, thread: [ { id, mine, kind, … } ], … }
    const thread = Array.isArray(tData.thread) ? tData.thread : [];
    const msgId = (thread.find((m) => m.mine && m.kind === 'message') || {}).id;
    const ticketNo = tData.request?.id;
    const attach = (name, data, type, who = A) => {
      const m = multipart({}, { name, data, type });
      return api(`/api/support/messages/${msgId}/attachments`, { method: 'POST', headers: { ...S(who.token, who.csrf), 'Content-Type': m.contentType }, raw: m.raw });
    };
    let attId = null;
    if (msgId) {
      for (const [label, name, data, type] of [
        ['shell.php', 'shell.php', PHP_TEXT, 'application/x-php'],
        ['double extension evil.php.png', 'evil.php.png', PHP_TEXT, 'image/png'],
        ['.htaccess', '.htaccess', Buffer.from('SetHandler application/x-httpd-php\n'), 'text/plain'],
        ['SVG', 'x.svg', SVG_TEXT, 'image/svg+xml'],
        ['HTML', 'x.html', Buffer.from('<script>alert(1)</script>'), 'text/html'],
        ['empty .txt', 'empty.txt', Buffer.alloc(0), 'text/plain'],
        ['PHP renamed .pdf', 'report.pdf', PHP_TEXT, 'application/pdf'],
        ['PHP renamed .docx', 'report.docx', PHP_TEXT, 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'],
        ['NUL byte name', 'a.php\u0000.png', PHP_TEXT, 'image/png'],
      ]) {
        const r = await attach(name, data, type);
        check(`support attachment rejected: ${label} -> 422`, r.status === 422, `status ${r.status}`);
      }
      const trav = await attach('../../../../evil.txt', Buffer.from('plain text'), 'text/plain');
      const travName = trav.json()?.data?.name || '';
      check('traversal file name is neutralised (stored under a random name, no slashes kept)', (trav.status === 200 || trav.status === 201) && !/[\\/]/.test(travName), `status ${trav.status}, name ${JSON.stringify(travName)}`);
      const intruder = await attach('x.txt', Buffer.from('plain text'), 'text/plain', B);
      check("another learner cannot attach to someone else's message", intruder.status === 404 || intruder.status === 403, `status ${intruder.status}`);
      const okUp = await attach('notes.txt', Buffer.from('Phase 1.1 test attachment\n'), 'text/plain');
      check('support attachment accepted: real .txt (control)', okUp.status === 200 || okUp.status === 201, `status ${okUp.status}`);
      attId = okUp.json()?.data?.id;
    } else check('support message id available for attachment tests', false, 'not found in response');

    begin('6. Unauthorized downloads and file-path traversal through the API');
    if (attId) {
      const own = await api('/api/support/attachments/' + attId, { headers: S(A.token) });
      check('owner downloads their attachment (control)', own.status === 200, `status ${own.status}`);
      check('attachment served as download with nosniff + sandbox CSP', /attachment/i.test(own.headers['content-disposition'] || '') && own.headers['x-content-type-options'] === 'nosniff' && /sandbox/.test(own.headers['content-security-policy'] || ''));
      for (const [label, h] of [['anonymous', {}], ['another learner', S(B.token)], ['affiliate', S(fx.affiliate.token)], ['sales agent', S(fx.sales_agent.token)], ['forged session', S(crypto.randomBytes(32).toString('hex'))]]) {
        const r = await api('/api/support/attachments/' + attId, { headers: h });
        check(`${label} cannot download the attachment`, [401, 403, 404].includes(r.status) && !r.text.includes('Phase 1.1 test attachment'), `status ${r.status}`);
      }
      if (ticketNo) {
        const r = await api('/api/support/requests/' + encodeURIComponent(ticketNo), { headers: S(B.token) });
        check("another learner cannot open the support request (IDOR)", [403, 404].includes(r.status), `status ${r.status}`);
      }
    }
    for (const id of ['ATT-1%20OR%201=1', "ATT-1'", '..%2f..%2f.env', 'ATT-000001%00', '%2e%2e%5c%2e%2e%5cconfig%5cdatabase.php']) {
      const r = await api('/api/support/attachments/' + id, { headers: S(A.token) });
      check(`attachment id ${decodeURIComponent(id).slice(0, 30)} -> 404, no file content`, r.status === 404 && !SECRET_MARKERS.test(r.text), `status ${r.status}`);
    }
    if (matId) {
      const aff = await api(`/api/materials/${matId}/download`, { headers: S(fx.affiliate.token) });
      check('affiliate downloads a published material (control)', aff.status === 200 && aff.buf.subarray(0, 4).toString('latin1') === '\x89PNG', `status ${aff.status}`);
      check('material served as attachment with nosniff + sandbox CSP', /attachment/i.test(aff.headers['content-disposition'] || '') && aff.headers['x-content-type-options'] === 'nosniff' && /sandbox/.test(aff.headers['content-security-policy'] || ''));
      for (const [label, h, ok] of [['anonymous', {}, [401]], ['student', S(fx.student.token), [403]], ['sales agent', S(fx.sales_agent.token), [403]], ['learner (registered)', S(A.token), [403]]]) {
        const r = await api(`/api/materials/${matId}/download`, { headers: h });
        check(`${label} cannot download marketing material`, ok.includes(r.status), `status ${r.status}`);
      }
      if (draftId) {
        const r = await api(`/api/materials/${draftId}/download`, { headers: S(fx.affiliate.token) });
        check('affiliate cannot download an unpublished (draft) material', r.status === 404, `status ${r.status}`);
      }
    }
    for (const id of ['..%2f..%2f.env', '1%20OR%201=1', "1'", '-1', '1e3', '0x1']) {
      const r = await api(`/api/materials/${id}/download`, { headers: S(fx.affiliate.token) });
      check(`material id ${decodeURIComponent(id)} -> 404`, r.status === 404 && !SECRET_MARKERS.test(r.text), `status ${r.status}`);
    }
    if (avatarUrl) {
      const own = await api(avatarUrl, { headers: S(A.token) });
      check('signed-in user loads an avatar (control)', own.status === 200 && own.headers['x-content-type-options'] === 'nosniff', `status ${own.status}`);
      const anon = await api(avatarUrl);
      check('anonymous cannot load avatars', anon.status === 401, `status ${anon.status}`);
    } else check('avatar URL returned by photo upload', false, 'not found');
    for (const f of ['..%2f..%2f..%2f.env', '..%5c..%5c..%5c.env', '%2e%2e%2fconfig%2fdatabase.php', 'php-error.log', '00000000000000000000000000000000.php', 'x.png%00.php', '..']) {
      for (const folder of ['avatars', 'courses']) {
        const r = await api(`/api/files/${folder}/${f}`, { headers: S(A.token) });
        check(`/api/files/${folder}/${decodeURIComponent(f)} -> 404`, r.status === 404 && !SECRET_MARKERS.test(r.buf.toString('latin1')), `status ${r.status}`);
      }
    }

    // ---------------------------------------------------------------- 7. SQL injection
    begin('7. SQL injection');
    const studentsBase = (await api('/api/students?per_page=100', { headers: sa.h })).json()?.data;
    const countOf = (d) => (d?.meta?.total ?? d?.total ?? d?.pagination?.total ?? (Array.isArray(d?.items) ? d.items.length : Array.isArray(d) ? d.length : null));
    const baseTotal = countOf(studentsBase);
    check('control: student list readable by Super Admin', baseTotal !== null && baseTotal >= 1, `total ${baseTotal}`);
    const SQLI = ["' OR '1'='1", "' OR 1=1 -- ", '" OR ""="', "') OR ('1'='1", "1' UNION SELECT email,password_hash,1,1 FROM users -- ", '%27%20OR%201%3D1', "\\' OR 1=1 #", "'; DROP TABLE users; -- "];
    for (const [ep, param] of [['/api/students', 'q'], ['/api/team', 'q'], ['/api/orders', 'search'], ['/api/affiliates', 'q'], ['/api/courses', 'q'], ['/api/enrollments', 'q'], ['/api/transactions', 'q']]) {
      const bad = [];
      for (const p of SQLI) {
        const r = await api(`${ep}?${param}=${encodeURIComponent(p)}`, { headers: sa.h });
        const t = countOf(r.json()?.data);
        if (r.status >= 500 || (ep === '/api/students' && t !== null && baseTotal !== null && t >= baseTotal && baseTotal > 0)) bad.push(`${JSON.stringify(p)} -> ${r.status}/${t}`);
      }
      check(`${ep}?${param}= injection payloads: no 5xx, no widened result set`, bad.length === 0, bad.slice(0, 4).join('; '));
    }
    for (const [ep, extra] of [['/api/students', 'dir'], ['/api/team', 'dir'], ['/api/orders', 'direction'], ['/api/affiliates', 'dir'], ['/api/commissions', 'dir']]) {
      const bad = [];
      for (const [k, v] of [['sort', 'name;DROP TABLE users'], ['sort', '(SELECT SLEEP(2))'], ['sort', 'id`,`password_hash'], [extra, 'asc,(SELECT SLEEP(2))'], [extra, "desc' -- "], ['page', "1' OR '1'='1"], ['per_page', '1;SELECT 1']]) {
        const r = await api(`${ep}?${k}=${encodeURIComponent(v)}`, { headers: sa.h, timeout: 20000 });
        if (typeof r.status !== 'number' || r.status >= 500 || r.ms > 1800) bad.push(`${k}=${v} -> ${r.status} in ${r.ms}ms`);
      }
      check(`${ep} sort/${extra}/page/per_page payloads: whitelisted, no delay, no 5xx`, bad.length === 0, bad.slice(0, 4).join('; '));
    }
    {
      const t0 = Date.now();
      const r = await api(`/api/students?q=${encodeURIComponent("x' AND SLEEP(3) AND '1'='1")}`, { headers: sa.h });
      check('time-based payload does not delay the query (< 2.5 s)', Date.now() - t0 < 2500 && r.status < 500, `${Date.now() - t0} ms, status ${r.status}`);
    }
    for (const id of ['1%20OR%201=1', "1'", '1;DROP%20TABLE%20users', '1%20UNION%20SELECT%201', '-1', '0x31']) {
      const r = await api('/api/students/' + id, { headers: sa.h });
      check(`/api/students/${decodeURIComponent(id)} -> 4xx (never another record or 5xx)`, r.status >= 400 && r.status < 500, `status ${r.status}`);
    }
    {
      const sqliEmail = `p11-sqli-${tag}@sec-test.invalid`;
      const r1 = await api('/api/auth/login', { method: 'POST', body: { email: sqliEmail, password: "' OR '1'='1' -- " } });
      check('login: SQL payload in password -> 401, no session', r1.status === 401 && !cookieOf(r1.headers['set-cookie'], 'tst_session'), `status ${r1.status}`);
      const r2 = await api('/api/auth/login', { method: 'POST', body: { email: "admin@x.invalid' OR '1'='1", password: 'x' } });
      check('login: SQL payload in e-mail -> 422 validation, no session', r2.status === 422 && !cookieOf(r2.headers['set-cookie'], 'tst_session'), `status ${r2.status}`);
      const r3 = await api('/api/auth/admin-login', { method: 'POST', body: { email: `"' OR 1=1 -- "@sec-test.invalid`, password: "' OR '1'='1" } });
      check('admin-login: quoted-local-part SQL payload -> 4xx, no session', r3.status >= 400 && r3.status < 500 && !cookieOf(r3.headers['set-cookie'], 'tst_session'), `status ${r3.status}`);
      const r4 = await api('/api/auth/login', { method: 'POST', body: { email: [saEmail], password: { $ne: '' } } });
      check('login: array/object-typed fields are rejected (no type juggling)', r4.status >= 400 && r4.status < 500 && !cookieOf(r4.headers['set-cookie'], 'tst_session'), `status ${r4.status}`);
      const lk = await api(`/api/referrals/lookup?code=${encodeURIComponent("' OR '1'='1")}`);
      check('public referral lookup with SQL payload: no 5xx and no data', lk.status < 500 && !/"email"/.test(lk.text), `status ${lk.status}`);
      const after = countOf((await api('/api/students?per_page=100', { headers: sa.h })).json()?.data);
      check('database intact after all payloads (student total unchanged or larger)', after !== null && after >= baseTotal, `${baseTotal} -> ${after}`);
    }

    // ---------------------------------------------------------------- 8. error disclosure + rate limiting
    begin('8. Error disclosure and rate limiting');
    {
      const bad = await api('/api/auth/login', { method: 'POST', raw: Buffer.from('{"email":'), headers: { 'Content-Type': 'application/json' } });
      check('malformed JSON -> 4xx with a generic message', bad.status >= 400 && bad.status < 500 && !LEAK.test(bad.text), `status ${bad.status}`);
      const nf = await api('/api/this-route-does-not-exist');
      check('unknown API route -> 404 JSON, no internals', nf.status === 404 && nf.json()?.success === false && !LEAK.test(nf.text), `status ${nf.status}`);
      const m = await api('/api/health', { method: 'DELETE' });
      check('wrong method -> 405 with Allow header', m.status === 405 && !!m.headers.allow, `status ${m.status}`);
      const huge = await api('/api/students/' + '9'.repeat(400), { headers: sa.h });
      check('absurd numeric id -> 4xx, no internals', huge.status >= 400 && huge.status < 500 && !LEAK.test(huge.text), `status ${huge.status}`);
      const h = await api('/api/health');
      check('API responses carry X-Content-Type-Options: nosniff', h.headers['x-content-type-options'] === 'nosniff');
      check('API does not advertise the PHP version (X-Powered-By)', !h.headers['x-powered-by'], String(h.headers['x-powered-by'] || 'none'));
    }
    {
      const email = `p11-throttle-${tag}@sec-test.invalid`;
      const codes = [];
      for (let i = 0; i < 6; i++) codes.push((await api('/api/auth/login', { method: 'POST', body: { email, password: 'wrong-password-' + i } })).status);
      check('login throttle: 6th failed attempt for one account -> 429', codes.slice(0, 5).every((c) => c === 401) && codes[5] === 429, codes.join(','));
      const last = await api('/api/auth/login', { method: 'POST', body: { email, password: 'wrong' } });
      check('throttled response carries Retry-After', last.status === 429 && !!last.headers['retry-after'], `status ${last.status}`);
    }

    // ---------------------------------------------------------------- 8b. type confusion (arrays/objects where strings are expected)
    begin('8b. Type confusion: array/object values never cause a 500');
    {
      const O = { $ne: '' };
      const cases = [
        ['login: password as object', '/api/auth/login', {}, { email: `p11-type-${tag}@sec-test.invalid`, password: O }],
        ['admin-login: password as array', '/api/auth/admin-login', {}, { email: `p11-type-${tag}@sec-test.invalid`, password: ['x'] }],
        ['register: password as object', '/api/auth/register', {}, { firstName: 'Sec', lastName: 'Type', email: `p11-type2-${tag}@sec-test.invalid`, phone: '+923001234567', password: O }],
        ['reset-password: password/confirm as objects', '/api/auth/reset-password', {}, { token: 'x'.repeat(64), password: O, confirmPassword: O }],
        ['change-password: all fields as objects', '/api/auth/change-password', S(A.token, A.csrf), { currentPassword: O, newPassword: O, confirmPassword: O }],
        ['verify-password: password as array', '/api/auth/verify-password', S(A.token, A.csrf), { password: ['x'] }],
        ['payout: amount as object', '/api/payouts', sa.h, { amount: O, affiliateId: NONE }],
        ['wallet adjustment: amount as array', `/api/wallets/${NONE}/adjustments`, sa.h, { amount: ['1'], direction: 'credit', reason: 'p11' }],
        ['loyalty adjustment: points as object', `/api/loyalty/members/${NONE}/adjustments`, sa.h, { points: O, reason: 'p11' }],
      ];
      for (const [label, p, h, body] of cases) {
        const r = await api(p, { method: 'POST', headers: h, body });
        check(`${label} -> 4xx, never 500`, typeof r.status === 'number' && r.status >= 400 && r.status < 500 && !cookieOf(r.headers['set-cookie'], 'tst_session'), `status ${r.status}`);
      }
      // Sweep: every state-changing route, with typical field names holding arrays/objects. Session-ending and
      // platform-settings routes are skipped so the sweep cannot sign itself out or toggle maintenance mode.
      const FUZZ = {};
      for (const k of ['password', 'currentPassword', 'newPassword', 'confirmPassword', 'temporaryPassword', 'apiKey', 'amount', 'points', 'email', 'code',
        'token', 'name', 'fullName', 'firstName', 'lastName', 'title', 'message', 'subject', 'status', 'reason', 'note', 'notes', 'tab', 'phone', 'role',
        'courseId', 'studentId', 'affiliateId', 'discount', 'seats', 'stage', 'ids', 'items', 'description', 'category', 'priority', 'direction',
        'rateType', 'rate', 'price', 'salePrice', 'groupId', 'paymentMethod', 'source', 'validFrom', 'validTo', 'partnerType', 'method', 'bank',
        'account', 'accountTitle', 'reference', 'body', 'audience', 'url', 'username', 'enrollments', 'address', 'shortTitle', 'language']) FUZZ[k] = { x: [1] };
      // Second variant: a valid-looking status so code paths that only run for "active" are reached too.
      const FUZZ_ACTIVE = { ...FUZZ, status: 'active' };
      const skipRe = /logout|revoke|\/api\/settings\/platform|\/maintenance/;
      for (const [label, h, filter] of [['Super Admin', sa.h, () => true], ['learner', S(A.token, A.csrf), (r) => r.mw.length === 2 && r.mw[0] === 'auth' && r.mw[1] === 'csrf']]) {
        const targets = routes.filter((r) => r.method !== 'GET' && isAuth(r) && !skipRe.test(r.pattern) && filter(r));
        const bad = [];
        for (const r of targets) {
          for (const body of [FUZZ, FUZZ_ACTIVE]) {
            const res = await api(r.path, { method: r.method, headers: h, body });
            if (res.status === 500 || typeof res.status !== 'number') { bad.push(`${r.method} ${r.pattern}${body === FUZZ_ACTIVE ? ' (status=active)' : ''} -> ${res.status}`); break; }
          }
        }
        check(`${label}: ${targets.length} state-changing routes x 2 bodies with array/object fields -> no 500`, bad.length === 0, bad.slice(0, 8).join('; '));
      }
    }

    // ---------------------------------------------------------------- 9. local configuration behaviour of the fixes
    begin('9. Configuration hardening (local PHP checks)');
    {
      const cfg = (env) => {
        const r = phpCode(`<?php define('API_ROOT', ${JSON.stringify(API_ROOT.replace(/\\/g, '/'))}); require API_ROOT . '/app/Core/Env.php'; $c = require API_ROOT . '/config/app.php'; echo json_encode($c['session']['secure']);`, env);
        return String(r.stdout).trim();
      };
      check('APP_ENV=production forces the Secure cookie even if COOKIE_SECURE=false', cfg({ APP_ENV: 'production', COOKIE_SECURE: 'false' }) === 'true');
      check('APP_ENV=Production (any case) also forces Secure', cfg({ APP_ENV: 'Production', COOKIE_SECURE: 'false' }) === 'true');
      check('local development can still opt out (COOKIE_SECURE=false, APP_ENV=development)', cfg({ APP_ENV: 'development', COOKIE_SECURE: 'false' }) === 'false');
      const ig = phpCode(`<?php require ${JSON.stringify(path.join(API_ROOT, 'bootstrap.php').replace(/\\/g, '/'))}; echo ini_get('zend.exception_ignore_args'), '|', ini_get('display_errors');`);
      const [ignore, display] = String(ig.stdout).trim().split('|');
      check('bootstrap sets zend.exception_ignore_args=1 (no argument values in traces)', ignore === '1', ignore);
      check('bootstrap keeps display_errors off', display === '' || display === '0' || /off/i.test(display), display);
    }

    // ---------------------------------------------------------------- 10. dev-server exposure (proxy + Vite)
    begin('10. Sensitive files through the dev proxy' + (VITE ? ' and Vite' : ''));
    for (const [label, p] of PRIVATE_PROBES) {
      const r = await request(BASE, p, { headers: { Accept: '*/*' } });
      check(`proxy ${label} -> refused`, privateRefused(r), `status ${r.status}, ${r.buf.length}B`);
    }
    for (const sub of ['iso', 'customers', 'learner', '']) {
      for (const enc of ['..%2f..%2f..%2fplatform%2fapi%2f.env', '..%5c..%5c..%5cplatform%5capi%5c.env', '..%252f..%252f..%252fplatform%252fapi%252f.env', '..%2f..%2f..%2fplatform%2fapi%2f.env%3a%3a%24DATA']) {
        const r = await request(BASE, `/${sub}${sub ? '/' : ''}${enc}`, { headers: { Accept: '*/*' } });
        check(`proxy traversal /${sub}${sub ? '/' : ''}${enc.slice(0, 18)}… exposes nothing`, !SECRET_MARKERS.test(r.buf.toString('latin1')), `status ${r.status}`);
      }
    }
    {
      const r = await request(BASE, '/api/health', { headers: { Host: 'attacker.example' } });
      check('proxy rejects a foreign Host header (DNS rebinding) -> 421', r.status === 421, `status ${r.status}`);
      const r2 = await request(BASE, '/dashboard', { headers: { Host: 'attacker.example:3000', Cookie: S(sa.token).Cookie } });
      check('foreign Host cannot reach the gated shell even with a valid session', r2.status === 421, `status ${r2.status}`);
      const r3 = await request(BASE, '/api/health', { headers: { Host: 'localhost' } });
      check('proxy accepts Host: localhost (control)', r3.status === 200, `status ${r3.status}`);
      const ws = await new Promise((resolve) => {
        const u = new URL(BASE);
        const s = net.connect(Number(u.port || 80), u.hostname, () => s.write('GET / HTTP/1.1\r\nHost: attacker.example\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Version: 13\r\nSec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\n\r\n'));
        let data = '';
        s.on('data', (d) => { data += d; });
        s.on('close', () => resolve(data));
        s.on('error', () => resolve(data));
        s.setTimeout(5000, () => { s.destroy(); resolve(data + '[timeout]'); });
      });
      check('WebSocket upgrade with a foreign Host is dropped', !/^HTTP\/1\.1 101/.test(ws), ws.split('\r\n')[0] || 'closed');
      const gw = await request(BASE, '/api/health', { headers: { 'X-Forwarded-For': '1.2.3.4' } });
      check('proxy responses carry nosniff', !!gw.headers['x-content-type-options']);
    }
    if (VITE) {
      for (const [label, p] of PRIVATE_PROBES) {
        const r = await request(VITE, p, { headers: { Accept: '*/*' } });
        check(`vite ${label} -> refused`, privateRefused(r), `status ${r.status}, ${r.buf.length}B`);
      }
      const rb = await request(VITE, '/', { headers: { Host: 'attacker.example' } });
      check('vite rejects a foreign Host header', rb.status === 403 || rb.status === 421, `status ${rb.status}`);
    } else skipped('direct Vite probes', 'VITE_URL not set');

    // ---------------------------------------------------------------- 11. Apache web root (optional)
    begin('11. Repository under the Apache web root');
    if (APACHE) {
      const up = await request(APACHE, '/');
      if (typeof up.status !== 'number') skipped('Apache probes', 'APACHE_BASE not reachable');
      else {
        for (const p of ['/apps/platform/api/.env', '/apps/platform/api/.env.example', '/apps/platform/api/storage/logs/php-error.log', '/apps/platform/api/database/migrations/001_core.sql',
          '/apps/platform/api/storage/materials/', '/apps/platform/api/storage/uploads/support/', '/scripts/security-fixtures.php?setup', '/scripts/security-fixtures.php', '/scripts/test-security.cjs',
          '/docs/integration/SECURITY_FIX_REPORT.md', '/docs/', '/backups/', '/backups/phase-1.1-security-2026-12-17/MANIFEST.sha256', '/apps/platform/audit/application-build.log', '/apps/platform/audit/']) {
          const r = await request(APACHE, p, { headers: { Accept: '*/*' } });
          check(`apache ${p} -> 403/404 and no content`, (r.status === 403 || r.status === 404) && !SECRET_MARKERS.test(r.buf.toString('latin1')) && !/"token"/.test(r.text), `status ${r.status}`);
        }
        for (const p of ['/apps/platform/api/config/database.php', '/apps/platform/api/bootstrap.php', '/apps/platform/api/app/Core/Env.php']) {
          const r = await request(APACHE, p, { headers: { Accept: 'application/json' } });
          check(`apache ${p} never returns PHP source or secrets`, !SECRET_MARKERS.test(r.buf.toString('latin1')), `status ${r.status}`);
        }
        // Known outstanding risk (report section 7): the rest of the repo is still browsable as static files.
        for (const p of ['/start-dev.cjs', '/apps/website/local-server.cjs', '/apps/wesafety/public/wesafety-platform-integrated.js', '/package.json']) {
          const r = await request(APACHE, p, { headers: { Accept: '*/*' } });
          if (r.status === 200) warning(`apache serves ${p} (source/shell outside the proxy gate)`, `${r.buf.length}B`);
          else check(`apache ${p} not served`, true, `status ${r.status}`);
        }
      }
    } else skipped('Apache probes', 'APACHE_BASE not set');
  } catch (e) {
    check('suite completed without an unexpected error', false, e.stack || e.message);
  } finally {
    try { php([FIXTURES, 'teardown']); } catch (e) { console.error('WARNING: fixture teardown failed: ' + e.message); }
    // Remove only files that this run created in the upload folders.
    let removed = 0;
    for (const f of snapshot()) {
      if (before.has(f)) continue;
      try { if (fs.statSync(f).mtimeMs >= runStarted - 1000) { fs.unlinkSync(f); removed++; } } catch { /* ignore */ }
    }
    console.log(`\ncleanup: fixture accounts removed, ${removed} uploaded test file(s) deleted`);
  }

  begin('12. No internal details leaked in any API response of this run');
  check('no stack traces, SQL errors or server paths in API responses', leaks.length === 0, leaks.slice(0, 6).join('; '));

  console.log(`\n${pass} passed, ${fail} failed, ${warn} warnings, ${skip} skipped, ${pass + fail} checks`);
  const outDir = path.join(ROOT, 'docs', 'security');
  fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(path.join(outDir, 'phase-1-1-test-results.json'), JSON.stringify({ ranAt: new Date().toISOString(), base: BASE, vite: VITE || null, apache: APACHE || null, pass, fail, warn, skip, results }, null, 2));
  process.exit(fail ? 1 : 0);
})();
