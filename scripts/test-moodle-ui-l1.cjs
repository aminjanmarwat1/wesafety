/**
 * Stage L1 — browser smoke test of the Super Admin "Moodle" tab on the LMS page.
 *
 * Runs against the gateway test stack on a THROWAWAY database only (no Moodle is contacted: the tab's
 * Test buttons are never clicked and the stack runs with LMS_INTEGRATION_ALLOWED off):
 *   BASE=http://127.0.0.1:3434 DB_DATABASE=tst_… APP_ENV=testing node scripts/test-moodle-ui-l1.cjs
 *
 * A temporary Super Admin comes from scripts/security-fixtures.php (removed again at the end). The test token
 * is random, made up here, and never printed. Writes docs/architecture/phase-l1-moodle-ui-results.json.
 */
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { execFileSync } = require('node:child_process');

const DB = process.env.DB_DATABASE || '';
if (!/^tst_[a-z0-9_]+$/.test(DB) || /^tst_partner_platform/.test(DB)) { console.error('refusing: DB_DATABASE must be a throwaway tst_* test database'); process.exit(2); }
if ((process.env.APP_ENV || '') !== 'testing') { console.error('refusing: APP_ENV must be testing'); process.exit(2); }
const BASE = process.env.BASE || 'http://127.0.0.1:3434';
const PHP = process.env.TEST_PHP || 'C:/xampp/php/php.exe';
const MYSQL = process.env.MYSQL_BIN || 'C:/xampp/mysql/bin/mysql.exe';
const ROOT = path.resolve(__dirname, '..');
const FIXTURES = path.join(__dirname, 'security-fixtures.php');

let chromium = null;
for (const c of [process.env.PLAYWRIGHT_CORE, 'C:/xampp/htdocs/bestplants-react/node_modules/playwright-core', 'playwright-core'].filter(Boolean)) {
  try { ({ chromium } = require(c)); break; } catch { /* try the next */ }
}

const TOKEN = 'uiL1' + crypto.randomBytes(16).toString('hex');
const SITE = 'https://moodle.l1-ui-test.invalid';
let pass = 0, fail = 0;
const results = [];
function check(name, ok, detail = '') {
  results.push({ name, result: ok ? 'PASS' : 'FAIL', detail: String(detail).slice(0, 300) });
  if (ok) { pass++; console.log('  PASS  ' + name); } else { fail++; console.log('  FAIL  ' + name + (detail ? '  -> ' + String(detail).slice(0, 300) : '')); }
}
const sql = (q) => execFileSync(MYSQL, ['-u', 'root', '-h', '127.0.0.1', '-N', '-B', DB, '-e', q], { encoding: 'utf8' }).trim();
const settle = async (page) => { await page.waitForLoadState('networkidle', { timeout: 8000 }).catch(() => {}); await page.waitForTimeout(500); };

(async () => {
  if (!chromium) { console.error('playwright-core not found'); process.exit(2); }
  console.log(`Stage L1 Moodle tab browser smoke test against ${BASE}`);
  const before = sql("SELECT CONCAT_WS('|', IFNULL(base_url,''), IFNULL(token_last4,''), IFNULL(expected_version,'')) FROM lms_moodle_settings WHERE id = 1");
  const fx = JSON.parse(execFileSync(PHP, [FIXTURES, 'sa'], { encoding: 'utf8', env: process.env }));
  const apiBodies = [];
  const browser = await chromium.launch({ channel: 'msedge', headless: true });
  try {
    const page = await (await browser.newContext()).newPage();
    page.on('response', async (r) => {
      if (r.url().includes('/api/lms/moodle')) { try { apiBodies.push(await r.text()); } catch { /* body gone */ } }
    });
    await page.goto(`${BASE}/admin`, { waitUntil: 'domcontentloaded', timeout: 90000 });
    await page.waitForSelector('#sa-email', { timeout: 90000 });
    await page.waitForLoadState('networkidle', { timeout: 45000 }).catch(() => {});
    await page.waitForTimeout(3000);
    await page.waitForTimeout(1500);
    await page.fill('#sa-email', fx.email);
    await page.fill('#sa-password', fx.password);
    await page.click('button[type="submit"]');
    await page.waitForURL(/\/dashboard/, { timeout: 30000 });

    await page.goto(`${BASE}/lms`, { waitUntil: 'domcontentloaded', timeout: 90000 });
    await page.getByRole('tab', { name: 'Moodle', exact: true }).waitFor({ timeout: 90000 });
    await settle(page);
    const tab = page.getByRole('tab', { name: 'Moodle', exact: true });
    check('Super Admin LMS page shows a Moodle tab', (await tab.count()) === 1);
    await tab.click();
    await page.waitForSelector('#moodle-baseUrl', { timeout: 20000 });
    await settle(page);

    const text = await page.locator('main').innerText();
    for (const s of ['Moodle connection', 'Moodle site address', 'Capabilities', 'Sync status and errors']) {
      check(`section shown: ${s}`, text.includes(s));
    }
    check('Moodle version field shown', (await page.locator('#moodle-expectedVersion').count()) === 1);
    check('banner: LMS traffic is not allowed on this server', text.includes('LMS traffic is not allowed on this server'));
    for (const s of ['Contact subscription', 'Learner lookup', 'Course enrolment', 'KPI reporting', 'WeSafety reporting']) {
      check(`capability listed: ${s}`, text.includes(s));
    }
    const switches = page.locator('section[aria-labelledby="moodle-capabilities-title"] [role="switch"]');
    const n = await switches.count();
    let allOff = n === 5, allDisabled = n === 5;
    for (let i = 0; i < n; i++) {
      if ((await switches.nth(i).getAttribute('aria-checked')) !== 'false') allOff = false;
      if (!(await switches.nth(i).isDisabled())) allDisabled = false;
    }
    check('five capability switches, all off', allOff, `count=${n}`);
    check('every switch is locked (no passing connection test, traffic not allowed)', allDisabled);

    await page.fill('#moodle-baseUrl', SITE);
    await page.fill('#moodle-token', TOKEN);
    await page.fill('#moodle-expectedVersion', '5.0');
    const saved = page.waitForResponse((r) => r.url().includes('/api/lms/moodle/connection') && r.request().method() === 'PUT');
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    const saveRes = await saved;
    check('save through the UI succeeds', saveRes.status() === 200, `HTTP ${saveRes.status()}`);
    await page.waitForTimeout(1500);
    await settle(page);

    check('token input is empty after saving', (await page.locator('#moodle-token').inputValue()) === '');
    const html = await page.content();
    const after = await page.locator('main').innerText();
    check('page shows only the masked token (bullets + last 4)', after.includes('Stored (encrypted): ••••••••' + TOKEN.slice(-4)));
    check('full token is nowhere in the page', !html.includes(TOKEN));
    check('full token is in no Moodle API response', apiBodies.length > 0 && apiBodies.every((b) => !b.includes(TOKEN)), `responses=${apiBodies.length}`);
    const stored = sql('SELECT token_encrypted FROM lms_moodle_settings WHERE id = 1');
    check('token is stored encrypted (v1: AES-GCM, not plain)', stored.startsWith('v1:') && !stored.includes(TOKEN));
    check('Test connection button is disabled while traffic is not allowed', await page.getByRole('button', { name: 'Test connection' }).isDisabled());
    check('switches stay locked after saving a token', await switches.first().isDisabled());
  } catch (e) {
    check('browser run completed', false, e.message);
  } finally {
    await browser.close();
    execFileSync(PHP, [FIXTURES, 'teardown'], { encoding: 'utf8', env: process.env });
    // Put the connection settings back as they were before this run (throwaway DB; keeps the suite repeatable).
    if (before === '||') sql("UPDATE lms_moodle_settings SET base_url = NULL, token_encrypted = NULL, token_last4 = NULL, token_updated_at = NULL, expected_version = NULL WHERE id = 1");
  }
  const out = process.env.MOODLE_UI_RESULTS ? path.resolve(ROOT, process.env.MOODLE_UI_RESULTS) : path.join(ROOT, 'docs/architecture/phase-l1-moodle-ui-results.json');
  fs.writeFileSync(out, JSON.stringify({ suite: 'Stage L1 Moodle tab browser smoke test', base: BASE, ranAt: new Date().toISOString(), passed: pass, failed: fail, results }, null, 2));
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
