/**
 * Stage 1.3.12 API suite: course mapping and enquiry routing. Website enquiries are sent through the REAL public intake
 * (POST /api/public/enquiries) of a TEST server only, with a local fake Cloudflare siteverify (the API honours
 * TURNSTILE_VERIFY_URL only when APP_ENV is testing/local). Covers: the website course catalogue and the Super Admin's
 * links to existing platform courses (permissions, validation, audit), recognition of the course (reference, exact
 * English / Vietnamese title, unrecognised fallback), classification (interest / registration at a published fee /
 * quotation), regional pricing (USD / VND published fees only, PKR always quotation, nothing invented), the central
 * inbox filters and details, assignment to eligible sales agents with and without a linked course, duplicate
 * prevention (merged resubmissions, one open lead per contact) and the CRM lead view for the agent.
 *
 *   APP_ENV=testing DB_DATABASE=tst_... DB_HOST=127.0.0.1 TURNSTILE_SECRET_KEY=... ENQUIRY_HASH_KEY=... \
 *     node scripts/test-course-mapping-phase1312.cjs
 *
 * The intake is switched on ONLY in the PHP server this suite starts (env of that process), never in any .env file.
 * No email is sent (mail delivery stays off). SIDE EFFECTS (test database only): synthetic enquiries, platform test
 * courses, course links, sales leads (soft-deleted afterwards), audit rows and temporary @sec-test.invalid accounts
 * (removed afterwards). The test rows are exported to the stage backup folder before cleanup.
 * Output: console + docs/architecture/phase-1-3-12-api-test-results.json. Exit 1 if any check FAILS.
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
const OUT = path.join(ROOT, 'docs', 'architecture', 'phase-1-3-12-api-test-results.json');
const EXPORT = path.join(ROOT, 'backups', 'phase-1.3.12-course-mapping-2026-12-21', 'test-data-export.json');
const API = Number(process.env.API_PORT || 8412);
const MOCK_PORT = Number(process.env.MOCK_PORT || 8413);
const RUN = crypto.randomBytes(3).toString('hex');
const RUN_DIGITS = String(parseInt(RUN, 16) % 100000).padStart(5, '0');
const SECRET = process.env.TURNSTILE_SECRET_KEY || '';
const SITE_ORIGIN = 'https://www.tst.test';
const DOMAIN = `@crs-${RUN}.enq-test.invalid`;

// ------------------------------------------------------------------ safety
if (process.env.APP_ENV !== 'testing' || !/^tst_/.test(process.env.DB_DATABASE || '') || !['127.0.0.1', 'localhost'].includes(process.env.DB_HOST || '')) {
  console.error('Refusing to run: needs APP_ENV=testing, a tst_* DB_DATABASE and a loopback DB_HOST (this suite writes test data).');
  process.exit(2);
}
if (!SECRET || (process.env.ENQUIRY_HASH_KEY || '').length < 32) {
  console.error('Set TURNSTILE_SECRET_KEY (test value) and ENQUIRY_HASH_KEY (32+ chars) in the environment.');
  process.exit(2);
}

// The intake configuration of the test server only.
const INTAKE_ENV = {
  PUBLIC_ENQUIRIES_ENABLED: 'true',
  TURNSTILE_VERIFY_URL: `http://127.0.0.1:${MOCK_PORT}/siteverify`,
  TURNSTILE_ALLOWED_HOSTNAMES: 'www.tst.test,tst.test',
  TURNSTILE_EXPECTED_ACTION: 'enquiry',
  TURNSTILE_TIMEOUT_SECONDS: '3',
  ENQUIRY_PRIVACY_NOTICE_VERSION: '2026-12-test',
  ENQUIRY_MAX_PER_IP_PER_HOUR: '50',
  ENQUIRY_MAX_PER_EMAIL_PER_DAY: '20',
  ENQUIRY_MAX_TOTAL_PER_HOUR: '1000',
  ENQUIRY_DUPLICATE_WINDOW_MINUTES: '1440',
  ENQUIRY_ALLOWED_ORIGINS: SITE_ORIGIN,
  TRUSTED_PROXY: '127.0.0.1',
  MAIL_DELIVERY_ENABLED: 'false',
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

// ------------------------------------------------------------------ HTTP
function req(port, method, p, { headers = {}, body, timeout = 20000 } = {}) {
  return new Promise((resolve) => {
    const h = { Accept: 'application/json', ...headers };
    const payload = body !== undefined ? Buffer.from(JSON.stringify(body)) : null;
    if (payload) { h['Content-Type'] = 'application/json'; h['Content-Length'] = payload.length; }
    const r = http.request({ method, hostname: '127.0.0.1', port, path: p, headers: h, agent: false }, (res) => {
      const parts = [];
      res.on('data', (c) => parts.push(c));
      res.on('end', () => {
        const text = Buffer.concat(parts).toString('utf8');
        resolve({ status: res.statusCode, headers: res.headers, text, json() { try { return JSON.parse(text); } catch { return null; } } });
      });
    });
    r.setTimeout(timeout, () => r.destroy(new Error('timeout')));
    r.on('error', (e) => resolve({ status: 'ERR ' + (e.code || e.message), headers: {}, text: '', json: () => null }));
    if (payload) r.write(payload);
    r.end();
  });
}
const cookieOf = (set, name) => ((([].concat(set || [])).find((c) => c.startsWith(name + '=')) || '').split(';')[0]).slice(name.length + 1);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ------------------------------------------------------------------ fake Cloudflare siteverify (accepts "ok-" tokens once)
const used = new Set();
function startMock() {
  const server = http.createServer((rq, rs) => {
    let b = '';
    rq.on('data', (c) => { b += c; });
    rq.on('end', () => {
      const f = Object.fromEntries(new URLSearchParams(b));
      const t = f.response || '';
      const okToken = f.secret === SECRET && t.startsWith('ok-') && !used.has(t);
      used.add(t);
      rs.writeHead(200, { 'Content-Type': 'application/json' });
      rs.end(JSON.stringify(okToken
        ? { success: true, challenge_ts: new Date().toISOString(), hostname: 'www.tst.test', action: 'enquiry', cdata: '', 'error-codes': [] }
        : { success: false, 'error-codes': ['invalid-input-response'] }));
    });
  });
  return new Promise((r) => server.listen(MOCK_PORT, '127.0.0.1', () => r(server)));
}

// ------------------------------------------------------------------ the public intake
let ipSeq = 0, seq = 0;
const nextIp = () => { ipSeq++; return `198.18.${120 + ((ipSeq >> 8) & 7)}.${ipSeq & 255}`; };
function enquiry(over = {}) {
  const n = ++seq;
  return {
    submission_id: crypto.randomUUID(), enquiry_type: 'quotation', market: 'vn', currency: 'USD', language: 'en',
    full_name: `Course Visitor ${n}`, email: `visitor${n}${DOMAIN}`, phone: `+84 9${RUN_DIGITS}${String(n).padStart(4, '0')}`,
    consent: true, turnstile_token: `ok-${crypto.randomUUID()}`, source_page: '/en/global-courses/', ...over,
  };
}
const submit = (body) => req(API, 'POST', '/api/public/enquiries', { headers: { 'X-Forwarded-For': nextIp(), Origin: SITE_ORIGIN }, body });
const rowFor = (email) => one('SELECT * FROM website_enquiries WHERE email = ? ORDER BY id DESC LIMIT 1', [email]);

let php = null;
async function startPhp() {
  const env = { ...process.env, ...INTAKE_ENV };
  php = spawn(PHP, ['-S', `127.0.0.1:${API}`, '-t', 'public', 'public/index.php'], { cwd: API_ROOT, env, stdio: 'ignore' });
  for (let i = 0; i < 100; i++) {
    const r = await req(API, 'GET', '/api/health', { timeout: 2000 });
    if (r.status === 200) return true;
    await sleep(300);
  }
  return false;
}

(async () => {
  console.log(`Stage 1.3.12 course mapping & enquiry routing suite (run ${RUN}) — PHP ${API}, fake siteverify ${MOCK_PORT}`);
  let mock = null, fx = null;
  const courseIds = [];
  try {
    if (count('schema_migrations', 'migration = ?', ['032_website_course_mapping.sql']) !== 1) throw new Error('Migration 032 is not applied to this test database.');
    mock = await startMock();
    if (!(await startPhp())) throw new Error('test API did not start on ' + API);

    // ================================================================ setup
    begin('Setup: accounts, sales agents and platform test courses');
    fx = JSON.parse(execFileSync(PHP, [FIXTURES, 'portals'], { encoding: 'utf8', env: process.env }));
    exec("DELETE FROM login_attempts WHERE email LIKE '%@sec-test.invalid'");
    const A = fx.accounts;
    const login = async (email, password = fx.password) => {
      const r = await req(API, 'POST', '/api/auth/login', { body: { email, password, entry: 'common' } });
      return { status: r.status, token: cookieOf(r.headers['set-cookie'], 'tst_session'), csrf: cookieOf(r.headers['set-cookie'], 'tst_csrf') };
    };
    const H = (s, csrf = false) => ({ Cookie: `tst_session=${s.token}`, ...(csrf ? { 'X-CSRF-Token': s.csrf } : {}) });
    // A second sales agent with the fixture password (to prove one agent cannot read another's lead).
    const agent2Email = `agent2_${RUN}@sec-test.invalid`;
    phpCode(`${BOOT} use App\\Helpers\\Str;
      DB::query("INSERT INTO users (uuid, full_name, email, username, password_hash, role_id, status) VALUES (?, ?, ?, ?, ?, (SELECT id FROM roles WHERE slug = 'sales_agent'), 'active')",
        [Str::uuid(), 'Sec Test Agent Two', ${JSON.stringify(agent2Email)}, ${JSON.stringify(`sectest_agent2_${RUN}`)}, password_hash(${JSON.stringify(fx.password)}, PASSWORD_DEFAULT)]);
      $id = DB::lastId();
      DB::query("INSERT INTO sales_agent_profiles (user_id, agent_code, region, commission_rate, availability) VALUES (?, CONCAT('AGT-', LPAD(?, 4, '0')), 'Test', 5, 'active')", [$id, $id]);
      echo $id;`);
    const sa = await login(A.sa);
    const S = {};
    for (const k of ['admin', 'support', 'finance', 'marketing', 'affiliate', 'agent']) S[k] = await login(A[k]);
    S.agent2 = await login(agent2Email);
    const lr = await req(API, 'POST', '/api/auth/register', { body: { firstName: 'Course', lastName: 'Learner', email: `learner.${RUN}@sec-test.invalid`, phone: `+92 300 ${RUN_DIGITS.slice(0, 3)} 7788`, password: fx.password } });
    S.student = { status: lr.status, token: cookieOf(lr.headers['set-cookie'], 'tst_session'), csrf: cookieOf(lr.headers['set-cookie'], 'tst_csrf') };
    check('Super Admin, staff, two sales agents, affiliate and learner sign in', sa.status === 200 && Object.values(S).every((s) => [200, 201].includes(s.status) && s.token),
      JSON.stringify({ sa: sa.status, ...Object.fromEntries(Object.entries(S).map(([k, s]) => [k, s.status])) }));
    const agent = one('SELECT u.id, u.full_name, p.agent_code FROM users u JOIN sales_agent_profiles p ON p.user_id = u.id WHERE u.email = ?', [A.agent]);
    const agent2 = one('SELECT u.id, p.agent_code FROM users u JOIN sales_agent_profiles p ON p.user_id = u.id WHERE u.email = ?', [agent2Email]);
    const mkCourse = (code, title, status) => Number(phpCode(`${BOOT} use App\\Helpers\\Str;
      DB::query("INSERT INTO courses (uuid, code, title, slug, price, currency, status) VALUES (?, ?, ?, ?, 0, 'PKR', ?)",
        [Str::uuid(), ${JSON.stringify(code)}, ${JSON.stringify(title)}, ${JSON.stringify(code.toLowerCase())}, ${JSON.stringify(status)}]);
      echo DB::lastId();`));
    const C = {
      active: { id: mkCourse(`T12A-${RUN}`, `Test IOSH Managing Safely ${RUN}`, 'active'), code: `T12A-${RUN}` },
      active2: { id: mkCourse(`T12B-${RUN}`, `Test GWO Course ${RUN}`, 'active'), code: `T12B-${RUN}` },
      draft: { id: mkCourse(`T12D-${RUN}`, `Test Draft BBS ${RUN}`, 'draft'), code: `T12D-${RUN}` },
      archived: { id: mkCourse(`T12X-${RUN}`, `Test Archived ${RUN}`, 'archived'), code: `T12X-${RUN}` },
      spare: { id: mkCourse(`T12S-${RUN}`, `Test Spare ${RUN}`, 'active'), code: `T12S-${RUN}` },
    };
    courseIds.push(...Object.values(C).map((c) => c.id));
    check('platform test courses created (active, active, draft, archived, spare)', courseIds.every((id) => id > 0));
    exec('DELETE FROM website_course_map');
    const get = (p, s = sa) => req(API, 'GET', p, { headers: H(s) });
    const map = (ref, courseId, s = sa, csrf = true) => req(API, 'PUT', '/api/enquiries/courses', { headers: H(s, csrf), body: { ref, courseId } });

    // ================================================================ A. catalogue and mapping API
    begin('A. Website course catalogue and course mapping (Super Admin)');
    const idx = await get('/api/enquiries/courses');
    const I = idx.json()?.data;
    check('GET /api/enquiries/courses -> 200 with the 91 website courses', idx.status === 200 && I?.items?.length === 91, `${idx.status} ${I?.items?.length}`);
    check('nothing is pre-linked: every website course starts "not linked"', I?.items?.every((i) => i.link === 'not_linked' && i.platformCourse === null) && I?.summary?.linked === 0 && I?.summary?.notLinked === 91);
    check('the catalogue lists both website catalogues and their registration paths', I?.items?.filter((i) => i.catalogue === 'training').length === 32 && I?.items?.filter((i) => i.catalogue === 'global').length === 59
      && I?.items?.find((i) => i.ref === 'global-1')?.registration === 'nebosh_page' && I?.items?.find((i) => i.ref === 'global-156')?.registration === 'none');
    const iosh = I?.items?.find((i) => i.ref === 'global-20');
    check('published fees are the website\'s own (IOSH Managing safely: USD 312 eLearning / 590 Classroom), none in PKR', JSON.stringify(iosh?.publishedFees) === JSON.stringify([{ format: 'eLearning', currency: 'USD', amount: '312.00' }, { format: 'Classroom', currency: 'USD', amount: '590.00' }])
      && !I?.items?.some((i) => i.publishedFees.some((f) => f.currency === 'PKR')), JSON.stringify(iosh?.publishedFees));
    check('platform courses offered for linking exclude archived ones', I?.platformCourses?.some((c) => c.id === C.active.id) && I?.platformCourses?.some((c) => c.id === C.draft.id) && !I?.platformCourses?.some((c) => c.id === C.archived.id));
    check('the catalogue answer holds no personal data and is not cacheable', !/@|phone|email/i.test(JSON.stringify(I?.items || [])) && /no-store/.test(idx.headers['cache-control'] || ''));

    const auditCount = () => count('user_activity_logs', "action = 'enquiries.course_mapped'");
    const a0 = auditCount();
    const m1 = await map('global-20', C.active.id);
    check('link IOSH Managing safely (global-20) to an active platform course -> 200 "linked"', m1.status === 200 && m1.json()?.data?.link === 'linked' && m1.json()?.data?.platformCourse?.code === C.active.code, m1.text.slice(0, 200));
    const row1 = one('SELECT m.course_id, m.mapped_by, u.email FROM website_course_map m LEFT JOIN users u ON u.id = m.mapped_by WHERE m.website_ref = ?', ['global-20']);
    check('the link is stored with who made it', Number(row1?.course_id) === C.active.id && row1?.email === A.sa);
    const log1 = one("SELECT * FROM user_activity_logs WHERE action = 'enquiries.course_mapped' ORDER BY id DESC LIMIT 1");
    const meta1 = JSON.parse(log1?.metadata || '{}');
    check('the link is audited (enquiries.course_mapped: website course, platform course, previous)', auditCount() === a0 + 1 && meta1.website_course === 'global-20' && meta1.course === C.active.code && meta1.previous === null && log1.target_type === 'course' && Number(log1.target_id) === C.active.id, JSON.stringify(meta1));
    const m1b = await map('global-20', String(C.active.id));
    check('saving the same link again changes nothing and writes no audit row', m1b.status === 200 && auditCount() === a0 + 1);
    check('link GWO Sea Survival (global-57) to another active course, BBS (training:bbs) to a DRAFT course', (await map('global-57', C.active2.id)).status === 200 && (await map('training:bbs', C.draft.id)).json()?.data?.link === 'inactive');
    const bad = [
      ['archived course', 'global-56', C.archived.id, 'courseId'],
      ['course that does not exist', 'global-56', 99999999, 'courseId'],
      ['non-numeric course id', 'global-56', 'abc', 'courseId'],
      ['negative course id', 'global-56', -3, 'courseId'],
      ['website course not in the catalogue', 'global-99999', C.active.id, 'ref'],
      ['malformed reference', "global-1' OR 1=1 --", C.active.id, 'ref'],
      ['empty reference', '', C.active.id, 'ref'],
    ];
    for (const [label, ref, id, field] of bad) {
      const r = await map(ref, id);
      check(`refused (422): ${label}`, r.status === 422 && r.json()?.errors?.[field], `${r.status} ${r.text.slice(0, 160)}`);
    }
    check('refused links stored nothing', count('website_course_map', 'website_ref IN (?, ?)', ['global-56', 'global-99999']) === 0);
    const noCsrf = await map('global-56', C.active.id, sa, false);
    check('linking without the CSRF token -> 419, nothing stored', noCsrf.status === 419 && count('website_course_map', 'website_ref = ?', ['global-56']) === 0, String(noCsrf.status));
    const anonIdx = await req(API, 'GET', '/api/enquiries/courses');
    const anonMap = await req(API, 'PUT', '/api/enquiries/courses', { body: { ref: 'global-56', courseId: C.active.id } });
    check('anonymous visitor -> 401 on the catalogue and on linking', anonIdx.status === 401 && anonMap.status === 401, `${anonIdx.status}/${anonMap.status}`);
    for (const k of ['admin', 'support', 'finance', 'marketing', 'agent', 'affiliate', 'student']) {
      const r1 = await get('/api/enquiries/courses', S[k]);
      const r2 = await map('global-56', C.active.id, S[k]);
      check(`${k}: 403 on the catalogue and on linking; nothing stored`, r1.status === 403 && r2.status === 403 && count('website_course_map', 'website_ref = ?', ['global-56']) === 0, `${r1.status}/${r2.status}`);
    }
    const forged = await req(API, 'PUT', '/api/enquiries/courses', { headers: { ...H(S.admin, true), 'X-Role': 'super_admin', 'X-Permissions': 'enquiries.edit' }, body: { ref: 'global-56', courseId: C.active.id } });
    check('browser-supplied role or permission headers change nothing (403)', forged.status === 403);
    const linkSpare = await map('global-56', C.spare.id);
    const unlink = await map('global-56', null);
    const logU = one("SELECT * FROM user_activity_logs WHERE action = 'enquiries.course_mapped' ORDER BY id DESC LIMIT 1");
    check('unlinking (courseId null) -> "not linked", audited with the previous course', linkSpare.status === 200 && unlink.status === 200 && unlink.json()?.data?.link === 'not_linked'
      && JSON.parse(logU?.metadata || '{}').previous === C.spare.code && /unlinked/.test(logU?.description || ''), unlink.text.slice(0, 160));

    // ================================================================ B. intake: recognition, classification, pricing
    begin('B. Public intake: course recognition, classification and regional pricing');
    const cases = {};
    const send = async (key, over) => {
      const body = enquiry(over);
      const r = await submit(body);
      cases[key] = { body, status: r.status, row: rowFor(body.email) };
      return cases[key];
    };
    const fmt = (f, extra = {}) => ({ details: { format: f, preferred_date: '2027-02-15', payment_method: 'Online payment', ...extra } });
    await send('regUsd', { course_interest: 'IOSH Managing safely', course_ref: 'global-20', ...fmt('Classroom'), message: 'Listed fee: USD 590.00' });
    await send('pkr', { market: 'pk', currency: 'PKR', language: 'en', phone: `+92 30${RUN_DIGITS}${String(seq + 1).padStart(3, '0')}`, course_interest: 'IOSH Managing safely', course_ref: 'global-20', ...fmt('Classroom', { payment_method: 'Company bank transfer' }) });
    await send('vnd', { currency: 'VND', language: 'vi', course_interest: 'IOSH Managing safely', course_ref: 'global-20', ...fmt('Classroom') });
    await send('titleOnly', { course_interest: 'IOSH Managing safely', ...fmt('eLearning'), message: 'Listed fee: USD 312.00' });
    await send('interestVi', { enquiry_type: 'course_interest', currency: 'VND', language: 'vi', course_interest: 'GWO Huấn luyện sinh tồn trên biển', details: { month: '2027-03', location: 'Hà Nội', format: 'Classroom' }, source_page: '/course-calendar/' });
    await send('interestRef', { enquiry_type: 'course_interest', currency: 'VND', course_interest: 'Certificate in Behavior Based Safety (BBS) ®', course_ref: 'training:bbs', details: { month: '2027-04', location: 'Da Nang', format: 'Classroom' } });
    await send('unknown', { course_interest: 'Underwater basket weaving', ...fmt('Classroom') });
    await send('forgedRef', { course_interest: 'IOSH Managing safely', course_ref: 'global-99999', ...fmt('Classroom') });
    await send('badRef', { course_interest: 'IOSH Managing safely', course_ref: '../../etc/passwd', ...fmt('Classroom') });
    await send('gwoBlended', { course_interest: 'GWO Basic Safety Training for Offshore', course_ref: 'global-55', ...fmt('Blended learning + onsite practical') });
    await send('contact', { enquiry_type: 'contact', course_ref: 'global-20', message: 'Please call me about consulting.', source_page: '/en/contact/' });
    await send('noFee', { course_interest: 'ECSI Basic Life Support (BLS) for the Health Care Provider CPR (Professional)', course_ref: 'global-116', ...fmt('Classroom') });
    check('every test enquiry was accepted by the intake (202)', Object.values(cases).every((c) => c.status === 202 && c.row), Object.entries(cases).map(([k, c]) => `${k}:${c.status}`).join(' '));
    const R = (k) => cases[k].row || {};
    check('USD Classroom with a published fee -> "registration", website course global-20', R('regUsd').website_course_ref === 'global-20' && R('regUsd').course_request === 'registration');
    check('Pakistan / PKR -> "quotation" (no PKR fee is published)', R('pkr').website_course_ref === 'global-20' && R('pkr').course_request === 'quotation' && R('pkr').currency === 'PKR' && R('pkr').market === 'pk');
    check('Vietnam / VND without a published VND fee -> "quotation"', R('vnd').course_request === 'quotation' && R('vnd').currency === 'VND');
    check('no course reference: the exact English title is recognised (registration at the eLearning fee)', R('titleOnly').website_course_ref === 'global-20' && R('titleOnly').course_request === 'registration');
    check('course-interest form in Vietnamese: the Vietnamese title is recognised -> "interest"', R('interestVi').website_course_ref === 'global-57' && R('interestVi').course_request === 'interest');
    check('course-interest form with its reference -> "interest", training:bbs', R('interestRef').website_course_ref === 'training:bbs' && R('interestRef').course_request === 'interest');
    check('an unknown course is kept as typed, not recognised, and needs a quotation (safe fallback)', R('unknown').website_course_ref === null && R('unknown').course_interest === 'Underwater basket weaving' && R('unknown').course_request === 'quotation');
    check('an unknown reference is ignored; the title decides', R('forgedRef').website_course_ref === 'global-20');
    check('classification comes from the published catalogue, not the browser\'s message (no "Listed fee" sent, still registration)', R('forgedRef').course_request === 'registration' && !/Listed fee/.test(R('forgedRef').message || ''));
    check('a malformed reference is dropped without blocking the enquiry', R('badRef').website_course_ref === 'global-20' && !/passwd/.test(JSON.stringify(R('badRef'))));
    check('GWO "Blended learning + onsite practical" is matched to its published eLearning fee -> "registration"', R('gwoBlended').website_course_ref === 'global-55' && R('gwoBlended').course_request === 'registration');
    check('a course with no published fee -> "quotation"', R('noFee').website_course_ref === 'global-116' && R('noFee').course_request === 'quotation');
    check('other enquiry types store no course reference or request', R('contact').website_course_ref === null && R('contact').course_request === null);
    check('every course enquiry reached the central inbox unassigned', Object.entries(cases).every(([, c]) => c.row?.status === 'new' && c.row?.assigned_agent_id === null));
    // Duplicate prevention: the same enquiry again (new submission id and token) is merged, not stored twice.
    const dupBody = { ...cases.regUsd.body, submission_id: crypto.randomUUID(), turnstile_token: `ok-${crypto.randomUUID()}` };
    const dup = await submit(dupBody);
    check('an identical resubmission is merged into the first enquiry (202, duplicate count 1, no second row)', dup.status === 202 && count('website_enquiries', 'email = ?', [dupBody.email]) === 1 && Number(rowFor(dupBody.email).duplicate_count) === 1);
    const dupOtherRef = await submit({ ...cases.regUsd.body, submission_id: crypto.randomUUID(), turnstile_token: `ok-${crypto.randomUUID()}`, course_ref: 'global-57' });
    check('a different course reference alone does not create a second enquiry (same contact and content)', dupOtherRef.status === 202 && count('website_enquiries', 'email = ?', [dupBody.email]) === 1);

    // ================================================================ C. inbox and details
    begin('C. Central inbox: course details, filters and fallback display');
    const listAll = async (qs) => { const r = await get('/api/enquiries?per_page=100' + (qs ? '&' + qs : '')); return { r, d: r.json()?.data }; };
    const mine = (items) => (items || []).filter((i) => (i.email || '').endsWith(DOMAIN));
    const all = await listAll('');
    const byEmail = (email) => mine(all.d?.items).find((i) => i.email === email);
    const li = byEmail(cases.regUsd.body.email);
    check('inbox rows carry the course, the request and the platform link', li?.courseRef === 'global-20' && li?.courseTitle === 'IOSH Managing safely' && li?.courseRequest === 'registration' && li?.courseRequestLabel === 'Registration at a published fee' && li?.courseLink === 'linked', JSON.stringify(li && { r: li.courseRef, t: li.courseTitle, q: li.courseRequest, l: li.courseLink }));
    check('inbox lists the course request labels', JSON.stringify(all.d?.courseRequests) === JSON.stringify({ interest: 'Course interest', registration: 'Registration at a published fee', quotation: 'Quotation request' }));
    check('an unrecognised course shows the typed name and "unrecognised"', byEmail(cases.unknown.body.email)?.courseTitle === 'Underwater basket weaving' && byEmail(cases.unknown.body.email)?.courseLink === 'unrecognised');
    check('a non-course enquiry has no course fields set', byEmail(cases.contact.body.email)?.courseRequest === null && byEmail(cases.contact.body.email)?.courseLink === null);
    // forgedRef / badRef resolve to IOSH Managing safely (USD, Classroom), which has a published fee: registration. The
    // server decides from its own catalogue, never from the "Listed fee" text the browser sent.
    for (const [request, keys] of [['registration', ['regUsd', 'titleOnly', 'gwoBlended', 'forgedRef', 'badRef']], ['quotation', ['pkr', 'vnd', 'unknown', 'noFee']], ['interest', ['interestVi', 'interestRef']]]) {
      const f = await listAll(`request=${request}`);
      const got = mine(f.d?.items).map((i) => i.email).sort();
      const want = keys.map((k) => cases[k].body.email).sort();
      check(`filter request=${request} returns exactly those enquiries`, f.r.status === 200 && JSON.stringify(got) === JSON.stringify(want) && (f.d?.items || []).every((i) => i.courseRequest === request), `${got.length} vs ${want.length}`);
    }
    const unl = await listAll('course=unlinked');
    const unlGot = mine(unl.d?.items).map((i) => i.email).sort();
    const unlWant = ['interestRef', 'unknown', 'gwoBlended', 'noFee'].map((k) => cases[k].body.email).sort();
    check('filter course=unlinked: course enquiries without an ACTIVE platform course (draft link, unrecognised, not linked)', unl.r.status === 200 && JSON.stringify(unlGot) === JSON.stringify(unlWant), JSON.stringify(mine(unl.d?.items).map((i) => i.courseRef)));
    const badF1 = await get('/api/enquiries?request=everything');
    const badF2 = await get('/api/enquiries?course=linked');
    check('invalid course filters -> 422', badF1.status === 422 && badF2.status === 422, `${badF1.status}/${badF2.status}`);
    const det = async (k) => (await get(`/api/enquiries/${R(k).uuid}`)).json()?.data;
    const dReg = await det('regUsd');
    check('details: published fee exactly as listed (USD 590.00 Classroom) with the "confirmed by TST" note', dReg?.course?.publishedFee?.amount === '590.00' && dReg?.course?.publishedFee?.currency === 'USD' && dReg?.course?.format === 'Classroom' && /confirmed by TST/.test(dReg?.course?.feeNote || ''), JSON.stringify(dReg?.course?.publishedFee));
    check('details: platform course link, provider and registration path', dReg?.course?.platformCourse?.code === C.active.code && dReg?.course?.provider === 'IOSH' && dReg?.course?.registration === 'dialog' && dReg?.course?.link === 'linked');
    const dPkr = await det('pkr');
    check('details (PKR): no fee, "TST prepares a quotation in PKR"', dPkr?.course?.publishedFee === null && /quotation in PKR/.test(dPkr?.course?.feeNote || '') && dPkr?.currency === 'PKR', dPkr?.course?.feeNote);
    const dUnknown = await det('unknown');
    check('details (unrecognised): name as written, no fee, no platform course', dUnknown?.course?.recognised === false && dUnknown?.course?.title === 'Underwater basket weaving' && dUnknown?.course?.publishedFee === null && dUnknown?.course?.platformCourse === null);
    const dVi = await det('interestVi');
    check('details (Vietnamese title): catalogue title shown with the title as written', dVi?.course?.title === 'GWO Sea Survival' && dVi?.course?.asWritten === 'GWO Huấn luyện sinh tồn trên biển' && dVi?.course?.titleVi === 'GWO Huấn luyện sinh tồn trên biển');
    check('details expose no IP hash, fingerprint or submission id', !/ip_hash|fingerprint|submission_id/.test(JSON.stringify(dReg || {})));
    const idx2 = (await get('/api/enquiries/courses')).json()?.data;
    check('the course mapping view counts enquiries per website course and the unrecognised ones', idx2?.items?.find((i) => i.ref === 'global-20')?.enquiries?.total >= 5 && idx2?.summary?.unrecognisedEnquiries >= 1, JSON.stringify(idx2?.items?.find((i) => i.ref === 'global-20')?.enquiries));

    // ================================================================ D. assignment and CRM leads
    begin('D. Assignment to sales agents and CRM lead creation');
    const assign = (k, body, s = sa) => req(API, 'POST', `/api/enquiries/${R(k).uuid}/assign`, { headers: H(s, true), body });
    const leadOf = (k) => one('SELECT l.*, c.code AS course_code FROM website_enquiries e JOIN sales_leads l ON l.id = e.lead_id LEFT JOIN courses c ON c.id = l.course_id WHERE e.uuid = ?', [R(k).uuid]);
    const elig = (await get('/api/enquiries/agents')).json()?.data?.items || [];
    check('both active sales agents are eligible for assignment', elig.some((a) => a.code === agent.agent_code) && elig.some((a) => a.code === agent2.agent_code));
    const a1 = await assign('regUsd', { agent: agent.agent_code });
    const L1 = leadOf('regUsd');
    check('assigning a registration for a linked course: one lead with that ACTIVE platform course', a1.status === 200 && L1 && Number(L1.course_id) === C.active.id && L1.source === 'Website' && L1.status === 'new' && Number(L1.sales_agent_id) === Number(agent.id), a1.text.slice(0, 200));
    check('the lead value is NOT copied from the website fee (expected value stays 0; CRM values are in PKR)', Number(L1?.expected_value) === 0);
    check('lead notes: enquiry number, market and currency, course, request, published fee and platform course', /Website enquiry ENQ-\d{5}/.test(L1?.notes || '') && /prices in USD/.test(L1?.notes || '') && /Course: IOSH Managing safely/.test(L1?.notes || '')
      && /Registration at a published fee/.test(L1?.notes || '') && /published fee USD 590\.00/.test(L1?.notes || '') && new RegExp(`platform course ${C.active.code}`).test(L1?.notes || ''), (L1?.notes || '').slice(0, 300));
    const logA = one("SELECT metadata FROM user_activity_logs WHERE action = 'enquiries.assigned' ORDER BY id DESC LIMIT 1");
    const metaA = JSON.parse(logA?.metadata || '{}');
    check('the assignment audit names the website course and the lead\'s platform course (no contact data)', metaA.website_course === 'global-20' && metaA.course === C.active.code && !JSON.stringify(metaA).includes(DOMAIN), JSON.stringify(metaA));
    check('the enquiry shows the lead\'s course once assigned', (await det('regUsd'))?.leadCourse === C.active.code);
    const a2 = await assign('pkr', { agent: agent2.agent_code });
    const L2 = leadOf('pkr');
    check('PKR quotation for a linked course: lead gets the course, notes say quotation, value 0', a2.status === 200 && Number(L2?.course_id) === C.active.id && /no published fee \(quotation\)/.test(L2?.notes || '') && /prices in PKR/.test(L2?.notes || '') && Number(L2?.expected_value) === 0, (L2?.notes || '').slice(0, 300));
    const a3 = await assign('interestRef', { agent: agent.agent_code });
    const L3 = leadOf('interestRef');
    check('course linked to a DRAFT platform course: the lead gets no course; notes explain why', a3.status === 200 && L3 && L3.course_id === null && new RegExp(`${C.draft.code} is not active \\(lead has no course\\)`).test(L3?.notes || ''), (L3?.notes || '').slice(0, 300));
    const a4 = await assign('unknown', { agent: agent.agent_code });
    const L4 = leadOf('unknown');
    check('unrecognised course: lead without a course, notes keep the name as written', a4.status === 200 && L4?.course_id === null && /Course: Underwater basket weaving/.test(L4?.notes || '') && /not in the website catalogue/.test(L4?.notes || ''));
    const a5 = await assign('gwoBlended', { agent: agent.agent_code });
    const L5 = leadOf('gwoBlended');
    check('recognised but not linked: lead without a course, notes name the website course', a5.status === 200 && L5?.course_id === null && /Course: GWO Basic Safety Training for Offshore/.test(L5?.notes || '') && /not linked to a platform course \(lead has no course\)/.test(L5?.notes || ''));
    const noCsrfA = await req(API, 'POST', `/api/enquiries/${R('vnd').uuid}/assign`, { headers: H(sa), body: { agent: agent.agent_code } });
    check('assignment without the CSRF token -> 419', noCsrfA.status === 419 && rowFor(cases.vnd.body.email).status === 'new');
    for (const k of ['admin', 'agent', 'marketing']) {
      const r = await assign('vnd', { agent: agent.agent_code }, S[k]);
      check(`${k} cannot assign enquiries (403)`, r.status === 403 && rowFor(cases.vnd.body.email).status === 'new');
    }

    // Duplicate prevention: the same contact enquires again about another course while their lead is open.
    const again = await send('again', { full_name: cases.regUsd.body.full_name, email: cases.regUsd.body.email, phone: cases.regUsd.body.phone, course_interest: 'GWO Sea Survival', course_ref: 'global-57', ...fmt('Classroom'), message: 'Second course question.' });
    check('a new enquiry from the same contact (another course) is stored separately', again.status === 202 && count('website_enquiries', 'email = ?', [cases.regUsd.body.email]) === 2 && again.row.website_course_ref === 'global-57');
    const dupLead = await assign('again', { agent: agent2.agent_code });
    check('creating a second open lead for the contact is refused (409 existing_lead, names the lead)', dupLead.status === 409 && dupLead.json()?.code === 'existing_lead' && (dupLead.json()?.errors?.lead || '').includes(`LD-${String(L1.id).padStart(5, '0')}`), dupLead.text.slice(0, 200));
    const linkLead = await assign('again', { lead: `LD-${String(L1.id).padStart(5, '0')}` });
    const L1b = one('SELECT * FROM sales_leads WHERE id = ?', [L1.id]);
    check('linking to the open lead works and keeps that lead\'s own course (no change from the other course)', linkLead.status === 200 && linkLead.json()?.data?.linkedExistingLead === true && Number(L1b.course_id) === C.active.id);
    check('still exactly one open lead for the contact', count('sales_leads', "email = ? AND deleted_at IS NULL AND status NOT IN ('converted', 'lost')", [cases.regUsd.body.email]) === 1);
    const act = one("SELECT detail FROM sales_lead_activities WHERE lead_id = ? AND title LIKE 'Website enquiry ENQ-% linked to this lead' ORDER BY id DESC LIMIT 1", [L1.id]);
    check('the linked enquiry\'s course is recorded in the lead\'s activity', /Course: GWO Sea Survival/.test(act?.detail || '') && new RegExp(`platform course ${C.active2.code}`).test(act?.detail || ''), (act?.detail || '').slice(0, 300));
    // A later mapping change never rewrites existing leads.
    await map('global-20', C.spare.id);
    check('changing a course link later does not change existing leads', Number(one('SELECT course_id FROM sales_leads WHERE id = ?', [L1.id]).course_id) === C.active.id && Number(one('SELECT course_id FROM sales_leads WHERE id = ?', [L2.id]).course_id) === C.active.id);
    await map('global-20', C.active.id);

    // ================================================================ E. CRM view of the sales agent
    begin('E. CRM: the sales agent sees the course and the enquiry source');
    const lv = await get(`/api/sales/leads/LD-${String(L1.id).padStart(5, '0')}`, S.agent);
    const LV = lv.json()?.data;
    const we = LV?.websiteEnquiries || [];
    check('lead details list the website enquiries behind the lead (both, newest first)', lv.status === 200 && we.length === 2 && we[0].course?.title === 'GWO Sea Survival' && we[1].course?.title === 'IOSH Managing safely', `${lv.status} ${we.map((x) => x.course?.title).join('|')}`);
    const w1 = we[1] || {};
    check('enquiry source, market, request, format, published fee and platform course are shown', w1.source === 'Website' && w1.marketLabel === 'Vietnam' && w1.currency === 'USD' && w1.course?.requestLabel === 'Registration at a published fee'
      && w1.course?.format === 'Classroom' && w1.course?.publishedFee?.amount === '590.00' && w1.course?.platformCourse?.code === C.active.code && w1.preferredDate === '2027-02-15' && /^\/en\/global-courses\/$/.test(w1.sourcePage || ''), JSON.stringify(w1).slice(0, 300));
    check('the lead\'s own course is the linked platform course', LV?.lead?.course === `Test IOSH Managing Safely ${RUN}`);
    check('the enquiry entries carry no contact details, message, uuid or IP data', !we.some((x) => 'email' in x || 'phone' in x || 'message' in x || 'id' in x || 'uuid' in x) && !/ip_hash|fingerprint|Second course question/.test(JSON.stringify(we)));
    const lvNo = await get(`/api/sales/leads/LD-${String(L5.id).padStart(5, '0')}`, S.agent);
    const w5 = lvNo.json()?.data?.websiteEnquiries?.[0];
    check('a lead without a course still shows the website course and why (fallback)', lvNo.status === 200 && lvNo.json()?.data?.lead?.course === '' && w5?.course?.title === 'GWO Basic Safety Training for Offshore' && w5?.course?.link === 'not_linked' && w5?.course?.recognised === true);
    const lvOther = await get(`/api/sales/leads/LD-${String(L1.id).padStart(5, '0')}`, S.agent2);
    check('another sales agent cannot open the lead or its enquiries (404, nothing leaked)', lvOther.status === 404 && !lvOther.text.includes('IOSH') && !lvOther.text.includes(DOMAIN), String(lvOther.status));
    const lvPkr = await get(`/api/sales/leads/LD-${String(L2.id).padStart(5, '0')}`, S.agent2);
    check('the PKR lead\'s agent sees "quotation in PKR" and no fee', lvPkr.status === 200 && lvPkr.json()?.data?.websiteEnquiries?.[0]?.course?.publishedFee === null && /quotation in PKR/.test(lvPkr.json()?.data?.websiteEnquiries?.[0]?.course?.feeNote || ''));
    const plain = one("SELECT id FROM sales_leads WHERE deleted_at IS NULL AND sales_agent_id = ? AND source <> 'Website' LIMIT 1", [agent.id]);
    if (plain) {
      const lvPlain = await get(`/api/sales/leads/LD-${String(plain.id).padStart(5, '0')}`, S.agent);
      check('a lead that did not come from the website has an empty list (response otherwise unchanged)', lvPlain.status === 200 && Array.isArray(lvPlain.json()?.data?.websiteEnquiries) && lvPlain.json().data.websiteEnquiries.length === 0);
    }
    check('lead detail keeps its existing keys (lead, followUps, activity, orders)', ['lead', 'followUps', 'activity', 'orders'].every((k) => k in (LV || {})));

    // ================================================================ F. deleting a platform course
    begin('F. A deleted platform course unlinks safely');
    exec('DELETE FROM courses WHERE id = ?', [C.draft.id]);
    courseIds.splice(courseIds.indexOf(C.draft.id), 1);
    const idx3 = (await get('/api/enquiries/courses')).json()?.data;
    check('the website course falls back to "not linked" (ON DELETE SET NULL)', idx3?.items?.find((i) => i.ref === 'training:bbs')?.link === 'not_linked' && one('SELECT course_id FROM website_course_map WHERE website_ref = ?', ['training:bbs'])?.course_id === null);
  } catch (e) {
    check('suite ran to completion', false, e.stack || String(e));
  } finally {
    if (php) try { php.kill(); } catch { /* gone */ }
    if (mock) mock.close();
    begin('Cleanup');
    try {
      const data = {
        enquiries: q(`SELECT id, enquiry_type, market, currency, course_interest, website_course_ref, course_request, status, lead_id, duplicate_count, created_at FROM website_enquiries WHERE email LIKE ?`, [`%${DOMAIN}`]),
        leads: q(`SELECT id, sales_agent_id, course_id, source, status, expected_value, notes FROM sales_leads WHERE email LIKE ?`, [`%${DOMAIN}`]),
        courseLinks: q('SELECT website_ref, course_id, mapped_at FROM website_course_map'),
        courses: courseIds.length ? q(`SELECT id, code, title, status FROM courses WHERE id IN (${courseIds.map(() => '?').join(',')})`, courseIds) : [],
        audit: q("SELECT action, description, metadata, created_at FROM user_activity_logs WHERE action IN ('enquiries.course_mapped', 'enquiries.assigned') ORDER BY id"),
      };
      fs.mkdirSync(path.dirname(EXPORT), { recursive: true });
      fs.writeFileSync(EXPORT, JSON.stringify({ run: RUN, note: 'Synthetic Stage 1.3.12 test data (test database only; synthetic @…enq-test.invalid contacts), exported before cleanup.', ...data }, null, 2));
      exec('UPDATE sales_leads SET deleted_at = UTC_TIMESTAMP() WHERE email LIKE ? AND deleted_at IS NULL', [`%${DOMAIN}`]);
      exec('DELETE FROM website_enquiries WHERE email LIKE ?', [`%${DOMAIN}`]);
      exec('DELETE FROM website_course_map');
      exec('UPDATE sales_leads SET course_id = NULL WHERE course_id IN (' + (courseIds.length ? courseIds.join(',') : '0') + ')');
      if (courseIds.length) exec(`DELETE FROM courses WHERE id IN (${courseIds.join(',')})`);
      exec('DELETE FROM enquiry_rate_events');
      if (fx) execFileSync(PHP, [FIXTURES, 'teardown'], { encoding: 'utf8', env: process.env });
      exec("UPDATE users SET deleted_at = UTC_TIMESTAMP() WHERE email LIKE '%@sec-test.invalid' AND deleted_at IS NULL");
      exec("DELETE FROM login_attempts WHERE email LIKE '%@sec-test.invalid'");
      check('test data exported, test enquiries and course links removed, leads soft-deleted, test courses and accounts removed',
        count('website_enquiries', 'email LIKE ?', [`%${DOMAIN}`]) === 0 && count('sales_leads', 'email LIKE ? AND deleted_at IS NULL', [`%${DOMAIN}`]) === 0 && count('website_course_map') === 0
        && count('courses', "code LIKE ?", [`T12_-${RUN}`]) === 0 && count('users', "email LIKE '%@sec-test.invalid' AND deleted_at IS NULL") === 0);
    } catch (e) {
      check('cleanup', false, e.message);
    }
    const summary = { suite: 'Stage 1.3.12 course mapping & enquiry routing API', run: RUN, ranAt: new Date().toISOString(), pass, fail, results };
    fs.writeFileSync(OUT, JSON.stringify(summary, null, 2));
    console.log(`\n${pass} passed, ${fail} failed -> ${path.relative(ROOT, OUT)}`);
    process.exit(fail ? 1 : 0);
  }
})();
