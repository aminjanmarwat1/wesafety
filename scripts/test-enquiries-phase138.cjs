/**
 * Stage 1.3.8 suite: public enquiry foundation and spam protection. Black box over HTTP against LOCAL PHP
 * servers that this suite starts itself (php -S, several processes on the same TEST database so concurrent
 * requests really run in parallel), a local FAKE Cloudflare siteverify server (no internet needed; the API only
 * honours TURNSTILE_VERIFY_URL when APP_ENV is testing/local) and the website's dev gateway.
 *
 *   APP_ENV=testing DB_DATABASE=tst_enq_... TURNSTILE_SECRET_KEY=... ENQUIRY_HASH_KEY=... \
 *     node scripts/test-enquiries-phase138.cjs
 *
 * The process environment must point PHP at a migrated TEST database (migration 030 applied). SIDE EFFECTS (test
 * database only): website enquiries, rate-limit events, sales leads and temporary @sec-test.invalid accounts —
 * the suite's enquiries are exported to the stage backup folder, then removed with the fixture accounts.
 * Output: console + docs/architecture/phase-1-3-8-test-results.json. Exit 1 if any check FAILS.
 */
'use strict';
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawn, spawnSync, execFileSync } = require('node:child_process');

const ROOT = path.resolve(__dirname, '..');
const API_ROOT = path.join(ROOT, 'apps', 'platform', 'api');
const PHP = process.env.PHP_BIN || (fs.existsSync('C:\\xampp\\php\\php.exe') ? 'C:\\xampp\\php\\php.exe' : 'php');
const FIXTURES = path.join(__dirname, 'security-fixtures.php');
const OUT = path.join(ROOT, 'docs', 'architecture', 'phase-1-3-8-test-results.json');
const EXPORT = path.join(ROOT, 'backups', 'phase-1.3.8-enquiries-2026-12-20', 'test-data-export.json');
const LOG = path.join(API_ROOT, 'storage', 'logs', 'php-error.log');
const MOCK_PORT = 8390;
const P = [8380, 8381, 8382, 8383];
const GATEWAY_PORT = 3138;
const SECRET = process.env.TURNSTILE_SECRET_KEY || '';
const HASH_KEY = process.env.ENQUIRY_HASH_KEY || '';
const RUN = crypto.randomBytes(3).toString('hex');
const RUN_DIGITS = String(parseInt(RUN, 16) % 1000).padStart(3, '0');
const SITE_ORIGIN = 'https://www.tst.test';
const NOTICE = '2026-12-test';

// ------------------------------------------------------------------ safety
if (process.env.APP_ENV !== 'testing' || !/^tst_/.test(process.env.DB_DATABASE || '') || !['127.0.0.1', 'localhost'].includes(process.env.DB_HOST || '')) {
  console.error('Refusing to run: needs APP_ENV=testing, a tst_* DB_DATABASE and a loopback DB_HOST (this suite writes test data).');
  process.exit(2);
}
if (SECRET.length < 16 || HASH_KEY.length < 32) {
  console.error('Set TURNSTILE_SECRET_KEY (test value) and ENQUIRY_HASH_KEY (32+ chars) in the environment.');
  process.exit(2);
}

// The configuration every normal test server runs with.
const BASE_ENV = {
  PUBLIC_ENQUIRIES_ENABLED: 'true',
  TURNSTILE_VERIFY_URL: `http://127.0.0.1:${MOCK_PORT}/siteverify`,
  TURNSTILE_ALLOWED_HOSTNAMES: 'www.tst.test,tst.test',
  TURNSTILE_EXPECTED_ACTION: 'enquiry',
  TURNSTILE_TIMEOUT_SECONDS: '2',
  ENQUIRY_PRIVACY_NOTICE_VERSION: NOTICE,
  ENQUIRY_MAX_BODY_BYTES: '4096',
  ENQUIRY_MAX_PER_IP_PER_HOUR: '6',
  ENQUIRY_MAX_PER_EMAIL_PER_DAY: '3',
  ENQUIRY_MAX_TOTAL_PER_HOUR: '1000',
  ENQUIRY_DUPLICATE_WINDOW_MINUTES: '1440',
  ENQUIRY_ALLOWED_ORIGINS: SITE_ORIGIN,
  TRUSTED_PROXY: '127.0.0.1',
};

// ------------------------------------------------------------------ results
let pass = 0, fail = 0, section = '';
const results = [];
function begin(name) { section = name; console.log('\n' + name); }
function check(name, ok, detail = '') {
  results.push({ section, name, result: ok ? 'PASS' : 'FAIL', detail: String(detail).slice(0, 600) });
  if (ok) { pass++; console.log('  PASS  ' + name); } else { fail++; console.log('  FAIL  ' + name + (detail ? '  -> ' + String(detail).slice(0, 300) : '')); }
  return !!ok;
}

// ------------------------------------------------------------------ database (through PHP, same env as the API)
function phpCode(code) {
  const r = spawnSync(PHP, [], { input: code, encoding: 'utf8', env: process.env });
  if (r.status !== 0) throw new Error('php failed: ' + (r.stderr || r.stdout).slice(0, 400));
  return r.stdout;
}
const BOOT = `<?php require ${JSON.stringify(path.join(API_ROOT, 'bootstrap.php').replace(/\\/g, '/'))}; use App\\Core\\Database as DB;`;
const q = (sql, params = []) => JSON.parse(phpCode(`${BOOT} echo json_encode(DB::all(${JSON.stringify(sql)}, json_decode(${JSON.stringify(JSON.stringify(params))}, true)));`));
const exec = (sql, params = []) => phpCode(`${BOOT} DB::query(${JSON.stringify(sql)}, json_decode(${JSON.stringify(JSON.stringify(params))}, true)); echo 'ok';`);
const one = (sql, params = []) => q(sql, params)[0] || null;
const count = (table, where = '1 = 1', params = []) => Number(one(`SELECT COUNT(*) AS n FROM ${table} WHERE ${where}`, params).n);
const rowsFor = (email) => q('SELECT * FROM website_enquiries WHERE email = ? ORDER BY id', [email]);
const clearRates = () => exec('DELETE FROM enquiry_rate_events');

// ------------------------------------------------------------------ processes
const procs = [];
function startPhp(port, extra = {}) {
  const env = { ...process.env, ...BASE_ENV, ...extra };
  const logTo = process.env.PHP_LOG_DIR ? fs.openSync(path.join(process.env.PHP_LOG_DIR, `p138-php-${port}-${RUN}.log`), 'a') : 'ignore';
  const p = spawn(PHP, ['-S', `127.0.0.1:${port}`, '-t', 'public', 'public/index.php'], { cwd: API_ROOT, env, stdio: ['ignore', logTo, logTo] });
  procs.push(p);
  return p;
}
function stop(p) { try { p.kill(); } catch { /* gone */ } }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const waits = {};
async function waitFor(port, p = '/api/health', ms = 30000) {
  const start = Date.now();
  let last = null;
  while (Date.now() - start < ms) {
    const r = await req(port, 'GET', p, { timeout: 3000 });
    last = r.status;
    if (r.status === 200) { waits[port] = `up after ${Date.now() - start} ms`; return true; }
    await sleep(300);
  }
  waits[port] = `NOT up after ${Date.now() - start} ms (last ${last})`;
  return false;
}

// ------------------------------------------------------------------ HTTP
function req(port, method, p, { headers = {}, body, raw, chunks, timeout = 20000 } = {}) {
  return new Promise((resolve) => {
    const h = { Accept: 'application/json', ...headers };
    let payload = null;
    if (body !== undefined) payload = Buffer.from(JSON.stringify(body));
    if (raw !== undefined) payload = Buffer.from(raw);
    if (payload && !Object.keys(h).some((k) => k.toLowerCase() === 'content-type')) h['Content-Type'] = 'application/json';
    if (payload && !chunks) h['Content-Length'] = payload.length;
    if (chunks) h['Transfer-Encoding'] = 'chunked';
    const started = Date.now();
    const r = http.request({ method, hostname: '127.0.0.1', port, path: p, headers: h, agent: false }, (res) => {
      const parts = [];
      res.on('data', (c) => parts.push(c));
      res.on('end', () => {
        const text = Buffer.concat(parts).toString('utf8');
        resolve({ status: res.statusCode, headers: res.headers, text, ms: Date.now() - started, json() { try { return JSON.parse(text); } catch { return null; } } });
      });
    });
    r.setTimeout(timeout, () => r.destroy(new Error('timeout')));
    r.on('error', (e) => resolve({ status: 'ERR ' + (e.code || e.message), headers: {}, text: '', ms: Date.now() - started, json: () => null }));
    if (chunks) { for (const c of chunks) r.write(c); r.end(); } else { if (payload) r.write(payload); r.end(); }
  });
}
const cookieOf = (set, name) => ((([].concat(set || [])).find((c) => c.startsWith(name + '=')) || '').split(';')[0]).slice(name.length + 1);

let ipSeq = 0;
const nextIp = () => { ipSeq++; return `198.18.${(ipSeq >> 8) & 255}.${ipSeq & 255}`; };
let seq = 0;
const uuid = () => crypto.randomUUID();
function enq(over = {}) {
  const n = ++seq;
  return {
    submission_id: uuid(), enquiry_type: 'contact', market: 'vn', language: 'en', full_name: `Test Visitor ${n}`,
    email: `visitor${n}.${RUN}@enq-test.invalid`, phone: `+84 9${RUN_DIGITS}${String(n).padStart(4, '0')}`,
    message: `Stage 1.3.8 test message ${n} (${RUN})`, consent: true, turnstile_token: `ok-${uuid()}`, source_page: '/en/contact/', ...over,
  };
}
const post = (body, { ip = nextIp(), port = P[0], headers = {} } = {}) =>
  req(port, 'POST', '/api/public/enquiries', { headers: { ...(ip ? { 'X-Forwarded-For': ip } : {}), ...headers }, body });

// ------------------------------------------------------------------ fake Cloudflare siteverify
const mock = { calls: [], used: new Map() };
function startMock() {
  const ok = () => ({ success: true, challenge_ts: new Date().toISOString(), hostname: 'www.tst.test', action: 'enquiry', cdata: '', 'error-codes': [], metadata: {} });
  const server = http.createServer((rq, rs) => {
    let b = '';
    rq.on('data', (c) => { b += c; });
    rq.on('end', async () => {
      const f = Object.fromEntries(new URLSearchParams(b));
      const t = f.response || '';
      mock.calls.push({ path: rq.url, method: rq.method, contentType: rq.headers['content-type'] || '', secretOk: f.secret === SECRET, response: t, remoteip: f.remoteip || null, idempotency_key: f.idempotency_key || null });
      const send = (status, obj, raw) => { if (!rs.writableEnded) { rs.writeHead(status, { 'Content-Type': 'application/json' }); rs.end(raw ?? JSON.stringify(obj)); } };
      if (f.secret !== SECRET) return send(200, { success: false, 'error-codes': ['invalid-input-secret'] });
      if (t.startsWith('http500-')) return send(500, { error: 'boom' });
      if (t.startsWith('junk-')) return send(200, null, '<html>not json</html>');
      if (t.startsWith('internal-')) return send(200, { success: false, 'error-codes': ['internal-error'] });
      if (t.startsWith('slow-')) { await sleep(3500); return send(200, ok()); }
      const prev = mock.used.get(t);
      if (prev) {
        if (f.idempotency_key && prev.key === f.idempotency_key) return send(200, prev.result);
        return send(200, { success: false, 'error-codes': ['timeout-or-duplicate'] });
      }
      let result = ok();
      if (t.startsWith('host-')) result.hostname = 'evil.example';
      else if (t.startsWith('action-')) result.action = 'login';
      else if (!t.startsWith('ok-')) result = { success: false, 'error-codes': ['invalid-input-response'] };
      mock.used.set(t, { key: f.idempotency_key, result });
      return send(200, result);
    });
  });
  return new Promise((r) => server.listen(MOCK_PORT, '127.0.0.1', () => r(server)));
}
const callsFor = (token) => mock.calls.filter((c) => c.response === token);

// ------------------------------------------------------------------ suite
(async () => {
  console.log(`Stage 1.3.8 enquiry suite (run ${RUN}) — PHP ${P.join('/')}, fake siteverify ${MOCK_PORT}, gateway ${GATEWAY_PORT}`);
  const suiteStart = one('SELECT UTC_TIMESTAMP() AS t').t;
  const logStart = fs.existsSync(LOG) ? fs.statSync(LOG).size : 0;
  const before = { leads: count('sales_leads'), outbox: count('mail_outbox'), notifications: count('notifications'), users: count('users') };
  let mockServer, gateway, fx;
  const usedTokens = [];
  const testEmails = [];
  try {
    if (count('schema_migrations', 'migration = ?', ['030_website_enquiries.sql']) !== 1) throw new Error('Migration 030 is not applied to this test database.');
    mockServer = await startMock();
    P.forEach((port) => startPhp(port));
    for (const port of P) if (!(await waitFor(port))) throw new Error(`PHP server ${port} did not start`);
    gateway = spawn(process.execPath, ['local-server.cjs'], { cwd: path.join(ROOT, 'apps', 'website'), env: { ...process.env, PORT: String(GATEWAY_PORT), PHP_PORT: String(P[0]), VITE_PORT: '5138' }, stdio: ['ignore', 'ignore', 'ignore'] });
    procs.push(gateway);
    const gatewayUp = await waitFor(GATEWAY_PORT);
    clearRates();

    // ================================================================ A. availability and configuration
    begin('A. Availability and configuration (fails closed)');
    {
      const extra = 8384;
      const s1 = startPhp(extra, { PUBLIC_ENQUIRIES_ENABLED: '' });
      await waitFor(extra);
      const callsBefore = mock.calls.length;
      const b = enq();
      const r = await post(b, { port: extra });
      check('disabled by default: 503 enquiries_unavailable, nothing stored, Turnstile not called',
        r.status === 503 && r.json()?.code === 'enquiries_unavailable' && rowsFor(b.email).length === 0 && mock.calls.length === callsBefore, `${r.status} ${r.text.slice(0, 120)}`);
      stop(s1); await sleep(400);

      const s2 = startPhp(8387, { TURNSTILE_SECRET_KEY: '', TURNSTILE_ALLOWED_HOSTNAMES: '' });
      await waitFor(8387);
      const b2 = enq();
      const r2 = await post(b2, { port: 8387 });
      check('enabled but Turnstile not configured: 503, nothing stored', r2.status === 503 && r2.json()?.code === 'enquiries_unavailable' && rowsFor(b2.email).length === 0, `${r2.status}`);
      stop(s2); await sleep(400);

      const s3 = startPhp(8388, { ENQUIRY_HASH_KEY: 'too-short' });
      await waitFor(8388);
      const r3 = await post(enq(), { port: 8388 });
      check('enabled with a short hash key: 503 (never stores with a weak key)', r3.status === 503, `${r3.status}`);
      stop(s3); await sleep(400);

      const s4 = startPhp(8389, { APP_ENV: 'production', COOKIE_SECURE: 'true' });
      const up4 = await waitFor(8389);
      const before4 = mock.calls.length;
      const b4 = enq();
      const r4 = await post(b4, { port: 8389 });
      check('APP_ENV=production ignores TURNSTILE_VERIFY_URL: the fake is never called and nothing is stored',
        up4 && mock.calls.length === before4 && rowsFor(b4.email).length === 0 && [403, 503].includes(r4.status), `${waits[8389]}, status ${r4.status} ${r4.json()?.code}, fake calls +${mock.calls.length - before4}`);
      stop(s4); await sleep(400);

      const s5 = startPhp(8391, { TURNSTILE_SECRET_KEY: 'wrong-secret-for-test' });
      await waitFor(8391);
      const b5 = enq();
      const r5 = await post(b5, { port: 8391 });
      check('our secret refused by siteverify: 503 verification_unavailable (not blamed on the visitor), nothing stored',
        r5.status === 503 && r5.json()?.code === 'verification_unavailable' && rowsFor(b5.email).length === 0, `${r5.status} ${r5.json()?.code}`);
      stop(s5); await sleep(400);
    }

    // ================================================================ B. valid enquiries
    begin('B. Valid enquiries are stored unassigned, with consent and market');
    let first;
    {
      const leadsBefore = count('sales_leads');
      const ip = nextIp();
      const b = enq();
      testEmails.push(b.email); usedTokens.push(b.turnstile_token);
      const t0 = Date.now();
      const r = await post(b, { ip: `6.6.6.6, ${ip}` });
      first = r;
      const rows = rowsFor(b.email);
      const row = rows[0] || {};
      check('valid Vietnam enquiry -> 202 with the generic message and no data', r.status === 202 && r.json()?.success === true && r.json()?.data === null && /received your enquiry/.test(r.json()?.message || ''), `${r.status} ${r.text}`);
      check('exactly one row, status new, unassigned (no agent, no lead)', rows.length === 1 && row.status === 'new' && row.assigned_agent_id === null && row.lead_id === null, JSON.stringify({ n: rows.length, status: row.status }));
      check('market vn, default currency VND, language as sent (en), type contact, source website, page path',
        row.market === 'vn' && row.currency === 'VND' && row.language === 'en' && row.enquiry_type === 'contact' && row.source === 'website' && row.source_page === '/en/contact/', JSON.stringify([row.market, row.currency, row.language, row.source_page]));
      const consentAge = Math.abs(Date.parse(row.consent_at + 'Z') - t0);
      check('explicit consent stored with its time (UTC, now) and the privacy-notice version', row.consent_version === NOTICE && consentAge < 120000, `${row.consent_at} / ${row.consent_version}`);
      check('marketing consent separate: absent means no (0, no time)', Number(row.marketing_consent) === 0 && row.marketing_consent_at === null);
      check('no raw IP stored: ip_hash is a 64-hex HMAC, the IP appears in no column',
        /^[0-9a-f]{64}$/.test(row.ip_hash || '') && !JSON.stringify(row).includes(ip) && !JSON.stringify(row).includes('6.6.6.6'), row.ip_hash);
      check('response reveals nothing stored (no id, number, email or name)', !r.text.includes(row.uuid || 'x-none') && !/ENQ-\d/.test(r.text) && !r.text.includes(b.email) && !r.text.includes(b.full_name));
      const call = callsFor(b.turnstile_token)[0] || {};
      check('Turnstile verified on the server: one siteverify call with our secret, the token and the idempotency key',
        callsFor(b.turnstile_token).length === 1 && call.secretOk && call.idempotency_key === b.submission_id && call.method === 'POST' && /x-www-form-urlencoded/.test(call.contentType), JSON.stringify(call));
      check('client IP sent to Cloudflare is the right-most X-Forwarded-For address, not the forged left-most', call.remoteip === ip, `${call.remoteip} (expected ${ip})`);
      check('no sales lead created by a submission', count('sales_leads') === leadsBefore);

      const b2 = enq({ market: 'pk', marketing_consent: true, language: undefined, enquiry_type: 'quotation', course_interest: 'NEBOSH IGC',
        details: { seats: 12, format: 'Online', cv_url: 'https://x.example/cv', month: 'May' }, phone: '+92 300 1234567', full_name: 'Ayesha Khan' });
      delete b2.language;
      testEmails.push(b2.email);
      const r2 = await post(b2);
      const row2 = rowsFor(b2.email)[0] || {};
      check('Pakistan quotation -> 202: PKR, English by default, marketing consent stored with its own time',
        r2.status === 202 && row2.currency === 'PKR' && row2.language === 'en' && Number(row2.marketing_consent) === 1 && !!row2.marketing_consent_at, JSON.stringify([r2.status, row2.currency, row2.language, row2.marketing_consent]));
      check('per-form details: only whitelisted keys kept (seats, format); others dropped', row2.details && JSON.stringify(JSON.parse(row2.details)) === JSON.stringify({ format: 'Online', seats: 12 }), row2.details);
      const b3 = enq({ currency: 'USD' });
      testEmails.push(b3.email);
      const r3 = await post(b3);
      check('Vietnam enquiry may ask for USD prices', r3.status === 202 && (rowsFor(b3.email)[0] || {}).currency === 'USD', `${r3.status}`);
      const b4 = enq({ 'cf-turnstile-response': `ok-${uuid()}` });
      delete b4.turnstile_token;
      const r4 = await post(b4);
      check("the widget's default field name (cf-turnstile-response) is accepted", r4.status === 202 && rowsFor(b4.email).length === 1, `${r4.status}`);
      check('public responses carry the strict headers (nosniff, no-store, CSP none)',
        r.headers['x-content-type-options'] === 'nosniff' && /no-store/.test(r.headers['cache-control'] || '') && /default-src 'none'/.test(r.headers['content-security-policy'] || ''));
      const list = await req(P[0], 'GET', '/api/public/enquiries');
      check('there is no public way to read enquiries (GET /api/public/enquiries is not a route)', [404, 405].includes(list.status) && !list.text.includes(RUN), `${list.status}`);
    }

    // ================================================================ C. Turnstile
    begin('C. Cloudflare Turnstile (server-side, fails closed)');
    {
      const cases = [
        ['missing token -> 403, nothing stored, Cloudflare not called', { turnstile_token: undefined }, 403, 'verification_failed', false],
        ['invalid token -> 403 verification_failed', { turnstile_token: `bad-${uuid()}` }, 403, 'verification_failed', true],
        ['token solved on another hostname -> 403', { turnstile_token: `host-${uuid()}` }, 403, 'verification_failed', true],
        ['token issued for another action -> 403', { turnstile_token: `action-${uuid()}` }, 403, 'verification_failed', true],
        ['token over 2048 characters -> 403 without calling Cloudflare', { turnstile_token: 'ok-' + 'x'.repeat(2100) }, 403, 'verification_failed', false],
        ['token as an object -> 403 without calling Cloudflare', { turnstile_token: { $ne: '' } }, 403, 'verification_failed', false],
        ['Cloudflare answers HTTP 500 -> 503 verification_unavailable', { turnstile_token: `http500-${uuid()}` }, 503, 'verification_unavailable', true],
        ['Cloudflare answers non-JSON -> 503', { turnstile_token: `junk-${uuid()}` }, 503, 'verification_unavailable', true],
        ['Cloudflare internal-error -> 503', { turnstile_token: `internal-${uuid()}` }, 503, 'verification_unavailable', true],
      ];
      for (const [label, over, status, code, called] of cases) {
        const b = enq(over);
        if (over.turnstile_token === undefined) delete b.turnstile_token;
        const callsBefore = mock.calls.length;
        const r = await post(b);
        const calledNow = mock.calls.length > callsBefore;
        check(label, r.status === status && r.json()?.code === code && rowsFor(b.email).length === 0 && calledNow === called,
          `${r.status} ${r.json()?.code}, called ${calledNow}`);
      }
      const bs = enq({ turnstile_token: `slow-${uuid()}` });
      const rs = await post(bs);
      check('Cloudflare too slow -> 503 after the 2 s timeout (does not hang), nothing stored', rs.status === 503 && rs.ms < 6000 && rowsFor(bs.email).length === 0, `${rs.status} in ${rs.ms} ms`);
      check('503 answers say when to retry (Retry-After)', !!rs.headers['retry-after'], rs.headers['retry-after']);

      const token = `ok-${uuid()}`;
      const a = enq({ turnstile_token: token });
      const ra = await post(a);
      const b = enq({ turnstile_token: token });
      const rb = await post(b);
      check('a token can be used once: reuse for another enquiry -> 403, only the first stored',
        ra.status === 202 && rb.status === 403 && rowsFor(a.email).length === 1 && rowsFor(b.email).length === 0, `${ra.status}/${rb.status}`);
      const callsBefore = mock.calls.length;
      const again = await post(a);
      check('a retried request (same token and submission id) -> 202 again, still ONE row, no new Cloudflare call',
        again.status === 202 && rowsFor(a.email).length === 1 && mock.calls.length === callsBefore, `${again.status}, rows ${rowsFor(a.email).length}`);
      check('the failure answer is generic (no Cloudflare error codes, no secret)', !/invalid-input|timeout-or-duplicate|secret/i.test(rb.text), rb.text);
    }

    // ================================================================ D. honeypot
    begin('D. Honeypot');
    {
      const callsBefore = mock.calls.length;
      const b = enq({ website: 'http://spam.example' });
      const r = await post(b);
      check('filled honeypot -> the SAME 202 answer as a real enquiry', r.status === 202 && r.text === first.text, `${r.status} ${r.text}`);
      check('…and nothing is stored, and Cloudflare is not called', rowsFor(b.email).length === 0 && mock.calls.length === callsBefore);
      const b2 = enq({ website: 'x', consent: false, email: 'not-an-email', market: 'zz' });
      const r2 = await post(b2);
      check('honeypot with invalid fields still gets 202 (no validation hints for bots)', r2.status === 202 && r2.text === first.text, `${r2.status}`);
      const b3 = enq({ website: '' });
      testEmails.push(b3.email);
      const r3 = await post(b3);
      check('an empty honeypot field is normal (real visitors) -> stored', r3.status === 202 && rowsFor(b3.email).length === 1, `${r3.status}`);
    }

    // ================================================================ E. validation, sanitising and request limits
    begin('E. Validation, sanitising, size limit and safe errors');
    {
      const bad = [
        ['consent missing -> 422 (consent)', { consent: undefined }, 'consent'],
        ['consent "true" as text -> 422', { consent: 'true' }, 'consent'],
        ['market missing -> 422 (no Pakistan default)', { market: undefined }, 'market'],
        ['VND market asking for PKR -> 422', { currency: 'PKR' }, 'currency'],
        ['markup in the name -> 422', { full_name: '<script>alert(1)</script>' }, 'full_name'],
        ['invalid email -> 422', { email: 'nobody@' }, 'email'],
        ['no email and no phone -> 422', { email: undefined, phone: undefined }, 'email'],
        ['message over 2000 characters -> 422', { message: 'm'.repeat(2001) }, 'message'],
        ['unknown enquiry type -> 422', { enquiry_type: 'refund' }, 'enquiry_type'],
        ['off-site page reference -> 422', { source_page: 'https://evil.example/' }, 'source_page'],
      ];
      for (const [label, over, field] of bad) {
        const b = enq(over);
        for (const k of Object.keys(over)) if (over[k] === undefined) delete b[k];
        const callsBefore = mock.calls.length;
        const r = await post(b);
        check(label + ', nothing stored, Turnstile not spent', r.status === 422 && r.json()?.errors?.[field] && mock.calls.length === callsBefore && (b.email ? rowsFor(b.email).length === 0 : true),
          `${r.status} ${JSON.stringify(r.json()?.errors)}`);
      }
      const x = await post(enq({ full_name: '<img src=x onerror=alert(7)>' }));
      check('error answers never echo the submitted value', x.status === 422 && !x.text.includes('onerror') && !x.text.includes('<img'), x.text);

      const b = enq({ full_name: `Nguy\u202Eễn\u200B Văn\tAn`, message: 'Hello\u0000 there\r\n\r\n\r\n\r\nSecond line\u2066', organisation: 'ACME  Safety\nLtd',
        role: 'super_admin', status: 'assigned', assigned_agent_id: 1, lead_id: 1, consent_version: 'forged', ip_hash: 'forged', marketing_consent_at: '2000-01-01' });
      testEmails.push(b.email);
      const r = await post(b);
      const row = rowsFor(b.email)[0] || {};
      check('invisible/control characters removed, names on one line, message line breaks kept',
        r.status === 202 && row.full_name === 'Nguyễn Văn An' && row.message === 'Hello there\n\nSecond line' && row.organisation === 'ACME Safety Ltd', JSON.stringify([row.full_name, row.message, row.organisation]));
      check('fields the website must not set are ignored (status, agent, lead, consent version, hashes, consent time)',
        row.status === 'new' && row.assigned_agent_id === null && row.lead_id === null && row.consent_version === NOTICE && row.ip_hash !== 'forged' && row.marketing_consent_at === null);

      const r415 = await req(P[0], 'POST', '/api/public/enquiries', { headers: { 'X-Forwarded-For': nextIp(), 'Content-Type': 'application/x-www-form-urlencoded' }, raw: 'full_name=x&consent=1' });
      check('form-encoded body -> 415 (JSON only)', r415.status === 415, `${r415.status}`);
      const r400 = await req(P[0], 'POST', '/api/public/enquiries', { headers: { 'X-Forwarded-For': nextIp() }, raw: '{"full_name": "x",' });
      check('broken JSON -> 400', r400.status === 400, `${r400.status}`);
      const rArr = await req(P[0], 'POST', '/api/public/enquiries', { headers: { 'X-Forwarded-For': nextIp() }, raw: '[1,2,3]' });
      check('a JSON array instead of an object -> 400', rArr.status === 400, `${rArr.status}`);
      const big = enq({ message: 'b'.repeat(1990), organisation: 'o'.repeat(140) });
      big.padding = 'p'.repeat(2500);
      const r413 = await post(big);
      check('body over ENQUIRY_MAX_BODY_BYTES (4096) -> 413 before it is read, nothing stored', r413.status === 413 && r413.json()?.code === 'payload_too_large' && rowsFor(big.email).length === 0, `${r413.status}`);
      const bigChunks = enq({ message: 'c'.repeat(1990) });
      bigChunks.padding = 'p'.repeat(3000);
      const json = JSON.stringify(bigChunks);
      const rc = await req(P[0], 'POST', '/api/public/enquiries', { headers: { 'X-Forwarded-For': nextIp() }, chunks: [json.slice(0, 2000), json.slice(2000)] });
      check('chunked body over the limit (no Content-Length) -> 413 while reading, nothing stored', rc.status === 413 && rc.json()?.code === 'payload_too_large' && rowsFor(bigChunks.email).length === 0, `${rc.status} ${rc.json()?.code || ''}`);
      const okSize = enq({ message: 'n'.repeat(1500) });
      testEmails.push(okSize.email);
      const rOk = await post(okSize);
      check('a normal-size enquiry (about 1.7 KB) is accepted', rOk.status === 202, `${rOk.status}`);
    }

    // ================================================================ F. rate limits and client IP
    begin('F. Rate limits and client IP handling (TRUSTED_PROXY)');
    {
      clearRates();
      const ip = nextIp();
      const statuses = [];
      for (let i = 0; i < 6; i++) statuses.push((await post(enq({ consent: false }), { ip })).status);
      const r7 = await post(enq(), { ip });
      check('per-IP limit: 6 attempts per hour counted (even invalid ones), the 7th -> 429', statuses.every((s) => s === 422) && r7.status === 429 && r7.json()?.code === 'too_many_requests', `${statuses.join(',')} then ${r7.status}`);
      const ra = Number(r7.headers['retry-after']);
      check('429 says when to retry (Retry-After within the hour)', ra > 0 && ra <= 3600, r7.headers['retry-after']);
      check('429 answer is generic', !r7.text.includes(ip) && !/\d+ of \d+/.test(r7.text), r7.text);
      const spoof = await post(enq(), { ip: `1.2.3.${ipSeq % 250}, ${ip}` });
      check('a forged left-most X-Forwarded-For does not escape the limit (right-most untrusted address is used)', spoof.status === 429, `${spoof.status}`);
      const other = enq();
      testEmails.push(other.email);
      const rOther = await post(other);
      check('another client IP is not affected', rOther.status === 202, `${rOther.status}`);
      const keys = q('SELECT DISTINCT key_hash FROM enquiry_rate_events').map((r) => r.key_hash);
      check('rate-limit keys are HMACs (no IP or email stored in enquiry_rate_events)', keys.length > 0 && keys.every((k) => /^[0-9a-f]{64}$/.test(k)) && !JSON.stringify(q('SELECT * FROM enquiry_rate_events')).includes(ip));

      // Untrusted direct peer: X-Forwarded-For must be ignored completely.
      clearRates();
      const extra = 8385;
      const s = startPhp(extra, { TRUSTED_PROXY: '', ENQUIRY_MAX_PER_IP_PER_HOUR: '3' });
      await waitFor(extra);
      const st = [];
      for (let i = 0; i < 4; i++) st.push((await post(enq({ consent: false }), { port: extra, ip: nextIp() })).status);
      check('peer not in TRUSTED_PROXY: X-Forwarded-For ignored, so changing it per request does not reset the limit', st.slice(0, 3).every((x) => x === 422) && st[3] === 429, st.join(','));
      stop(s); await sleep(300);
      clearRates();

      // Per-contact limit (3 new enquiries per day) — failed Turnstile checks never count against the contact.
      const email = `limit.${RUN}@enq-test.invalid`;
      testEmails.push(email);
      const fails = [];
      for (let i = 0; i < 4; i++) fails.push((await post(enq({ email, turnstile_token: `bad-${uuid()}` }))).status);
      const okS = [];
      for (let i = 0; i < 3; i++) okS.push((await post(enq({ email, phone: `+84 95${RUN_DIGITS}0000`, message: `limit test ${i} ${RUN}` }))).status);
      const r4 = await post(enq({ email, phone: `+84 95${RUN_DIGITS}0000`, message: `limit test 4 ${RUN}` }));
      check('failed security checks do not use up a contact\'s allowance (no lock-out of someone else\'s email)', fails.every((x) => x === 403) && okS.every((x) => x === 202), `${fails.join(',')} / ${okS.join(',')}`);
      check('per-contact limit: 3 new enquiries per email per day, the 4th -> 429, 3 stored', r4.status === 429 && rowsFor(email).length === 3, `${r4.status}, rows ${rowsFor(email).length}`);
      const dupOfStored = await post(enq({ email, phone: `+84 95${RUN_DIGITS}0000`, message: `limit test 0 ${RUN}` }));
      check('a duplicate of an already stored enquiry still gets the normal 202 (duplicates never count)', dupOfStored.status === 202 && rowsFor(email).length === 3, `${dupOfStored.status}`);

      // Site-wide hourly ceiling.
      const extra2 = 8386;
      const s2 = startPhp(extra2, { ENQUIRY_MAX_TOTAL_PER_HOUR: '1' });
      await waitFor(extra2);
      const bc = enq();
      const rc = await post(bc, { port: extra2 });
      check('site-wide hourly ceiling reached -> 429, nothing stored', rc.status === 429 && rowsFor(bc.email).length === 0, `${rc.status}`);
      stop(s2); await sleep(300);

      if (gatewayUp) {
        const bg = enq();
        testEmails.push(bg.email);
        const rg = await req(GATEWAY_PORT, 'POST', '/api/public/enquiries', { headers: { 'X-Forwarded-For': '6.6.6.6' }, body: bg });
        const call = callsFor(bg.turnstile_token)[0] || {};
        check('through the website gateway (same origin): 202, and a client-sent X-Forwarded-For is not trusted', rg.status === 202 && call.remoteip !== '6.6.6.6' && rowsFor(bg.email).length === 1, `${rg.status}, remoteip ${call.remoteip}`);
      } else {
        check('website gateway reachable for the same-origin check', false, 'gateway did not start');
      }
      clearRates();
    }

    // ================================================================ G. duplicates and concurrency
    begin('G. Duplicate submissions and concurrent requests');
    {
      const b = enq();
      testEmails.push(b.email);
      const r1 = await post(b);
      const r2 = await post({ ...b, submission_id: uuid(), turnstile_token: `ok-${uuid()}` });
      const row = rowsFor(b.email);
      check('same contact and content again (new token and id) -> same 202, ONE row, duplicate count 1',
        r1.status === 202 && r2.status === 202 && r2.text === r1.text && row.length === 1 && Number(row[0].duplicate_count) === 1 && !!row[0].last_duplicate_at, `${r1.status}/${r2.status} rows ${row.length} dup ${row[0]?.duplicate_count}`);
      const r3 = await post({ ...b, submission_id: uuid(), turnstile_token: `ok-${uuid()}`, message: b.message + ' (a different question)' });
      check('same contact with a different message is a new enquiry', r3.status === 202 && rowsFor(b.email).length === 2, `${r3.status}`);

      const c = enq();
      testEmails.push(c.email);
      const burst = await Promise.all(Array.from({ length: 8 }, (_, i) => post({ ...c, submission_id: uuid(), turnstile_token: `ok-${uuid()}` }, { port: P[i % P.length] })));
      const cr = rowsFor(c.email);
      check('8 identical submissions at once, across 4 PHP processes -> all 202, exactly ONE row, duplicate count 7',
        burst.every((r) => r.status === 202) && cr.length === 1 && Number(cr[0].duplicate_count) === 7, `${burst.map((r) => r.status).join(',')} rows ${cr.length} dup ${cr[0]?.duplicate_count}`);

      const sid = uuid();
      const variants = Array.from({ length: 6 }, (_, i) => enq({ submission_id: sid, message: `same id, different text ${i} ${RUN}` }));
      variants.forEach((v) => testEmails.push(v.email));
      const burst2 = await Promise.all(variants.map((v, i) => post(v, { port: P[i % P.length] })));
      const sidRows = count('website_enquiries', 'submission_id = ?', [sid]);
      check('6 requests with the same submission id at once -> all 202, exactly ONE stored (unique key)', burst2.every((r) => r.status === 202) && sidRows === 1, `${burst2.map((r) => r.status).join(',')} rows ${sidRows}`);

      const many = Array.from({ length: 8 }, () => enq());
      many.forEach((v) => testEmails.push(v.email));
      const burst3 = await Promise.all(many.map((v, i) => post(v, { port: P[i % P.length] })));
      check('8 different enquiries at once -> 8 rows (no lost or merged writes)', burst3.every((r) => r.status === 202) && many.every((v) => rowsFor(v.email).length === 1), burst3.map((r) => r.status).join(','));
    }

    // ================================================================ H. Super Admin access and assignment
    begin('H. Super Admin inbox, assignment and access denial');
    fx = JSON.parse(execFileSync(PHP, [FIXTURES, 'portals'], { encoding: 'utf8', env: process.env }));
    exec("DELETE FROM login_attempts WHERE email LIKE '%@sec-test.invalid'");
    const A = fx.accounts;
    const login = async (email, password = fx.password) => {
      const r = await req(P[0], 'POST', '/api/auth/login', { body: { email, password, entry: 'common' } });
      return { status: r.status, token: cookieOf(r.headers['set-cookie'], 'tst_session'), csrf: cookieOf(r.headers['set-cookie'], 'tst_csrf') };
    };
    const H = (s, csrf = false) => ({ Cookie: `tst_session=${s.token}`, ...(csrf ? { 'X-CSRF-Token': s.csrf } : {}) });
    const sa = await login(A.sa);
    check('fixture Super Admin signs in', sa.status === 200 && !!sa.token, `${sa.status}`);
    const S = {};
    for (const k of ['admin', 'support', 'finance', 'marketing', 'affiliate', 'agent']) S[k] = await login(A[k]);
    const lr = await req(P[0], 'POST', '/api/auth/register', { body: { firstName: 'Denial', lastName: 'Learner', email: `learner.${RUN}@sec-test.invalid`, phone: '+84 912 000 111', password: fx.password } });
    S.student = { status: lr.status, token: cookieOf(lr.headers['set-cookie'], 'tst_session'), csrf: cookieOf(lr.headers['set-cookie'], 'tst_csrf') };
    check('staff, agent, affiliate and learner test accounts sign in', Object.values(S).every((s) => [200, 201].includes(s.status) && s.token), JSON.stringify(Object.fromEntries(Object.entries(S).map(([k, s]) => [k, s.status]))));
    const agentCode = one('SELECT p.agent_code FROM sales_agent_profiles p JOIN users u ON u.id = p.user_id WHERE u.email = ?', [A.agent]).agent_code;
    const agentId = Number(one('SELECT id FROM users WHERE email = ?', [A.agent]).id);
    const saId = Number(one('SELECT id FROM users WHERE email = ?', [A.sa]).id);

    const target = enq({ full_name: 'Assign Me', organisation: 'Safety Co', course_interest: 'IOSH Managing Safely' });
    testEmails.push(target.email);
    await post(target);
    const targetRow = rowsFor(target.email)[0];
    const id = targetRow.uuid;

    const anon = await req(P[0], 'GET', '/api/enquiries');
    const anonShow = await req(P[0], 'GET', `/api/enquiries/${id}`);
    const anonAssign = await req(P[0], 'POST', `/api/enquiries/${id}/assign`, { body: { agent: agentCode } });
    check('anonymous visitor -> 401 on list, detail and assign', anon.status === 401 && anonShow.status === 401 && anonAssign.status === 401, `${anon.status}/${anonShow.status}/${anonAssign.status}`);
    for (const k of ['admin', 'support', 'finance', 'marketing', 'agent', 'affiliate', 'student']) {
      const s = S[k];
      const l = await req(P[0], 'GET', '/api/enquiries', { headers: H(s) });
      const d = await req(P[0], 'GET', `/api/enquiries/${id}`, { headers: H(s) });
      const a = await req(P[0], 'POST', `/api/enquiries/${id}/assign`, { headers: H(s, true), body: { agent: agentCode } });
      const st = await req(P[0], 'POST', `/api/enquiries/${id}/status`, { headers: H(s, true), body: { status: 'spam' } });
      check(`${k}: denied (403) on list, detail, assign and status; no enquiry data in the answers`,
        [l, d, a, st].every((r) => r.status === 403) && ![l, d, a, st].some((r) => r.text.includes(target.email)), [l, d, a, st].map((r) => r.status).join('/'));
    }
    check('the enquiry is untouched by the denied attempts', (rowsFor(target.email)[0] || {}).status === 'new');

    const g = await req(P[0], 'POST', '/api/roles/admin/permissions/enquiries.view', { headers: H(sa, true), body: {} });
    check('enquiries.view cannot be granted to the Admin role (422 permission_not_applicable)', g.status === 422 && g.json()?.code === 'permission_not_applicable', `${g.status} ${g.json()?.code}`);
    exec("INSERT IGNORE INTO role_permissions (role_id, permission_id) SELECT r.id, p.id FROM roles r, permissions p WHERE r.slug = 'admin' AND p.name = 'enquiries.view'");
    const tampered = await req(P[0], 'GET', '/api/enquiries', { headers: H(S.admin) });
    const me = (await req(P[0], 'GET', '/api/auth/me', { headers: H(S.admin) })).json()?.data?.user?.permissions || [];
    exec("DELETE rp FROM role_permissions rp JOIN roles r ON r.id = rp.role_id JOIN permissions p ON p.id = rp.permission_id WHERE r.slug = 'admin' AND p.name = 'enquiries.view'");
    check('even a grant written straight into the database gives Admin nothing (still 403, not in their permissions)', tampered.status === 403 && !me.includes('enquiries.view'), `${tampered.status} ${me.filter((p) => p.startsWith('enq'))}`);

    const list = await req(P[0], 'GET', '/api/enquiries?status=unassigned&per_page=100', { headers: H(sa) });
    const items = list.json()?.data?.items || [];
    const mine = items.find((i) => i.id === id);
    check('Super Admin: unassigned inbox lists the new enquiry (status new, no agent)', list.status === 200 && !!mine && mine.status === 'new' && mine.assignedAgent === null && items.every((i) => i.status === 'new'), `${list.status} ${items.length}`);
    check('inbox counts by status are returned', typeof list.json()?.data?.counts?.new === 'number' && list.json().data.counts.new >= 1);
    check('staff view never includes the IP hash, fingerprint or submission id',
      !/ip_hash|ipHash|fingerprint|submission/i.test(list.text) && !list.text.includes(targetRow.ip_hash) && !list.text.includes(targetRow.fingerprint));
    const show = await req(P[0], 'GET', `/api/enquiries/${id}`, { headers: H(sa) });
    const det = show.json()?.data || {};
    check('Super Admin: detail shows the message, consent record and market', show.status === 200 && det.message === target.message && det.consent?.version === NOTICE && !!det.consent?.at && det.market === 'vn' && det.currency === 'VND', `${show.status}`);
    const vnFilter = await req(P[0], 'GET', '/api/enquiries?market=pk&per_page=100', { headers: H(sa) });
    check('market filter works (Pakistan only)', vnFilter.status === 200 && (vnFilter.json()?.data?.items || []).every((i) => i.market === 'pk'));
    const badId = await req(P[0], 'GET', '/api/enquiries/not-a-uuid', { headers: H(sa) });
    const noId = await req(P[0], 'GET', `/api/enquiries/${uuid()}`, { headers: H(sa) });
    check('unknown or malformed enquiry id -> 404', badId.status === 404 && noId.status === 404, `${badId.status}/${noId.status}`);

    const noCsrf = await req(P[0], 'POST', `/api/enquiries/${id}/assign`, { headers: H(sa), body: { agent: agentCode } });
    check('assign without the CSRF token -> 419, nothing changes', noCsrf.status === 419 && (rowsFor(target.email)[0] || {}).status === 'new', `${noCsrf.status}`);
    const both = await req(P[0], 'POST', `/api/enquiries/${id}/assign`, { headers: H(sa, true), body: { agent: agentCode, lead: 'LD-00001' } });
    const neither = await req(P[0], 'POST', `/api/enquiries/${id}/assign`, { headers: H(sa, true), body: {} });
    const ghost = await req(P[0], 'POST', `/api/enquiries/${id}/assign`, { headers: H(sa, true), body: { agent: 'AGT-99999' } });
    check('assign needs exactly one of agent / lead, and a real agent (422)', both.status === 422 && neither.status === 422 && ghost.status === 422, `${both.status}/${neither.status}/${ghost.status}`);
    exec("UPDATE users SET status = 'suspended' WHERE id = ?", [agentId]);
    const inactive = await req(P[0], 'POST', `/api/enquiries/${id}/assign`, { headers: H(sa, true), body: { agent: agentCode } });
    exec("UPDATE users SET status = 'active' WHERE id = ?", [agentId]);
    check('an inactive sales agent cannot receive enquiries (422)', inactive.status === 422, `${inactive.status}`);

    const leadsBefore = count('sales_leads');
    const asg = await req(P[0], 'POST', `/api/enquiries/${id}/assign`, { headers: H(sa, true), body: { agent: agentCode } });
    const after = rowsFor(target.email)[0] || {};
    const lead = one('SELECT * FROM sales_leads WHERE id = ?', [after.lead_id]) || {};
    check('Super Admin assigns to a sales agent -> 200, enquiry assigned with lead, agent, assigner and time',
      asg.status === 200 && after.status === 'assigned' && Number(after.assigned_agent_id) === agentId && Number(after.assigned_by) === saId && !!after.assigned_at && !!after.lead_id, `${asg.status} ${asg.text.slice(0, 160)}`);
    check('exactly ONE sales lead created: source Website, for that agent, status new, expected value 0 (no currency guess)',
      count('sales_leads') === leadsBefore + 1 && lead.source === 'Website' && Number(lead.sales_agent_id) === agentId && lead.status === 'new' && Number(lead.expected_value) === 0 && lead.email === target.email,
      JSON.stringify({ source: lead.source, agent: lead.sales_agent_id, status: lead.status, value: lead.expected_value }));
    check('the lead notes reference the enquiry and carry its context, not hashes or IPs',
      String(lead.notes || '').includes(`ENQ-${String(targetRow.id).padStart(5, '0')}`) && /Vietnam, prices in VND/.test(lead.notes || '') && !String(lead.notes).includes(targetRow.ip_hash), String(lead.notes).slice(0, 160));
    check('lead activity "assigned" and an audit entry (enquiries.assigned) are written',
      count('sales_lead_activities', "lead_id = ? AND kind = 'assigned'", [lead.id]) === 1 && count('user_activity_logs', "action = 'enquiries.assigned' AND user_id = ?", [saId]) >= 1);
    const agentLeads = await req(P[0], 'GET', '/api/sales/leads?per_page=100', { headers: H(S.agent) });
    check("the lead appears in the agent's existing Sales portal list (existing workflow unchanged)", agentLeads.status === 200 && (agentLeads.text.includes(target.email) || agentLeads.text.includes('Assign Me')), `${agentLeads.status}`);
    const again = await req(P[0], 'POST', `/api/enquiries/${id}/assign`, { headers: H(sa, true), body: { agent: agentCode } });
    check('assigning again -> 409 already_assigned, no second lead', again.status === 409 && again.json()?.code === 'already_assigned' && count('sales_leads') === leadsBefore + 1, `${again.status}`);

    const follow = enq({ email: target.email, full_name: 'Assign Me', message: `A second question ${RUN}` });
    await post(follow);
    const followRow = q('SELECT * FROM website_enquiries WHERE email = ? AND status = ? ORDER BY id DESC', [target.email, 'new'])[0];
    const fShow = (await req(P[0], 'GET', `/api/enquiries/${followRow.uuid}`, { headers: H(sa) })).json()?.data || {};
    check('detail of a repeat enquiry lists the contact\'s other enquiry and open lead', (fShow.related || []).some((r) => r.id === id) && (fShow.matchingLeads || []).some((l) => l.number === `LD-${String(lead.id).padStart(5, '0')}`), JSON.stringify(fShow.matchingLeads));
    const dupLead = await req(P[0], 'POST', `/api/enquiries/${followRow.uuid}/assign`, { headers: H(sa, true), body: { agent: agentCode } });
    check('assigning a repeat contact to an agent -> 409 existing_lead (no duplicate lead), naming the lead to link',
      dupLead.status === 409 && dupLead.json()?.code === 'existing_lead' && JSON.stringify(dupLead.json()?.errors || {}).includes(`LD-${String(lead.id).padStart(5, '0')}`) && count('sales_leads') === leadsBefore + 1, `${dupLead.status} ${dupLead.text.slice(0, 200)}`);
    const otherContact = enq();
    testEmails.push(otherContact.email);
    await post(otherContact);
    const otherRow = rowsFor(otherContact.email)[0];
    const wrongLink = await req(P[0], 'POST', `/api/enquiries/${otherRow.uuid}/assign`, { headers: H(sa, true), body: { lead: `LD-${lead.id}` } });
    check('linking an enquiry to another contact\'s lead -> 422', wrongLink.status === 422, `${wrongLink.status}`);
    const link = await req(P[0], 'POST', `/api/enquiries/${followRow.uuid}/assign`, { headers: H(sa, true), body: { lead: `LD-${String(lead.id).padStart(5, '0')}` } });
    const linkedRow = one('SELECT * FROM website_enquiries WHERE id = ?', [followRow.id]);
    check('linking to the existing open lead -> 200, same lead, no new lead, activity appended',
      link.status === 200 && link.json()?.data?.linkedExistingLead === true && Number(linkedRow.lead_id) === Number(lead.id) && count('sales_leads') === leadsBefore + 1 && count('sales_lead_activities', "lead_id = ? AND kind = 'assigned'", [lead.id]) === 2,
      `${link.status} ${link.text.slice(0, 160)}`);

    const sEnq = enq();
    testEmails.push(sEnq.email);
    await post(sEnq);
    const sid2 = rowsFor(sEnq.email)[0].uuid;
    const st = (body, s = sa) => req(P[0], 'POST', `/api/enquiries/${sid2}/status`, { headers: H(s, true), body });
    const c1 = await st({ status: 'closed', reason: 'Not relevant' });
    const c2 = await st({ status: 'spam' });
    const c3 = await st({ status: 'new' });
    const c4 = await st({ status: 'spam', reason: 'Advertising' });
    const c5 = await st({ status: 'assigned' });
    check('status: close, reopen, mark as spam (and refuses spam straight from closed, or "assigned" by hand)',
      c1.status === 200 && c1.json()?.data?.status === 'closed' && c2.status === 422 && c3.status === 200 && c4.status === 200 && c4.json()?.data?.status === 'spam' && c5.status === 422,
      [c1, c2, c3, c4, c5].map((r) => r.status).join('/'));
    const asgSpam = await req(P[0], 'POST', `/api/enquiries/${sid2}/assign`, { headers: H(sa, true), body: { agent: agentCode } });
    check('a spam enquiry must be reopened before it can be assigned (409)', asgSpam.status === 409, `${asgSpam.status}`);
    const stAssigned = await req(P[0], 'POST', `/api/enquiries/${id}/status`, { headers: H(sa, true), body: { status: 'closed' } });
    check('an assigned enquiry cannot be closed here (followed up on its lead) -> 409', stAssigned.status === 409, `${stAssigned.status}`);
    check('status changes are audited (enquiries.status)', count('user_activity_logs', "action = 'enquiries.status' AND user_id = ?", [saId]) >= 3);

    // ================================================================ I. retention
    begin('I. Retention policy (purge-enquiries.php)');
    {
      const mk = async (over = {}) => { const b = enq(over); testEmails.push(b.email); await post(b); return rowsFor(b.email)[0]; };
      const oldSpam = await mk(); const youngSpam = await mk(); const oldNew = await mk(); const midNew = await mk(); const fresh = await mk();
      exec("UPDATE website_enquiries SET status = 'spam', created_at = UTC_TIMESTAMP() - INTERVAL 31 DAY WHERE id = ?", [oldSpam.id]);
      exec("UPDATE website_enquiries SET status = 'spam', created_at = UTC_TIMESTAMP() - INTERVAL 10 DAY WHERE id = ?", [youngSpam.id]);
      exec('UPDATE website_enquiries SET created_at = UTC_TIMESTAMP() - INTERVAL 366 DAY WHERE id = ?', [oldNew.id]);
      exec('UPDATE website_enquiries SET created_at = UTC_TIMESTAMP() - INTERVAL 100 DAY WHERE id = ?', [midNew.id]);
      exec('UPDATE website_enquiries SET created_at = UTC_TIMESTAMP() - INTERVAL 366 DAY WHERE id = ?', [targetRow.id]);
      exec("INSERT INTO enquiry_rate_events (bucket, key_hash, created_at) VALUES ('ip', REPEAT('a', 64), UTC_TIMESTAMP() - INTERVAL 3 DAY), ('ip', REPEAT('b', 64), UTC_TIMESTAMP())");
      const purgeEnv = { ...process.env, ENQUIRY_RETENTION_DAYS: '365', ENQUIRY_SPAM_RETENTION_DAYS: '30' };
      const dry = spawnSync(PHP, [path.join(API_ROOT, 'database', 'purge-enquiries.php'), '--dry-run'], { encoding: 'utf8', env: purgeEnv });
      let d = {};
      try { d = JSON.parse(dry.stdout); } catch { /* checked below */ }
      check('dry run counts what would change and changes nothing',
        dry.status === 0 && d.dry_run === true && d.spam_deleted >= 1 && d.unlinked_deleted >= 1 && d.linked_anonymised >= 1 && d.rate_events_deleted >= 1 && !!one('SELECT id FROM website_enquiries WHERE id = ?', [oldSpam.id]), dry.stdout || dry.stderr);
      const run = spawnSync(PHP, [path.join(API_ROOT, 'database', 'purge-enquiries.php')], { encoding: 'utf8', env: purgeEnv });
      check('the job prints counts only, never personal data', run.status === 0 && !/@|Visitor|Assign Me/.test(run.stdout), run.stdout);
      check('spam older than 30 days deleted; spam of 10 days kept', !one('SELECT id FROM website_enquiries WHERE id = ?', [oldSpam.id]) && !!one('SELECT id FROM website_enquiries WHERE id = ?', [youngSpam.id]));
      check('unassigned enquiry older than 365 days deleted; 100-day-old and new ones kept',
        !one('SELECT id FROM website_enquiries WHERE id = ?', [oldNew.id]) && !!one('SELECT id FROM website_enquiries WHERE id = ?', [midNew.id]) && !!one('SELECT id FROM website_enquiries WHERE id = ?', [fresh.id]));
      const anonRow = one('SELECT * FROM website_enquiries WHERE id = ?', [targetRow.id]) || {};
      check('assigned enquiry older than 365 days anonymised: personal fields and hashes removed, lead link, type, market and consent record kept',
        !!anonRow.anonymised_at && [anonRow.full_name, anonRow.email, anonRow.phone, anonRow.phone_key, anonRow.organisation, anonRow.message, anonRow.course_interest, anonRow.ip_hash, anonRow.fingerprint, anonRow.submission_id].every((v) => v === null)
          && Number(anonRow.lead_id) === Number(lead.id) && anonRow.market === 'vn' && !!anonRow.consent_at && anonRow.consent_version === NOTICE, JSON.stringify(anonRow).slice(0, 300));
      check('the sales lead itself is not touched (the CRM keeps its copy)', (one('SELECT full_name, email FROM sales_leads WHERE id = ?', [lead.id]) || {}).email === target.email);
      check('rate-limit events older than 2 days deleted, recent kept', count('enquiry_rate_events', "key_hash = REPEAT('a', 64)") === 0 && count('enquiry_rate_events', "key_hash = REPEAT('b', 64)") === 1);
      const anonShow = await req(P[0], 'GET', `/api/enquiries/${id}`, { headers: H(sa) });
      const anonAssign2 = await req(P[0], 'POST', `/api/enquiries/${id}/status`, { headers: H(sa, true), body: { status: 'new' } });
      check('an anonymised enquiry still opens for the Super Admin (marked anonymised) and can no longer be changed',
        anonShow.status === 200 && anonShow.json()?.data?.anonymised === true && anonShow.json()?.data?.email === null && anonAssign2.status === 409, `${anonShow.status}/${anonAssign2.status}`);
    }

    // ================================================================ J. cross-origin rules
    begin('J. Cross-origin rules for the public endpoint');
    {
      clearRates();
      const pre = await req(P[0], 'OPTIONS', '/api/public/enquiries', { headers: { Origin: SITE_ORIGIN, 'Access-Control-Request-Method': 'POST', 'Access-Control-Request-Headers': 'content-type' } });
      check('preflight from the website origin -> 204, origin allowed, POST only, NO credentials',
        pre.status === 204 && pre.headers['access-control-allow-origin'] === SITE_ORIGIN && !pre.headers['access-control-allow-credentials'] && /POST/.test(pre.headers['access-control-allow-methods'] || '') && !/DELETE|PUT/.test(pre.headers['access-control-allow-methods'] || ''),
        JSON.stringify([pre.status, pre.headers['access-control-allow-origin'], pre.headers['access-control-allow-credentials'], pre.headers['access-control-allow-methods']]));
      const b = enq();
      testEmails.push(b.email);
      const r = await post(b, { headers: { Origin: SITE_ORIGIN } });
      check('enquiry from the website origin -> 202 with that origin allowed and no credentials header',
        r.status === 202 && r.headers['access-control-allow-origin'] === SITE_ORIGIN && !r.headers['access-control-allow-credentials'], `${r.status}`);
      const evil = enq();
      const re = await post(evil, { headers: { Origin: 'https://evil.example' } });
      check('enquiry from any other origin -> 403, nothing stored', re.status === 403 && rowsFor(evil.email).length === 0, `${re.status}`);
      const login2 = await req(P[0], 'POST', '/api/auth/login', { headers: { Origin: SITE_ORIGIN }, body: { email: 'x@y.z', password: 'nope' } });
      const pre2 = await req(P[0], 'OPTIONS', '/api/enquiries', { headers: { Origin: SITE_ORIGIN, 'Access-Control-Request-Method': 'GET' } });
      check('the website origin opens nothing else (login 403, staff inbox preflight 403)', login2.status === 403 && pre2.status === 403, `${login2.status}/${pre2.status}`);
      const portal = await req(P[0], 'GET', '/api/health', { headers: { Origin: 'http://127.0.0.1:3138' } });
      check('the platform origin keeps its credentialed CORS unchanged', portal.headers['access-control-allow-credentials'] === 'true' && portal.headers['access-control-allow-origin'] === 'http://127.0.0.1:3138');
    }

    // ================================================================ K. side effects
    begin('K. No emails, notifications or leaked secrets');
    {
      check('no email queued (mail_outbox unchanged)', count('mail_outbox') === before.outbox, `${before.outbox} -> ${count('mail_outbox')}`);
      // Stage 1.3.11 changed this on purpose: new / closed / reopened enquiries now notify Super Admins and an assigned
      // enquiry its sales agent (in-app here: email delivery is off in this suite). What must still hold: nobody else
      // is notified, and no notification carries the visitor's details.
      const enqNotes = q("SELECT n.type, n.title, n.body, n.details, r.slug FROM notifications n JOIN users u ON u.id = n.user_id JOIN roles r ON r.id = u.role_id WHERE n.created_at >= ? AND (n.title LIKE '%nquir%' OR n.body LIKE '%nquir%' OR n.category LIKE '%nquir%' OR n.type LIKE '%nquir%')", [suiteStart]);
      const wrongPeople = enqNotes.filter((n) => !(n.slug === 'super_admin' || (n.slug === 'sales_agent' && n.type === 'enquiry.assigned')));
      const visitorData = enqNotes.filter((n) => testEmails.some((e) => e && `${n.title} ${n.body} ${n.details || ''}`.includes(e)));
      check('enquiry notifications (Stage 1.3.11) go only to Super Admins and the assigned agent, without visitor details',
        wrongPeople.length === 0 && visitorData.length === 0, `${enqNotes.length} enquiry notification(s); ${wrongPeople.length} to other people; ${visitorData.length} with a visitor email`);
      // Slice by BYTES (the log holds multi-byte characters), then decode.
      const appended = fs.existsSync(LOG) ? fs.readFileSync(LOG).subarray(logStart).toString('utf8') : '';
      const leaks = [SECRET, HASH_KEY, 'wrong-secret-for-test', ...usedTokens, ...testEmails].filter((s) => s && appended.includes(s));
      check('the API error log written during the suite contains no secret, token or visitor email', leaks.length === 0, `${leaks.length} leak(s); ${appended.length} bytes appended`);
      check('configuration problems are logged by setting NAME only', /missing or invalid: .*TURNSTILE_SECRET_KEY/.test(appended) && /ENQUIRY_HASH_KEY/.test(appended), appended.split('\n').filter((l) => /enquir/i.test(l)).slice(0, 3).join(' | '));
    }
  } catch (e) {
    check('suite completed without an unexpected error', false, e.stack || e.message);
  } finally {
    // Export this run's test data (synthetic people only) to the stage backup folder, then clean up.
    try {
      const rows = q('SELECT id, uuid, enquiry_type, market, currency, language, full_name, email, phone, organisation, country, course_interest, LEFT(message, 200) AS message, consent_at, consent_version, marketing_consent, status, duplicate_count, lead_id, anonymised_at, created_at FROM website_enquiries ORDER BY id');
      fs.mkdirSync(path.dirname(EXPORT), { recursive: true });
      fs.writeFileSync(EXPORT, JSON.stringify({ run: RUN, exportedAt: new Date().toISOString(), database: process.env.DB_DATABASE, note: 'Synthetic test enquiries from scripts/test-enquiries-phase138.cjs (test database only).', rows }, null, 2));
      const leadIds = [...new Set(rows.map((r) => Number(r.lead_id)).filter(Boolean))];
      exec('DELETE FROM website_enquiries WHERE id IN (' + (rows.map((r) => Number(r.id)).join(',') || '0') + ')');
      // Lead history is append-only (a database trigger refuses deletes): soft-delete the suite's leads, as the app does.
      if (leadIds.length) exec("UPDATE sales_leads SET deleted_at = UTC_TIMESTAMP() WHERE source = 'Website' AND deleted_at IS NULL AND id IN (" + leadIds.join(',') + ')');
      exec('DELETE FROM enquiry_rate_events');
      execFileSync(PHP, [FIXTURES, 'teardown'], { encoding: 'utf8', env: process.env });
      exec("DELETE FROM login_attempts WHERE email LIKE '%@sec-test.invalid'");
    } catch (e) {
      check('test data exported and cleaned up', false, e.message);
    }
    procs.forEach(stop);
    if (mockServer) mockServer.close();
    const summary = { suite: 'Stage 1.3.8 public enquiry foundation', run: RUN, date: new Date().toISOString(), database: process.env.DB_DATABASE, pass, fail, total: pass + fail, results };
    fs.writeFileSync(OUT, JSON.stringify(summary, null, 2));
    console.log(`\n${pass} passed, ${fail} failed (${pass + fail} checks). Results: ${path.relative(ROOT, OUT)}`);
    setTimeout(() => process.exit(fail ? 1 : 0), 300);
  }
})();
