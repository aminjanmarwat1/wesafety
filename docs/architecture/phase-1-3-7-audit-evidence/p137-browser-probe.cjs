/**
 * Stage 1.3.7 audit probe (website forms, Microsoft Edge). LOCAL throwaway stack only.
 * Fills and submits every public website form and records: network requests after submit, the navigation
 * the submit asks for (mailto:, external site), the visible result, and database row counts before/after.
 *   BASE_URL=http://127.0.0.1:3137 DB_DATABASE=tst_audit_p137 node p137-browser-probe.cjs <out.json> <shots dir>
 */
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { chromium } = require('C:/xampp/htdocs/bestplants-react/node_modules/playwright-core');

const BASE = process.env.BASE_URL;
if (!['127.0.0.1', 'localhost'].includes(new URL(BASE).hostname)) { console.error('loopback only'); process.exit(2); }
const DBN = process.env.DB_DATABASE;
if (DBN !== 'tst_audit_p137') { console.error('unexpected database'); process.exit(2); }
const [OUT, SHOTS] = process.argv.slice(2);
fs.mkdirSync(SHOTS, { recursive: true });
const sql = (q) => execFileSync('C:/xampp/mysql/bin/mysql.exe', ['-u', 'root', '-h', '127.0.0.1', '-N', '-B', DBN, '-e', q], { encoding: 'utf8' }).trim();
const TABLES = ['users', 'students', 'sales_leads', 'customers', 'support_requests', 'mail_outbox', 'user_activity_logs', 'orders'];
const counts = () => Object.fromEntries(TABLES.map((t) => [t, Number(sql(`SELECT COUNT(*) FROM ${t}`))]));

// Fills every visible, enabled field of a form with neutral test values (in the page).
const FILL = (sel) => {
  const f = document.querySelector(sel);
  if (!f) return { error: 'form not found' };
  const set = (el, v) => { const d = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value'); d.set.call(el, v); el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); };
  const filled = [];
  const radiosDone = new Set();
  for (const el of f.querySelectorAll('input, select, textarea')) {
    const vis = !!(el.offsetWidth || el.offsetHeight || el.getClientRects().length);
    if (!vis || el.disabled) continue;
    const t = (el.type || '').toLowerCase(), n = (el.name || '').toLowerCase();
    if (['hidden', 'submit', 'button', 'file', 'reset', 'search'].includes(t)) continue;
    if (t === 'checkbox') { if (el.required || /consent|agree|terms|privacy/.test(n)) { el.checked = true; el.dispatchEvent(new Event('change', { bubbles: true })); filled.push(n); } continue; }
    if (t === 'radio') { if (!radiosDone.has(n)) { el.checked = true; el.dispatchEvent(new Event('change', { bubbles: true })); radiosDone.add(n); filled.push(n); } continue; }
    if (el.tagName === 'SELECT') { if (!el.value) { const o = [...el.options].find((x) => x.value); if (o) { el.value = o.value; el.dispatchEvent(new Event('change', { bubbles: true })); } } filled.push(n); continue; }
    if (el.value) continue;
    let v = 'Audit probe text';
    if (t === 'email' || /email/.test(n)) v = 'audit.probe@p137-test.invalid';
    else if (t === 'tel' || /phone|mobile/.test(n)) v = '0912345678';
    else if (t === 'month') v = '2027-03';
    else if (t === 'date') v = '2027-03-15';
    else if (t === 'number') v = el.min || '1';
    else if (t === 'url' || /profile|website|url/.test(n)) v = 'https://example.invalid/profile';
    else if (/^name$|full.?name|contact|first|last/.test(n)) v = 'Audit Probe';
    if (el.maxLength > 0 && v.length > el.maxLength) v = v.slice(0, el.maxLength);
    set(el, v); filled.push(n);
  }
  return { filled, valid: f.checkValidity() };
};

(async () => {
  const browser = await chromium.launch({ channel: 'msedge', headless: true });
  const results = [];
  const before = counts();
  const FORMS = [
    { key: 'contact', page: '/contact/', form: '#enquiry-form', label: 'Contact / enquiry (contact page)' },
    { key: 'course-interest', page: '/course-calendar/', form: '#tst-course-interest', label: 'Classroom course interest (course calendar)' },
    { key: 'consultant', page: '/consultants/', form: '#network-application', label: 'Become a consultant' },
    { key: 'partner', page: '/partners/', form: '#network-application', label: 'Become a partner' },
    { key: 'careers-candidates', page: '/hse-careers-candidates/', form: '#ca-enquiry', label: 'HSE careers: candidates' },
    { key: 'careers-employers', page: '/hse-careers-employers/', form: '#ca-enquiry', label: 'HSE careers: employers' },
    { key: 'careers-experts', page: '/hse-careers-experts/', form: '#ca-enquiry', label: 'HSE careers: experts' },
    { key: 'checkout', page: '/global-courses/', form: '#co-form', label: 'Course registration / quotation (checkout dialog)', open: async (p) => { await p.evaluate(() => coOpen('global-20', 'eLearning', 'USD')); await p.waitForSelector('#co-form', { timeout: 10000 }); } , twoStage: true },
    
  ];
  for (const F of FORMS) {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const p = await ctx.newPage();
    const errors = [];
    p.on('pageerror', (e) => errors.push(e.message));
    const cdp = await ctx.newCDPSession(p);
    await cdp.send('Page.enable');
    const navs = [];
    cdp.on('Page.frameRequestedNavigation', (e) => navs.push(e.url));
    const r = { form: F.label, page: F.page };
    try {
      const resp = await p.goto(BASE + F.page, { waitUntil: 'networkidle' });
      r.pageStatus = resp.status();
      await p.evaluate(() => { window.__opened = []; const o = window.open; window.open = (u, ...a) => { window.__opened.push(String(u)); return null; }; });
      if (F.open) await F.open(p);
      await p.waitForSelector(F.form, { timeout: 15000 });
      r.fill = await p.evaluate(FILL, F.form);
      if (F.twoStage) { await p.click('[data-co-next]'); await p.waitForTimeout(300); const s2 = await p.evaluate(FILL, F.form); r.fill.stage2 = s2.filled; }
      const reqs = [];
      const onReq = (q) => { if (/^https?:/.test(q.url())) reqs.push(`${q.method()} ${q.url()}`); };
      p.on('request', onReq);
      await p.evaluate((sel) => { const f = document.querySelector(sel); if (f.requestSubmit) f.requestSubmit(); else f.submit(); }, F.form);
      await p.waitForTimeout(1500);
      p.off('request', onReq);
      const after = await p.evaluate(() => {
        const res = document.querySelector('#enquiry-result, #network-result, #ca-form-status, #nr-draft-result, [role="status"]:not([hidden])');
        const a = res ? res.querySelector('a[href^="mailto:"]') : null;
        return { resultText: res ? res.innerText.replace(/\s+/g, ' ').slice(0, 220) : null, resultMailto: a ? a.getAttribute('href').split('?')[0] : null, opened: window.__opened };
      });
      r.requestsAfterSubmit = reqs;
      r.apiRequests = reqs.filter((x) => /\/api\//.test(x));
      r.offSiteRequests = reqs.filter((x) => !x.includes(new URL(BASE).host));
      r.navigationRequested = navs.map((u) => (u.startsWith('mailto:') ? u.split('?')[0] + ' (with subject and body)' : u));
      Object.assign(r, after);
      const dest = r.resultMailto || (r.navigationRequested.find((u) => u.startsWith('mailto:')) || '').replace(' (with subject and body)', '') || null;
      r.destination = dest;
      r.verdict = r.apiRequests.length === 0 && r.offSiteRequests.length === 0
        ? (dest ? `Frontend-only: prepares an e-mail to ${dest.replace('mailto:', '')}; nothing is sent or stored` : 'Frontend-only: nothing is sent or stored')
        : 'Sends data';
      if (F.key === 'nebosh') {
        r.handoffLinks = await p.evaluate(() => [...document.querySelectorAll('a[href*="tst.edu.vn"]')].map((a) => a.getAttribute('href')).filter((v, i, s) => s.indexOf(v) === i));
        r.fileInputs = await p.evaluate(() => document.querySelectorAll('#nr-form input[type=file]').length);
      }
      await p.screenshot({ path: path.join(SHOTS, `form-${F.key}.png`) });
    } catch (e) { r.error = e.message.slice(0, 300); }
    r.pageErrors = errors;
    results.push(r);
    console.log(`${F.label}: ${r.verdict || 'ERROR ' + r.error} | api ${JSON.stringify(r.apiRequests)} | off-site ${JSON.stringify(r.offSiteRequests)} | nav ${JSON.stringify(r.navigationRequested)}`);
    await ctx.close();
  }
  // NEBOSH registration page: what it shows now
  {
    const ctx = await browser.newContext();
    const p = await ctx.newPage();
    const resp = await p.goto(BASE + '/nebosh-registration/', { waitUntil: 'networkidle' });
    const info = await p.evaluate(() => ({ formRendered: !!document.querySelector('#nr-form'), heading: (document.querySelector('main h1, h1') || {}).textContent || null, handoffLinks: [...new Set([...document.querySelectorAll('a[href*="tst.edu.vn"]')].map((a) => a.getAttribute('href')))], forms: document.querySelectorAll('main form').length }));
    await p.screenshot({ path: path.join(SHOTS, 'nebosh-registration.png') });
    results.push({ form: 'NEBOSH registration page', page: '/nebosh-registration/', pageStatus: resp.status(), ...info, verdict: info.formRendered ? 'Draft form rendered' : 'No form rendered: guide with links to the existing tst.edu.vn account and registration pages' });
    console.log('NEBOSH registration page:', JSON.stringify(info));
    await ctx.close();
  }
  // Account links on the website
  const ctx = await browser.newContext();
  const p = await ctx.newPage();
  await p.goto(BASE + '/', { waitUntil: 'networkidle' });
  const links = await p.evaluate(() => {
    const pick = (re) => [...new Set([...document.querySelectorAll('a[href]')].map((a) => a.getAttribute('href')).filter((h) => re.test(h)))];
    return { login: pick(/^\/login/), platformOther: pick(/^\/(register|student|affiliate|sales-agent|admin|dashboard)/), external: pick(/^https?:\/\/(?!tst-safety-solutions)/).filter((h) => /base\.vn|tst\.edu\.vn|zalo|wa\.me/.test(h)) };
  });
  const loginPage = await p.goto(BASE + '/login', { waitUntil: 'networkidle' });
  await p.waitForTimeout(1500);
  const loginLinks = await p.evaluate(() => [...new Set([...document.querySelectorAll('a[href]')].map((a) => a.getAttribute('href')))].filter((h) => /register|sign|forgot|affiliate/i.test(h)));
  await ctx.close();
  await browser.close();
  const afterCounts = counts();
  const unchanged = TABLES.every((t) => afterCounts[t] === before[t]);
  console.log('database row counts unchanged by the website forms:', unchanged, JSON.stringify(afterCounts));
  fs.writeFileSync(OUT, JSON.stringify({ probe: 'Stage 1.3.7 audit: public website forms (Microsoft Edge)', base: BASE, ranAt: new Date().toISOString(), forms: results, databaseBefore: before, databaseAfter: afterCounts, databaseUnchanged: unchanged, homeLinks: links, loginPageStatus: loginPage.status(), loginPageLinks: loginLinks }, null, 2));
})().catch((e) => { console.error(e); process.exit(1); });
