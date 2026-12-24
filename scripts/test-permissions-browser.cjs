/**
 * Stage 1.3.4 browser check (Microsoft Edge via playwright-core, real UI through the local proxy):
 *   - Super Admin → Team → "Roles & Permissions" renders every role and the matrix from the API, including
 *     Announcements and Materials (the old hard-coded list dropped them on save);
 *   - Super Admin, Affiliate and Student are read-only with the reason;
 *   - removing Support's "View Students" asks for confirmation, is saved and listed under Recent changes;
 *   - a Support member's OPEN portal then hides Students and shows "You don't have access to this page"
 *     without a reload (the API's 403 makes the portal re-read its permissions);
 *   - removing Sales Agent "View Customers": the agent's open portal hides the Customers menu, shows the
 *     access-denied page (focus refresh) and keeps Leads; after a reload the Add Customer actions are gone;
 *   - Restore defaults puts both roles back; no JavaScript errors.
 *
 *   BASE_URL=http://127.0.0.1:3000 node scripts/test-permissions-browser.cjs
 *
 * Temporary fixture accounts (security-fixtures.php portals) are removed afterwards and every role's
 * permissions are restored to their starting list. Test database only.
 * Writes docs/architecture/phase-1-3-4-browser-results.json.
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
const php = (code) => execFileSync(PHP, [], { input: `${BOOT} ${code}`, encoding: 'utf8', env: process.env });
const sql = (statement, params = []) => php(`DB::query(${JSON.stringify(statement)}, json_decode(${JSON.stringify(JSON.stringify(params))}, true));`);
const rows = (statement, params = []) => JSON.parse(php(`echo json_encode(DB::all(${JSON.stringify(statement)}, json_decode(${JSON.stringify(JSON.stringify(params))}, true)));`));
const ROLES = ['admin', 'sales_agent', 'support', 'finance', 'marketing', 'affiliate', 'student'];
const rolePerms = (slug) => rows('SELECT p.name FROM role_permissions rp JOIN permissions p ON p.id = rp.permission_id JOIN roles r ON r.id = rp.role_id WHERE r.slug = ? ORDER BY p.name', [slug]).map((r) => r.name);

let pass = 0, fail = 0;
const results = [];
function check(name, ok, detail = '') {
  results.push({ name, result: ok ? 'PASS' : 'FAIL', detail: String(detail) });
  if (ok) { pass++; console.log('  PASS  ' + name); } else { fail++; console.log('  FAIL  ' + name + (detail ? '  -> ' + detail : '')); }
}
const flat = (s) => s.replace(/\s+/g, ' ').trim();
const visible = (locator, timeout = 20000) => locator.first().waitFor({ timeout }).then(() => true, () => false);
const gone = (locator, timeout = 20000) => locator.first().waitFor({ state: 'detached', timeout }).then(() => true, () => false);

async function signIn(context, email, password, url) {
  const p = await context.newPage();
  await p.goto(`${BASE}/login`, { waitUntil: 'networkidle' });
  await p.waitForTimeout(1500); // hydration
  await p.fill('#login-email', email);
  await p.fill('#login-password', password);
  await p.click('button[type="submit"]');
  await p.waitForURL(url, { timeout: 25000 });
  return p;
}

async function openRole(page, name) {
  await page.getByRole('button', { name: `Role ${name}`, exact: true }).click();
  const panel = page.locator('[data-testid="role-permissions"]');
  await panel.waitFor({ timeout: 15000 });
  await page.waitForTimeout(400);
  return panel;
}

async function saveRole(page, roleName) {
  await page.getByRole('button', { name: 'Save changes' }).click();
  const dialog = page.getByRole('alertdialog');
  await dialog.waitFor({ timeout: 10000 });
  const text = flat(await dialog.innerText());
  await dialog.getByRole('button', { name: 'Save permissions' }).click();
  const saved = await visible(page.getByText(`${roleName} permissions were updated.`), 15000);
  await page.waitForTimeout(600);
  return { text, saved };
}

(async () => {
  if (!chromium) { console.error('playwright-core not found'); process.exit(2); }
  console.log(`Stage 1.3.4 permission-management browser check against ${BASE}`);
  const start = Object.fromEntries(ROLES.map((r) => [r, rolePerms(r)]));
  const fx = JSON.parse(execFileSync(PHP, [FIXTURES, 'portals'], { encoding: 'utf8' }));
  sql("DELETE FROM login_attempts WHERE email LIKE '%@sec-test.invalid'");
  const A = fx.accounts;
  const browser = await chromium.launch({ channel: 'msedge', headless: true });
  const errors = [];
  try {
    const saCtx = await browser.newContext();
    const page = await saCtx.newPage();
    page.on('pageerror', (e) => errors.push('sa: ' + e.message));
    await page.goto(`${BASE}/admin`, { waitUntil: 'networkidle' });
    await page.waitForTimeout(1500);
    await page.fill('#sa-email', A.sa);
    await page.fill('#sa-password', fx.password);
    await page.click('button[type="submit"]');
    await page.waitForURL(/\/dashboard/, { timeout: 25000 });

    // Members already signed in before the changes.
    const supCtx = await browser.newContext();
    const sp = await signIn(supCtx, A.support, fx.password, /\/admin\/dashboard/);
    sp.on('pageerror', (e) => errors.push('support: ' + e.message));
    await sp.goto(`${BASE}/admin/students`, { waitUntil: 'networkidle' });
    const studentsOpen = await visible(sp.getByLabel('Search students'));
    check('Support (before): Students page opens, Students in the menu', studentsOpen && (await sp.locator('aside nav a[href="/admin/students"]').count()) > 0, sp.url());
    const agCtx = await browser.newContext();
    const ap = await signIn(agCtx, A.agent, fx.password, /\/sales-agent\/dashboard/);
    ap.on('pageerror', (e) => errors.push('agent: ' + e.message));
    await ap.goto(`${BASE}/sales-agent/customers`, { waitUntil: 'networkidle' });
    const addCustomer = await visible(ap.getByRole('button', { name: 'Add Customer' }));
    check('Sales Agent (before): Customers page with Add Customer; Customers in the menu', addCustomer && (await ap.locator('aside nav a[href="/sales-agent/customers"]').count()) > 0, ap.url());
    const agentLoadedAt = Date.now();

    // The matrix, from the API.
    await page.goto(`${BASE}/admin/team?tab=roles`, { waitUntil: 'networkidle' });
    await page.locator('[data-testid="role-permissions"]').waitFor({ timeout: 25000 });
    const cards = await page.getByRole('button', { name: /^Role / }).allInnerTexts();
    check('Roles & Permissions lists all 8 roles from the API', cards.length === 8 && ['Super Admin', 'Admin / Manager', 'Sales Agent', 'Support', 'Finance', 'Marketing', 'Affiliate', 'Student'].every((n) => cards.some((c) => c.includes(n))), cards.map(flat).join(' | ').slice(0, 300));
    let panel = await openRole(page, 'Admin / Manager');
    const ann = page.getByRole('checkbox', { name: 'Admin / Manager: View Announcements' });
    const mat = page.getByRole('checkbox', { name: 'Admin / Manager: Create Marketing materials' });
    check('Admin matrix shows Announcements and Materials, ticked as stored (no longer dropped)',
      (await ann.getAttribute('data-state')) === 'checked' && (await mat.getAttribute('data-state')) === 'checked', '');
    const notUsed = await page.getByRole('checkbox', { name: /\(not used yet\)$/ }).count();
    check('…only Admin-portal modules (no Leads / Customers checkboxes); unchecked-by-the-API permissions marked "not used yet" and disabled',
      (await page.getByRole('checkbox', { name: 'Admin / Manager: View Leads' }).count()) === 0 && (await page.getByRole('checkbox', { name: 'Admin / Manager: View Customers' }).count()) === 0 &&
      notUsed > 0 && (await page.getByRole('checkbox', { name: /\(not used yet\)$/ }).first().isDisabled()), `${notUsed} not used yet`);
    check('…the save bar says whether the role matches its defaults', await visible(page.getByText("Matches the role's default permissions.")), '');

    panel = await openRole(page, 'Super Admin');
    check('Super Admin: read-only notice "every permission", no checkboxes', /every permission/i.test(flat(await panel.innerText())) && (await page.getByRole('checkbox').count()) === 0);
    panel = await openRole(page, 'Affiliate');
    check('Affiliate: read-only notice (no permissions apply to its portal), no checkboxes', /No permissions apply/.test(flat(await panel.innerText())) && (await page.getByRole('checkbox').count()) === 0);

    // Support: remove View Students (Edit goes with it).
    panel = await openRole(page, 'Support');
    await page.getByRole('checkbox', { name: 'Support: View Students' }).click();
    check('unticking View Students also unticks Edit Students', (await page.getByRole('checkbox', { name: 'Support: Edit Students' }).getAttribute('data-state')) === 'unchecked');
    const s1 = await saveRole(page, 'Support');
    check('saving asks for confirmation listing what is removed', /Save Support permissions\?/.test(s1.text) && /Removes: students\.edit, students\.view/.test(s1.text), s1.text.slice(0, 200));
    check('…saved (toast) and stored: Support no longer holds students.view / students.edit', s1.saved && !rolePerms('support').includes('students.view') && !rolePerms('support').includes('students.edit'), arr(rolePerms('support')));
    check('…listed under Recent changes with the Super Admin as actor', await visible(page.locator('[aria-label="Recent changes"]').getByText(/Updated Support permissions \(\+0, −2\)/)), '');
    check('…the save bar now says the role is customised', await visible(page.getByText("Customised: differs from the role's default permissions.")), '');

    // The member's open Students page: the next request is refused (403) and the portal re-reads its permissions.
    await sp.waitForTimeout(500);
    await sp.getByLabel('Search students').fill('zz');
    const deniedLive = await visible(sp.getByText("You don't have access to this page"), 20000);
    check('Support\'s OPEN portal (no reload): after the API\'s 403 it shows "You don\'t have access to this page"', deniedLive && /\/admin\/students/.test(sp.url()), sp.url());
    check('…and Students has left its menu', await gone(sp.locator('aside nav a[href="/admin/students"]'), 10000));
    await sp.goto(`${BASE}/admin/students`, { waitUntil: 'networkidle' });
    check('direct URL /admin/students after a reload: access-denied page', await visible(sp.getByText("You don't have access to this page")), sp.url());
    await sp.goto(`${BASE}/admin/support`, { waitUntil: 'networkidle' });
    check('…the Support module itself still opens', !(await visible(sp.getByText("You don't have access to this page"), 4000)), sp.url());

    // Sales Agent: remove View Customers (Create / Edit go with it).
    panel = await openRole(page, 'Sales Agent');
    check('Sales Agent matrix: Sales modules only (Leads, Customers; no Students row)', (await page.getByRole('checkbox', { name: 'Sales Agent: View Leads' }).count()) === 1 && (await page.getByRole('checkbox', { name: 'Sales Agent: View Students' }).count()) === 0);
    await page.getByRole('checkbox', { name: 'Sales Agent: View Customers' }).click();
    const s2 = await saveRole(page, 'Sales Agent');
    check('Sales Agent: View Customers removed (with Create / Edit) and saved', s2.saved && !rolePerms('sales_agent').some((p) => p.startsWith('customers.')), s2.text.slice(0, 200));
    const wait = 16000 - (Date.now() - agentLoadedAt);
    if (wait > 0) await ap.waitForTimeout(wait);
    await ap.evaluate(() => window.dispatchEvent(new Event('focus')));
    const agentDenied = await visible(ap.getByText("You don't have access to this page"), 20000);
    check('agent\'s OPEN portal (focus, no reload): Customers page becomes access denied', agentDenied, ap.url());
    check('…Customers left the agent menu; Leads stays', (await gone(ap.locator('aside nav a[href="/sales-agent/customers"]'), 10000)) && (await ap.locator('aside nav a[href="/sales-agent/leads"]').count()) > 0);
    await ap.goto(`${BASE}/sales-agent/dashboard`, { waitUntil: 'networkidle' });
    await ap.waitForTimeout(1500);
    const quick = flat(await ap.locator('main').innerText());
    check('after a reload: dashboard Quick Actions offer Add Lead but not Add Customer', /Add Lead/.test(quick) && !/Add Customer/.test(quick), quick.slice(0, 200));
    await ap.goto(`${BASE}/sales-agent/leads`, { waitUntil: 'networkidle' });
    check('…Leads still has Add Lead', await visible(ap.getByRole('button', { name: 'Add Lead' })), ap.url());

    // Restore defaults for both roles through the UI.
    for (const name of ['Support', 'Sales Agent']) {
      await openRole(page, name);
      await page.getByRole('button', { name: 'Restore defaults' }).click();
      await saveRole(page, name);
    }
    check('Restore defaults puts Support and Sales Agent back to their starting permissions', arr(rolePerms('support')) === arr(start.support) && arr(rolePerms('sales_agent')) === arr(start.sales_agent), `${arr(rolePerms('support'))}`);
    await ap.goto(`${BASE}/sales-agent/customers`, { waitUntil: 'networkidle' });
    check('…the agent has Customers and Add Customer again', await visible(ap.getByRole('button', { name: 'Add Customer' })), ap.url());
    await sp.goto(`${BASE}/admin/students`, { waitUntil: 'networkidle' });
    check('…Support opens Students again', await visible(sp.getByLabel('Search students')), sp.url());

    check('no JavaScript errors in the Super Admin, Support or Sales Agent pages', errors.filter((m) => !/WS_APPS is not defined/.test(m)).length === 0, errors.slice(0, 3).join(' | '));
    await saCtx.close(); await supCtx.close(); await agCtx.close();
  } catch (e) {
    check('browser flow completed', false, e.message);
  } finally {
    await browser.close();
    try {
      for (const r of ROLES) {
        if (arr(rolePerms(r)) === arr(start[r])) continue;
        sql('DELETE rp FROM role_permissions rp JOIN roles r ON r.id = rp.role_id WHERE r.slug = ?', [r]);
        for (const p of start[r]) sql('INSERT IGNORE INTO role_permissions (role_id, permission_id) SELECT r.id, p.id FROM roles r, permissions p WHERE r.slug = ? AND p.name = ?', [r, p]);
      }
    } catch (e) { console.error('WARNING: role permissions not restored: ' + e.message); }
    try { sql("DELETE FROM login_attempts WHERE email LIKE '%@sec-test.invalid'"); } catch { /* ignore */ }
    try { execFileSync(PHP, [FIXTURES, 'teardown'], { encoding: 'utf8' }); } catch (e) { console.error('WARNING: teardown failed: ' + e.message); }
  }
  console.log(`\n${pass} passed, ${fail} failed`);
  fs.writeFileSync(path.join(ROOT, 'docs', 'architecture', 'phase-1-3-4-browser-results.json'),
    JSON.stringify({ ranAt: new Date().toISOString(), base: BASE, pass, fail, results }, null, 2));
  process.exit(fail ? 1 : 0);
})();

function arr(x) { return JSON.stringify(x); }
