/**
 * Stage L3 — browser test of Moodle Analytics (Analytics → Moodle LMS) and the Moodle tab's "Reporting reports" card.
 *
 * Runs against the gateway test stack on a THROWAWAY database whose PHP API has LMS_INTEGRATION_ALLOWED=true and
 * reaches only the FAKE Moodle this script starts on 127.0.0.1 (no real Moodle). The KPI reporting capability is
 * switched on only in that throwaway database (Sync Now needs it) and switched off again at the end.
 *   BASE=http://127.0.0.1:3445 DB_DATABASE=tst_… APP_ENV=testing node scripts/test-moodle-analytics-ui-l3.cjs
 * A temporary Super Admin comes from scripts/security-fixtures.php (removed at the end). Tokens are made up here and
 * never printed. Writes docs/architecture/phase-l3-moodle-analytics-ui-results.json.
 */
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const { execFileSync } = require('node:child_process');

const DB = process.env.DB_DATABASE || '';
if (!/^tst_[a-z0-9_]+$/.test(DB) || /^tst_partner_platform/.test(DB)) { console.error('refusing: DB_DATABASE must be a throwaway tst_* test database'); process.exit(2); }
if ((process.env.APP_ENV || '') !== 'testing') { console.error('refusing: APP_ENV must be testing'); process.exit(2); }
const BASE = process.env.BASE || 'http://127.0.0.1:3445';
const PHP = process.env.TEST_PHP || 'C:/xampp/php/php.exe';
const MYSQL = process.env.MYSQL_BIN || 'C:/xampp/mysql/bin/mysql.exe';
const ROOT = path.resolve(__dirname, '..');
const FIXTURES = path.join(__dirname, 'security-fixtures.php');

let chromium = null;
for (const c of [process.env.PLAYWRIGHT_CORE, 'C:/xampp/htdocs/bestplants-react/node_modules/playwright-core', 'playwright-core'].filter(Boolean)) {
  try { ({ chromium } = require(c)); break; } catch { /* try the next */ }
}

const TOKEN = 'l3uiKpiToken0123456789abcdefABCDEF';
const PERSONAL = ['Nguyen Van A', 'a.learner@example.invalid', 'LMS Admin Person', 'lms.admin@lms.invalid'];
let pass = 0, fail = 0;
const results = [];
function check(name, ok, detail = '') {
  results.push({ name, result: ok ? 'PASS' : 'FAIL', detail: String(detail).slice(0, 300) });
  if (ok) { pass++; console.log('  PASS  ' + name); } else { fail++; console.log('  FAIL  ' + name + (detail ? '  -> ' + String(detail).slice(0, 300) : '')); }
}
const sql = (q) => execFileSync(MYSQL, ['-u', 'root', '-h', '127.0.0.1', '-N', '-B', DB, '-e', q], { encoding: 'utf8' }).trim();

// ------------------------------------------------------------------ fake Moodle (Moodle 5.0 answer structure)
const FNS = ['core_webservice_get_site_info', 'core_reportbuilder_list_reports', 'core_reportbuilder_retrieve_report'];
const USERS = 'core_user\\reportbuilder\\datasource\\users', COURSES = 'core_course\\reportbuilder\\datasource\\courses', PART = 'core_course\\reportbuilder\\datasource\\participants';
const VALUES = { 101: [USERS, 1250], 102: [USERS, 1200], 103: [USERS, 50], 104: [COURSES, 32], 105: [COURSES, 30], 106: [COURSES, 2], 107: [PART, 4800], 108: [PART, 0] };
const state = { listInsteadOfCount: false };
const seen = [];
let siteUrl = '';
const moodle = http.createServer((req, res) => {
  const chunks = [];
  req.on('data', (c) => chunks.push(c));
  req.on('end', () => {
    const form = new URLSearchParams(Buffer.concat(chunks).toString('utf8'));
    const token = form.get('wstoken'), fn = form.get('wsfunction');
    seen.push(fn);
    const json = (b) => { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(b)); };
    if (token !== TOKEN) return json({ exception: 'moodle_exception', errorcode: 'invalidtoken', message: 'Invalid token - token not found' });
    if (fn === 'core_webservice_get_site_info') {
      return json({ sitename: 'Fake TST LMS', siteurl: siteUrl, siteid: 1, username: 'ws_reports', userid: 201, userissiteadmin: false,
        release: '4.5.3 (Build: 20250303)', version: '2024100703', functions: FNS.map((name) => ({ name, version: '1' })) });
    }
    if (fn === 'core_reportbuilder_list_reports') return json({ reports: [], warnings: [] });
    if (fn === 'core_reportbuilder_retrieve_report') {
      const id = Number(form.get('reportid'));
      const v = VALUES[id];
      if (!v) return json({ exception: 'dml_missing_record_exception', errorcode: 'invalidrecord', message: 'not found' });
      const details = { id, name: `TST KPI ${id}`, source: v[0], type: 0, modifiedby: { id: 2, fullname: 'LMS Admin Person', email: 'lms.admin@lms.invalid' } };
      if (state.listInsteadOfCount && id === 101) {
        return json({ details, data: { headers: ['Full name', 'Email address'], rows: [{ columns: ['Nguyen Van A', 'a.learner@example.invalid'] }], totalrowcount: 1 }, warnings: [] });
      }
      return json({ details, data: { headers: ['Count'], rows: [{ columns: [v[1]] }], totalrowcount: 1 }, warnings: [] });
    }
    return json({ exception: 'webservice_access_exception', errorcode: 'accessexception', message: 'Access control exception' });
  });
});
const sockets = new Set();
moodle.on('connection', (s) => { sockets.add(s); s.on('close', () => sockets.delete(s)); });

// Never left pending: a rejected wait after an earlier failure must not crash the run before its teardown.
const waitResp = (page, pred, opts = {}) => page.waitForResponse(pred, { timeout: 30000, ...opts }).catch(() => null);
const settle = async (page) => { await page.waitForLoadState('networkidle', { timeout: 8000 }).catch(() => {}); await page.waitForTimeout(500); };
const card = (page, id) => page.locator(`section[aria-labelledby="${id}-title"]`);
const tile = (page, key) => page.locator(`[data-metric="${key}"]`);

(async () => {
  if (!chromium) { console.error('playwright-core not found'); process.exit(2); }
  console.log(`Stage L3 Moodle Analytics browser test against ${BASE}`);
  await new Promise((r) => moodle.listen(0, '127.0.0.1', r));
  const MP = moodle.address().port;
  const SITE = `http://127.0.0.1:${MP}/ok`;
  siteUrl = SITE;
  sql('DELETE FROM lms_moodle_settings');
  sql('UPDATE lms_moodle_capabilities SET enabled = 0, enabled_at = NULL, token_encrypted = NULL, token_last4 = NULL, last_test_at = NULL, last_test_ok = NULL, last_test_message = NULL, missing_functions = NULL, excess_functions = NULL, token_state = NULL, account_username = NULL, account_userid = NULL, account_is_admin = NULL, site_release = NULL, site_functions = NULL, last_test_errorcode = NULL, last_checks = NULL');
  sql('DELETE FROM lms_moodle_report_syncs');
  sql('UPDATE lms_moodle_report_metrics SET report_id = NULL, confirmed_at = NULL, confirmed_by = NULL');
  const fx = JSON.parse(execFileSync(PHP, [FIXTURES, 'sa'], { encoding: 'utf8', env: process.env }));
  const apiBodies = [];
  const browserMoodleCalls = [];
  const browser = await chromium.launch({ channel: 'msedge', headless: true });
  try {
    const page = await (await browser.newContext()).newPage();
    page.on('request', (r) => { if (r.url().includes(`:${MP}`) || /webservice\/rest/.test(r.url())) browserMoodleCalls.push(r.url()); });
    page.on('response', async (r) => { if (r.url().includes('/api/lms/moodle')) { try { apiBodies.push(await r.text()); } catch { /* gone */ } } });
    await page.goto(`${BASE}/admin`, { waitUntil: 'domcontentloaded', timeout: 90000 });
    await page.waitForSelector('#sa-email', { timeout: 90000 });
    await page.waitForLoadState('networkidle', { timeout: 45000 }).catch(() => {});
    await page.waitForTimeout(3000);
    await page.fill('#sa-email', fx.email);
    await page.fill('#sa-password', fx.password);
    await page.click('button[type="submit"]');
    await page.waitForURL(/\/dashboard/, { timeout: 30000 });

    // ---- Analytics → Moodle LMS before anything is set up
    await page.goto(`${BASE}/analytics`, { waitUntil: 'domcontentloaded', timeout: 90000 });
    const tabs = page.getByRole('tablist', { name: 'Analytics sections' });
    await tabs.getByRole('tab', { name: 'Moodle LMS' }).waitFor({ timeout: 90000 });
    await settle(page);
    const tabNames = await tabs.getByRole('tab').allInnerTexts();
    check('Super Admin analytics has a separate "Moodle LMS" tab next to the platform tabs', tabNames.includes('Moodle LMS') && tabNames.includes('Overview') && tabNames.includes('Revenue'), tabNames.join(','));
    await tabs.getByRole('tab', { name: 'Moodle LMS' }).click();
    await page.waitForSelector('[data-testid="moodle-analytics"]', { timeout: 30000 });
    await settle(page);
    const section = page.locator('[data-testid="moodle-analytics"]');
    let text = await section.innerText();
    check('section labelled "Source: Moodle LMS" and kept separate from platform figures', text.includes('Source: Moodle LMS') && text.includes('Kept separate from TST Platform'));
    check('no data yet: a clear "No Moodle figures yet" state (nothing estimated)', (await page.locator('[data-testid="moodle-no-data"]').count()) === 1 && text.includes('Nothing is estimated'));
    check('Sync Now is disabled while the KPI reporting capability is off, with the reason', await section.getByRole('button', { name: 'Sync Now' }).isDisabled() && text.includes('Switch on the KPI reporting capability'), text.slice(0, 300));
    check('the platform period filters are not shown in the Moodle section', (await page.locator('[aria-label="Analytics filters"]').count()) === 0);
    check('URL keeps the section (?section=moodle)', /section=moodle/.test(page.url()), page.url());

    // ---- set up: connection, capability test, switch on (Moodle tab)
    await page.goto(`${BASE}/lms`, { waitUntil: 'domcontentloaded', timeout: 90000 });
    await page.getByRole('tab', { name: 'Moodle', exact: true }).waitFor({ timeout: 90000 });
    await settle(page);
    await page.getByRole('tab', { name: 'Moodle', exact: true }).click();
    await page.waitForSelector('#moodle-baseUrl', { timeout: 20000 });
    await settle(page);
    const conn = card(page, 'moodle-connection');
    await page.fill('#moodle-baseUrl', SITE);
    await page.fill('#moodle-token', TOKEN);
    let w = waitResp(page, (r) => r.url().endsWith('/api/lms/moodle/connection') && r.request().method() === 'PUT');
    await conn.getByRole('button', { name: 'Save', exact: true }).click();
    await w;
    await page.waitForTimeout(1200);
    w = waitResp(page, (r) => r.url().endsWith('/api/lms/moodle/test') && r.request().method() === 'POST');
    await conn.getByRole('button', { name: 'Test connection' }).click();
    await w;
    await page.waitForTimeout(1200);
    const caps = card(page, 'moodle-capabilities');
    const kpiRow = caps.locator('div.border-t').filter({ has: page.locator('#moodle-cap-kpi_reporting') }).last();
    w = waitResp(page, (r) => r.url().endsWith('/api/lms/moodle/capabilities/kpi_reporting/test'));
    await kpiRow.getByRole('button', { name: 'Test', exact: true }).click();
    await w;
    await page.waitForTimeout(1500);
    w = waitResp(page, (r) => r.url().endsWith('/api/lms/moodle/capabilities/kpi_reporting') && r.request().method() === 'PUT');
    await page.locator('#moodle-cap-kpi_reporting').click();
    const sw = await w;
    await page.waitForTimeout(1200);
    check('KPI reporting switched on after its own passing test (throwaway DB only)', sw?.status() === 200 && (await page.locator('#moodle-cap-kpi_reporting').getAttribute('aria-checked')) === 'true', sw?.status());
    check('the capability row says it is used by Analytics → Moodle LMS', (await kpiRow.innerText()).includes('Used by Analytics → Moodle LMS'));

    // ---- Reporting reports card
    const rep = card(page, 'moodle-reporting');
    await rep.waitFor({ timeout: 20000 });
    const ids = { learners_total: 101, learners_active: 102, learners_suspended: 103, courses_total: 104, courses_active: 105, courses_inactive: 101, enrolments_total: 107, completions_total: 108 };
    for (const [k, v] of Object.entries(ids)) await page.fill(`#moodle-report-${k}`, String(v));
    w = waitResp(page, (r) => r.url().endsWith('/api/lms/moodle/reporting/reports') && r.request().method() === 'PUT');
    await rep.getByRole('button', { name: 'Save reports' }).click();
    let saved = await w;
    await page.waitForTimeout(800);
    check('the same report for two metrics is refused, with the reason under the field', saved?.status() === 422 && (await page.locator('#moodle-report-courses_inactive-help').innerText()).includes('already used'));
    await page.fill('#moodle-report-courses_inactive', '106');
    w = waitResp(page, (r) => r.url().endsWith('/api/lms/moodle/reporting/reports') && r.request().method() === 'PUT');
    await rep.getByRole('button', { name: 'Save reports' }).click();
    saved = await w;
    await page.waitForTimeout(1200);
    check('report IDs saved; nothing sent to Moodle by saving', saved?.status() === 200 && !seen.includes('core_reportbuilder_retrieve_report') && sql("SELECT report_id FROM lms_moodle_report_metrics WHERE metric = 'courses_inactive'") === '106');
    check('each metric shows its report source and definition', (await rep.innerText()).includes('Source: Users') && (await rep.innerText()).includes('Course participants'));

    // ---- Sync Now: values, zero vs unavailable, source and period
    await page.goto(`${BASE}/analytics?section=moodle`, { waitUntil: 'domcontentloaded', timeout: 90000 });
    await page.waitForSelector('[data-testid="moodle-analytics"]', { timeout: 60000 });
    await settle(page);
    w = waitResp(page, (r) => r.url().endsWith('/api/lms/moodle/reporting/sync') && r.request().method() === 'POST');
    await section.getByRole('button', { name: 'Sync Now' }).click();
    const s1 = await w;
    await page.waitForTimeout(1500);
    await settle(page);
    check('Sync Now succeeded through the platform API', s1?.status() === 200 && (await s1.json()).data.ok === true);
    check('learner totals shown: 1,250 registered / 1,200 active / 50 suspended', (await tile(page, 'learners_total').innerText()).includes('1,250') && (await tile(page, 'learners_active').innerText()).includes('1,200') && (await tile(page, 'learners_suspended').innerText()).includes('50'));
    check('course totals shown: 32 / 30 / 2; enrolments 4,800', (await tile(page, 'courses_total').innerText()).includes('32') && (await tile(page, 'courses_inactive').innerText()).includes('2') && (await tile(page, 'enrolments_total').innerText()).includes('4,800'));
    const comp = tile(page, 'completions_total');
    check('completions not confirmed: shown as "Unavailable / Not verified", not as 0', (await comp.getAttribute('data-status')) === 'not_verified' && (await comp.innerText()).includes('Unavailable') && (await comp.innerText()).includes('Not verified'), await comp.innerText());
    text = await section.innerText();
    check('last successful sync, reporting period and Moodle version shown', (await page.locator('[data-testid="moodle-last-success"]').innerText()) !== 'never' && text.includes('Totals as at') && text.includes('4.5.3'));
    check('consistency checks shown (learners add up)', (await page.locator('li[data-check="learners_add_up"]').getAttribute('data-status')) === 'pass');

    // confirm completions → 0 is shown as a real value
    await page.goto(`${BASE}/lms`, { waitUntil: 'domcontentloaded', timeout: 90000 });
    await page.getByRole('tab', { name: 'Moodle', exact: true }).waitFor({ timeout: 90000 });
    await settle(page);
    await page.getByRole('tab', { name: 'Moodle', exact: true }).click();
    await card(page, 'moodle-reporting').waitFor({ timeout: 20000 });
    await settle(page);
    await card(page, 'moodle-reporting').getByRole('checkbox').check();
    w = waitResp(page, (r) => r.url().endsWith('/api/lms/moodle/reporting/reports') && r.request().method() === 'PUT');
    await card(page, 'moodle-reporting').getByRole('button', { name: 'Save reports' }).click();
    await w;
    await page.waitForTimeout(800);
    await page.goto(`${BASE}/analytics?section=moodle`, { waitUntil: 'domcontentloaded', timeout: 90000 });
    await page.waitForSelector('[data-testid="moodle-analytics"]', { timeout: 60000 });
    await settle(page);
    w = waitResp(page, (r) => r.url().endsWith('/api/lms/moodle/reporting/sync') && r.request().method() === 'POST');
    await section.getByRole('button', { name: 'Sync Now' }).click();
    await w;
    await page.waitForTimeout(1500);
    await settle(page);
    check('zero value: confirmed completions show "0" (status ok), not "Unavailable"', (await comp.getAttribute('data-status')) === 'ok' && /\b0\b/.test(await comp.innerText()) && !(await comp.innerText()).includes('Unavailable'), await comp.innerText());

    // ---- a failed sync keeps the previous snapshot on show
    state.listInsteadOfCount = true;
    w = waitResp(page, (r) => r.url().endsWith('/api/lms/moodle/reporting/sync') && r.request().method() === 'POST');
    await section.getByRole('button', { name: 'Sync Now' }).click();
    const s3 = await w;
    await page.waitForTimeout(1500);
    await settle(page);
    const alert = page.locator('[data-testid="moodle-sync-failed"]');
    const alertText = (await alert.count()) ? await alert.innerText() : '';
    check('failed sync: clear error state ("The last Moodle sync failed") naming the rejected report', s3?.status() === 200 && alertText.includes('The last Moodle sync failed') && alertText.includes('report 101'), alertText.slice(0, 300));
    check('failed sync: the previous successful snapshot is still shown (1,250) and labelled as such', (await tile(page, 'learners_total').innerText()).includes('1,250') && alertText.includes('previous successful snapshot'));
    const html = await page.content();
    check('the learner name and email in the rejected report never reach the page or any API response', !PERSONAL.some((p) => html.includes(p)) && apiBodies.every((b) => !PERSONAL.some((p) => b.includes(p))));
    state.listInsteadOfCount = false;

    // ---- platform analytics untouched
    await page.getByRole('tablist', { name: 'Analytics sections' }).getByRole('tab', { name: 'Overview' }).click();
    await settle(page);
    check('switching back to Overview shows the platform analytics again (filters back, Moodle section gone)', (await page.locator('[data-testid="moodle-analytics"]').count()) === 0
      && (await page.locator('[aria-label="Analytics filters"]').count()) === 1 && !/section=moodle/.test(page.url()));

    // ---- the browser never talks to Moodle; never a token
    check('the browser never sent a request to Moodle (all Moodle traffic is server-side)', browserMoodleCalls.length === 0, browserMoodleCalls.join(','));
    check('no token in the page or any Moodle API response', !html.includes(TOKEN) && apiBodies.every((b) => !b.includes(TOKEN)), `responses=${apiBodies.length}`);
    check('only read-only calls reached the fake Moodle', seen.every((f) => FNS.includes(f)), [...new Set(seen)].join());
  } catch (e) {
    check('browser run completed', false, e.message);
  } finally {
    await browser.close();
    try { sql('UPDATE lms_moodle_capabilities SET enabled = 0, enabled_at = NULL, enabled_by = NULL'); } catch { /* best effort */ }
    check('all five capabilities OFF at the end', sql('SELECT SUM(enabled) FROM lms_moodle_capabilities') === '0');
    execFileSync(PHP, [FIXTURES, 'teardown'], { encoding: 'utf8', env: process.env });
    for (const s of sockets) s.destroy();
    moodle.close();
  }
  const out = path.join(ROOT, 'docs/architecture/phase-l3-moodle-analytics-ui-results.json');
  fs.writeFileSync(out, JSON.stringify({ suite: 'Stage L3 Moodle Analytics browser test', base: BASE, ranAt: new Date().toISOString(), passed: pass, failed: fail, results }, null, 2));
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
