/**
 * Stage L2 — browser test of the Super Admin Moodle tab's verification panel (connection status, token status,
 * service-account identity, Moodle version, available functions, named checks, capability checks, and the
 * "Authentication failed" / "Insufficient permissions" messages).
 *
 * Runs against the gateway test stack on a THROWAWAY database whose PHP API has LMS_INTEGRATION_ALLOWED=true and
 * reaches only the FAKE Moodle this script starts on 127.0.0.1 (no real Moodle). No capability is switched on.
 *   BASE=http://127.0.0.1:3444 DB_DATABASE=tst_… APP_ENV=testing node scripts/test-moodle-ui-l2.cjs
 * A temporary Super Admin comes from scripts/security-fixtures.php (removed at the end). Tokens are made up here and
 * never printed. Writes docs/architecture/phase-l2-moodle-ui-results.json.
 */
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const { execFileSync } = require('node:child_process');

const DB = process.env.DB_DATABASE || '';
if (!/^tst_[a-z0-9_]+$/.test(DB) || /^tst_partner_platform/.test(DB)) { console.error('refusing: DB_DATABASE must be a throwaway tst_* test database'); process.exit(2); }
if ((process.env.APP_ENV || '') !== 'testing') { console.error('refusing: APP_ENV must be testing'); process.exit(2); }
const BASE = process.env.BASE || 'http://127.0.0.1:3444';
const PHP = process.env.TEST_PHP || 'C:/xampp/php/php.exe';
const MYSQL = process.env.MYSQL_BIN || 'C:/xampp/mysql/bin/mysql.exe';
const ROOT = path.resolve(__dirname, '..');
const FIXTURES = path.join(__dirname, 'security-fixtures.php');

let chromium = null;
for (const c of [process.env.PLAYWRIGHT_CORE, 'C:/xampp/htdocs/bestplants-react/node_modules/playwright-core', 'playwright-core'].filter(Boolean)) {
  try { ({ chromium } = require(c)); break; } catch { /* try the next */ }
}

const VALID = 'l2uiValidToken0123456789abcdefABCD';
const NOPERM = 'l2uiNoPermToken0123456789abcdefABC';
const REVOKED = 'l2uiRevokedToken0123456789abcdefAB';
const SECRETS = [VALID, NOPERM, REVOKED];
let pass = 0, fail = 0;
const results = [];
function check(name, ok, detail = '') {
  results.push({ name, result: ok ? 'PASS' : 'FAIL', detail: String(detail).slice(0, 300) });
  if (ok) { pass++; console.log('  PASS  ' + name); } else { fail++; console.log('  FAIL  ' + name + (detail ? '  -> ' + String(detail).slice(0, 300) : '')); }
}
const sql = (q) => execFileSync(MYSQL, ['-u', 'root', '-h', '127.0.0.1', '-N', '-B', DB, '-e', q], { encoding: 'utf8' }).trim();

// ------------------------------------------------------------------ fake Moodle
const FNS = ['core_webservice_get_site_info', 'core_user_get_users_by_field', 'core_reportbuilder_list_reports', 'core_reportbuilder_retrieve_report'];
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
    if (token !== VALID && token !== NOPERM) return json({ exception: 'moodle_exception', errorcode: 'invalidtoken', message: 'Invalid token - token not found' });
    if (fn === 'core_webservice_get_site_info') {
      return json({ sitename: 'Fake TST LMS', siteurl: siteUrl, siteid: 1, username: token === VALID ? 'ws_platform' : 'ws_reports', userid: token === VALID ? 101 : 102,
        userissiteadmin: false, release: '4.5.3 (Build: 20250303)', version: '2024100703', functions: FNS.map((name) => ({ name, version: '1' })) });
    }
    if (fn === 'core_reportbuilder_list_reports') return token === NOPERM
      ? json({ exception: 'required_capability_exception', errorcode: 'nopermissions', message: 'Sorry, but you do not currently have permissions to do that (View custom reports).' })
      : json({ reports: [], warnings: [] });
    if (fn === 'core_user_get_users_by_field') return json([]);
    return json({ exception: 'webservice_access_exception', errorcode: 'accessexception', message: 'Access control exception' });
  });
});
const sockets = new Set();
moodle.on('connection', (s) => { sockets.add(s); s.on('close', () => sockets.delete(s)); });

// Never left pending: a rejected wait after an earlier failure must not crash the run before its teardown.
const waitResp = (page, pred, opts = {}) => page.waitForResponse(pred, { timeout: 30000, ...opts }).catch(() => null);
const settle = async (page) => { await page.waitForLoadState('networkidle', { timeout: 8000 }).catch(() => {}); await page.waitForTimeout(500); };
const card = (page, id) => page.locator(`section[aria-labelledby="${id}-title"]`);

(async () => {
  if (!chromium) { console.error('playwright-core not found'); process.exit(2); }
  console.log(`Stage L2 Moodle verification panel browser test against ${BASE}`);
  await new Promise((r) => moodle.listen(0, '127.0.0.1', r));
  const SITE = `http://127.0.0.1:${moodle.address().port}/ok`;
  siteUrl = SITE;
  sql('DELETE FROM lms_moodle_settings');
  sql('UPDATE lms_moodle_capabilities SET enabled = 0, enabled_at = NULL, token_encrypted = NULL, token_last4 = NULL, last_test_at = NULL, last_test_ok = NULL, last_test_message = NULL, missing_functions = NULL, excess_functions = NULL, token_state = NULL, account_username = NULL, account_userid = NULL, account_is_admin = NULL, site_release = NULL, site_functions = NULL, last_test_errorcode = NULL, last_checks = NULL');
  const fx = JSON.parse(execFileSync(PHP, [FIXTURES, 'sa'], { encoding: 'utf8', env: process.env }));
  const apiBodies = [];
  const browser = await chromium.launch({ channel: 'msedge', headless: true });
  try {
    const page = await (await browser.newContext()).newPage();
    page.on('response', async (r) => { if (r.url().includes('/api/lms/moodle')) { try { apiBodies.push(await r.text()); } catch { /* gone */ } } });
    await page.goto(`${BASE}/admin`, { waitUntil: 'domcontentloaded', timeout: 90000 });
    await page.waitForSelector('#sa-email', { timeout: 90000 });
    await page.waitForLoadState('networkidle', { timeout: 45000 }).catch(() => {});
    await page.waitForTimeout(3000);
    await page.fill('#sa-email', fx.email);
    await page.fill('#sa-password', fx.password);
    await page.click('button[type="submit"]');
    await page.waitForURL(/\/dashboard/, { timeout: 30000 });
    await page.goto(`${BASE}/lms`, { waitUntil: 'domcontentloaded', timeout: 90000 });
    await page.getByRole('tab', { name: 'Moodle', exact: true }).waitFor({ timeout: 90000 });
    await settle(page);
    await page.getByRole('tab', { name: 'Moodle', exact: true }).click();
    await page.waitForSelector('#moodle-baseUrl', { timeout: 20000 });
    await settle(page);
    const conn = card(page, 'moodle-connection');
    check('LMS traffic allowed on this test server (no "not allowed" banner)', !(await page.locator('main').innerText()).includes('LMS traffic is not allowed'));

    // ---- valid token: verification panel
    await page.fill('#moodle-baseUrl', SITE);
    await page.fill('#moodle-token', VALID);
    await page.fill('#moodle-expectedVersion', '4.5');
    let w = waitResp(page, (r) => r.url().endsWith('/api/lms/moodle/connection') && r.request().method() === 'PUT');
    await conn.getByRole('button', { name: 'Save', exact: true }).click();
    check('connection saved through the UI', (await w)?.status() === 200);
    await page.waitForTimeout(1200);
    w = waitResp(page, (r) => r.url().endsWith('/api/lms/moodle/test') && r.request().method() === 'POST', { timeout: 30000 });
    await conn.getByRole('button', { name: 'Test connection' }).click();
    await w;
    await page.waitForTimeout(1500);
    await settle(page);
    let text = await conn.innerText();
    check('connection status shows "Connected"', text.includes('Connected'));
    check('token status shows "Accepted by Moodle" with the mask only', text.includes('Accepted by Moodle') && text.includes('••••••••' + VALID.slice(-4)));
    check('service-account identity shown: ws_platform (Moodle user id 101)', text.includes('ws_platform') && text.includes('Moodle user id 101'));
    check('Moodle version shown with support status', text.includes('4.5.3') && text.includes('is supported'));
    check('last successful connection shown', /Last successful connection: (?!—)/.test(text));
    await conn.locator('summary').click();
    text = await conn.innerText();
    check('available functions listed (expandable, 4)', text.includes("4 in this token's external service") && text.includes('core_reportbuilder_list_reports'));
    const connChecks = conn.locator('ul[aria-label="Connection checks"] li');
    const statuses = await connChecks.evaluateAll((els) => els.map((e) => e.getAttribute('data-status')));
    check('eight connection checks shown, all passed', statuses.length === 8 && statuses.every((s) => s === 'pass'), statuses.join(','));

    // ---- capability test: missing permission
    const caps = card(page, 'moodle-capabilities');
    await caps.getByLabel('KPI reporting token').fill(NOPERM);
    const kpiRow = caps.locator('div.border-t').filter({ has: page.locator('#moodle-cap-kpi_reporting') }).last();
    w = waitResp(page, (r) => r.url().endsWith('/api/lms/moodle/capabilities/kpi_reporting') && r.request().method() === 'PUT');
    await kpiRow.getByRole('button', { name: 'Save token' }).click();
    await w;
    await page.waitForTimeout(1200);
    w = waitResp(page, (r) => r.url().endsWith('/api/lms/moodle/capabilities/kpi_reporting/test'), { timeout: 30000 });
    await kpiRow.getByRole('button', { name: 'Test', exact: true }).click();
    await w;
    await page.waitForTimeout(1500);
    let kpiText = await kpiRow.innerText();
    check('KPI reporting: "Insufficient permissions" message naming the missing permission', kpiText.includes('Insufficient permissions') && kpiText.includes('View custom reports'), kpiText.slice(0, 300));
    check('KPI reporting: own token state and its service account (ws_reports) shown', kpiText.includes('Accepted by Moodle') && kpiText.includes('ws_reports'));
    const kpiFail = await kpiRow.locator('li[data-check="permission"]').getAttribute('data-status');
    check('KPI reporting: the permission check is marked failed', kpiFail === 'fail', kpiFail);
    check('KPI reporting switch stays locked', await page.locator('#moodle-cap-kpi_reporting').isDisabled());

    // ---- capability test passes but nothing is switched on
    const lookupRow = caps.locator('div.border-t').filter({ has: page.locator('#moodle-cap-learner_lookup') }).last();
    w = waitResp(page, (r) => r.url().endsWith('/api/lms/moodle/capabilities/learner_lookup/test'), { timeout: 30000 });
    await lookupRow.getByRole('button', { name: 'Test', exact: true }).click();
    await w;
    await page.waitForTimeout(1500);
    const lookupStatuses = await lookupRow.locator('li[data-check]').evaluateAll((els) => els.map((e) => `${e.getAttribute('data-check')}:${e.getAttribute('data-status')}`));
    check('learner lookup: functions, least privilege and permission checks pass; a "not provable" note is shown',
      ['functions:pass', 'least_privilege:pass', 'permission:pass', 'limits:info'].every((x) => lookupStatuses.includes(x)), lookupStatuses.join(','));
    check('learner lookup switch can now be used but is still OFF', !(await page.locator('#moodle-cap-learner_lookup').isDisabled()) && (await page.locator('#moodle-cap-learner_lookup').getAttribute('aria-checked')) === 'false');

    // ---- failed authentication
    await page.fill('#moodle-token', REVOKED);
    w = waitResp(page, (r) => r.url().endsWith('/api/lms/moodle/connection') && r.request().method() === 'PUT');
    await conn.getByRole('button', { name: 'Save', exact: true }).click();
    await w;
    await page.waitForTimeout(1200);
    w = waitResp(page, (r) => r.url().endsWith('/api/lms/moodle/test') && r.request().method() === 'POST', { timeout: 30000 });
    await conn.getByRole('button', { name: 'Test connection' }).click();
    await w;
    await page.waitForTimeout(1500);
    await settle(page);
    text = await conn.innerText();
    check('revoked token: "Authentication failed" message with guidance', text.includes('Authentication failed') && text.includes('revoked'), text.slice(0, 400));
    check('revoked token: token status "Not recognised (invalid or revoked)"', text.includes('Not recognised (invalid or revoked)'));
    const tokenCheck = await conn.locator('li[data-check="token"]').getAttribute('data-status');
    check('revoked token: the "Token accepted" check is marked failed', tokenCheck === 'fail', tokenCheck);
    check('learner lookup switch locked again after the authentication failure', await page.locator('#moodle-cap-learner_lookup').isDisabled());

    // ---- never a token in the browser
    const html = await page.content();
    check('no token anywhere in the page', !SECRETS.some((t) => html.includes(t)));
    check('no token in any Moodle API response', apiBodies.length > 0 && apiBodies.every((b) => !SECRETS.some((t) => b.includes(t))), `responses=${apiBodies.length}`);
    check('only read-only calls reached the fake Moodle', seen.every((f) => ['core_webservice_get_site_info', 'core_user_get_users_by_field', 'core_reportbuilder_list_reports'].includes(f)), [...new Set(seen)].join());
    check('all five capabilities still OFF', sql('SELECT SUM(enabled) FROM lms_moodle_capabilities') === '0');
  } catch (e) {
    check('browser run completed', false, e.message);
  } finally {
    await browser.close();
    execFileSync(PHP, [FIXTURES, 'teardown'], { encoding: 'utf8', env: process.env });
    for (const s of sockets) s.destroy();
    moodle.close();
  }
  const out = path.join(ROOT, 'docs/architecture/phase-l2-moodle-ui-results.json');
  fs.writeFileSync(out, JSON.stringify({ suite: 'Stage L2 Moodle verification panel browser test', base: BASE, ranAt: new Date().toISOString(), passed: pass, failed: fail, results }, null, 2));
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
