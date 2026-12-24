/**
 * Stage L6 — browser test of Analytics → Moodle Progress (Super Admin learner progress screen).
 *
 * Runs against the gateway test stack on a THROWAWAY database whose PHP API has LMS_INTEGRATION_ALLOWED=true and
 * reaches only the FAKE Moodle this script starts on 127.0.0.1 (no real Moodle). Read-only towards Moodle: the fake
 * answers core_user_get_users_by_field and core_enrol_get_users_courses; any write would be recorded and fail the test.
 *   BASE=http://127.0.0.1:3448 DB_DATABASE=tst_… APP_ENV=testing node scripts/test-moodle-progress-ui-l6.cjs
 * Temporary Super Admin and Sales Agent accounts come from scripts/security-fixtures.php (removed at the end);
 * suite-owned platform courses, learners and enrolments (L6UI-*) are removed at the end.
 * Writes docs/architecture/phase-l6-moodle-progress-ui-results.json (or MOODLE_L6_UI_RESULTS).
 */
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const { execFileSync } = require('node:child_process');

const DB = process.env.DB_DATABASE || '';
if (!/^tst_[a-z0-9_]+$/.test(DB) || /^tst_partner_platform/.test(DB)) { console.error('refusing: DB_DATABASE must be a throwaway tst_* test database'); process.exit(2); }
if ((process.env.APP_ENV || '') !== 'testing') { console.error('refusing: APP_ENV must be testing'); process.exit(2); }
const BASE = process.env.BASE || 'http://127.0.0.1:3448';
const PHP = process.env.TEST_PHP || 'C:/xampp/php/php.exe';
const MYSQL = process.env.MYSQL_BIN || 'C:/xampp/mysql/bin/mysql.exe';
const ROOT = path.resolve(__dirname, '..');
const FIXTURES = path.join(__dirname, 'security-fixtures.php');

let chromium = null;
for (const c of [process.env.PLAYWRIGHT_CORE, 'C:/xampp/htdocs/bestplants-react/node_modules/playwright-core', 'playwright-core'].filter(Boolean)) {
  try { ({ chromium } = require(c)); break; } catch { /* try the next */ }
}

const TOKEN = 'l6uiProgressToken0123456789abcdefABC';
const DOMAIN = '@l6ui-test.invalid';
const LASTACCESS = 1767225622;
const MOODLE_PERSONAL = ['Moodle Person', 'moodleuser', 'Service Account', 'service.account@lms.invalid', 'PRIVATE-EXTRA'];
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
  enrolled: 'core_enrol_get_enrolled_users', enrol: 'enrol_manual_enrol_users', courses: 'core_course_get_courses_by_field', users: 'core_user_get_users_by_field',
};
const FNS = [F.site, F.userCourses, F.methods, F.enrolled, F.enrol, F.courses, F.users];
const NOW = Math.floor(Date.now() / 1000);
const course = (id, o = {}) => ({ id, fullname: `Course ${id}`, displayname: `Course ${id}`, shortname: `C${id}`, categoryid: 3, categoryname: 'Safety', summary: '', summaryformat: 1,
  summaryfiles: [], overviewfiles: [], contacts: [], enrollmentmethods: ['manual'], format: 'topics', showgrades: 1, newsitems: 5, startdate: NOW - 30 * 86400, enddate: 0,
  maxbytes: 0, showreports: 0, visible: 1, groupmode: 0, groupmodeforce: 0, defaultgroupingid: 0, enablecompletion: 1, completionnotify: 0, lang: '', theme: '', marker: 0, filters: [], courseformatoptions: [], ...o });
const CATALOGUE = { 1: course(1, { fullname: 'Fake TST LMS', format: 'site', categoryid: 0 }), 301: course(301, { fullname: 'NEBOSH IGC (Moodle)' }) };
const uc = (id, o = {}) => ({ id, shortname: `C${id}`, fullname: `Course ${id}`, displayname: `Course ${id}`, visible: 1, enablecompletion: true, completionhascriteria: true,
  completionusertracked: true, completed: false, progress: 0, lastaccess: LASTACCESS, hidden: false, extra_private_field: 'PRIVATE-EXTRA', ...o });
const U = { U1: 92001, U2: 92002 };
const USERS = Object.fromEntries(Object.entries(U).map(([k, id]) => [id, { id, username: `moodleuser${id}`, fullname: `Moodle Person ${id}`, email: `l6ui.${k.toLowerCase()}${DOMAIN}`, suspended: false }]));
const PLANS = { [U.U1]: [uc(301, { completed: true, progress: 100 })], [U.U2]: [uc(301, { progress: 35 })] };
let down = false;
const seen = [];
let siteUrl = '';
const moodle = http.createServer((req, res) => {
  const chunks = [];
  req.on('data', (c) => chunks.push(c));
  req.on('end', () => {
    const form = new URLSearchParams(Buffer.concat(chunks).toString('utf8'));
    const token = form.get('wstoken'), fn = form.get('wsfunction');
    seen.push({ fn, userid: form.get('userid') });
    const json = (b) => { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(b)); };
    if (down) return; // unreachable: times out
    if (token !== TOKEN) return json({ exception: 'moodle_exception', errorcode: 'invalidtoken', message: 'Invalid token - token not found' });
    if (!FNS.includes(fn)) return json({ exception: 'webservice_access_exception', errorcode: 'accessexception', message: 'Access control exception' });
    if (fn === F.site) {
      return json({ sitename: 'Fake TST LMS', siteurl: siteUrl, siteid: 1, username: 'ws_progress', firstname: 'Service', lastname: 'Account', fullname: 'Service Account',
        userid: 401, userissiteadmin: false, release: '4.5.3 (Build: 20250303)', version: '2024100703', email: 'service.account@lms.invalid', functions: FNS.map((name) => ({ name, version: '2024100700' })) });
    }
    if (fn === F.userCourses) {
      const uid = Number(form.get('userid'));
      if (uid === 401) return json([]);
      return json(PLANS[uid] || []);
    }
    if (fn === F.courses) {
      if ((form.get('field') || '') === '') return json({ courses: Object.values(CATALOGUE), warnings: [] });
      const c = CATALOGUE[Number(form.get('value'))];
      return json({ courses: c ? [c] : [], warnings: [] });
    }
    if (fn === F.users) {
      const ids = [...form.keys()].filter((k) => /^values\[\d+\]$/.test(k)).map((k) => Number(form.get(k)));
      return json(ids.map((id) => USERS[id]).filter(Boolean));
    }
    return json({ exception: 'moodle_exception', errorcode: 'unexpected', message: 'Unexpected function in this fake' });
  });
});
const sockets = new Set();
moodle.on('connection', (s) => { sockets.add(s); s.on('close', () => sockets.delete(s)); });

const waitResp = (page, pred, opts = {}) => page.waitForResponse(pred, { timeout: 60000, ...opts }).catch(() => null);
const settle = async (page) => { await page.waitForLoadState('networkidle', { timeout: 8000 }).catch(() => {}); await page.waitForTimeout(500); };
const api = (suffix, method) => (r) => r.url().includes(suffix) && r.request().method() === method;
const inPage = (page, method, p, body) => page.evaluate(async ([m, u, b]) => {
  const csrf = (document.cookie.match(/(?:^|; )tst_csrf=([^;]*)/) || [])[1];
  const headers = { Accept: 'application/json' };
  if (b !== null) headers['Content-Type'] = 'application/json';
  if (m !== 'GET' && csrf) headers['X-CSRF-Token'] = decodeURIComponent(csrf);
  const r = await fetch(u, { method: m, credentials: 'include', headers, body: b === null ? undefined : JSON.stringify(b) });
  let j = null; try { j = await r.json(); } catch { /* not json */ }
  return { status: r.status, json: j };
}, [method, p, body === undefined ? null : body]);

function resetState() {
  sql('DELETE FROM lms_moodle_progress');
  sql('DELETE FROM lms_moodle_progress_syncs');
  sql('DELETE FROM lms_moodle_learner_links');
  sql('UPDATE lms_moodle_progress_settings SET retention_days = 365, set_by = NULL, set_at = NULL');
  sql('DELETE FROM lms_moodle_settings');
  sql('UPDATE lms_moodle_capabilities SET enabled = 0, enabled_at = NULL, enabled_by = NULL, token_encrypted = NULL, token_last4 = NULL, token_updated_at = NULL, last_test_at = NULL, last_test_ok = NULL, last_test_message = NULL, missing_functions = NULL, excess_functions = NULL, token_state = NULL, account_username = NULL, account_userid = NULL, account_is_admin = NULL, site_release = NULL, site_functions = NULL, last_test_errorcode = NULL, last_checks = NULL');
  sql('DELETE FROM lms_moodle_course_map');
  sql('DELETE FROM lms_moodle_courses');
  sql("DELETE FROM enrollments WHERE enrollment_code LIKE 'L6UIENR-%'");
  sql("DELETE FROM students WHERE student_code LIKE 'L6UI-%'");
  sql("DELETE FROM courses WHERE code LIKE 'L6UI-%'");
}

(async () => {
  if (!chromium) { console.error('playwright-core not found'); process.exit(2); }
  console.log(`Stage L6 Moodle progress browser test against ${BASE}`);
  await new Promise((r) => moodle.listen(0, '127.0.0.1', r));
  const MP = moodle.address().port;
  const SITE = `http://127.0.0.1:${MP}/ok`;
  siteUrl = SITE;
  resetState();
  sql("INSERT INTO courses (uuid, code, title, slug, status) VALUES (UUID(), 'L6UI-1', 'NEBOSH IGC (L6 UI test)', 'l6ui-1', 'published')");
  const PC = sql("SELECT id FROM courses WHERE code = 'L6UI-1'");
  const SID = {};
  for (const k of ['U1', 'U2', 'U3']) {
    sql(`INSERT INTO students (student_code, full_name, email, status) VALUES ('L6UI-${k}', 'L6 UI Learner ${k}', 'l6ui.${k.toLowerCase()}${DOMAIN}', 'active')`);
    SID[k] = sql(`SELECT id FROM students WHERE student_code = 'L6UI-${k}'`);
    sql(`INSERT INTO enrollments (uuid, enrollment_code, student_id, course_id, status, source, enrolled_at) VALUES (UUID(), 'L6UIENR-${k}', ${SID[k]}, ${PC}, 'active', 'admin', UTC_TIMESTAMP())`);
  }
  const enrolBefore = sql("SELECT GROUP_CONCAT(CONCAT_WS(':', enrollment_code, status, progress) ORDER BY enrollment_code) FROM enrollments WHERE enrollment_code LIKE 'L6UIENR-%'");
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

    // ---- Analytics → Moodle Progress before anything is set up
    await page.goto(`${BASE}/analytics`, { waitUntil: 'domcontentloaded', timeout: 90000 });
    const tabs = page.getByRole('tablist', { name: 'Analytics sections' });
    await tabs.getByRole('tab', { name: 'Moodle Progress' }).waitFor({ timeout: 90000 });
    await settle(page);
    const tabNames = await tabs.getByRole('tab').allInnerTexts();
    check('Super Admin analytics has a separate "Moodle Progress" tab next to "Moodle LMS" and the platform tabs', ['Moodle Progress', 'Moodle LMS', 'Overview', 'Students'].every((t) => tabNames.filter((x) => x === t).length === 1), tabNames.join(','));
    let resp = waitResp(page, api('/api/lms/moodle/progress', 'GET'));
    await tabs.getByRole('tab', { name: 'Moodle Progress' }).click();
    await resp;
    await page.locator('[data-testid="moodle-progress"]').waitFor({ timeout: 30000 });
    await settle(page);
    let text = await page.locator('[data-testid="moodle-progress"]').innerText();
    check('section labelled "Source: Moodle LMS" and kept separate from TST Platform progress and KPI figures', text.includes('Source: Moodle LMS') && text.includes('separate from TST Platform progress and KPI figures'), text.slice(0, 200));
    check('the platform period filters are not shown; URL keeps the section (?section=moodle-progress)', (await page.locator('[aria-label="Analytics filters"]').count()) === 0 && /section=moodle-progress/.test(page.url()), page.url());
    check('before set-up: "Sync now" disabled with the reason, no progress yet, last successful sync "never"', (await page.getByRole('button', { name: 'Sync now' }).isDisabled())
      && (await page.locator('[data-testid="moodle-progress-why"]').innerText()).includes('Course enrolment') && (await page.locator('[data-testid="moodle-progress-empty"]').count()) === 1
      && (await page.locator('[data-testid="moodle-progress-last-success"]').innerText()) === 'never');

    // ---- Moodle set-up through the platform API (earlier browser tests cover those screens); fake Moodle only
    const setup = [
      await inPage(page, 'PUT', '/api/lms/moodle/connection', { baseUrl: SITE, token: TOKEN }),
      await inPage(page, 'POST', '/api/lms/moodle/test'),
      await inPage(page, 'POST', '/api/lms/moodle/capabilities/course_enrolment/test'),
      await inPage(page, 'PUT', '/api/lms/moodle/capabilities/course_enrolment', { enabled: true }),
      await inPage(page, 'POST', '/api/lms/moodle/courses/catalogue/refresh'),
      await inPage(page, 'POST', '/api/lms/moodle/courses/mappings', { platformCourseId: Number(PC), moodleCourseId: 301 }),
    ];
    check('set-up through the platform API: connection, Course enrolment switched on after its test, catalogue, mapping (throwaway DB only)',
      setup.every((x) => x.status === 200 || x.status === 201) && setup[1].json?.data?.ok === true && setup[2].json?.data?.ok === true, setup.map((x) => x.status).join());
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.locator('[data-testid="moodle-progress"]').waitFor({ timeout: 60000 });
    await settle(page);

    // ---- learner links
    const links = page.locator('[data-testid="moodle-progress-links"]');
    const learnerSel = links.locator('select[aria-label="Platform learner"]');
    const uidInput = links.getByLabel('Existing Moodle user ID');
    const options = await learnerSel.locator('option').allInnerTexts();
    check('the link form offers the platform learners of mapped courses by code and name', ['U1', 'U2', 'U3'].every((k) => options.some((o) => o.includes(`L6UI-${k}`))), options.join(' | '));
    await learnerSel.selectOption(SID.U1);
    await uidInput.fill('abc');
    await links.getByRole('button', { name: 'Link learner' }).click();
    check('an invalid Moodle user ID is refused in the form', (await links.innerText()).includes('Enter the existing Moodle user ID'));
    for (const k of ['U1', 'U2']) {
      await learnerSel.selectOption(SID[k]);
      await uidInput.fill(String(U[k]));
      resp = waitResp(page, api('/api/lms/moodle/progress/links', 'POST'));
      await links.getByRole('button', { name: 'Link learner' }).click();
      await resp;
      await page.locator(`[data-testid="moodle-progress-link"][data-learner="L6UI-${k}"]`).waitFor({ timeout: 20000 });
    }
    check('two learners linked; each shown "Not checked yet" until the next sync', (await page.locator('[data-testid="moodle-progress-link"][data-verify="unverified"]').count()) === 2);
    await learnerSel.selectOption(SID.U3);
    await uidInput.fill(String(U.U1));
    resp = waitResp(page, api('/api/lms/moodle/progress/links', 'POST'));
    await links.getByRole('button', { name: 'Link learner' }).click();
    const dupResp = await resp;
    await page.waitForTimeout(800);
    check('a Moodle user ID already linked to another learner is refused (409) and explained', dupResp?.status() === 409 && (await links.innerText()).includes('already linked to another platform learner'));

    // ---- sync
    const n0 = seen.length;
    resp = waitResp(page, api('/api/lms/moodle/progress/sync', 'POST'));
    await page.getByRole('button', { name: 'Sync now' }).click();
    const sr = await resp;
    await page.locator('[data-testid="moodle-progress-row"]').first().waitFor({ timeout: 30000 });
    await settle(page);
    const rowOf = (k) => page.locator(`[data-testid="moodle-progress-row"][data-learner="L6UI-${k}"]`);
    text = await rowOf('U1').innerText();
    check('Sync now: complete learner shown "Complete", Moodle progress 100%, completion date "Not provided by Moodle"', sr?.status() === 200 && (await rowOf('U1').getAttribute('data-state')) === 'complete'
      && text.includes('Complete') && text.includes('100%') && text.includes('Not provided by Moodle') && text.includes('Moodle course 301'), text.replace(/\s+/g, ' ').slice(0, 200));
    text = await rowOf('U2').innerText();
    check('incomplete learner shown "Incomplete" with Moodle progress 35%', (await rowOf('U2').getAttribute('data-state')) === 'incomplete' && text.includes('35%'), text.replace(/\s+/g, ' ').slice(0, 200));
    text = await rowOf('U3').innerText();
    check('learner without a Moodle link shown "Unknown · No Moodle link", no percentage (never shown as a result)', (await rowOf('U3').getAttribute('data-state')) === 'unknown' && text.includes('No Moodle link')
      && text.includes('Not provided') && !/\d+%/.test(text), text.replace(/\s+/g, ' ').slice(0, 200));
    check('last successful sync shown; both links now "Verified"', (await page.locator('[data-testid="moodle-progress-last-success"]').innerText()) !== 'never'
      && (await page.locator('[data-testid="moodle-progress-link"][data-verify="verified"]').count()) === 2);
    check('the sync sent only the two read functions to Moodle', seen.slice(n0).every((s) => [F.users, F.userCourses].includes(s.fn)) && seen.slice(n0).length === 3, seen.slice(n0).map((s) => s.fn).join());

    // ---- filter
    resp = waitResp(page, (r) => r.url().includes('/api/lms/moodle/progress?state=complete'));
    await page.locator('#moodle-progress-filter').selectOption('complete');
    await resp;
    await page.waitForTimeout(800);
    const shown = await page.locator('[data-testid="moodle-progress-row"]').evaluateAll((els) => els.map((e) => e.getAttribute('data-state')));
    check('status filter "Complete" shows only the complete learner', shown.length === 1 && shown[0] === 'complete', shown.join());
    await page.locator('#moodle-progress-filter').selectOption('');
    await page.waitForTimeout(800);

    // ---- a failed sync keeps the previous results
    down = true;
    resp = waitResp(page, api('/api/lms/moodle/progress/sync', 'POST'), { timeout: 90000 });
    await page.getByRole('button', { name: 'Sync now' }).click();
    const fr = await resp;
    down = false;
    await page.locator('[data-testid="moodle-progress-sync-problem"]').waitFor({ timeout: 30000 });
    await settle(page);
    text = await rowOf('U1').innerText();
    check('Moodle unreachable: the failure is shown, and the learner still shows the previous result (Complete, 100%) with the error', fr?.status() === 200
      && (await page.locator('[data-testid="moodle-progress-sync-problem"]').innerText()).includes('failed') && (await rowOf('U1').getAttribute('data-state')) === 'complete'
      && text.includes('100%') && text.includes('The result shown is the previous one'), text.replace(/\s+/g, ' ').slice(0, 240));

    // ---- retention
    const ret = page.locator('[data-testid="moodle-progress-retention"]');
    await ret.getByLabel('Retention in days').fill('90');
    resp = waitResp(page, api('/api/lms/moodle/progress/settings', 'PUT'));
    await ret.getByRole('button', { name: 'Save retention' }).click();
    const rr = await resp;
    await settle(page);
    check('retention set to 90 days by the Super Admin', rr?.status() === 200 && sql('SELECT retention_days FROM lms_moodle_progress_settings') === '90' && (await ret.getByLabel('Retention in days').inputValue()) === '90');
    await inPage(page, 'PUT', '/api/lms/moodle/progress/settings', { retentionDays: 365 });

    // ---- remove a link
    const u2Link = page.locator('[data-testid="moodle-progress-link"][data-learner="L6UI-U2"]');
    await u2Link.getByRole('button', { name: 'Remove link' }).click();
    resp = waitResp(page, api('/api/lms/moodle/progress/links/', 'DELETE'));
    await u2Link.getByRole('button', { name: 'Remove', exact: true }).click();
    await resp;
    await settle(page);
    check("removing a link (confirmed) removes the learner's Moodle progress row", (await u2Link.count()) === 0 && (await rowOf('U2').count()) === 0 && sql(`SELECT COUNT(*) FROM lms_moodle_progress WHERE student_id = ${SID.U2}`) === '0');

    // ---- access history
    await page.locator('[data-testid="moodle-progress-access"] summary').click();
    text = await page.locator('[data-testid="moodle-progress-access"]').innerText();
    check('access history lists who viewed and synchronised learner progress', text.includes('Viewed Moodle learner progress') && text.includes('Synchronised Moodle learner progress'), text.slice(0, 200));

    // ---- other sections and the capability text
    await tabs.getByRole('tab', { name: 'Moodle LMS' }).click();
    await page.locator('[data-testid="moodle-analytics"]').waitFor({ timeout: 30000 });
    check('the Stage L3 "Moodle LMS" section still opens on its own', (await page.locator('[data-testid="moodle-progress"]').count()) === 0);
    await tabs.getByRole('tab', { name: 'Overview' }).click();
    await page.waitForTimeout(1500);
    check('switching to Overview shows the platform analytics again (filters back, Moodle sections gone)', (await page.locator('[data-testid="moodle-progress"]').count()) === 0
      && (await page.locator('[aria-label="Analytics filters"]').count()) === 1);
    await page.goto(`${BASE}/lms`, { waitUntil: 'domcontentloaded', timeout: 90000 });
    await page.getByRole('tab', { name: 'Moodle', exact: true }).waitFor({ timeout: 90000 });
    await page.getByRole('tab', { name: 'Moodle', exact: true }).click();
    await page.waitForSelector('#moodle-cap-course_enrolment', { timeout: 20000 });
    await settle(page);
    const capRow = page.locator('section[aria-labelledby="moodle-capabilities-title"] div.border-t').filter({ has: page.locator('#moodle-cap-course_enrolment') }).last();
    text = await capRow.innerText();
    check('the Course enrolment capability row mentions the read-only Moodle Progress use (L4/L5 wording kept)', text.includes('Analytics → Moodle Progress') && text.includes('Used read-only by LMS → Moodle courses')
      && text.includes("enrolment execution switch is on (LMS → Moodle enrolments; off by default)"), text.slice(0, 300));

    // ---- privacy and safety
    const html = await page.content();
    check('no learner email, Moodle name, username, last access or extra Moodle field in the page or any Moodle API response', !html.includes(DOMAIN) && apiBodies.every((b) => !b.includes(DOMAIN) && !b.includes(String(LASTACCESS)))
      && !MOODLE_PERSONAL.some((p) => html.includes(p) || apiBodies.some((b) => b.includes(p))));
    check('no token in the page or any Moodle API response', !html.includes(TOKEN) && apiBodies.every((b) => !b.includes(TOKEN)), `responses=${apiBodies.length}`);
    check('the browser never sent a request to Moodle (all Moodle traffic is server-side)', browserMoodleCalls.length === 0, browserMoodleCalls.join(','));
    check('no write function reached the fake Moodle (no account, enrolment or completion change)', !seen.some((s) => /create|update|delete|enrol_manual|unenrol|completion/.test(s.fn || '')));
    check('platform enrolments and their progress unchanged', sql("SELECT GROUP_CONCAT(CONCAT_WS(':', enrollment_code, status, progress) ORDER BY enrollment_code) FROM enrollments WHERE enrollment_code LIKE 'L6UIENR-%'") === enrolBefore);
    await ctx.close();

    // ---- Sales Agent: no Moodle Progress section, every progress route refused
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
    await ap.goto(`${BASE}/analytics?section=moodle-progress`, { waitUntil: 'domcontentloaded', timeout: 90000 });
    await settle(ap);
    await ap.waitForTimeout(2000);
    check('Sales Agent opening the Moodle Progress address gets no Moodle Progress tab or learner progress', (await ap.locator('[data-testid="moodle-progress"]').count()) === 0
      && (await ap.getByRole('tab', { name: 'Moodle Progress' }).count()) === 0 && (await ap.locator('[data-testid="moodle-progress-row"]').count()) === 0, ap.url());
    const st = [
      (await inPage(ap, 'GET', '/api/lms/moodle/progress')).status,
      (await inPage(ap, 'POST', '/api/lms/moodle/progress/sync')).status,
      (await inPage(ap, 'PUT', '/api/lms/moodle/progress/settings', { retentionDays: 30 })).status,
      (await inPage(ap, 'POST', '/api/lms/moodle/progress/links', { studentId: Number(SID.U3), moodleUserId: 99999 })).status,
      (await inPage(ap, 'DELETE', '/api/lms/moodle/progress/links/1')).status,
    ];
    check('Sales Agent session: learner progress, sync, retention and links all refused (403)', st.every((s) => s === 403), st.join(','));
    await actx.close();
  } catch (e) {
    check('browser run completed', false, e.message);
  } finally {
    await browser.close();
    try { sql('UPDATE lms_moodle_capabilities SET enabled = 0, enabled_at = NULL, enabled_by = NULL'); } catch { /* best effort */ }
    check('all five capabilities OFF at the end', sql('SELECT SUM(enabled) FROM lms_moodle_capabilities') === '0');
    try { resetState(); } catch (e) { console.error('reset failed: ' + e.message); }
    execFileSync(PHP, [FIXTURES, 'teardown'], { encoding: 'utf8', env: process.env });
    for (const s of sockets) s.destroy();
    moodle.close();
  }
  const out = process.env.MOODLE_L6_UI_RESULTS || path.join(ROOT, 'docs/architecture/phase-l6-moodle-progress-ui-results.json');
  fs.writeFileSync(out, JSON.stringify({ suite: 'Stage L6 Moodle progress browser test', base: BASE, ranAt: new Date().toISOString(), passed: pass, failed: fail, results }, null, 2));
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
