/**
 * Stage L4 — browser test of LMS → Moodle courses (catalogue, course mapping, read-only enrolment inspection).
 *
 * Runs against the gateway test stack on a THROWAWAY database whose PHP API has LMS_INTEGRATION_ALLOWED=true and
 * reaches only the FAKE Moodle this script starts on 127.0.0.1 (no real Moodle). The Course enrolment capability is
 * switched on only in that throwaway database and switched off again at the end. Nothing enrols: the fake Moodle
 * would record any account or enrolment call, and the suite checks that none arrived.
 *   BASE=http://127.0.0.1:3446 DB_DATABASE=tst_… APP_ENV=testing node scripts/test-moodle-courses-ui-l4.cjs
 * Temporary Super Admin and Sales Agent accounts come from scripts/security-fixtures.php (removed at the end); two
 * suite-owned platform courses (L4UI-1, L4UI-2) are removed at the end. Tokens are made up here and never printed.
 * Writes docs/architecture/phase-l4-moodle-courses-ui-results.json (or MOODLE_L4_UI_RESULTS).
 */
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const { execFileSync } = require('node:child_process');

const DB = process.env.DB_DATABASE || '';
if (!/^tst_[a-z0-9_]+$/.test(DB) || /^tst_partner_platform/.test(DB)) { console.error('refusing: DB_DATABASE must be a throwaway tst_* test database'); process.exit(2); }
if ((process.env.APP_ENV || '') !== 'testing') { console.error('refusing: APP_ENV must be testing'); process.exit(2); }
const BASE = process.env.BASE || 'http://127.0.0.1:3446';
const PHP = process.env.TEST_PHP || 'C:/xampp/php/php.exe';
const MYSQL = process.env.MYSQL_BIN || 'C:/xampp/mysql/bin/mysql.exe';
const ROOT = path.resolve(__dirname, '..');
const FIXTURES = path.join(__dirname, 'security-fixtures.php');

let chromium = null;
for (const c of [process.env.PLAYWRIGHT_CORE, 'C:/xampp/htdocs/bestplants-react/node_modules/playwright-core', 'playwright-core'].filter(Boolean)) {
  try { ({ chromium } = require(c)); break; } catch { /* try the next */ }
}

const TOKEN = 'l4uiEnrolToken0123456789abcdefABCDEF';
const PERSONAL = ['Teacher Person', 'teacher.person@lms.invalid', 'Learner Person', 'Service Account', 'service.account@lms.invalid'];
let pass = 0, fail = 0;
const results = [];
function check(name, ok, detail = '') {
  results.push({ name, result: ok ? 'PASS' : 'FAIL', detail: String(detail).slice(0, 300) });
  if (ok) { pass++; console.log('  PASS  ' + name); } else { fail++; console.log('  FAIL  ' + name + (detail ? '  -> ' + String(detail).slice(0, 300) : '')); }
}
const sql = (q) => execFileSync(MYSQL, ['-u', 'root', '-h', '127.0.0.1', '-N', '-B', DB, '-e', q], { encoding: 'utf8' }).trim();

// ------------------------------------------------------------------ fake Moodle (Moodle 5.0 answer structure)
const F = {
  site: 'core_webservice_get_site_info', userCourses: 'core_enrol_get_users_courses', methods: 'core_enrol_get_course_enrolment_methods',
  enrolled: 'core_enrol_get_enrolled_users', enrol: 'enrol_manual_enrol_users', courses: 'core_course_get_courses_by_field',
};
const FNS = [F.site, F.userCourses, F.methods, F.enrolled, F.enrol, F.courses];
const READ_ONLY = [F.site, F.userCourses, F.methods, F.enrolled, F.courses];
const NOW = Math.floor(Date.now() / 1000);
const course = (id, o = {}) => ({
  id, fullname: `Course ${id}`, displayname: `Course ${id}`, shortname: `C${id}`, categoryid: 3, categoryname: 'Safety', sortorder: 10000 + id,
  summary: '<p>Taught by Teacher Person (teacher.person@lms.invalid)</p>', summaryformat: 1, summaryfiles: [], overviewfiles: [],
  contacts: [{ id: 77, fullname: 'Teacher Person', roles: [{ id: 3, name: 'Teacher', shortname: 'editingteacher', sortorder: 0 }] }],
  enrollmentmethods: ['manual'], customfields: [], format: 'topics', showgrades: 1, newsitems: 5, startdate: NOW - 30 * 86400, enddate: 0,
  maxbytes: 0, showreports: 0, visible: 1, groupmode: 0, groupmodeforce: 0, defaultgroupingid: 0, enablecompletion: 1, completionnotify: 0,
  lang: '', theme: '', marker: 0, filters: [], courseformatoptions: [], ...o,
});
const publicOnly = (c) => { const x = { ...c }; for (const k of ['format', 'showgrades', 'newsitems', 'startdate', 'enddate', 'maxbytes', 'showreports', 'visible', 'groupmode', 'groupmodeforce', 'defaultgroupingid', 'enablecompletion', 'completionnotify', 'lang', 'theme', 'marker', 'filters', 'courseformatoptions']) delete x[k]; return x; };
const range = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i);
const CATALOGUE = {
  1: course(1, { fullname: 'Fake TST LMS', shortname: 'tstlms', format: 'site', categoryid: 0, categoryname: '' }),
  101: course(101, { fullname: 'NEBOSH International General Certificate', shortname: 'NEBOSH-IGC' }),
  102: course(102, { fullname: 'IOSH Managing Safely', shortname: 'IOSH-MS' }),
  103: course(103, { fullname: 'Hidden draft course', shortname: 'DRAFT', visible: 0 }),
  104: course(104, { fullname: 'Ended 2025 cohort', shortname: 'END25', enddate: NOW - 86400 }),
  105: publicOnly(course(105, { fullname: 'Course without access', shortname: 'NOACC' })),
  106: course(106, { fullname: 'OTHM Level 6 Diploma', shortname: 'OTHM6', enddate: NOW + 90 * 86400 }),
  110: course(110, { fullname: 'No participant permission', shortname: 'NOPERM' }),
};
const LOOKUP_ONLY = { 120: course(120, { fullname: 'Course added after the refresh', shortname: 'NEW120' }) };
const ROSTERS = {
  // 101: active 70001, suspended 70002, expired 70003, and 12 other learners.
  101: [{ id: 70001, active: true }, { id: 70002, active: false }, { id: 70003, active: false }, ...range(80001, 80012).map((id) => ({ id, active: true }))],
  // 102: two participants hidden from the service account (no moodle/user:viewdetails): Moodle drops them after paging.
  102: range(80001, 80008).map((id) => ({ id, active: true, hidden: [80004, 80005].includes(id) })),
  106: [],
  110: 'noperm',
};
const seen = [];
let siteUrl = '';
const moodle = http.createServer((req, res) => {
  const chunks = [];
  req.on('data', (c) => chunks.push(c));
  req.on('end', () => {
    const form = new URLSearchParams(Buffer.concat(chunks).toString('utf8'));
    const token = form.get('wstoken'), fn = form.get('wsfunction');
    seen.push(fn);
    const opts = {};
    for (let i = 0; form.has(`options[${i}][name]`); i++) opts[form.get(`options[${i}][name]`)] = form.get(`options[${i}][value]`);
    const json = (b) => { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(b)); };
    if (token !== TOKEN) return json({ exception: 'moodle_exception', errorcode: 'invalidtoken', message: 'Invalid token - token not found' });
    if (!FNS.includes(fn)) return json({ exception: 'webservice_access_exception', errorcode: 'accessexception', message: 'Access control exception' });
    if (fn === F.site) {
      return json({ sitename: 'Fake TST LMS', siteurl: siteUrl, siteid: 1, username: 'ws_enrol', firstname: 'Service', lastname: 'Account', fullname: 'Service Account',
        userid: 301, userissiteadmin: false, release: '4.5.3 (Build: 20250303)', version: '2024100703', email: 'service.account@lms.invalid',
        functions: FNS.map((name) => ({ name, version: '2024100700' })) });
    }
    if (fn === F.userCourses) return json([]);
    if (fn === F.courses) {
      const field = form.get('field') || '';
      if (field === '') return json({ courses: Object.values(CATALOGUE), warnings: [] });
      if (field === 'id') { const c = CATALOGUE[Number(form.get('value'))] || LOOKUP_ONLY[Number(form.get('value'))]; return json({ courses: c ? [c] : [], warnings: [] }); }
      return json({ exception: 'invalid_parameter_exception', errorcode: 'invalidparameter', message: 'Invalid field name' });
    }
    if (fn === F.enrolled) {
      const r = ROSTERS[Number(form.get('courseid'))];
      if (r === undefined) return json({ exception: 'moodle_exception', errorcode: 'invalidrecord', message: "Can't find data record in database table course." });
      if (r === 'noperm') return json({ exception: 'required_capability_exception', errorcode: 'nopermissions', message: 'Sorry, but you do not currently have permissions to do that (View participants).' });
      let list = [...r].sort((a, b) => a.id - b.id);
      if (opts.onlyactive === '1') list = list.filter((p) => p.active);
      const from = Number(opts.limitfrom || 0), num = Number(opts.limitnumber || 0);
      list = num > 0 ? list.slice(from, from + num) : list.slice(from);
      return json(list.filter((p) => !p.hidden).map((p) => ({ id: p.id, fullname: 'Learner Person ' + p.id })));
    }
    return json({ exception: 'moodle_exception', errorcode: 'unexpected', message: 'Unexpected function in this fake' });
  });
});
const sockets = new Set();
moodle.on('connection', (s) => { sockets.add(s); s.on('close', () => sockets.delete(s)); });

// Never left pending: a rejected wait after an earlier failure must not crash the run before its teardown.
const waitResp = (page, pred, opts = {}) => page.waitForResponse(pred, { timeout: 45000, ...opts }).catch(() => null);
const settle = async (page) => { await page.waitForLoadState('networkidle', { timeout: 8000 }).catch(() => {}); await page.waitForTimeout(500); };
const card = (page, id) => page.locator(`section[aria-labelledby="${id}-title"]`);
const api = (suffix, method) => (r) => r.url().endsWith(suffix) && r.request().method() === method;

function resetMoodleState() {
  sql('DELETE FROM lms_moodle_settings');
  sql('UPDATE lms_moodle_capabilities SET enabled = 0, enabled_at = NULL, enabled_by = NULL, token_encrypted = NULL, token_last4 = NULL, token_updated_at = NULL, last_test_at = NULL, last_test_ok = NULL, last_test_message = NULL, missing_functions = NULL, excess_functions = NULL, token_state = NULL, account_username = NULL, account_userid = NULL, account_is_admin = NULL, site_release = NULL, site_functions = NULL, last_test_errorcode = NULL, last_checks = NULL');
  sql("DELETE FROM courses WHERE code LIKE 'L4UI-%'");
  sql('DELETE FROM lms_moodle_course_map');
  sql('DELETE FROM lms_moodle_courses');
  sql('UPDATE lms_moodle_course_settings SET visibility_confirmed_at = NULL, visibility_confirmed_by = NULL, visibility_site_url = NULL, visibility_token_ref = NULL, catalogue_refreshed_at = NULL, catalogue_refresh_ok = NULL, catalogue_message = NULL, catalogue_success_at = NULL, catalogue_courses = NULL');
}

(async () => {
  if (!chromium) { console.error('playwright-core not found'); process.exit(2); }
  console.log(`Stage L4 Moodle courses browser test against ${BASE}`);
  await new Promise((r) => moodle.listen(0, '127.0.0.1', r));
  const MP = moodle.address().port;
  const SITE = `http://127.0.0.1:${MP}/ok`;
  siteUrl = SITE;
  resetMoodleState();
  for (const [n, t] of [[1, 'NEBOSH IGC (L4 UI test)'], [2, 'IOSH Managing Safely (L4 UI test)']]) {
    sql(`INSERT INTO courses (uuid, code, title, slug, status) VALUES (UUID(), 'L4UI-${n}', '${t}', 'l4ui-${n}', 'published')`);
  }
  const P = Object.fromEntries(sql("SELECT code, id FROM courses WHERE code LIKE 'L4UI-%'").split(/\r?\n/).map((l) => l.split('\t')).map(([c, id]) => [c.slice(-1), id]));
  const courseIdsBefore = sql('SELECT GROUP_CONCAT(id ORDER BY id) FROM courses');
  const fx = JSON.parse(execFileSync(PHP, [FIXTURES, 'logins'], { encoding: 'utf8', env: process.env }));
  const apiBodies = [];
  const browserMoodleCalls = [];
  const browser = await chromium.launch({ channel: 'msedge', headless: true });
  try {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
    const page = await ctx.newPage();
    page.on('request', (r) => { if (r.url().includes(`:${MP}`) || /webservice\/rest/.test(r.url())) browserMoodleCalls.push(r.url()); });
    page.on('response', async (r) => { if (r.url().includes('/api/lms/moodle')) { try { apiBodies.push(await r.text()); } catch { /* gone */ } } });
    await page.goto(`${BASE}/admin`, { waitUntil: 'domcontentloaded', timeout: 90000 });
    await page.waitForSelector('#sa-email', { timeout: 90000 });
    await page.waitForLoadState('networkidle', { timeout: 45000 }).catch(() => {});
    await page.waitForTimeout(3000);
    await page.fill('#sa-email', fx.superAdmin);
    await page.fill('#sa-password', fx.password);
    await page.click('button[type="submit"]');
    await page.waitForURL(/\/dashboard/, { timeout: 30000 });

    // ---- LMS → Moodle courses before the capability is on
    await page.goto(`${BASE}/lms`, { waitUntil: 'domcontentloaded', timeout: 90000 });
    await page.getByRole('tab', { name: 'Moodle courses' }).waitFor({ timeout: 90000 });
    await settle(page);
    const tabNames = await page.getByRole('tab').allInnerTexts();
    check('Super Admin LMS page has a separate "Moodle courses" tab next to the Moodle tab', tabNames.includes('Moodle courses') && tabNames.includes('Moodle'), tabNames.join(','));
    await page.getByRole('tab', { name: 'Moodle courses' }).click();
    await page.waitForSelector('[data-testid="moodle-courses-gate"]', { timeout: 30000 });
    await settle(page);
    const gate = page.locator('[data-testid="moodle-courses-gate"]');
    let text = await gate.innerText();
    check('capability OFF by default: gate says "not in use", Moodle is not contacted, read-only statement shown', (await gate.getAttribute('data-can-use')) === 'no'
      && text.includes('not in use') && text.includes('Moodle is not contacted') && text.includes('nothing here creates Moodle accounts, enrols, unenrols'), text.slice(0, 300));
    check('capability OFF: Refresh catalogue, Look up and Map course are disabled', await card(page, 'moodle-catalogue').getByRole('button', { name: 'Refresh catalogue' }).isDisabled()
      && await page.getByRole('button', { name: 'Look up in Moodle' }).isDisabled() && await page.getByRole('button', { name: 'Map course' }).isDisabled());
    check('empty state: no catalogue copy yet, no mapping yet, ownership 0', (await page.locator('[data-testid="moodle-catalogue-empty"]').innerText()).includes('refresh the catalogue')
      && (await page.locator('[data-testid="moodle-mappings-empty"]').count()) === 1 && (await page.locator('[data-testid="moodle-ownership"]').innerText()).includes(': 0.'));
    await page.fill('#moodle-inspect-user', '70001');
    await page.fill('#moodle-inspect-course', '101');
    let w = waitResp(page, api('/api/lms/moodle/courses/inspect', 'POST'));
    await page.getByRole('button', { name: 'Inspect (read-only)' }).click();
    let resp = await w;
    await page.waitForSelector('[data-testid="moodle-inspection-result"]', { timeout: 20000 }).catch(() => {});
    let res = page.locator('[data-testid="moodle-inspection-result"]');
    text = (await res.count()) ? await res.innerText() : '';
    check('capability OFF: inspection answers UNKNOWN, blocks enrolment, and says nothing was sent to Moodle', resp?.status() === 200 && (await res.getAttribute('data-status')) === 'UNKNOWN'
      && text.includes('Future enrolment: blocked') && text.includes('Nothing was sent to Moodle') && seen.length === 0, text.slice(0, 300));

    // ---- connection, the Course enrolment capability's own test, switch on (Moodle tab)
    await page.getByRole('tab', { name: 'Moodle', exact: true }).click();
    await page.waitForSelector('#moodle-baseUrl', { timeout: 20000 });
    await settle(page);
    const conn = card(page, 'moodle-connection');
    await page.fill('#moodle-baseUrl', SITE);
    await page.fill('#moodle-token', TOKEN);
    w = waitResp(page, api('/api/lms/moodle/connection', 'PUT'));
    await conn.getByRole('button', { name: 'Save', exact: true }).click();
    await w;
    await page.waitForTimeout(1200);
    w = waitResp(page, api('/api/lms/moodle/test', 'POST'));
    await conn.getByRole('button', { name: 'Test connection' }).click();
    await w;
    await page.waitForTimeout(1200);
    const caps = card(page, 'moodle-capabilities');
    const capRow = caps.locator('div.border-t').filter({ has: page.locator('#moodle-cap-course_enrolment') }).last();
    w = waitResp(page, (r) => r.url().endsWith('/api/lms/moodle/capabilities/course_enrolment/test'));
    await capRow.getByRole('button', { name: 'Test', exact: true }).click();
    const tested = await w;
    await page.waitForTimeout(1500);
    w = waitResp(page, api('/api/lms/moodle/capabilities/course_enrolment', 'PUT'));
    await page.locator('#moodle-cap-course_enrolment').click();
    const sw = await w;
    await page.waitForTimeout(1200);
    check('Course enrolment switched on after its own passing test (throwaway DB only)', tested?.status() === 200 && sw?.status() === 200
      && (await page.locator('#moodle-cap-course_enrolment').getAttribute('aria-checked')) === 'true', `${tested?.status()}/${sw?.status()}`);
    check('the capability row says it is used read-only by LMS → Moodle courses and that nothing enrols', (await capRow.innerText()).includes('Used read-only by LMS → Moodle courses') && (await capRow.innerText()).includes('Nothing enrols'));

    // ---- catalogue
    await page.getByRole('tab', { name: 'Moodle courses' }).click();
    await page.waitForSelector('[data-testid="moodle-courses-gate"][data-can-use="yes"]', { timeout: 30000 }).catch(() => {});
    await settle(page);
    check('gate: Course enrolment ready', (await gate.getAttribute('data-can-use')) === 'yes' && (await gate.innerText()).includes('ready'));
    const cat = card(page, 'moodle-catalogue');
    w = waitResp(page, api('/api/lms/moodle/courses/catalogue/refresh', 'POST'));
    await cat.getByRole('button', { name: 'Refresh catalogue' }).click();
    resp = await w;
    await page.waitForSelector('[data-testid="moodle-catalogue-table"] tr[data-course-id="101"]', { timeout: 20000 }).catch(() => {});
    await settle(page);
    const status = page.locator('[data-testid="moodle-catalogue-status"]');
    text = await status.innerText();
    check('Refresh catalogue: one read-only request; the copy lists the 7 courses (site front page left out)', resp?.status() === 200 && text.startsWith('7 courses in the copy') && text.includes('Moodle returned 7 courses. Last successful') && !text.includes('..')
      && seen.filter((f) => f === F.courses).length === 1 && (await page.locator('[data-testid="moodle-catalogue-table"] tr[data-course-id="1"]').count()) === 0, text.slice(0, 200));
    const stateOf = async (id) => page.locator(`[data-testid="moodle-catalogue-table"] tr[data-course-id="${id}"]`).getAttribute('data-state');
    const states = { 101: await stateOf(101), 103: await stateOf(103), 104: await stateOf(104), 105: await stateOf(105) };
    check('catalogue table tells available, hidden, ended and unverified courses apart', states[101] === 'available' && states[103] === 'hidden' && states[104] === 'ended' && states[105] === 'unverified', JSON.stringify(states));
    const row101 = await page.locator('[data-testid="moodle-catalogue-table"] tr[data-course-id="101"]').innerText();
    check('catalogue row shows ID, names, category and dates', row101.includes('101') && row101.includes('NEBOSH International General Certificate') && row101.includes('NEBOSH-IGC') && row101.includes('Safety') && row101.includes('From') && row101.includes('No end date'), row101);
    await page.fill('#moodle-catalogue-search', 'IOSH');
    await page.waitForTimeout(1500);
    let ids = await page.locator('[data-testid="moodle-catalogue-table"] tr[data-course-id]').evaluateAll((els) => els.map((e) => e.getAttribute('data-course-id')));
    check('catalogue search by name', ids.join() === '102', ids.join());
    await page.fill('#moodle-catalogue-search', '');
    await cat.getByLabel('Available only').check();
    await page.waitForTimeout(1500);
    ids = await page.locator('[data-testid="moodle-catalogue-table"] tr[data-course-id]').evaluateAll((els) => els.map((e) => e.getAttribute('data-course-id')));
    check('"Available only" leaves out hidden, ended and unverified courses', !ids.includes('103') && !ids.includes('104') && !ids.includes('105') && ids.includes('101') && ids.includes('106'), ids.join());
    await cat.getByLabel('Available only').uncheck();
    await page.fill('#moodle-lookup-id', '120');
    w = waitResp(page, api('/api/lms/moodle/courses/catalogue/lookup', 'POST'));
    await page.getByRole('button', { name: 'Look up in Moodle' }).click();
    resp = await w;
    await page.waitForTimeout(1500);
    ids = await page.locator('[data-testid="moodle-catalogue-table"] tr[data-course-id]').evaluateAll((els) => els.map((e) => e.getAttribute('data-course-id')));
    check('Look up in Moodle: a course added after the refresh is read live and shown', resp?.status() === 200 && ids.includes('120'), ids.join());
    await page.fill('#moodle-lookup-id', '999');
    w = waitResp(page, api('/api/lms/moodle/courses/catalogue/lookup', 'POST'));
    await page.getByRole('button', { name: 'Look up in Moodle' }).click();
    resp = await w;
    await page.waitForTimeout(800);
    const lookupHelp = await page.locator('#moodle-lookup-help').innerText();
    check('Look up: a course Moodle does not return is refused with the reason under the field (never invented)', resp?.status() === 422 && (await page.locator('#moodle-lookup-id').getAttribute('aria-invalid')) === 'true', lookupHelp.slice(0, 200));
    await page.fill('#moodle-catalogue-search', '');
    await page.fill('#moodle-lookup-id', '');

    // ---- mapping
    const maps = card(page, 'moodle-mappings');
    const pickerIds = async (sel) => page.locator(`${sel} option`).evaluateAll((els) => els.filter((e) => e.value).map((e) => `${e.value}${e.disabled ? ':disabled' : ''}`));
    let opts = await pickerIds('#moodle-map-moodle');
    check('the Moodle course picker offers only available courses (no hidden, ended or unverified)', opts.includes('101') && opts.includes('102') && !opts.some((o) => /^(103|104|105)/.test(o)), opts.join());
    const platformOpts = await page.locator('#moodle-map-platform option').evaluateAll((els) => els.map((e) => e.value));
    check('the platform course picker offers the unmapped platform courses', platformOpts.includes(P[1]) && platformOpts.includes(P[2]), platformOpts.length);
    await page.selectOption('#moodle-map-platform', P[1]);
    await page.selectOption('#moodle-map-moodle', '101');
    await page.fill('#moodle-map-note', 'UI test mapping');
    w = waitResp(page, api('/api/lms/moodle/courses/mappings', 'POST'));
    await maps.getByRole('button', { name: 'Map course' }).click();
    resp = await w;
    await page.waitForSelector('[data-testid="moodle-mappings-table"] tr[data-mapping-id]', { timeout: 20000 }).catch(() => {});
    await settle(page);
    const m1 = page.locator('[data-testid="moodle-mappings-table"] tr[data-mapping-id]').filter({ hasText: 'L4UI-1' });
    text = (await m1.count()) ? await m1.innerText() : '';
    check('Map course: mapping created after a live check; row shows Active, the Moodle course, who and when', resp?.status() === 201 && (await m1.getAttribute('data-status')) === 'active'
      && (await m1.getAttribute('data-moodle-state')) === 'available' && text.includes('101') && text.includes('Created by'), text.slice(0, 300));
    const m1Id = await m1.getAttribute('data-mapping-id');
    opts = await pickerIds('#moodle-map-moodle');
    const pOpts = await page.locator('#moodle-map-platform option').evaluateAll((els) => els.map((e) => e.value));
    check('duplicate prevented in the form: the mapped Moodle course is disabled, the mapped platform course is no longer offered', opts.includes('101:disabled') && !pOpts.includes(P[1]), opts.join());
    ids = await page.locator('[data-testid="moodle-catalogue-table"] tr[data-course-id="101"]').innerText();
    check('the catalogue shows which platform course a Moodle course is mapped to', ids.includes('L4UI-1'), ids.slice(0, 200));
    // Moodle course 102 is hidden in Moodle after the refresh: the live check at mapping time refuses it.
    CATALOGUE[102] = { ...CATALOGUE[102], visible: 0 };
    await page.selectOption('#moodle-map-platform', P[2]);
    await page.selectOption('#moodle-map-moodle', '102');
    w = waitResp(page, api('/api/lms/moodle/courses/mappings', 'POST'));
    await maps.getByRole('button', { name: 'Map course' }).click();
    resp = await w;
    await page.waitForTimeout(1500);
    const mapHelp = await page.locator('#moodle-map-moodle-help').innerText();
    check('inactive course rejected: a Moodle course hidden since the refresh is refused at mapping time, reason under the field', resp?.status() === 422 && mapHelp.length > 0
      && (await page.locator('[data-testid="moodle-mappings-table"] tr[data-mapping-id]').count()) === 1, mapHelp.slice(0, 200));
    check('the live check updated the copy: course 102 now shown as hidden', (await stateOf(102)) === 'hidden', await stateOf(102));
    CATALOGUE[102] = { ...CATALOGUE[102], visible: 1 };
    w = waitResp(page, api('/api/lms/moodle/courses/catalogue/refresh', 'POST'));
    await cat.getByRole('button', { name: 'Refresh catalogue' }).click();
    await w;
    await page.waitForTimeout(1500);
    await page.selectOption('#moodle-map-platform', P[2]);
    await page.selectOption('#moodle-map-moodle', '102');
    w = waitResp(page, api('/api/lms/moodle/courses/mappings', 'POST'));
    await maps.getByRole('button', { name: 'Map course' }).click();
    resp = await w;
    await page.waitForTimeout(1500);
    const m2 = page.locator('[data-testid="moodle-mappings-table"] tr[data-mapping-id]').filter({ hasText: 'L4UI-2' });
    check('once visible again (refresh), the course maps (second mapping created)', resp?.status() === 201 && (await m2.count()) === 1 && (await m2.getAttribute('data-status')) === 'active');
    // Change mapping 1: 101 → 106.
    await m1.getByRole('button', { name: 'Change' }).click();
    await page.waitForSelector(`#moodle-change-${m1Id}`, { timeout: 10000 });
    await page.waitForTimeout(1200);
    opts = await pickerIds(`#moodle-change-${m1Id}`);
    check('the change picker disables Moodle courses already used by another active mapping', opts.includes('102:disabled'), opts.join());
    await page.selectOption(`#moodle-change-${m1Id}`, '106');
    w = waitResp(page, api(`/api/lms/moodle/courses/mappings/${m1Id}`, 'PUT'));
    await m1.getByRole('button', { name: 'Save', exact: true }).click();
    resp = await w;
    await page.waitForTimeout(1500);
    const hist1 = (await m1.locator('details').textContent()) || '';
    text = await m1.innerText();
    check('mapping update: Moodle course changed after a live check; "Changed by" shown; history "changed 101 → 106"', resp?.status() === 200 && text.includes('106') && text.includes('Changed by')
      && hist1.includes('created') && hist1.includes('changed 101 → 106'), hist1.slice(0, 300));
    w = waitResp(page, api(`/api/lms/moodle/courses/mappings/${await m2.getAttribute('data-mapping-id')}`, 'PUT'));
    await m2.getByRole('button', { name: 'Deactivate' }).click();
    resp = await w;
    await page.waitForTimeout(1500);
    check('Deactivate: the mapping becomes Inactive (Moodle not contacted)', resp?.status() === 200 && (await m2.getAttribute('data-status')) === 'inactive' && (await m2.innerText()).includes('Inactive'));
    const callsBefore = seen.length;
    w = waitResp(page, api(`/api/lms/moodle/courses/mappings/${await m2.getAttribute('data-mapping-id')}`, 'PUT'));
    await m2.getByRole('button', { name: 'Reactivate' }).click();
    resp = await w;
    await page.waitForTimeout(1500);
    check('Reactivate: checked live in Moodle again, then Active', resp?.status() === 200 && (await m2.getAttribute('data-status')) === 'active' && seen.length > callsBefore
      && ((await m2.locator('details').textContent()) || '').includes('reactivated'));
    check('TST Platform course IDs unchanged by mapping', sql('SELECT GROUP_CONCAT(id ORDER BY id) FROM courses') === courseIdsBefore);

    // ---- enrolment inspection
    const inspect = async (user, courseId, viaSelect = false) => {
      await page.fill('#moodle-inspect-user', String(user));
      if (viaSelect) await page.selectOption('select[aria-label="Choose a mapped course"]', String(courseId));
      else await page.fill('#moodle-inspect-course', String(courseId));
      const wi = waitResp(page, api('/api/lms/moodle/courses/inspect', 'POST'));
      await page.getByRole('button', { name: 'Inspect (read-only)' }).click();
      const r = await wi;
      await page.waitForSelector('[data-testid="moodle-inspection-result"]', { timeout: 20000 }).catch(() => {});
      await page.waitForTimeout(500);
      const el = page.locator('[data-testid="moodle-inspection-result"]');
      const has = (await el.count()) === 1;
      const warn = page.locator('[data-testid="moodle-inspection-warning"]');
      return {
        http: r?.status(), status: has ? await el.getAttribute('data-status') : null, text: has ? await el.innerText() : '',
        enrol: has ? await page.locator('[data-testid="moodle-inspection-enrol"]').innerText() : '',
        warning: (await warn.count()) ? await warn.innerText() : '', warningRole: (await warn.count()) ? await warn.getAttribute('role') : null,
      };
    };
    const vis = page.locator('[data-testid="moodle-visibility-status"]');
    check('participant visibility not confirmed by default', (await vis.innerText()).includes('Not confirmed'));
    let x = await inspect(79999, 101);
    check('learner not listed, visibility NOT confirmed: UNKNOWN with the clear warning (role=alert), enrolment blocked', x.status === 'UNKNOWN' && x.warningRole === 'alert'
      && x.warning.includes('could not be fully verified') && x.enrol === 'Future enrolment: blocked', x.warning.slice(0, 200));
    x = await inspect(70001, 106, true);
    check('the mapped-course picker fills the Moodle course ID (106: an empty course, still UNKNOWN unconfirmed)', (await page.locator('#moodle-inspect-course').inputValue()) === '106' && x.status === 'UNKNOWN');
    x = await inspect(70001, 101);
    check('existing ACTIVE enrolment: EXISTING · Active enrolment · Future enrolment: blocked', x.status === 'EXISTING' && x.text.includes('Active enrolment') && x.enrol === 'Future enrolment: blocked', x.text.slice(0, 200));
    x = await inspect(70002, 101);
    check('suspended enrolment: EXISTING · Enrolment not active · blocked (never reactivated)', x.status === 'EXISTING' && x.text.includes('Enrolment not active') && x.enrol === 'Future enrolment: blocked', x.text.slice(0, 200));
    x = await inspect(70003, 101);
    check('expired enrolment: EXISTING · Enrolment not active · blocked', x.status === 'EXISTING' && x.text.includes('Enrolment not active') && x.enrol === 'Future enrolment: blocked');
    const checkIds = await page.locator('[data-testid="moodle-inspection-result"] li[data-check]').evaluateAll((els) => els.map((e) => `${e.getAttribute('data-check')}:${e.getAttribute('data-status')}`));
    check('the result lists its checks with their status', checkIds.length >= 3 && checkIds.some((c) => c.startsWith('course:')), checkIds.join());
    await page.locator('#moodle-visibility').check();
    w = waitResp(page, api('/api/lms/moodle/courses/inspection', 'PUT'));
    await page.getByRole('button', { name: 'Save confirmation' }).click();
    resp = await w;
    await page.waitForTimeout(1500);
    check('Super Admin confirms participant visibility: "Confirmed by …" shown', resp?.status() === 200 && (await vis.innerText()).includes('Confirmed by'), (await vis.innerText()).slice(0, 200));
    x = await inspect(79999, 101);
    check('NOT_FOUND only after both lists were read completely and visibility confirmed: "No enrolment found (Stage L4 never enrols)", no warning', x.status === 'NOT_FOUND'
      && x.enrol === 'No enrolment found (Stage L4 never enrols)' && x.warning === '', x.text.slice(0, 200));
    x = await inspect(79999, 102);
    check('incomplete participant list (participants hidden from the account): UNKNOWN with the warning, blocked', x.status === 'UNKNOWN' && x.warning.includes('could not be fully verified') && x.enrol === 'Future enrolment: blocked', x.text.slice(0, 200));
    x = await inspect(79999, 110);
    check('Moodle permission failure: UNKNOWN with the warning, blocked', x.status === 'UNKNOWN' && x.warning !== '' && /permission/i.test(x.text) && x.enrol === 'Future enrolment: blocked', x.text.slice(0, 300));
    await page.fill('#moodle-inspect-user', 'abc');
    await page.getByRole('button', { name: 'Inspect (read-only)' }).click();
    await page.waitForTimeout(500);
    check('invalid input is refused in the form with the reason under the field', (await page.locator('#moodle-inspect-user-help').innerText()).includes('Enter the Moodle user ID'));
    check('ownership count still 0: an existing Moodle enrolment is never recorded as platform-created', (await page.locator('[data-testid="moodle-ownership"]').innerText()).includes(': 0.')
      && sql('SELECT COUNT(*) FROM lms_moodle_enrolment_ownership') === '0');
    const html = await page.content();
    check('no participant name, teacher name or course summary reaches the page or any Moodle API response', !PERSONAL.some((p) => html.includes(p)) && apiBodies.every((b) => !PERSONAL.some((p) => b.includes(p))));
    check('the browser never sent a request to Moodle (all Moodle traffic is server-side)', browserMoodleCalls.length === 0, browserMoodleCalls.join(','));
    check('no token in the page or any Moodle API response', !html.includes(TOKEN) && apiBodies.every((b) => !b.includes(TOKEN)), `responses=${apiBodies.length}`);
    check('only read-only functions reached the fake Moodle: no account creation, no enrolment, no unenrolment', seen.length > 0 && seen.every((f) => READ_ONLY.includes(f)), [...new Set(seen)].join());
    await ctx.close();

    // ---- Sales Agent: no access to the tab, the catalogue or enrolment inspection
    const actx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const ap = await actx.newPage();
    await ap.goto(`${BASE}/login`, { waitUntil: 'domcontentloaded', timeout: 90000 });
    await ap.waitForSelector('#login-email', { timeout: 90000 });
    await ap.waitForLoadState('networkidle', { timeout: 45000 }).catch(() => {});
    await ap.waitForTimeout(3000);
    await ap.fill('#login-email', fx.salesAgent);
    await ap.fill('#login-password', fx.password);
    await ap.getByRole('button', { name: /sign in/i }).first().click();
    await ap.waitForURL(/\/sales-agent\//, { timeout: 30000 }).catch(() => {});
    check('Sales Agent signs in to the sales-agent portal', /\/sales-agent\//.test(ap.url()), ap.url());
    await ap.goto(`${BASE}/lms`, { waitUntil: 'domcontentloaded', timeout: 90000 });
    await settle(ap);
    await ap.waitForTimeout(2000);
    check('Sales Agent opening /lms gets no Moodle courses tab, catalogue or inspection', (await ap.locator('[data-testid="moodle-courses-gate"]').count()) === 0
      && (await ap.getByRole('tab', { name: 'Moodle courses' }).count()) === 0 && (await ap.locator('#moodle-inspect-user').count()) === 0, ap.url());
    const agentStatus = await ap.evaluate(async () => {
      const get = async (p) => (await fetch(p, { credentials: 'include', headers: { Accept: 'application/json' } })).status;
      const post = async (p, b) => (await fetch(p, { method: 'POST', credentials: 'include', headers: { Accept: 'application/json', 'Content-Type': 'application/json' }, body: JSON.stringify(b) })).status;
      return [await get('/api/lms/moodle/courses'), await get('/api/lms/moodle/courses/catalogue'), await get('/api/lms/log'), await post('/api/lms/moodle/courses/inspect', { moodleUserId: 70001, moodleCourseId: 101 })];
    });
    check('Sales Agent session: Moodle courses, catalogue, enrolment inspection and the LMS synchronisation log all refused (403)', agentStatus.every((s) => s === 403), agentStatus.join(','));
    await actx.close();
  } catch (e) {
    check('browser run completed', false, e.message);
  } finally {
    await browser.close();
    try { sql('UPDATE lms_moodle_capabilities SET enabled = 0, enabled_at = NULL, enabled_by = NULL'); } catch { /* best effort */ }
    check('all five capabilities OFF at the end', sql('SELECT SUM(enabled) FROM lms_moodle_capabilities') === '0');
    try { resetMoodleState(); } catch (e) { console.error('reset failed: ' + e.message); }
    execFileSync(PHP, [FIXTURES, 'teardown'], { encoding: 'utf8', env: process.env });
    for (const s of sockets) s.destroy();
    moodle.close();
  }
  const out = process.env.MOODLE_L4_UI_RESULTS || path.join(ROOT, 'docs/architecture/phase-l4-moodle-courses-ui-results.json');
  fs.writeFileSync(out, JSON.stringify({ suite: 'Stage L4 Moodle courses browser test', base: BASE, ranAt: new Date().toISOString(), passed: pass, failed: fail, results }, null, 2));
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
