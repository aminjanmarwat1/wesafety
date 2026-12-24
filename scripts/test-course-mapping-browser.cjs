/**
 * Stage 1.3.12 browser suite (Microsoft Edge via playwright-core, the real UI through the local gateway): the course
 * details in Super Admin → Enquiries (inbox course line and request filter, the drawer's Course section, the assign
 * dialog's course outcome), the Course mapping sheet (search, link, unlink) and the sales agent's CRM lead drawer
 * ("Website enquiry" section). Also: access denied for other roles and no enquiry data left in browser storage.
 *
 *   BASE_URL=http://127.0.0.1:3171 DB_DATABASE=tst_... DB_HOST=127.0.0.1 node scripts/test-course-mapping-browser.cjs
 *
 * Enquiries are synthetic rows written straight into the TEST database (source fixture-1312); the public intake stays
 * off. Platform test courses and links are created for the run. Everything is exported to the stage backup folder and
 * then removed (leads soft-deleted). Writes docs/architecture/phase-1-3-12-browser-results.json.
 */
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { execFileSync, spawnSync } = require('node:child_process');

let chromium;
for (const c of [process.env.PLAYWRIGHT_CORE, 'C:/xampp/htdocs/bestplants-react/node_modules/playwright-core', 'playwright-core'].filter(Boolean)) {
  try { ({ chromium } = require(c)); break; } catch { /* next */ }
}
const BASE = process.env.BASE_URL || 'http://127.0.0.1:3171';
const ROOT = path.resolve(__dirname, '..');
const API_ROOT = path.join(ROOT, 'apps', 'platform', 'api');
const PHP = process.env.PHP_BIN || (fs.existsSync('C:\\xampp\\php\\php.exe') ? 'C:\\xampp\\php\\php.exe' : 'php');
const FIXTURES = path.join(__dirname, 'security-fixtures.php');
const OUT = path.join(ROOT, 'docs', 'architecture', 'phase-1-3-12-browser-results.json');
const EXPORT = path.join(ROOT, 'backups', 'phase-1.3.12-course-mapping-2026-12-21', 'browser-test-data-export.json');
const RUN = crypto.randomBytes(3).toString('hex');
const DOMAIN = `@crsb-${RUN}.enq-test.invalid`;
const SOURCE = 'fixture-1312';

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

/** A synthetic enquiry as the intake stores it (classification columns included). */
function seedEnquiry(o) {
  return Number(phpCode(`${BOOT} use App\\Helpers\\Str;
    DB::query("INSERT INTO website_enquiries (uuid, submission_id, enquiry_type, market, currency, language, source, source_page, full_name, email, phone, phone_key,
               course_interest, website_course_ref, course_request, message, details, consent_at, consent_version, marketing_consent, fingerprint, ip_hash, status)
               VALUES (?, ?, ?, ?, ?, 'en', ?, '/en/global-courses/', ?, ?, ?, ?, ?, ?, ?, NULL, ?, UTC_TIMESTAMP(), '2026-12-test', 0, ?, ?, 'new')",
      [Str::uuid(), Str::uuid(), ${JSON.stringify(o.type)}, ${JSON.stringify(o.market)}, ${JSON.stringify(o.currency)}, ${JSON.stringify(SOURCE)},
       ${JSON.stringify(o.name)}, ${JSON.stringify(o.email)}, ${JSON.stringify(o.phone)}, ${JSON.stringify(o.phone.replace(/\D/g, '').slice(-10))},
       ${JSON.stringify(o.course)}, ${JSON.stringify(o.ref)}, ${JSON.stringify(o.request)}, ${JSON.stringify(JSON.stringify(o.details))},
       bin2hex(random_bytes(32)), bin2hex(random_bytes(32))]);
    echo DB::lastId();`));
}

async function signIn(page, email, password, superAdmin) {
  if (superAdmin) {
    await page.goto(`${BASE}/admin`, { waitUntil: 'networkidle' });
    await page.waitForTimeout(1500);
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
const settle = async (page) => { await page.waitForLoadState('networkidle').catch(() => {}); await page.waitForTimeout(500); };

(async () => {
  if (!chromium) { console.error('playwright-core not found'); process.exit(2); }
  console.log(`Stage 1.3.12 course mapping browser suite (run ${RUN}) against ${BASE}`);
  const fx = JSON.parse(execFileSync(PHP, [FIXTURES, 'portals'], { encoding: 'utf8', env: process.env }));
  exec("DELETE FROM login_attempts WHERE email LIKE '%@sec-test.invalid'");
  const agent = one('SELECT u.id, u.full_name, p.agent_code FROM users u JOIN sales_agent_profiles p ON p.user_id = u.id WHERE u.email = ?', [fx.accounts.agent]);
  const courseIds = [];
  const mkCourse = (code, title, status) => { const id = Number(phpCode(`${BOOT} use App\\Helpers\\Str;
    DB::query("INSERT INTO courses (uuid, code, title, slug, price, currency, status) VALUES (?, ?, ?, ?, 0, 'PKR', ?)", [Str::uuid(), ${JSON.stringify(code)}, ${JSON.stringify(title)}, ${JSON.stringify(code.toLowerCase())}, ${JSON.stringify(status)}]);
    echo DB::lastId();`)); courseIds.push(id); return id; };
  const ioshId = mkCourse(`B12A-${RUN}`, `Browser IOSH Managing Safely ${RUN}`, 'active');
  const gwoCode = `B12G-${RUN}`;
  mkCourse(gwoCode, `Browser GWO Sea Survival ${RUN}`, 'active');
  exec('DELETE FROM website_course_map');
  exec('INSERT INTO website_course_map (website_ref, course_id, mapped_at) VALUES (?, ?, UTC_TIMESTAMP())', ['global-20', ioshId]);
  const E = {
    reg: { type: 'quotation', market: 'vn', currency: 'USD', name: `Browser Reg ${RUN}`, email: `reg${DOMAIN}`, phone: `+84 91${String(parseInt(RUN, 16) % 10000000).padStart(7, '0')}`, course: 'IOSH Managing safely', ref: 'global-20', request: 'registration', details: { format: 'Classroom', preferred_date: '2027-02-15' } },
    pkr: { type: 'quotation', market: 'pk', currency: 'PKR', name: `Browser Pkr ${RUN}`, email: `pkr${DOMAIN}`, phone: `+92 30${String(parseInt(RUN, 16) % 100000000).padStart(8, '0')}`, course: 'GWO Sea Survival', ref: 'global-57', request: 'quotation', details: { format: 'Classroom' } },
    unknown: { type: 'quotation', market: 'vn', currency: 'USD', name: `Browser Unknown ${RUN}`, email: `unk${DOMAIN}`, phone: `+84 92${String(parseInt(RUN, 16) % 10000000).padStart(7, '0')}`, course: 'Underwater basket weaving', ref: null, request: 'quotation', details: { format: 'Classroom' } },
  };
  for (const e of Object.values(E)) { e.id = seedEnquiry(e); e.number = `ENQ-${String(e.id).padStart(5, '0')}`; e.uuid = one('SELECT uuid FROM website_enquiries WHERE id = ?', [e.id]).uuid; }
  const pii = Object.values(E).flatMap((e) => [e.email, e.phone]);
  const browser = await chromium.launch({ channel: 'msedge', headless: true });
  const errors = [];
  let leadNo = null;
  try {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push(e.message));

    console.log('\nInbox, drawer and assignment (Super Admin)');
    await signIn(page, fx.accounts.sa, fx.password, true);
    await page.goto(`${BASE}/enquiries`, { waitUntil: 'networkidle' });
    await page.locator('table[aria-label="Enquiries"] tbody tr').first().waitFor({ timeout: 30000 });
    await settle(page);
    check('"Course mapping" button on the Enquiries page', await page.getByRole('button', { name: 'Course mapping' }).isVisible());
    const regRow = page.locator(`table[aria-label="Enquiries"] tr[data-enquiry="${E.reg.number}"]`);
    const regLine = await regRow.getByTestId('enquiry-course-line').innerText().catch(() => '');
    check('inbox row shows the request and the course ("Registration · IOSH Managing safely")', /Registration · IOSH Managing safely/.test(regLine), regLine);
    const pkrLine = await page.locator(`table[aria-label="Enquiries"] tr[data-enquiry="${E.pkr.number}"]`).getByTestId('enquiry-course-line').innerText().catch(() => '');
    check('an unlinked course is flagged in the inbox ("Not linked")', /Quotation · GWO Sea Survival · Not linked/.test(pkrLine), pkrLine);
    const unkLine = await page.locator(`table[aria-label="Enquiries"] tr[data-enquiry="${E.unknown.number}"]`).getByTestId('enquiry-course-line').innerText().catch(() => '');
    check('an unrecognised course keeps the typed name ("Not in catalogue")', /Underwater basket weaving · Not in catalogue/.test(unkLine), unkLine);
    // Request filter
    await page.getByRole('combobox', { name: 'Course request' }).click();
    await page.getByRole('option', { name: 'Quotation request' }).click();
    await page.waitForURL(/request=quotation/, { timeout: 10000 });
    await settle(page);
    const shown = await page.$$eval('table[aria-label="Enquiries"] tbody tr', (rs) => rs.map((r) => r.getAttribute('data-enquiry')));
    check('the "Course request" filter shows only quotation requests and is kept in the URL', shown.includes(E.pkr.number) && shown.includes(E.unknown.number) && !shown.includes(E.reg.number), shown.join(','));
    await page.getByRole('button', { name: 'Reset' }).click();
    await settle(page);
    // Drawer
    await page.getByRole('button', { name: `View ${E.reg.number}`, exact: true }).first().click();
    const drawer = page.locator('[data-testid="enquiry-drawer"]');
    const course = drawer.getByTestId('enquiry-course');
    await course.waitFor({ timeout: 20000 });
    const ct = await course.innerText();
    check('drawer Course section: request, course, website reference, provider', /Registration at a published fee/.test(ct) && /IOSH Managing safely/.test(ct) && /global-20/.test(ct) && /IOSH/.test(ct), ct.slice(0, 300));
    check('drawer shows the published fee exactly (USD 590.00) and the platform course', /USD 590\.00/.test(ct) && ct.includes(`B12A-${RUN}`) && /Linked/.test(ct));
    check('drawer fee note: final amount confirmed by TST', /confirmed by TST/.test(await drawer.getByTestId('enquiry-fee-note').innerText()));
    // Assign dialog
    await drawer.getByRole('button', { name: 'Assign to sales agent' }).click();
    const dialog = page.getByTestId('assign-dialog');
    await dialog.getByTestId('assign-agents').waitFor({ timeout: 20000 });
    const courseOutcome = await dialog.getByTestId('assign-course').innerText();
    check('assign dialog says which platform course the new lead gets', courseOutcome.includes(`platform course B12A-${RUN}`), courseOutcome);
    await dialog.getByRole('radio', { name: new RegExp(agent.agent_code) }).click();
    const summary = await dialog.getByTestId('assign-summary').innerText();
    check('the existing confirmation text is unchanged (one CRM lead, source Website, agent notified)', /Creates one CRM lead/.test(summary) && /agent is notified/.test(summary));
    await dialog.getByRole('button', { name: new RegExp(`^Assign to ${agent.full_name}`) }).click();
    await dialog.getByTestId('assign-done').waitFor({ timeout: 20000 });
    leadNo = (await dialog.getByTestId('assigned-lead').innerText()).trim();
    const lead = one('SELECT course_id, expected_value FROM sales_leads WHERE id = ?', [Number(leadNo.replace(/\D/g, ''))]);
    check('the new CRM lead has the linked platform course and expected value 0', Number(lead?.course_id) === ioshId && Number(lead?.expected_value) === 0, JSON.stringify(lead));
    await dialog.getByRole('button', { name: 'Done' }).click();
    await page.getByTestId('assign-dialog').waitFor({ state: 'detached', timeout: 10000 }).catch(() => {});
    const leadCourseRow = await drawer.getByTestId('enquiry-assignment').innerText();
    check('drawer shows the lead course after assignment', leadCourseRow.includes(`B12A-${RUN}`), leadCourseRow);
    for (let i = 0; i < 3 && (await drawer.count()); i++) { await page.keyboard.press('Escape'); await drawer.waitFor({ state: 'detached', timeout: 5000 }).catch(() => {}); }

    console.log('\nCourse mapping sheet');
    await page.getByRole('button', { name: 'Course mapping' }).click();
    const sheet = page.getByTestId('course-mapping');
    await sheet.getByTestId('course-mapping-summary').waitFor({ timeout: 20000 });
    const sum = await sheet.getByTestId('course-mapping-summary').innerText();
    check('summary: 91 website courses, 1 linked', /Website courses\s*91/.test(sum) && /Linked\s*1/.test(sum), sum.replace(/\s+/g, ' '));
    await sheet.getByLabel('Find a website course').fill('GWO Sea');
    await page.waitForTimeout(400);
    const rows = sheet.locator('li[data-ref]');
    check('search narrows the list to GWO Sea Survival', (await rows.count()) === 1 && (await rows.first().getAttribute('data-ref')) === 'global-57');
    await sheet.getByRole('combobox', { name: 'Platform course for GWO Sea Survival' }).click();
    await page.getByRole('option', { name: new RegExp(`^${gwoCode} · `) }).click();
    await page.waitForFunction((code) => document.querySelector('li[data-ref="global-57"]')?.getAttribute('data-link') === 'linked' && document.querySelector('li[data-ref="global-57"]')?.textContent.includes(code), gwoCode, { timeout: 15000 }).catch(() => {});
    const linked = one('SELECT c.code FROM website_course_map m JOIN courses c ON c.id = m.course_id WHERE m.website_ref = ?', ['global-57']);
    check('choosing a platform course links it (saved, badge "Linked")', linked?.code === gwoCode && (await rows.first().getAttribute('data-link')) === 'linked', JSON.stringify(linked));
    await sheet.getByRole('combobox', { name: 'Platform course for GWO Sea Survival' }).click();
    await page.getByRole('option', { name: 'Not linked' }).click();
    await page.waitForFunction(() => document.querySelector('li[data-ref="global-57"]')?.getAttribute('data-link') === 'not_linked', null, { timeout: 15000 }).catch(() => {});
    check('"Not linked" unlinks it', one('SELECT course_id FROM website_course_map WHERE website_ref = ?', ['global-57'])?.course_id === null);
    const archivedOffered = await (async () => { await sheet.getByRole('combobox', { name: 'Platform course for GWO Sea Survival' }).click(); const t = await page.getByRole('listbox').innerText(); await page.keyboard.press('Escape'); return t; })();
    check('only existing, non-archived platform courses are offered', archivedOffered.includes(gwoCode) && !/archived/i.test(archivedOffered));
    await page.keyboard.press('Escape');
    await sheet.waitFor({ state: 'detached', timeout: 5000 }).catch(() => {});
    const storage = await page.evaluate(() => JSON.stringify({ ...localStorage }) + JSON.stringify({ ...sessionStorage }));
    check('no enquiry contact data in browser storage', !pii.some((v) => storage.includes(v)));

    console.log('\nCRM lead drawer (sales agent)');
    const ctx2 = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const agentPage = await ctx2.newPage();
    agentPage.on('pageerror', (e) => errors.push(e.message));
    await signIn(agentPage, fx.accounts.agent, fx.password, false);
    await agentPage.goto(`${BASE}/sales-agent/leads?lead=${leadNo}`, { waitUntil: 'networkidle' });
    const section = agentPage.getByTestId('lead-website-enquiries');
    await section.waitFor({ timeout: 30000 });
    const st = await section.innerText();
    check('the lead drawer shows the website enquiry: number, source, course, request, fee', st.includes(E.reg.number) && /Website · Vietnam/.test(st) && /IOSH Managing safely/.test(st) && /Registration at a published fee/.test(st) && /USD 590\.00/.test(st), st.slice(0, 300));
    check('the platform course and the preferred date are shown', st.includes(`Platform course B12A-${RUN}`) && st.includes('2027-02-15'));
    const drawerText = await agentPage.getByRole('dialog').innerText();
    check('the lead\'s own course is the linked platform course', drawerText.includes(`Browser IOSH Managing Safely ${RUN}`));

    console.log('\nAccess');
    const ctx3 = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const adminPage = await ctx3.newPage();
    await signIn(adminPage, fx.accounts.admin, fx.password, false);
    await adminPage.goto(`${BASE}/enquiries`, { waitUntil: 'networkidle' });
    await adminPage.waitForTimeout(2500);
    const adminText = await adminPage.locator('body').innerText();
    check('Admin-portal staff do not get the enquiries page or the Course mapping button', !(await adminPage.getByRole('button', { name: 'Course mapping' }).count()) && !pii.some((v) => adminText.includes(v)));
    check('no JavaScript errors in the pages', errors.length === 0, errors.join(' | '));
  } catch (e) {
    check('suite ran to completion', false, e.stack || String(e));
  } finally {
    await browser.close();
    try {
      const data = {
        enquiries: q('SELECT id, enquiry_type, market, currency, course_interest, website_course_ref, course_request, status, lead_id FROM website_enquiries WHERE source = ?', [SOURCE]),
        leads: q('SELECT id, sales_agent_id, course_id, source, status, expected_value, notes FROM sales_leads WHERE email LIKE ?', [`%${DOMAIN}`]),
        courseLinks: q('SELECT website_ref, course_id, mapped_at FROM website_course_map'),
        courses: q(`SELECT id, code, title, status FROM courses WHERE id IN (${courseIds.join(',') || 0})`),
      };
      fs.mkdirSync(path.dirname(EXPORT), { recursive: true });
      fs.writeFileSync(EXPORT, JSON.stringify({ run: RUN, note: 'Synthetic Stage 1.3.12 browser test data (test database only), exported before cleanup.', ...data }, null, 2));
      exec('UPDATE sales_leads SET deleted_at = UTC_TIMESTAMP(), course_id = NULL WHERE email LIKE ?', [`%${DOMAIN}`]);
      exec('DELETE FROM website_enquiries WHERE source = ?', [SOURCE]);
      exec('DELETE FROM website_course_map');
      if (courseIds.length) exec(`DELETE FROM courses WHERE id IN (${courseIds.join(',')})`);
      execFileSync(PHP, [FIXTURES, 'teardown'], { encoding: 'utf8', env: process.env });
      exec("DELETE FROM login_attempts WHERE email LIKE '%@sec-test.invalid'");
      check('test data exported and removed', Number(one('SELECT COUNT(*) AS n FROM website_enquiries WHERE source = ?', [SOURCE]).n) === 0 && Number(one('SELECT COUNT(*) AS n FROM website_course_map').n) === 0);
    } catch (e) {
      check('cleanup', false, e.message);
    }
    fs.writeFileSync(OUT, JSON.stringify({ suite: 'Stage 1.3.12 course mapping browser', run: RUN, ranAt: new Date().toISOString(), pass, fail, results }, null, 2));
    console.log(`\n${pass} passed, ${fail} failed -> ${path.relative(ROOT, OUT)}`);
    process.exit(fail ? 1 : 0);
  }
})();
