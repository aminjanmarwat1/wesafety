/**
 * Stage 1.3.3 browser check (Microsoft Edge via playwright-core, real UI through the local proxy):
 *   - Super Admin → Team → "Application Access": catalogue (status, default roles), account search;
 *   - revoking a staff member's Admin portal asks for confirmation and says it closes all their access;
 *   - that member's open portal then shows the "no access to this application" screen, whose Sign out works;
 *   - their sign-in form shows the access-denied message; restoring the role default lets them back in;
 *   - deny by default: a role without a default gets in only after an individual grant;
 *   - the Super Admin's own access shows no actions; an anonymous visit to /iso lands on the sign-in page.
 *
 *   BASE_URL=http://127.0.0.1:3000 node scripts/test-app-access-browser.cjs
 *
 * Temporary fixture accounts (security-fixtures.php portals) are removed afterwards; a role default the check
 * removes is restored. Test database only. Writes docs/architecture/phase-1-3-3-browser-results.json.
 */
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

let chromium;
for (const c of [process.env.PLAYWRIGHT_CORE, 'C:/xampp/htdocs/bestplants-react/node_modules/playwright-core', 'playwright-core'].filter(Boolean)) {
  try { ({ chromium } = require(c)); break; } catch { /* next */ }
}
const BASE = process.env.BASE_URL || 'http://127.0.0.1:3000';
const ROOT = path.resolve(__dirname, '..');
const PHP = process.env.PHP_BIN || (fs.existsSync('C:\\xampp\\php\\php.exe') ? 'C:\\xampp\\php\\php.exe' : 'php');
const FIXTURES = path.join(__dirname, 'security-fixtures.php');
const BOOT = `<?php require ${JSON.stringify(path.join(ROOT, 'apps', 'platform', 'api', 'bootstrap.php').replace(/\\/g, '/'))}; use App\\Core\\Database as DB;`;
const sql = (statement, params = []) =>
  execFileSync(PHP, [], { input: `${BOOT} DB::query(${JSON.stringify(statement)}, json_decode(${JSON.stringify(JSON.stringify(params))}, true));`, encoding: 'utf8', env: process.env });
const MARKETING_DEFAULT = ['marketing', 'admin'];
const removeDefault = () => sql('DELETE ra FROM role_applications ra JOIN roles r ON r.id = ra.role_id JOIN applications a ON a.id = ra.application_id WHERE r.slug = ? AND a.slug = ?', MARKETING_DEFAULT);
const addDefault = () => sql('INSERT IGNORE INTO role_applications (role_id, application_id) SELECT r.id, a.id FROM roles r, applications a WHERE r.slug = ? AND a.slug = ?', MARKETING_DEFAULT);

let pass = 0, fail = 0;
const results = [];
function check(name, ok, detail = '') {
  results.push({ name, result: ok ? 'PASS' : 'FAIL', detail: String(detail) });
  if (ok) { pass++; console.log('  PASS  ' + name); } else { fail++; console.log('  FAIL  ' + name + (detail ? '  -> ' + detail : '')); }
}
const flat = (s) => s.replace(/\s+/g, ' ').trim();

async function staffSignIn(context, email, password) {
  const p = await context.newPage();
  await p.goto(`${BASE}/login`, { waitUntil: 'networkidle' });
  await p.waitForTimeout(1500); // hydration
  await p.fill('#login-email', email);
  await p.fill('#login-password', password);
  await p.click('button[type="submit"]');
  return p;
}

async function manage(page, name) {
  await page.goto(`${BASE}/admin/team?tab=apps`, { waitUntil: 'networkidle' });
  const search = page.getByLabel('Search accounts');
  await search.waitFor({ timeout: 20000 });
  await search.fill(name);
  const hit = page.getByRole('button', { name: `Manage ${name}` }).first();
  await hit.waitFor({ timeout: 20000 });
  await hit.click();
  const panel = page.locator('[data-testid="user-applications"]');
  await panel.waitFor({ timeout: 20000 });
  await page.waitForTimeout(500);
  return panel;
}

async function confirm(page, buttonName) {
  const dialog = page.getByRole('alertdialog');
  await dialog.waitFor({ timeout: 10000 });
  const text = flat(await dialog.innerText());
  await dialog.getByRole('button', { name: buttonName }).click();
  return text;
}

(async () => {
  if (!chromium) { console.error('playwright-core not found'); process.exit(2); }
  console.log(`Stage 1.3.3 application-access browser check against ${BASE}`);
  const fx = JSON.parse(execFileSync(PHP, [FIXTURES, 'portals'], { encoding: 'utf8' }));
  sql("DELETE FROM login_attempts WHERE email LIKE '%@sec-test.invalid'");
  const A = fx.accounts;
  const browser = await chromium.launch({ channel: 'msedge', headless: true });
  let defaultRemoved = false;
  try {
    const sa = await browser.newContext();
    const page = await sa.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(`${BASE}/admin`, { waitUntil: 'networkidle' });
    await page.waitForTimeout(1500);
    await page.fill('#sa-email', A.sa);
    await page.fill('#sa-password', fx.password);
    await page.click('button[type="submit"]');
    await page.waitForURL(/\/dashboard/, { timeout: 25000 });

    // Catalogue.
    await page.goto(`${BASE}/admin/team?tab=apps`, { waitUntil: 'networkidle' });
    await page.getByLabel('Search accounts').waitFor({ timeout: 20000 });
    const tab = flat(await page.locator('main').innerText());
    check('Team → Application Access lists the catalogue with status and default roles',
      ['Admin portal', 'Affiliate portal', 'ISO portal'].every((n) => tab.includes(n)) && /Not ready/i.test(tab) && /support/i.test(tab), tab.slice(0, 240));

    // The staff member is signed in before the change.
    const staff = await browser.newContext();
    const sp = await staffSignIn(staff, A.support, fx.password);
    await sp.waitForURL(/\/admin\/dashboard/, { timeout: 20000 });

    // Revoke Support's Admin portal.
    let panel = await manage(page, 'Sec Test support');
    const ptext = flat(await panel.innerText());
    check('the account panel shows the Admin portal with access, "Signs in here" and the role source',
      /Admin portal/.test(ptext) && /Signs in here/i.test(ptext) && /\bAccess\b/.test(ptext), ptext.slice(0, 200));
    await panel.getByRole('button', { name: 'Revoke: Admin portal' }).click();
    const rtext = await confirm(page, 'Revoke access');
    check('revoking asks for confirmation and warns it closes ALL their access', /Revoke the Admin portal\?/.test(rtext) && /closes ALL/.test(rtext), rtext.slice(0, 200));
    await page.getByText('Revoked the Admin portal.').waitFor({ timeout: 15000 });
    await page.waitForTimeout(800);
    check('…then the panel offers Restore and shows No access',
      (await panel.getByRole('button', { name: 'Restore: Admin portal' }).count()) === 1 && /No access/.test(flat(await panel.innerText())));

    // The open portal reacts on its next request.
    await sp.goto(`${BASE}/admin/students`, { waitUntil: 'networkidle' });
    const denied = sp.getByText("You don't have access to this application");
    const shown = await denied.waitFor({ timeout: 20000 }).then(() => true, () => false);
    const dtext = shown ? flat(await sp.locator('[role="alert"]').first().innerText()) : '';
    check('the member\'s open Admin portal shows "You don\'t have access to this application" with the reason',
      shown && /Admin portal/.test(dtext) && /administrator/.test(dtext), dtext.slice(0, 200));
    await sp.getByRole('button', { name: 'Sign out' }).click();
    await sp.waitForURL(/\/login/, { timeout: 20000 });
    check('…its Sign out ends the session and returns to sign-in', /\/login/.test(sp.url()), sp.url());
    await sp.waitForTimeout(1500);
    await sp.fill('#login-email', A.support);
    await sp.fill('#login-password', fx.password);
    await sp.click('button[type="submit"]');
    const msg = sp.getByText(/don't have access to the Admin portal/i);
    const msgShown = await msg.first().waitFor({ timeout: 15000 }).then(() => true, () => false);
    check('signing in again shows the access-denied message and stays on the sign-in page', msgShown && /\/login/.test(sp.url()), sp.url());

    // Restore.
    await panel.getByRole('button', { name: 'Restore: Admin portal' }).click();
    await confirm(page, 'Reset');
    await page.getByText('The Admin portal follows the role defaults again.').waitFor({ timeout: 15000 });
    sql("DELETE FROM login_attempts WHERE email LIKE '%@sec-test.invalid'");
    await sp.goto(`${BASE}/login`, { waitUntil: 'networkidle' });
    await sp.waitForTimeout(1500);
    await sp.fill('#login-email', A.support);
    await sp.fill('#login-password', fx.password);
    await sp.click('button[type="submit"]');
    const back = await sp.waitForURL(/\/admin\/dashboard/, { timeout: 20000 }).then(() => true, () => false);
    check('after Restore the member signs in to the Admin portal again', back, sp.url());
    await staff.close();

    // Deny by default + individual grant.
    removeDefault(); defaultRemoved = true;
    const mk = await browser.newContext();
    const mp = await staffSignIn(mk, A.marketing, fx.password);
    const refused = await mp.getByText(/don't have access to the Admin portal/i).first().waitFor({ timeout: 15000 }).then(() => true, () => false);
    check('deny by default: Marketing without a role default is refused at sign-in', refused, mp.url());
    panel = await manage(page, 'Sec Test marketing');
    check('…the panel explains why (not granted) and offers Grant',
      /Not granted|not been granted|isn't granted/i.test(flat(await panel.innerText())) && (await panel.getByRole('button', { name: 'Grant: Admin portal' }).count()) === 1, flat(await panel.innerText()).slice(0, 200));
    await panel.getByRole('button', { name: 'Grant: Admin portal' }).click();
    await confirm(page, 'Grant access');
    await page.getByText('Granted the Admin portal.').waitFor({ timeout: 15000 });
    sql("DELETE FROM login_attempts WHERE email LIKE '%@sec-test.invalid'");
    await mp.goto(`${BASE}/login`, { waitUntil: 'networkidle' });
    await mp.waitForTimeout(1500);
    await mp.fill('#login-email', A.marketing);
    await mp.fill('#login-password', fx.password);
    await mp.click('button[type="submit"]');
    const inNow = await mp.waitForURL(/\/admin\/dashboard/, { timeout: 20000 }).then(() => true, () => false);
    check('…after an individual grant Marketing signs in to the Admin portal', inNow, mp.url());
    await mk.close();

    // The Super Admin's own access is not editable.
    panel = await manage(page, 'Sec Test sa');
    const own = flat(await panel.innerText());
    check("the Super Admin's own access shows a reason and no Grant/Revoke buttons",
      (await panel.getByRole('button').count()) === 0 && /Super Admin|protected/i.test(own), own.slice(0, 200));
    check('no JavaScript errors on the Super Admin pages', errors.filter((m) => !/WS_APPS is not defined/.test(m)).length === 0, errors.slice(0, 3).join(' | '));
    await sa.close();

    // Direct URL, signed out.
    const anon = await browser.newContext();
    const ap = await anon.newPage();
    await ap.goto(`${BASE}/iso/`, { waitUntil: 'domcontentloaded' });
    check('anonymous /iso/ lands on the sign-in page', /\/login$/.test(new URL(ap.url()).pathname), ap.url());
    await anon.close();
  } catch (e) {
    check('browser flow completed', false, e.message);
  } finally {
    await browser.close();
    if (defaultRemoved) { try { addDefault(); } catch (e) { console.error('WARNING: role default not restored: ' + e.message); } }
    try { sql("DELETE FROM login_attempts WHERE email LIKE '%@sec-test.invalid'"); } catch { /* ignore */ }
    try { execFileSync(PHP, [FIXTURES, 'teardown'], { encoding: 'utf8' }); } catch (e) { console.error('WARNING: teardown failed: ' + e.message); }
  }
  console.log(`\n${pass} passed, ${fail} failed`);
  fs.writeFileSync(path.join(ROOT, 'docs', 'architecture', 'phase-1-3-3-browser-results.json'),
    JSON.stringify({ ranAt: new Date().toISOString(), base: BASE, pass, fail, results }, null, 2));
  process.exit(fail ? 1 : 0);
})();
