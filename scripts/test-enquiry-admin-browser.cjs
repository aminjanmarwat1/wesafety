/**
 * Stage 1.3.9 browser suite (Microsoft Edge via playwright-core, the real UI through the local gateway):
 * Super Admin → Enquiries. Inbox (columns, counts, tabs, search, filters, sorting, pagination), details (consent,
 * history, assignment status), assignment with confirmation and the CRM lead reference, duplicate prevention
 * (link instead of a second lead, also when a lead appears while the dialog is open), closing / spam / reopening
 * with confirmations, the audit log page, phone layout, loading / empty / error / access-denied states, and
 * access denial for other roles and visitors. Also checks that no enquiry data is left in browser storage.
 *
 *   BASE_URL=http://127.0.0.1:3139 DB_DATABASE=tst_... node scripts/test-enquiry-admin-browser.cjs
 *
 * Enquiries are synthetic rows (scripts/enquiry-fixtures.php, test DB only); the public intake stays off.
 * Everything created is exported to the stage backup folder and then removed (leads soft-deleted).
 * Writes docs/architecture/phase-1-3-9-browser-results.json.
 */
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync, spawnSync } = require('node:child_process');

let chromium;
for (const c of [process.env.PLAYWRIGHT_CORE, 'C:/xampp/htdocs/bestplants-react/node_modules/playwright-core', 'playwright-core'].filter(Boolean)) {
  try { ({ chromium } = require(c)); break; } catch { /* next */ }
}
const BASE = process.env.BASE_URL || 'http://127.0.0.1:3139';
const ROOT = path.resolve(__dirname, '..');
const API_ROOT = path.join(ROOT, 'apps', 'platform', 'api');
const PHP = process.env.PHP_BIN || (fs.existsSync('C:\\xampp\\php\\php.exe') ? 'C:\\xampp\\php\\php.exe' : 'php');
const FIXTURES = path.join(__dirname, 'security-fixtures.php');
const ENQ_FIXTURES = path.join(__dirname, 'enquiry-fixtures.php');
const OUT = path.join(ROOT, 'docs', 'architecture', 'phase-1-3-9-browser-results.json');
const EXPORT = path.join(ROOT, 'backups', 'phase-1.3.9-enquiry-admin-2026-12-20', 'browser-test-data-export.json');

if (process.env.APP_ENV === 'production' || !/^tst_/.test(process.env.DB_DATABASE || '') || !['127.0.0.1', 'localhost'].includes(process.env.DB_HOST || '')) {
  console.error('Refusing to run: needs a non-production APP_ENV, a tst_* DB_DATABASE and a loopback DB_HOST (this suite writes test data).');
  process.exit(2);
}

let pass = 0, fail = 0;
const results = [];
function check(name, ok, detail = '') {
  results.push({ name, result: ok ? 'PASS' : 'FAIL', detail: String(detail).slice(0, 500) });
  if (ok) { pass++; console.log('  PASS  ' + name); } else { fail++; console.log('  FAIL  ' + name + (detail ? '  -> ' + String(detail).slice(0, 300) : '')); }
  return !!ok;
}
function phpCode(code) {
  const r = spawnSync(PHP, [], { input: code, encoding: 'utf8', env: process.env });
  if (r.status !== 0) throw new Error('php failed: ' + (r.stderr || r.stdout).slice(0, 400));
  return r.stdout;
}
const BOOT = `<?php require ${JSON.stringify(path.join(API_ROOT, 'bootstrap.php').replace(/\\/g, '/'))}; use App\\Core\\Database as DB;`;
const q = (sql, params = []) => JSON.parse(phpCode(`${BOOT} echo json_encode(DB::all(${JSON.stringify(sql)}, json_decode(${JSON.stringify(JSON.stringify(params))}, true)));`));
const one = (sql, params = []) => q(sql, params)[0] || null;
const exec = (sql, params = []) => phpCode(`${BOOT} DB::query(${JSON.stringify(sql)}, json_decode(${JSON.stringify(JSON.stringify(params))}, true)); echo 'ok';`);
const enquiryRow = (uuid) => one('SELECT * FROM website_enquiries WHERE uuid = ?', [uuid]);
const openLeads = (email) => Number(one("SELECT COUNT(*) AS n FROM sales_leads WHERE email = ? AND deleted_at IS NULL AND status NOT IN ('converted', 'lost')", [email]).n);
const isList = (url) => { try { return new URL(url).pathname === '/api/enquiries'; } catch { return false; } };

async function signIn(page, email, password, superAdmin) {
  if (superAdmin) {
    await page.goto(`${BASE}/admin`, { waitUntil: 'networkidle' });
    await page.waitForTimeout(1500); // hydration
    await page.fill('#sa-email', email);
    await page.fill('#sa-password', password);
    await page.click('button[type="submit"]');
    await page.waitForURL(/\/dashboard/, { timeout: 30000 });
  } else {
    await page.goto(`${BASE}/login`, { waitUntil: 'networkidle' });
    await page.waitForTimeout(1500);
    await page.fill('#login-email', email);
    await page.fill('#login-password', password);
    await page.click('button[type="submit"]');
    await page.waitForURL((u) => !/\/login/.test(u.pathname), { timeout: 30000 });
  }
}
const inbox = (page) => page.locator('table[aria-label="Enquiries"]');
const rowNames = (page) => page.$$eval('table[aria-label="Enquiries"] tbody tr td:first-child button span:first-child', (els) => els.map((e) => e.textContent.trim()));
async function waitRows(page) { await inbox(page).locator('tbody tr').first().waitFor({ timeout: 25000 }); await page.waitForTimeout(400); }
async function settle(page) { await page.waitForLoadState('networkidle').catch(() => {}); await page.waitForTimeout(500); }
async function openEnquiry(page, number) {
  const view = page.getByRole('button', { name: `View ${number}`, exact: true }).first();
  // Not on the current page of the inbox: find it by its enquiry number (the search accepts ENQ-…).
  if (!(await view.count())) await search(page, number);
  await view.click();
  const drawer = page.locator('[data-testid="enquiry-drawer"]');
  await drawer.locator('[data-testid="enquiry-history"]').waitFor({ timeout: 20000 });
  return drawer;
}
async function closeDrawer(page) {
  // An Escape pressed while the assign / status dialog is still closing goes to that dialog: wait for it first.
  for (const id of ['assign-dialog', 'status-dialog']) await page.getByTestId(id).waitFor({ state: 'detached', timeout: 10000 }).catch(() => {});
  const drawer = page.locator('[data-testid="enquiry-drawer"]');
  for (let i = 0; i < 3 && (await drawer.count()); i++) {
    await page.keyboard.press('Escape');
    await drawer.waitFor({ state: 'detached', timeout: 5000 }).catch(() => {});
  }
  if (await drawer.count()) throw new Error('the enquiry drawer did not close on Escape');
  await page.waitForTimeout(300);
}
async function search(page, text) {
  await page.getByLabel('Search enquiries').fill(text);
  await page.waitForTimeout(900);
  await settle(page);
}

(async () => {
  if (!chromium) { console.error('playwright-core not found'); process.exit(2); }
  console.log(`Stage 1.3.9 enquiry admin browser suite against ${BASE}`);
  const fx = JSON.parse(execFileSync(PHP, [FIXTURES, 'portals'], { encoding: 'utf8', env: process.env }));
  exec("DELETE FROM login_attempts WHERE email LIKE '%@sec-test.invalid'");
  // The fixture's suspended staff account is removed first: the Team page doesn't list suspended users
  // (pre-existing, reported in Stage 1.3.2) and nothing here needs it.
  exec('DELETE FROM users WHERE email = ?', [fx.accounts.suspended]);
  const efx = JSON.parse(execFileSync(PHP, [ENQ_FIXTURES, 'seed'], { encoding: 'utf8', env: process.env }));
  const E = efx.enquiries;
  const agent = one('SELECT u.id, u.full_name, p.agent_code FROM users u JOIN sales_agent_profiles p ON p.user_id = u.id WHERE u.email = ?', [fx.accounts.agent]);
  const piiValues = Object.values(E).flatMap((e) => [e.email, e.phone]).filter(Boolean);
  const browser = await chromium.launch({ channel: 'msedge', headless: true });
  const errors = [];
  const notFound = [];
  try {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('response', (r) => { if (r.status() === 404 && !/\/api\/enquiries\/0{8}/.test(r.url())) notFound.push(r.url()); });

    // ------------------------------------------------------------ navigation and inbox
    console.log('\nInbox');
    await signIn(page, fx.accounts.sa, fx.password, true);
    // /dashboard is the WeSafety Central Dashboard (Stage 1.3.6): open a platform page in the same sidebar section.
    await page.goto(`${BASE}/notifications`, { waitUntil: 'networkidle' });
    await page.locator('nav[aria-label="Main Navigation Menu"]').first().waitFor({ timeout: 25000 });
    await page.waitForTimeout(600);
    const navLink = page.locator('nav[aria-label="Main Navigation Menu"] a[href="/enquiries"]');
    const inNav = await navLink.count();
    check('Super Admin sidebar lists "Enquiries" (Communication)', inNav === 1 && /Enquiries/.test(await navLink.innerText()));
    // Loading state: hold the first inbox answer back for a moment.
    let held = false;
    await page.route(isList, async (route) => { if (!held) { held = true; await new Promise((r) => setTimeout(r, 2500)); } await route.continue().catch(() => {}); });
    await navLink.click();
    await page.waitForURL(/\/enquiries/, { timeout: 15000 });
    const skeleton = await page.locator('[aria-busy="true"][aria-label="Loading enquiries"]').waitFor({ timeout: 2000 }).then(() => true, () => false);
    check('loading state: a skeleton shows while the inbox loads', skeleton);
    await waitRows(page);
    await page.unroute(isList);
    const text = await page.locator('main').innerText();
    check('header, counts (27 unassigned · 0 assigned · 2 closed · 1 spam) and the intake-off notice',
      /Enquiries/.test(text) && /Unassigned\s*27/i.test(text) && /Assigned\s*0/i.test(text) && /Closed\s*2/i.test(text) && /Spam\s*1/i.test(text) && (await page.getByTestId('intake-off').count()) === 1, text.slice(0, 300).replace(/\s+/g, ' '));
    const headers = await page.$$eval('table[aria-label="Enquiries"] thead th', (els) => els.map((e) => e.textContent.trim().toLowerCase()));
    check('columns: contact, email & phone, market, enquiry type, submitted, status', ['contact', 'email & phone', 'market', 'enquiry type', 'submitted', 'status'].every((h) => headers.some((x) => x.startsWith(h))), headers.join('|'));
    const first = await inbox(page).locator('tbody tr').first().innerText();
    check('first row (newest): name, email, phone, market, type, date and status', /Fx Alpha Tran/.test(first) && first.includes(E.alpha.email) && first.includes(E.alpha.phone) && /Vietnam/.test(first) && /Course interest/.test(first) && /Unassigned/.test(first) && /\d{1,2} \w{3} 20\d\d/.test(first), first.replace(/\s+/g, ' '));
    const tabs = await page.getByRole('tablist', { name: 'Enquiry view' }).innerText();
    check('Active / Closed / All tabs with counts (27 / 3 / 30)', /Active\s*27/.test(tabs) && /Closed\s*3/.test(tabs) && /All\s*30/.test(tabs), tabs.replace(/\s+/g, ' '));

    // ------------------------------------------------------------ search, filters, sorting, pagination
    console.log('\nSearch, filters, sorting, pagination');
    await search(page, 'Kilo');
    let names = await rowNames(page);
    check('search by name narrows the list (2 × Fx Kilo Hoang)', names.length === 2 && names.every((n) => n === 'Fx Kilo Hoang'), names.join('|'));
    check('the search text is not put in the page address (it can be an email or phone)', !/kilo/i.test(page.url()), page.url());
    await search(page, E.delta.phone);
    names = await rowNames(page);
    check('search by phone number', names.length === 1 && names[0] === 'Fx Delta Ahmed', names.join('|'));
    await search(page, 'zzzz-no-such-contact');
    const empty = await page.getByTestId('enquiries-empty').innerText().catch(() => '');
    check('empty state when nothing matches, with "Clear filters"', /No enquiries match/.test(empty) && /Clear filters/.test(empty), empty.replace(/\s+/g, ' '));
    await page.getByRole('button', { name: 'Clear filters' }).click();
    await settle(page);
    await waitRows(page);
    await page.getByLabel('Market').click();
    await page.getByRole('option', { name: 'Pakistan' }).click();
    await settle(page);
    const markets = await page.$$eval('table[aria-label="Enquiries"] tbody tr td:nth-child(3)', (els) => els.map((e) => e.textContent));
    check('market filter: Pakistan rows only; kept in the address', markets.length > 0 && markets.every((m) => /Pakistan/.test(m)) && /market=pk/.test(page.url()), `${markets.length} ${page.url()}`);
    await page.getByLabel('Enquiry type').click();
    await page.getByRole('option', { name: 'Callback request' }).click();
    await settle(page);
    const types = await page.$$eval('table[aria-label="Enquiries"] tbody tr td:nth-child(4)', (els) => els.map((e) => e.textContent));
    check('enquiry type filter combines with market', types.length > 0 && types.every((t) => /Callback/.test(t)), types.join('|'));
    await page.getByRole('button', { name: 'Reset' }).click();
    await settle(page);
    await page.locator('th', { hasText: 'Contact' }).getByRole('button').click();
    await settle(page);
    names = await rowNames(page);
    const asc = [...names].sort((a, b) => a.localeCompare(b, 'en', { sensitivity: 'base' }));
    check('click "Contact": sorted A–Z (aria-sort ascending)', JSON.stringify(names) === JSON.stringify(asc) && /contact/i.test(await page.locator('th[aria-sort="ascending"]').innerText()), names.slice(0, 4).join('|'));
    await page.locator('th', { hasText: 'Contact' }).getByRole('button').click();
    await settle(page);
    names = await rowNames(page);
    const desc = [...names].sort((a, b) => b.localeCompare(a, 'en', { sensitivity: 'base' }));
    check('click again: Z–A (aria-sort descending)', JSON.stringify(names) === JSON.stringify(desc) && names[0] !== asc[0] && /contact/i.test(await page.locator('th[aria-sort="descending"]').innerText()), names.slice(0, 3).join('|'));
    check('sorting is kept in the address', /sort=name/.test(page.url()) && /dir=desc/.test(page.url()), page.url());
    await page.goto(`${BASE}/enquiries`, { waitUntil: 'networkidle' });
    await waitRows(page);
    await page.getByLabel('Rows per page').click();
    await page.getByRole('option', { name: '10 per page' }).click();
    await settle(page);
    const pag = await page.locator('nav[aria-label="Enquiries pagination"]').innerText();
    const page1 = await rowNames(page);
    await page.locator('nav[aria-label="Enquiries pagination"]').getByRole('button', { name: 'Next page' }).click();
    await settle(page);
    const page2 = await rowNames(page);
    check('pagination: 10 per page, "1–10 of 27", next page shows other rows (page=2 in the address)',
      /1[–-]10 of 27/.test(pag) && page1.length === 10 && page2.length === 10 && !page2.some((n, i) => n === page1[i] && n !== 'Fx Kilo Hoang') && /page=2/.test(page.url()), `${pag.replace(/\s+/g, ' ')} ${page.url()}`);
    await page.goto(`${BASE}/enquiries?group=closed`, { waitUntil: 'networkidle' });
    await waitRows(page);
    const closedText = await page.locator('section[aria-labelledby="enquiries-title"]').innerText();
    const closedRows = await inbox(page).locator('tbody tr').count();
    check('Closed tab: closed and spam enquiries only (3), separate from active', closedRows === 3 && /Closed enquiries/.test(closedText) && /Spam/.test(closedText) && !/Unassigned/.test(closedText.split('STATUS').slice(1).join('')), `${closedRows}`);

    // ------------------------------------------------------------ anonymised record
    let drawer = await openEnquiry(page, E.anon.number);
    let dtext = await drawer.innerText();
    check('anonymised enquiry: "Anonymised contact", explanation, no actions', /Anonymised contact/.test(dtext) && /Anonymised under the retention policy/.test(dtext) && (await drawer.getByRole('button', { name: 'Reopen' }).count()) === 0);
    await closeDrawer(page);

    // ------------------------------------------------------------ details
    console.log('\nDetails');
    await page.goto(`${BASE}/enquiries`, { waitUntil: 'networkidle' });
    await waitRows(page);
    drawer = await openEnquiry(page, E.alpha.number);
    dtext = await drawer.innerText();
    check('drawer: complete enquiry (contact, organisation, course, seats, language, source page)',
      dtext.includes(E.alpha.email) && dtext.includes(E.alpha.phone) && /Saigon Build Co/.test(dtext) && /IOSH Managing Safely/.test(dtext) && /Seats\s*4/.test(dtext) && /Vietnamese/.test(dtext) && /\/courses/.test(dtext), dtext.slice(0, 300).replace(/\s+/g, ' '));
    const consent = await drawer.getByTestId('enquiry-consent').innerText();
    check('consent: given, recorded time, privacy-notice version, marketing consent with its time, submission time',
      /Consent to be contacted\s*Given/.test(consent) && /Privacy notice\s*2026-12-test/.test(consent) && /Marketing consent\s*Yes/.test(consent) && /Submitted\s*\d/.test(consent) && /GMT|UTC/.test(consent), consent.replace(/\s+/g, ' '));
    const hist = await drawer.getByTestId('enquiry-history').innerText();
    check('history and assignment status shown (submitted; not assigned yet)', /Submitted on the website/.test(hist) && /Not assigned yet/.test(await drawer.getByTestId('enquiry-assignment').innerText()));
    const notifyBefore = (await drawer.getByTestId('enquiry-notification-status').innerText().catch(() => '')).replace(/\s+/g, ' ');
    check('Stage 1.3.11: Notifications section present; nobody notified yet for a fixture enquiry', /Notifications/i.test(notifyBefore) && /No one has been notified about this enquiry/.test(notifyBefore), notifyBefore);
    check('the open enquiry is addressed by its public id only (no personal data in the address)', page.url().includes(`enquiry=${E.alpha.uuid}`) && !piiValues.some((v) => page.url().includes(encodeURIComponent(v)) || page.url().includes(v)), page.url());

    // ------------------------------------------------------------ assignment
    console.log('\nAssignment');
    await drawer.getByRole('button', { name: 'Assign to sales agent' }).click();
    let dialog = page.getByTestId('assign-dialog');
    await dialog.getByTestId('assign-agents').waitFor({ timeout: 15000 });
    await dialog.getByRole('radio').first().waitFor({ timeout: 15000 });
    const assignBtn = dialog.getByRole('button', { name: /^Assign/ });
    check('assign dialog lists eligible agents; the confirm button stays disabled until one is chosen', (await dialog.getByRole('radio').count()) >= 1 && (await assignBtn.isDisabled()));
    await dialog.getByRole('radio', { name: new RegExp(agent.agent_code) }).click();
    const summary = await dialog.getByTestId('assign-summary').innerText();
    // Stage 1.3.11: the agent is now notified (the earlier wording promised "No email").
    check('the confirmation names what will happen (one CRM lead, source Website, the agent, agent notified)', /Creates one CRM lead/.test(summary) && summary.includes(agent.full_name) && /agent is notified/.test(summary) && !/No email/.test(summary), summary);
    await dialog.getByRole('button', { name: `Assign to ${agent.full_name}` }).click();
    await dialog.getByTestId('assign-done').waitFor({ timeout: 20000 });
    const leadShown = (await dialog.getByTestId('assigned-lead').innerText()).trim();
    const aRow = enquiryRow(E.alpha.uuid);
    check('assignment confirmation shows the CRM lead reference (= the stored lead)', /^LD-\d{5}$/.test(leadShown) && leadShown === `LD-${String(aRow.lead_id).padStart(5, '0')}` && aRow.status === 'assigned', `${leadShown} ${aRow.lead_id}`);
    check('exactly one lead created, source Website, for the chosen agent', openLeads(E.alpha.email) === 1 && one('SELECT source, sales_agent_id FROM sales_leads WHERE id = ?', [aRow.lead_id]).source === 'Website' && Number(one('SELECT sales_agent_id FROM sales_leads WHERE id = ?', [aRow.lead_id]).sales_agent_id) === Number(agent.id));
    const toastSeen = await page.getByText(new RegExp(`${E.alpha.number} assigned as lead ${leadShown}`)).count();
    check('a success toast names the enquiry and lead', toastSeen >= 1);
    await dialog.getByRole('button', { name: 'Done' }).click();
    await page.waitForTimeout(1200);
    const assignedPanel = await drawer.getByTestId('enquiry-assignment').innerText();
    check('drawer now shows the assignment: agent, CRM lead and its status, assigned by and when', assignedPanel.includes(agent.full_name) && assignedPanel.includes(leadShown) && /Assigned by/.test(assignedPanel), assignedPanel.replace(/\s+/g, ' '));
    check('history gains "Assigned as new lead"', (await drawer.getByTestId('enquiry-history').innerText()).includes(`Assigned as new lead ${leadShown}`));
    await drawer.locator('[data-testid="enquiry-notifications"] li[data-event="assigned"]').waitFor({ timeout: 10000 }).catch(() => {});
    const notifyAfter = (await drawer.getByTestId('enquiry-notification-status').innerText().catch(() => '')).replace(/\s+/g, ' ');
    check('Stage 1.3.11: Notifications section shows the agent was told in the platform (not read yet; no email while email is off), no addresses',
      (await drawer.locator('[data-testid="enquiry-notifications"] li[data-event="assigned"][data-email="none"]').count()) === 1 && notifyAfter.includes(agent.full_name)
        && /Sales agent/.test(notifyAfter) && /In the platform .+ not read yet/.test(notifyAfter) && /No email/.test(notifyAfter) && !notifyAfter.includes('@'), notifyAfter);
    check('no assign / close actions remain on an assigned enquiry', (await drawer.getByRole('button', { name: 'Assign to sales agent' }).count()) === 0 && (await drawer.getByRole('button', { name: 'Close enquiry' }).count()) === 0);
    await closeDrawer(page);
    await settle(page);
    const kpi = await page.locator('section[aria-label="Enquiry summary"]').innerText();
    check('counts update (26 unassigned · 1 assigned)', /Unassigned\s*26/i.test(kpi) && /Assigned\s*1/i.test(kpi), kpi.replace(/\s+/g, ' '));

    // ------------------------------------------------------------ duplicate prevention
    console.log('\nDuplicate prevention');
    drawer = await openEnquiry(page, E.kilo1.number);
    await drawer.getByRole('button', { name: 'Assign to sales agent' }).click();
    dialog = page.getByTestId('assign-dialog');
    await dialog.getByRole('radio', { name: new RegExp(agent.agent_code) }).click();
    await dialog.getByRole('button', { name: `Assign to ${agent.full_name}` }).click();
    await dialog.getByTestId('assign-done').waitFor({ timeout: 20000 });
    const kiloLead = (await dialog.getByTestId('assigned-lead').innerText()).trim();
    await dialog.getByRole('button', { name: 'Done' }).click();
    await closeDrawer(page);
    drawer = await openEnquiry(page, E.kilo2.number);
    const warn = await drawer.getByTestId('matching-leads').innerText().catch(() => '');
    check("second enquiry of the same contact warns about the open lead", warn.includes(kiloLead) && /already has an open CRM lead/.test(warn), warn.replace(/\s+/g, ' '));
    await drawer.getByRole('button', { name: 'Assign to sales agent' }).click();
    dialog = page.getByTestId('assign-dialog');
    await dialog.getByTestId('assign-link').waitFor({ timeout: 15000 });
    check('assign dialog offers only "link to the existing lead" (no agent list, no new lead)', (await dialog.getByTestId('assign-agents').count()) === 0 && /A new lead can't be created/.test(await dialog.innerText()));
    await dialog.getByRole('button', { name: `Link to ${kiloLead}` }).click();
    await dialog.getByTestId('assign-done').waitFor({ timeout: 20000 });
    const linkedText = await dialog.innerText();
    check('linked: same lead reference, still one lead for the contact', /Linked to the existing lead/.test(linkedText) && linkedText.includes(kiloLead) && openLeads(E.kilo1.email) === 1, linkedText.replace(/\s+/g, ' ').slice(0, 200));
    await dialog.getByRole('button', { name: 'Done' }).click();
    await closeDrawer(page);
    // A lead appears for the contact while the dialog is open (another user, the CRM): the API refuses a duplicate.
    drawer = await openEnquiry(page, E.lima.number);
    await drawer.getByRole('button', { name: 'Assign to sales agent' }).click();
    dialog = page.getByTestId('assign-dialog');
    await dialog.getByTestId('assign-agents').waitFor({ timeout: 15000 });
    await dialog.getByRole('radio', { name: new RegExp(agent.agent_code) }).click();
    const created = await page.evaluate(async ({ code, email }) => {
      const csrf = decodeURIComponent((document.cookie.split('; ').find((c) => c.startsWith('tst_csrf=')) || '').slice(9));
      const r = await fetch(`/api/sales-agents/${code}/leads`, { method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json', Accept: 'application/json', 'X-CSRF-Token': csrf }, body: JSON.stringify({ name: 'Fx Lima Butt', email, phone: '', source: 'Phone' }) });
      return r.status;
    }, { code: agent.agent_code, email: E.lima.email });
    await dialog.getByRole('button', { name: `Assign to ${agent.full_name}` }).click();
    const refused = await dialog.getByRole('alert').waitFor({ timeout: 15000 }).then(() => dialog.getByRole('alert').innerText(), () => '');
    await dialog.getByTestId('assign-link').waitFor({ timeout: 15000 }).catch(() => {});
    check('a lead created meanwhile: the API refuses a duplicate, the dialog explains and switches to "link"',
      [200, 201].includes(created) && /already has an open lead/i.test(refused) && (await dialog.getByTestId('assign-link').count()) === 1 && openLeads(E.lima.email) === 1 && enquiryRow(E.lima.uuid).status === 'new', `${created} ${refused}`);
    await dialog.getByRole('button', { name: 'Cancel' }).click();
    await closeDrawer(page);

    // ------------------------------------------------------------ close, spam, reopen
    console.log('\nClosing, spam, reopening');
    drawer = await openEnquiry(page, E.delta.number);
    await drawer.getByRole('button', { name: 'Close enquiry' }).click();
    let sdlg = page.getByTestId('status-dialog');
    await sdlg.waitFor({ timeout: 10000 });
    check('closing asks for confirmation first', new RegExp(`Close ${E.delta.number}\\?`).test(await sdlg.innerText()));
    await sdlg.getByRole('button', { name: 'Cancel' }).click();
    await page.waitForTimeout(600);
    check('Cancel leaves the enquiry unchanged', enquiryRow(E.delta.uuid).status === 'new');
    await drawer.getByRole('button', { name: 'Close enquiry' }).click();
    sdlg = page.getByTestId('status-dialog');
    await sdlg.getByLabel('Reason (optional)').fill('Answered by phone');
    await sdlg.getByRole('button', { name: 'Close enquiry' }).click();
    await page.getByText(`${E.delta.number} closed`).waitFor({ timeout: 15000 });
    await page.waitForTimeout(1000);
    const dRow = enquiryRow(E.delta.uuid);
    const dHist = await drawer.getByTestId('enquiry-history').innerText();
    check('confirmed: closed with its reason; history shows who closed it and why', dRow.status === 'closed' && dRow.status_reason === 'Answered by phone' && /Closed/.test(dHist) && /Reason: Answered by phone/.test(dHist), dHist.replace(/\s+/g, ' ').slice(-200));
    await closeDrawer(page);
    await settle(page);
    check('the closed enquiry leaves the Active list', (await page.getByRole('button', { name: `View ${E.delta.number}`, exact: true }).count()) === 0);
    await search(page, E.hotel.number);
    const hotelRow = inbox(page).locator(`tr[data-enquiry="${E.hotel.number}"]`);
    await hotelRow.getByRole('button', { name: `Actions for ${E.hotel.number}` }).click();
    await page.getByRole('menuitem', { name: 'Mark as spam' }).click();
    sdlg = page.getByTestId('status-dialog');
    check('marking as spam asks for confirmation', new RegExp(`Mark ${E.hotel.number} as spam\\?`).test(await sdlg.innerText()));
    await sdlg.getByRole('button', { name: 'Mark as spam' }).click();
    await page.getByText(`${E.hotel.number} marked as spam`).waitFor({ timeout: 15000 });
    check('…then it is spam', enquiryRow(E.hotel.uuid).status === 'spam');
    await search(page, '');
    await page.getByRole('tab', { name: /Closed/ }).click();
    await settle(page);
    await waitRows(page);
    const deltaInClosed = inbox(page).locator(`tr[data-enquiry="${E.delta.number}"]`);
    check('Closed tab now holds the closed and spam enquiries (5)', (await inbox(page).locator('tbody tr').count()) === 5 && (await deltaInClosed.count()) === 1);
    await deltaInClosed.getByRole('button', { name: `Actions for ${E.delta.number}` }).click();
    await page.getByRole('menuitem', { name: 'Reopen' }).click();
    sdlg = page.getByTestId('status-dialog');
    check('reopening asks for confirmation', new RegExp(`Reopen ${E.delta.number}\\?`).test(await sdlg.innerText()));
    await sdlg.getByRole('button', { name: 'Reopen' }).click();
    await page.getByText(`${E.delta.number} reopened`).waitFor({ timeout: 15000 });
    await settle(page);
    check('reopened: back to unassigned and out of the Closed tab', enquiryRow(E.delta.uuid).status === 'new' && (await inbox(page).locator(`tr[data-enquiry="${E.delta.number}"]`).count()) === 0);

    // ------------------------------------------------------------ audit log
    console.log('\nAudit log');
    await page.goto(`${BASE}/audit-logs`, { waitUntil: 'networkidle' });
    await page.getByPlaceholder('Search logs by actor, action, or target...').fill(E.delta.number);
    await page.waitForTimeout(1500);
    await settle(page);
    const auditText = await page.locator('main').innerText();
    check('Audit Logs page shows the enquiry status changes', /Website enquiry status changed/.test(auditText) && auditText.includes(E.delta.number), auditText.slice(0, 200).replace(/\s+/g, ' '));
    await page.getByPlaceholder('Search logs by actor, action, or target...').fill(E.alpha.number);
    await page.waitForTimeout(1500);
    await settle(page);
    check('…and the assignment ("Website enquiry assigned")', /Website enquiry assigned/.test(await page.locator('main').innerText()));

    // ------------------------------------------------------------ browser storage
    const stored = await page.evaluate(() => JSON.stringify({ l: { ...localStorage }, s: { ...sessionStorage } }));
    check('no enquiry email or phone is kept in browser storage', !piiValues.some((v) => stored.includes(v)), `${stored.length} bytes`);

    // ------------------------------------------------------------ error and access-denied states
    console.log('\nError and access-denied states');
    await page.route(isList, (route) => route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ success: false, message: 'Server error.' }) }));
    await page.goto(`${BASE}/enquiries`, { waitUntil: 'networkidle' });
    const errShown = await page.getByText("We couldn't load the enquiries").waitFor({ timeout: 25000 }).then(() => true, () => false);
    check('error state with "Try again" when the API fails', errShown && (await page.getByRole('button', { name: 'Try again' }).count()) === 1);
    await page.unroute(isList);
    await page.getByRole('button', { name: 'Try again' }).click();
    const recovered = await inbox(page).locator('tbody tr').first().waitFor({ timeout: 20000 }).then(() => true, () => false);
    check('"Try again" recovers once the API answers', recovered);
    await page.route(isList, (route) => route.fulfill({ status: 403, contentType: 'application/json', body: JSON.stringify({ success: false, message: 'You do not have permission.', code: 'forbidden_test' }) }));
    await page.goto(`${BASE}/enquiries`, { waitUntil: 'networkidle' });
    const deniedShown = await page.getByText("You don't have access to website enquiries").waitFor({ timeout: 20000 }).then(() => true, () => false);
    check('access-denied state when the server refuses (403); no rows rendered', deniedShown && (await inbox(page).count()) === 0);
    await page.unroute(isList);

    // ------------------------------------------------------------ phone layout
    console.log('\nPhone layout');
    const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, storageState: await ctx.storageState() });
    const pp = await phone.newPage();
    pp.on('pageerror', (e) => errors.push('phone: ' + e.message));
    await pp.goto(`${BASE}/enquiries`, { waitUntil: 'networkidle' });
    await pp.locator('ul[aria-label="Enquiries"] li').first().waitFor({ timeout: 25000 });
    const tableVisible = await pp.locator('table[aria-label="Enquiries"]').isVisible();
    check('phone: cards instead of the table, with the sort menu', !tableVisible && (await pp.locator('ul[aria-label="Enquiries"] li').count()) > 0 && (await pp.getByLabel('Sort by').isVisible()));
    await pp.getByRole('button', { name: `View ${E.bravo.number}`, exact: true }).first().click();
    const phoneDrawer = await pp.locator('[data-testid="enquiry-history"]').waitFor({ timeout: 15000 }).then(() => true, () => false);
    const box = await pp.locator('[data-testid="enquiry-drawer"]').boundingBox();
    check('phone: the details open full width', phoneDrawer && box && box.width >= 380, JSON.stringify(box));
    await phone.close();

    // ------------------------------------------------------------ other roles and visitors
    console.log('\nAccess denial');
    for (const [k, email] of [['Admin', fx.accounts.admin], ['Sales agent', fx.accounts.agent]]) {
      const c = await browser.newContext();
      const p = await c.newPage();
      const leaked = [];
      p.on('response', async (r) => { if (isList(r.url()) || /\/api\/enquiries\//.test(r.url())) leaked.push(`${r.status()} ${r.url()}`); });
      await signIn(p, email, fx.password, false);
      await p.goto(`${BASE}/enquiries`, { waitUntil: 'networkidle' });
      await p.waitForTimeout(2500);
      const url = new URL(p.url());
      const body = await p.locator('body').innerText();
      // The sales agent legitimately sees the CRM leads assigned to them above (their own leads); no other enquiry contact may appear.
      const ownLeadEmails = k === 'Sales agent' ? q('SELECT email FROM sales_leads WHERE sales_agent_id = ? AND deleted_at IS NULL', [agent.id]).map((r) => r.email) : [];
      const others = Object.values(E).filter((e) => e.email && !ownLeadEmails.includes(e.email));
      const shown = others.filter((e) => body.includes(e.email) || (e.phone && body.includes(e.phone)) || (e.name && body.includes(e.name)));
      check(`${k}: /enquiries sends them back to their own portal; no enquiry data requested or shown${ownLeadEmails.length ? ' (only their own assigned leads)' : ''}`,
        url.pathname !== '/enquiries' && !leaked.some((l) => l.startsWith('200')) && shown.length === 0 && others.length > 20, `${url.pathname} ${leaked.join(',')} shown=${shown.map((e) => e.number).join(',')} own=${ownLeadEmails.length}`);
      check(`${k}: no "Enquiries" item in their navigation`, (await p.locator('a[href="/enquiries"]').count()) === 0);
      await c.close();
    }
    const anonCtx = await browser.newContext();
    const ap = await anonCtx.newPage();
    const anonLeaks = [];
    ap.on('response', (r) => { if (isList(r.url())) anonLeaks.push(r.status()); });
    await ap.goto(`${BASE}/enquiries`, { waitUntil: 'networkidle' });
    await ap.waitForTimeout(2000);
    check('signed-out visitor: /enquiries redirects to sign-in; nothing loaded', /\/login/.test(ap.url()) && !anonLeaks.includes(200), `${ap.url()} ${anonLeaks.join(',')}`);
    await anonCtx.close();

    check('no JavaScript errors on any page', errors.length === 0, errors.join(' | '));
    // /api/customers: the WeSafety central dashboard's shared-customers.js calls it; it isn't implemented in the PHP API and
    // the page falls back to localStorage (pre-existing, recorded in the Phase 1.2 audit). Not part of this stage.
    check('no missing files (404) other than expected', notFound.filter((u) => !/favicon|\.map$/.test(u) && new URL(u).pathname !== '/api/customers').length === 0, notFound.join(' | '));
  } catch (e) {
    check('suite ran to completion', false, e.stack || String(e));
  } finally {
    await browser.close();
    try {
      const data = JSON.parse(execFileSync(PHP, [ENQ_FIXTURES, 'export'], { encoding: 'utf8', env: process.env }));
      fs.mkdirSync(path.dirname(EXPORT), { recursive: true });
      fs.writeFileSync(EXPORT, JSON.stringify({ note: 'Synthetic Stage 1.3.9 browser test data (test database only), exported before cleanup.', ...data }, null, 2));
      execFileSync(PHP, [ENQ_FIXTURES, 'teardown'], { encoding: 'utf8', env: process.env });
      execFileSync(PHP, [FIXTURES, 'teardown'], { encoding: 'utf8', env: process.env });
      exec("DELETE FROM login_attempts WHERE email LIKE '%@sec-test.invalid'");
      check('test data exported and removed (fixture enquiries deleted, leads soft-deleted, accounts removed)',
        Number(one("SELECT COUNT(*) AS n FROM website_enquiries WHERE source = 'fixture-139'").n) === 0 && Number(one("SELECT COUNT(*) AS n FROM sales_leads WHERE email LIKE '%@enq-test.invalid' AND deleted_at IS NULL").n) === 0);
    } catch (e) {
      check('cleanup', false, e.message);
    }
    fs.writeFileSync(OUT, JSON.stringify({ suite: 'Stage 1.3.9 enquiry admin browser', base: BASE, ranAt: new Date().toISOString(), pass, fail, results }, null, 2));
    console.log(`\n${pass} passed, ${fail} failed -> ${path.relative(ROOT, OUT)}`);
    process.exit(fail ? 1 : 0);
  }
})();
