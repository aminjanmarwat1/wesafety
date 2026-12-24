/**
 * Stage L5 — browser test of LMS → Moodle enrolments (Super Admin enrolment operations screen).
 *
 * Runs against the gateway test stack on a THROWAWAY database whose PHP API has LMS_INTEGRATION_ALLOWED=true and
 * reaches only the FAKE Moodle this script starts on 127.0.0.1 (no real Moodle). Run it twice:
 *   - stack with LMS_ENROLMENT_EXECUTION_ALLOWED unset (the default, OFF): the screen shows the switch OFF, requests can
 *     be prepared and validated, "Send to Moodle" is disabled and nothing reaches Moodle's enrol function;
 *   - stack with LMS_ENROLMENT_EXECUTION_ALLOWED=true, LMS_TIMEOUT_SECONDS=3, LMS_RECONCILE_DELAY_SECONDS=3 (throwaway
 *     stack only): the confirm dialog sends ONE request; a confirmed success shows ownership; a timeout shows the
 *     uncertain outcome and is reconciled from the screen.
 *   BASE=http://127.0.0.1:3447 DB_DATABASE=tst_… APP_ENV=testing node scripts/test-moodle-enrolment-ui-l5.cjs
 * Temporary Super Admin and Sales Agent accounts come from scripts/security-fixtures.php (removed at the end);
 * suite-owned platform courses, learners, orders and enrolments (L5UI-*) are removed at the end.
 * Writes docs/architecture/phase-l5-moodle-enrolment-ui-results.json, or …-ui-exec-results.json when the switch is on
 * (or MOODLE_L5_UI_RESULTS).
 */
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const { execFileSync } = require('node:child_process');

const DB = process.env.DB_DATABASE || '';
if (!/^tst_[a-z0-9_]+$/.test(DB) || /^tst_partner_platform/.test(DB)) { console.error('refusing: DB_DATABASE must be a throwaway tst_* test database'); process.exit(2); }
if ((process.env.APP_ENV || '') !== 'testing') { console.error('refusing: APP_ENV must be testing'); process.exit(2); }
const BASE = process.env.BASE || 'http://127.0.0.1:3447';
const PHP = process.env.TEST_PHP || 'C:/xampp/php/php.exe';
const MYSQL = process.env.MYSQL_BIN || 'C:/xampp/mysql/bin/mysql.exe';
const ROOT = path.resolve(__dirname, '..');
const FIXTURES = path.join(__dirname, 'security-fixtures.php');

let chromium = null;
for (const c of [process.env.PLAYWRIGHT_CORE, 'C:/xampp/htdocs/bestplants-react/node_modules/playwright-core', 'playwright-core'].filter(Boolean)) {
  try { ({ chromium } = require(c)); break; } catch { /* try the next */ }
}

const TOKEN = 'l5uiEnrolToken0123456789abcdefABCDEF';
const DOMAIN = '@l5ui-test.invalid';
const MOODLE_PERSONAL = ['Moodle Person', 'moodleuser', 'Service Account', 'service.account@lms.invalid'];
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
const CATALOGUE = { 1: course(1, { fullname: 'Fake TST LMS', format: 'site', categoryid: 0 }), 201: course(201, { fullname: 'NEBOSH IGC' }) };
const ROSTER = [81001, 81002, 81003].map((id) => ({ id, active: true }));
const U = { S1: 71501, S2: 71502, S3: 71503 };
const USERS = Object.fromEntries(Object.entries(U).map(([k, id]) => [id, { id, username: `moodleuser${id}`, fullname: `Moodle Person ${id}`, email: `l5ui.${k.toLowerCase()}${DOMAIN}`, suspended: false }]));
const PLAN = { [U.S1]: 'success', [U.S3]: 'timeout_applied' };
const seen = [];
let siteUrl = '';
const moodle = http.createServer((req, res) => {
  const chunks = [];
  req.on('data', (c) => chunks.push(c));
  req.on('end', () => {
    const form = new URLSearchParams(Buffer.concat(chunks).toString('utf8'));
    const token = form.get('wstoken'), fn = form.get('wsfunction');
    seen.push({ fn, keys: [...form.keys()], userid: form.get('enrolments[0][userid]') });
    const opts = {};
    for (let i = 0; form.has(`options[${i}][name]`); i++) opts[form.get(`options[${i}][name]`)] = form.get(`options[${i}][value]`);
    const json = (b) => { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(b)); };
    if (token !== TOKEN) return json({ exception: 'moodle_exception', errorcode: 'invalidtoken', message: 'Invalid token - token not found' });
    if (!FNS.includes(fn)) return json({ exception: 'webservice_access_exception', errorcode: 'accessexception', message: 'Access control exception' });
    if (fn === F.site) {
      return json({ sitename: 'Fake TST LMS', siteurl: siteUrl, siteid: 1, username: 'ws_enrol', firstname: 'Service', lastname: 'Account', fullname: 'Service Account',
        userid: 301, userissiteadmin: false, release: '4.5.3 (Build: 20250303)', version: '2024100703', email: 'service.account@lms.invalid', functions: FNS.map((name) => ({ name, version: '2024100700' })) });
    }
    if (fn === F.userCourses) return json([]);
    if (fn === F.courses) {
      if ((form.get('field') || '') === '') return json({ courses: Object.values(CATALOGUE), warnings: [] });
      const c = CATALOGUE[Number(form.get('value'))];
      return json({ courses: c ? [c] : [], warnings: [] });
    }
    if (fn === F.users) return json([Number(form.get('values[0]'))].map((id) => USERS[id]).filter(Boolean));
    if (fn === F.enrolled) {
      if (Number(form.get('courseid')) !== 201) return json({ exception: 'moodle_exception', errorcode: 'invalidrecord', message: "Can't find data record in database table course." });
      let list = [...ROSTER].sort((a, b) => a.id - b.id);
      if (opts.onlyactive === '1') list = list.filter((p) => p.active);
      const from = Number(opts.limitfrom || 0), num = Number(opts.limitnumber || 0);
      list = num > 0 ? list.slice(from, from + num) : list.slice(from);
      return json(list.map((p) => ({ id: p.id, fullname: 'Moodle Person ' + p.id })));
    }
    if (fn === F.enrol) {
      const uid = Number(form.get('enrolments[0][userid]'));
      const apply = () => { if (!ROSTER.some((p) => p.id === uid)) ROSTER.push({ id: uid, active: true }); };
      if (PLAN[uid] === 'success') { apply(); res.writeHead(200, { 'Content-Type': 'application/json' }); return res.end('null'); }
      if (PLAN[uid] === 'timeout_applied') { apply(); return undefined; }
      return json({ exception: 'moodle_exception', errorcode: 'unexpectedcall', message: 'The suite did not expect this enrolment' });
    }
    return json({ exception: 'moodle_exception', errorcode: 'unexpected', message: 'Unexpected function in this fake' });
  });
});
const sockets = new Set();
moodle.on('connection', (s) => { sockets.add(s); s.on('close', () => sockets.delete(s)); });

const waitResp = (page, pred, opts = {}) => page.waitForResponse(pred, { timeout: 60000, ...opts }).catch(() => null);
const settle = async (page) => { await page.waitForLoadState('networkidle', { timeout: 8000 }).catch(() => {}); await page.waitForTimeout(500); };
const card = (page, id) => page.locator(`section[aria-labelledby="${id}-title"]`);
const api = (suffix, method) => (r) => r.url().endsWith(suffix) && r.request().method() === method;
// The signed-in page calls the platform API itself (same cookies and CSRF header as the app).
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
  sql('DELETE FROM lms_moodle_enrolment_requests');
  sql('DELETE FROM lms_moodle_enrolment_ownership');
  sql("DELETE FROM lms_operations WHERE operation_key LIKE 'course_enrolment:moodle_enrol:%'");
  sql('UPDATE lms_moodle_enrolment_settings SET role_id = NULL, role_set_by = NULL, role_set_at = NULL');
  sql('DELETE FROM lms_moodle_settings');
  sql('UPDATE lms_moodle_capabilities SET enabled = 0, enabled_at = NULL, enabled_by = NULL, token_encrypted = NULL, token_last4 = NULL, token_updated_at = NULL, last_test_at = NULL, last_test_ok = NULL, last_test_message = NULL, missing_functions = NULL, excess_functions = NULL, token_state = NULL, account_username = NULL, account_userid = NULL, account_is_admin = NULL, site_release = NULL, site_functions = NULL, last_test_errorcode = NULL, last_checks = NULL');
  sql('DELETE FROM lms_moodle_course_map');
  sql('DELETE FROM lms_moodle_courses');
  sql('UPDATE lms_moodle_course_settings SET visibility_confirmed_at = NULL, visibility_confirmed_by = NULL, visibility_site_url = NULL, visibility_token_ref = NULL, catalogue_refreshed_at = NULL, catalogue_refresh_ok = NULL, catalogue_message = NULL, catalogue_success_at = NULL, catalogue_courses = NULL');
  sql("DELETE FROM enrollments WHERE enrollment_code LIKE 'L5UIENR-%'");
  sql("DELETE oi FROM order_items oi JOIN orders o ON o.id = oi.order_id WHERE o.order_number LIKE 'L5UIORD-%'");
  sql("DELETE FROM orders WHERE order_number LIKE 'L5UIORD-%'");
  sql("DELETE FROM students WHERE student_code LIKE 'L5UI-%'");
  sql("DELETE FROM courses WHERE code LIKE 'L5UI-%'");
}

(async () => {
  if (!chromium) { console.error('playwright-core not found'); process.exit(2); }
  console.log(`Stage L5 Moodle enrolments browser test against ${BASE}`);
  await new Promise((r) => moodle.listen(0, '127.0.0.1', r));
  const MP = moodle.address().port;
  const SITE = `http://127.0.0.1:${MP}/ok`;
  siteUrl = SITE;
  resetState();
  sql("INSERT INTO courses (uuid, code, title, slug, status) VALUES (UUID(), 'L5UI-1', 'NEBOSH IGC (L5 UI test)', 'l5ui-1', 'published')");
  const PC = sql("SELECT id FROM courses WHERE code = 'L5UI-1'");
  const E = {};
  for (const [k, paid] of [['S1', true], ['S2', false], ['S3', true]]) {
    sql(`INSERT INTO students (student_code, full_name, email, status) VALUES ('L5UI-${k}', 'L5 UI Learner ${k}', 'l5ui.${k.toLowerCase()}${DOMAIN}', 'active')`);
    const sid = sql(`SELECT id FROM students WHERE student_code = 'L5UI-${k}'`);
    sql(`INSERT INTO orders (uuid, order_number, student_id, status, payment_status, placed_at, total) VALUES (UUID(), 'L5UIORD-${k}', ${sid}, '${paid ? 'confirmed' : 'pending'}', '${paid ? 'paid' : 'unpaid'}', UTC_TIMESTAMP(), 100)`);
    const oid = sql(`SELECT id FROM orders WHERE order_number = 'L5UIORD-${k}'`);
    sql(`INSERT INTO order_items (order_id, course_id, unit_price, total) VALUES (${oid}, ${PC}, 100, 100)`);
    const item = sql(`SELECT id FROM order_items WHERE order_id = ${oid}`);
    sql(`INSERT INTO enrollments (uuid, enrollment_code, student_id, course_id, order_item_id, status, source, enrolled_at) VALUES (UUID(), 'L5UIENR-${k}', ${sid}, ${PC}, ${item}, 'active', 'order', UTC_TIMESTAMP())`);
    E[k] = sql(`SELECT id FROM enrollments WHERE enrollment_code = 'L5UIENR-${k}'`);
  }
  const ordersBefore = sql("SELECT GROUP_CONCAT(CONCAT_WS(':', o.id, o.status, o.payment_status, o.total, e.status) ORDER BY o.id) FROM orders o JOIN order_items oi ON oi.order_id = o.id JOIN enrollments e ON e.order_item_id = oi.id WHERE o.order_number LIKE 'L5UIORD-%'");
  const fx = JSON.parse(execFileSync(PHP, [FIXTURES, 'logins'], { encoding: 'utf8', env: process.env }));
  const apiBodies = [];
  const browserMoodleCalls = [];
  let executionOn = null;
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
    await page.goto(`${BASE}/lms`, { waitUntil: 'domcontentloaded', timeout: 90000 });
    await page.getByRole('tab', { name: 'Moodle enrolments', exact: true }).waitFor({ timeout: 90000 });
    await settle(page);

    // ---- Moodle set-up through the platform API (the L4 browser test covers these screens); fake Moodle only
    const setup = [
      await inPage(page, 'PUT', '/api/lms/moodle/connection', { baseUrl: SITE, token: TOKEN }),
      await inPage(page, 'POST', '/api/lms/moodle/test'),
      await inPage(page, 'POST', '/api/lms/moodle/capabilities/course_enrolment/test'),
      await inPage(page, 'PUT', '/api/lms/moodle/capabilities/course_enrolment', { enabled: true }),
      await inPage(page, 'POST', '/api/lms/moodle/courses/catalogue/refresh'),
      await inPage(page, 'POST', '/api/lms/moodle/courses/mappings', { platformCourseId: Number(PC), moodleCourseId: 201 }),
      await inPage(page, 'PUT', '/api/lms/moodle/courses/inspection', { participantVisibilityConfirmed: true }),
    ];
    check('set-up through the platform API: connection, Course enrolment switched on after its test, catalogue, mapping, visibility (throwaway DB only)',
      setup.every((x) => x.status === 200 || x.status === 201) && setup[1].json?.data?.ok === true && setup[2].json?.data?.ok === true, setup.map((x) => x.status).join());

    const tabNames = await page.getByRole('tab').allInnerTexts();
    check('Super Admin LMS page has a separate "Moodle enrolments" tab next to "Moodle" and "Moodle courses"', ['Moodle', 'Moodle courses', 'Moodle enrolments'].every((t) => tabNames.filter((x) => x === t).length === 1), tabNames.join(','));
    await page.getByRole('tab', { name: 'Moodle enrolments', exact: true }).click();
    await page.waitForSelector('[data-testid="moodle-enrolment-banner"]', { timeout: 30000 });
    await settle(page);
    const banner = page.locator('[data-testid="moodle-enrolment-banner"]');
    executionOn = (await banner.getAttribute('data-execution')) === 'on';
    let text = await banner.innerText();
    console.log(`  (server enrolment execution switch: ${executionOn ? 'ON — throwaway stack' : 'OFF — default'})`);
    check(executionOn ? 'banner: execution ON is shown (read from the server), with the never-retried statement' : 'banner: execution OFF by default, it cannot be changed on this screen, nothing is sent to the enrol function',
      executionOn ? text.includes('Enrolment execution: ON') && text.includes('never retried automatically')
        : text.includes('Enrolment execution: OFF') && text.includes("can't be changed here") && text.includes('Requests can be prepared and validated'), text.slice(0, 300));
    check('banner: LMS traffic allowed, Course enrolment ready, recent connection test, role not set; no account or enrolment changes promised', text.includes('LMS traffic allowed') && text.includes('Course enrolment: ready')
      && text.includes('Connection test: recent pass') && text.includes('Role ID not set') && text.includes('Moodle accounts are never created'), text.slice(0, 400));
    check('no control on the screen can change the execution switch', (await page.locator('[data-testid="moodle-enrolment-banner"] button, [data-testid="moodle-enrolment-banner"] [role="switch"]').count()) === 0);

    // ---- role
    const roleCard = card(page, 'moodle-enrolment-role');
    await page.fill('#moodle-enrolment-role-id', 'student');
    await roleCard.getByRole('button', { name: 'Save role ID' }).click();
    await page.waitForTimeout(400);
    check('role ID: an invalid value is refused in the form with the reason under the field', (await page.locator('#moodle-enrolment-role-help').innerText()).includes('Enter the Moodle role ID'));
    await page.fill('#moodle-enrolment-role-id', '5');
    let w = waitResp(page, api('/api/lms/moodle/enrolments/settings', 'PUT'));
    await roleCard.getByRole('button', { name: 'Save role ID' }).click();
    let resp = await w;
    await page.waitForFunction(() => document.querySelector('#moodle-enrolment-role-help')?.textContent?.includes('Set by'), null, { timeout: 15000 }).catch(() => {});
    check('role ID 5 saved by the Super Admin (who and when shown)', resp?.status() === 200 && (await page.locator('#moodle-enrolment-role-help').innerText()).includes('Set by') && (await banner.innerText()).includes('Role ID 5'));

    // ---- prepare
    const prepareCard = card(page, 'moodle-enrolment-prepare');
    const prepareOne = async (eid, uid) => {
      await page.selectOption('#moodle-enrolment-enrollment', String(eid));
      await page.fill('#moodle-enrolment-user', String(uid));
      const wr = waitResp(page, api('/api/lms/moodle/enrolments', 'POST'));
      await prepareCard.getByRole('button', { name: 'Prepare request' }).click();
      const r = await wr;
      let j = null; try { j = await r?.json(); } catch { /* none */ }
      // The form clears the Moodle user ID once the list has refreshed: wait for that before the next entry.
      await page.waitForFunction(() => document.querySelector('#moodle-enrolment-user')?.value === '', null, { timeout: 20000 }).catch(() => {});
      await page.waitForTimeout(300);
      return { status: r?.status(), id: j?.data?.request?.id, opId: j?.data?.request?.operationId };
    };
    const options = await page.locator('#moodle-enrolment-enrollment option').allInnerTexts();
    check('the enrolment list offers the active platform enrolments of the mapped course, with learner, course, Moodle course and order', options.some((o) => o.includes('L5UIENR-S1') && o.includes('L5 UI Learner S1') && o.includes('Moodle 201') && o.includes('L5UIORD-S1')), options.slice(0, 4).join(' | '));
    await prepareCard.getByRole('button', { name: 'Prepare request' }).click();
    await page.waitForTimeout(400);
    check('preparing without choices is refused in the form', (await page.locator('#moodle-enrolment-enrollment-help').innerText()).includes('Choose a platform enrolment'));
    const n0 = seen.length;
    const p1 = await prepareOne(E.S1, U.S1);
    const p2 = await prepareOne(E.S2, U.S2);
    const p3 = await prepareOne(E.S3, U.S3);
    const row = (id) => page.locator(`[data-testid="moodle-enrolment-row-${id}"]`);
    await row(p3.id).waitFor({ timeout: 20000 }).catch(() => {});
    check('three requests prepared: rows show "Pending validation", the operation ID and the order; nothing sent to Moodle', [p1, p2, p3].every((p) => p.status === 201 && p.id)
      && (await row(p1.id).getAttribute('data-state')) === 'pending' && (await row(p1.id).innerText()).includes('Pending validation') && (await row(p1.id).innerText()).includes(p1.opId)
      && (await row(p1.id).innerText()).includes('L5UIORD-S1') && seen.length === n0, JSON.stringify([p1.status, p2.status, p3.status]));
    const again = await prepareOne(E.S1, U.S1);
    check('preparing the same enrolment again returns the same request (same operation ID)', again.status === 200 && again.id === p1.id && again.opId === p1.opId);

    // ---- validate
    const validate = async (id, state) => {
      const wr = waitResp(page, (r) => r.url().endsWith(`/api/lms/moodle/enrolments/${id}/validate`));
      await row(id).getByRole('button', { name: 'Validate' }).click();
      const r = await wr;
      await page.waitForSelector(`[data-testid="moodle-enrolment-row-${id}"][data-state="${state}"]`, { timeout: 30000 }).catch(() => {});
      return r?.status();
    };
    for (const p of [p1, p3]) await validate(p.id, 'ready');
    await validate(p2.id, 'blocked');
    check('valid requests: every check passed — "Ready"', (await row(p1.id).getAttribute('data-state')) === 'ready' && (await row(p3.id).getAttribute('data-state')) === 'ready' && (await row(p1.id).innerText()).includes('Ready'));
    text = await row(p2.id).innerText();
    check('unpaid order: "Blocked" with the reason in the row', (await row(p2.id).getAttribute('data-state')) === 'blocked' && text.includes('Platform learner, enrolment and order') && /not confirmed|not fully paid/.test(text), text.slice(0, 300));
    await row(p1.id).getByRole('button', { name: 'Details' }).click();
    await page.locator(`[data-testid="moodle-enrolment-checks-${p1.id}"]`).waitFor({ timeout: 10000 }).catch(() => {});
    const checksText = await page.locator(`[data-testid="moodle-enrolment-checks-${p1.id}"]`).innerText().catch(() => '');
    const histText = await page.locator(`[data-testid="moodle-enrolment-history-${p1.id}"]`).innerText().catch(() => '');
    check('details: every mandatory check listed as PASS (including the verified NOT_FOUND inspection); audit history with who and when', ['Moodle connection test', 'Course mapping', 'Duplicates', 'Moodle account', 'Existing Moodle enrolment'].every((l) => checksText.includes(l))
      && !/FAIL|SKIP/.test(checksText) && histText.includes('prepared') && histText.includes('validated'), checksText.slice(0, 300));
    await row(p1.id).getByRole('button', { name: 'Hide' }).click();

    if (!executionOn) {
      // ---- switch OFF: nothing can be sent
      const send = row(p1.id).getByRole('button', { name: 'Send to Moodle' });
      check('execution OFF: "Send to Moodle" is disabled and says why', (await send.isDisabled()) && /switch is off/.test((await send.getAttribute('title')) || ''));
      const forced = await inPage(page, 'POST', `/api/lms/moodle/enrolments/${p1.id}/execute`);
      check('execution OFF: a direct execute request is refused (409 execution_off); the request stays "Ready"', forced.status === 409 && forced.json?.code === 'execution_off' && sql(`SELECT state FROM lms_moodle_enrolment_requests WHERE id = ${p1.id}`) === 'ready');
      check('execution OFF: Moodle\'s enrol function never called', !seen.some((s) => s.fn === F.enrol));
    } else {
      // ---- switch ON (throwaway stack): confirm dialog, one request, outcome shown
      await row(p1.id).getByRole('button', { name: 'Send to Moodle' }).click();
      const dlg = page.getByRole('alertdialog').or(page.getByRole('dialog'));
      await dlg.first().waitFor({ timeout: 10000 }).catch(() => {});
      const dlgText = await dlg.first().innerText().catch(() => '');
      check('Send to Moodle asks for confirmation, naming the request, Moodle course and user, and the no-retry rule', dlgText.includes(`Request #${p1.id}`) && dlgText.includes('Moodle course 201') && dlgText.includes('never retried automatically'), dlgText.slice(0, 300));
      w = waitResp(page, (r) => r.url().endsWith(`/api/lms/moodle/enrolments/${p1.id}/execute`));
      await page.getByRole('button', { name: 'Send one enrolment request' }).click();
      resp = await w;
      await page.waitForSelector(`[data-testid="moodle-enrolment-row-${p1.id}"][data-state="succeeded"]`, { timeout: 30000 }).catch(() => {});
      await page.getByRole('alertdialog').waitFor({ state: 'detached', timeout: 20000 }).catch(() => {});
      text = await row(p1.id).innerText();
      const enrols = seen.filter((s) => s.fn === F.enrol);
      check('confirmed success: row shows "Enrolled (confirmed)"; exactly one enrol request with roleid/userid/courseid only', resp?.status() === 200 && text.includes('Enrolled (confirmed)') && enrols.length === 1
        && enrols[0].userid === String(U.S1) && enrols[0].keys.filter((k) => k.startsWith('enrolments')).length === 3, text.slice(0, 200));
      // The screen opens the request's details after sending.
      await page.locator(`[data-testid="moodle-enrolment-history-${p1.id}"]`).waitFor({ timeout: 10000 }).catch(() => {});
      const det = await page.locator(`[data-testid="moodle-enrolment-history-${p1.id}"]`).locator('xpath=..').innerText().catch(() => '');
      check('details: ownership recorded after the confirmed success; history shows submitted, succeeded, ownership recorded', /Recorded \(#\d+\)/.test(det) && det.includes('submitted') && det.includes('ownership recorded'), det.slice(0, 300));
      check('a confirmed request offers no Validate or Send button', (await row(p1.id).getByRole('button', { name: 'Send to Moodle' }).count()) === 0 && (await row(p1.id).getByRole('button', { name: 'Validate' }).count()) === 0);
      // timeout -> uncertain -> reconcile
      await row(p3.id).getByRole('button', { name: 'Send to Moodle' }).click();
      w = waitResp(page, (r) => r.url().endsWith(`/api/lms/moodle/enrolments/${p3.id}/execute`));
      await page.getByRole('button', { name: 'Send one enrolment request' }).click();
      resp = await w;
      await page.waitForSelector(`[data-testid="moodle-enrolment-row-${p3.id}"][data-state="uncertain"]`, { timeout: 30000 }).catch(() => {});
      // The confirm dialog stays open until the list has refreshed; read the row once it has closed.
      await page.getByRole('alertdialog').waitFor({ state: 'detached', timeout: 20000 }).catch(() => {});
      await row(p3.id).getByRole('button', { name: 'Reconcile' }).waitFor({ timeout: 20000 }).catch(() => {});
      text = await row(p3.id).innerText();
      check('timeout after sending: row shows "Uncertain: reconcile", a Reconcile button and the earliest time; no Send button (never retried)', text.includes('Uncertain: reconcile') && text.includes('Not before')
        && (await row(p3.id).getByRole('button', { name: 'Reconcile' }).count()) === 1 && (await row(p3.id).getByRole('button', { name: 'Send to Moodle' }).count()) === 0, text.slice(0, 300));
      await page.locator('select[aria-label="Filter by state"]').selectOption('attention');
      await page.waitForTimeout(1500);
      const attentionRows = await page.locator('[data-testid^="moodle-enrolment-row-"]').count();
      check('filter "Needs reconciliation" shows only the uncertain request', attentionRows === 1 && (await row(p3.id).count()) === 1, attentionRows);
      await page.waitForTimeout(7000); // LMS_TIMEOUT_SECONDS (3) + LMS_RECONCILE_DELAY_SECONDS (3) after the attempt started
      w = waitResp(page, (r) => r.url().endsWith(`/api/lms/moodle/enrolments/${p3.id}/reconcile`));
      await row(p3.id).getByRole('button', { name: 'Reconcile' }).click();
      resp = await w;
      await page.locator('select[aria-label="Filter by state"]').selectOption('');
      await page.waitForSelector(`[data-testid="moodle-enrolment-row-${p3.id}"][data-state="reconciled_enrolled"]`, { timeout: 30000 }).catch(() => {});
      text = await row(p3.id).innerText().catch(() => '');
      check('reconciled from the screen: "Enrolled (origin unconfirmed)", not recorded as platform-created; still one request for that learner', resp?.status() === 200 && text.includes('Enrolled (origin unconfirmed)')
        && seen.filter((s) => s.fn === F.enrol && s.userid === String(U.S3)).length === 1 && sql(`SELECT COUNT(*) FROM lms_moodle_enrolment_ownership o JOIN lms_moodle_enrolment_requests r ON r.operation_key = o.operation_key WHERE r.id = ${p3.id}`) === '0', text.slice(0, 200));
    }

    // ---- filter, capability text, privacy
    await page.locator('select[aria-label="Filter by state"]').selectOption('blocked');
    await page.waitForTimeout(1500);
    const blockedRows = await page.locator('[data-testid^="moodle-enrolment-row-"]').count();
    check('filter "Blocked" shows only the blocked request', blockedRows === 1 && (await row(p2.id).count()) === 1, blockedRows);
    await page.locator('select[aria-label="Filter by state"]').selectOption('');
    await page.getByRole('tab', { name: 'Moodle', exact: true }).click();
    await page.waitForSelector('#moodle-cap-course_enrolment', { timeout: 20000 });
    await settle(page);
    const capRow = card(page, 'moodle-capabilities').locator('div.border-t').filter({ has: page.locator('#moodle-cap-course_enrolment') }).last();
    text = await capRow.innerText();
    check('the Course enrolment capability row says enrolment happens only through the server switch (L4 wording kept)', text.includes('Used read-only by LMS → Moodle courses') && text.includes('Nothing enrols')
      && text.includes("enrolment execution switch is on (LMS → Moodle enrolments; off by default)"), text.slice(0, 300));
    const html = await page.content();
    check('no learner email, Moodle name, Moodle username or service-account detail in the page or any Moodle API response', !html.includes(DOMAIN) && apiBodies.every((b) => !b.includes(DOMAIN))
      && !MOODLE_PERSONAL.some((p) => html.includes(p) || apiBodies.some((b) => b.includes(p))));
    check('no token in the page or any Moodle API response', !html.includes(TOKEN) && apiBodies.every((b) => !b.includes(TOKEN)), `responses=${apiBodies.length}`);
    check('the browser never sent a request to Moodle (all Moodle traffic is server-side)', browserMoodleCalls.length === 0, browserMoodleCalls.join(','));
    check('no account, unenrolment or other write function reached the fake Moodle', !seen.some((s) => /create_users|update_users|delete_users|unenrol/.test(s.fn || ''))
      && seen.filter((s) => s.fn === F.enrol).length === (executionOn ? 2 : 0));
    check('platform orders and enrolments unchanged (no refund, cancellation or change)', sql("SELECT GROUP_CONCAT(CONCAT_WS(':', o.id, o.status, o.payment_status, o.total, e.status) ORDER BY o.id) FROM orders o JOIN order_items oi ON oi.order_id = o.id JOIN enrollments e ON e.order_item_id = oi.id WHERE o.order_number LIKE 'L5UIORD-%'") === ordersBefore);
    await ctx.close();

    // ---- Sales Agent: no tab, no global enrolment operations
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
    check('Sales Agent opening /lms gets no Moodle enrolments tab or operations screen', (await ap.locator('[data-testid="moodle-enrolment-banner"]').count()) === 0
      && (await ap.getByRole('tab', { name: 'Moodle enrolments' }).count()) === 0 && (await ap.locator('[data-testid="moodle-enrolment-table"]').count()) === 0, ap.url());
    const st = [
      (await inPage(ap, 'GET', '/api/lms/moodle/enrolments')).status,
      (await inPage(ap, 'POST', '/api/lms/moodle/enrolments', { enrollmentId: Number(E.S1), moodleUserId: U.S1 })).status,
      (await inPage(ap, 'POST', `/api/lms/moodle/enrolments/${p1.id}/execute`)).status,
      (await inPage(ap, 'POST', `/api/lms/moodle/enrolments/${p2.id}/reconcile`)).status,
      (await inPage(ap, 'PUT', '/api/lms/moodle/enrolments/settings', { roleId: 9 })).status,
      (await inPage(ap, 'GET', '/api/lms/log')).status,
    ];
    check('Sales Agent session: enrolment operations, prepare, execute, reconcile, settings and the LMS log all refused (403)', st.every((s) => s === 403), st.join(','));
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
  const out = process.env.MOODLE_L5_UI_RESULTS || path.join(ROOT, `docs/architecture/phase-l5-moodle-enrolment-ui${executionOn ? '-exec' : ''}-results.json`);
  fs.writeFileSync(out, JSON.stringify({ suite: 'Stage L5 Moodle enrolments browser test', base: BASE, executionSwitch: executionOn ? 'on (throwaway stack)' : 'off (default)', ranAt: new Date().toISOString(), passed: pass, failed: fail, results }, null, 2));
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
