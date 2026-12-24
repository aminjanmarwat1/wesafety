/**
 * Stage 1.3.10 suite: the public website's eight enquiry forms send to the central enquiry intake
 * (POST /api/public/enquiries, Stage 1.3.8). Real browser (Edge, headless) on the real website pages, served by the
 * website's dev gateway (apps/website/local-server.cjs) in front of LOCAL PHP servers this suite starts itself, a
 * local FAKE Cloudflare siteverify server and a fake Turnstile widget script (no internet; the API honours
 * TURNSTILE_VERIFY_URL only when APP_ENV is testing/local, and the page never sees the secret either way).
 *
 *   APP_ENV=testing DB_DATABASE=tst_... TURNSTILE_SECRET_KEY=... ENQUIRY_HASH_KEY=... \
 *     node scripts/test-website-forms-phase1310.cjs
 *
 * SIDE EFFECTS (test database only): website enquiries from @web-test.invalid addresses, rate-limit events and one
 * temporary @sec-test.invalid Super Admin — exported to the stage backup folder, then removed.
 * Output: console + docs/architecture/phase-1-3-10-test-results.json. Exit 1 if any check FAILS.
 */
'use strict';
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawn, spawnSync, execFileSync } = require('node:child_process');

let chromium;
for (const c of [process.env.PLAYWRIGHT_CORE, 'C:/xampp/htdocs/bestplants-react/node_modules/playwright-core', 'playwright-core'].filter(Boolean)) {
  try { ({ chromium } = require(c)); break; } catch { /* next */ }
}

const ROOT = path.resolve(__dirname, '..');
const API_ROOT = path.join(ROOT, 'apps', 'platform', 'api');
const WEB_ROOT = path.join(ROOT, 'apps', 'website');
const PHP = process.env.PHP_BIN || (fs.existsSync('C:\\xampp\\php\\php.exe') ? 'C:\\xampp\\php\\php.exe' : 'php');
const FIXTURES = path.join(__dirname, 'security-fixtures.php');
const OUT = path.join(ROOT, 'docs', 'architecture', 'phase-1-3-10-test-results.json');
const EXPORT = path.join(ROOT, 'backups', 'phase-1.3.10-website-forms-2026-12-21', 'test-data-export.json');
const SHOTS = process.env.SHOTS_DIR || '';
const MOCK_PORT = 8395;
const PHP_MAIN = 8396, PHP_OFF = 8397, PHP_RATE = 8398, PHP_NOKEY = 8399;
const GW_MAIN = 3310, GW_OFF = 3311, GW_RATE = 3312, GW_FOREIGN = 3313;
const SECRET = process.env.TURNSTILE_SECRET_KEY || '';
const HASH_KEY = process.env.ENQUIRY_HASH_KEY || '';
const SITE_KEY = '1x00000000000000000000AA'; // Cloudflare's published always-pass TEST site key (public by design)
const NOTICE = '2026-12-web-test';
const RUN = crypto.randomBytes(3).toString('hex');
const RUN_DIGITS = String(parseInt(RUN, 16) % 1000).padStart(3, '0');
const origin = (p) => `http://127.0.0.1:${p}`;

// ------------------------------------------------------------------ safety
if (process.env.APP_ENV !== 'testing' || !/^tst_/.test(process.env.DB_DATABASE || '') || !['127.0.0.1', 'localhost'].includes(process.env.DB_HOST || '')) {
  console.error('Refusing to run: needs APP_ENV=testing, a tst_* DB_DATABASE and a loopback DB_HOST (this suite writes test data).');
  process.exit(2);
}
if (SECRET.length < 16 || HASH_KEY.length < 32) { console.error('Set TURNSTILE_SECRET_KEY (test value) and ENQUIRY_HASH_KEY (32+ chars).'); process.exit(2); }
if (!chromium) { console.error('playwright-core not found (set PLAYWRIGHT_CORE).'); process.exit(2); }

// The configuration of the normal test server: intake switched on and fully configured (TEST values only).
const BASE_ENV = {
  PUBLIC_ENQUIRIES_ENABLED: 'true',
  TURNSTILE_SITE_KEY: SITE_KEY,
  TURNSTILE_VERIFY_URL: `http://127.0.0.1:${MOCK_PORT}/siteverify`,
  TURNSTILE_ALLOWED_HOSTNAMES: 'www.tst.test',
  TURNSTILE_EXPECTED_ACTION: 'enquiry',
  TURNSTILE_TIMEOUT_SECONDS: '3',
  ENQUIRY_PRIVACY_NOTICE_VERSION: NOTICE,
  ENQUIRY_MAX_PER_IP_PER_HOUR: '400',
  ENQUIRY_MAX_PER_EMAIL_PER_DAY: '20',
  ENQUIRY_MAX_TOTAL_PER_HOUR: '2000',
  ENQUIRY_DUPLICATE_WINDOW_MINUTES: '1440',
  // The website's origins may send enquiries (credential-less CORS / same-site through the gateway). GW_FOREIGN is
  // deliberately NOT listed. FRONTEND_ORIGINS (the platform) holds none of the website gateways.
  ENQUIRY_ALLOWED_ORIGINS: [origin(GW_MAIN), origin(GW_OFF), origin(GW_RATE), 'https://www.tst.test'].join(','),
  FRONTEND_ORIGINS: 'http://127.0.0.1:5310',
  TRUSTED_PROXY: '127.0.0.1',
};

// ------------------------------------------------------------------ results
let pass = 0, fail = 0, section = '';
const results = [];
function begin(name) { section = name; console.log('\n' + name); }
function check(name, ok, detail = '') {
  results.push({ section, name, result: ok ? 'PASS' : 'FAIL', detail: String(detail).slice(0, 600) });
  if (ok) { pass++; console.log('  PASS  ' + name); } else { fail++; console.log('  FAIL  ' + name + (detail ? '  -> ' + String(detail).slice(0, 400) : '')); }
  return !!ok;
}

// ------------------------------------------------------------------ database (through PHP, same env as the API)
function phpCode(code) {
  const r = spawnSync(PHP, [], { input: code, encoding: 'utf8', env: process.env });
  if (r.status !== 0) throw new Error('php failed: ' + (r.stderr || r.stdout).slice(0, 400));
  return r.stdout;
}
const BOOT = `<?php require ${JSON.stringify(path.join(API_ROOT, 'bootstrap.php').replace(/\\/g, '/'))}; use App\\Core\\Database as DB;`;
const q = (sql, params = []) => JSON.parse(phpCode(`${BOOT} echo json_encode(DB::all(${JSON.stringify(sql)}, json_decode(${JSON.stringify(JSON.stringify(params))}, true)));`));
const exec = (sql, params = []) => phpCode(`${BOOT} DB::query(${JSON.stringify(sql)}, json_decode(${JSON.stringify(JSON.stringify(params))}, true)); echo 'ok';`);
const one = (sql, params = []) => q(sql, params)[0] || null;
const count = (table, where = '1 = 1', params = []) => Number(one(`SELECT COUNT(*) AS n FROM ${table} WHERE ${where}`, params).n);
const rowsFor = (email) => q('SELECT * FROM website_enquiries WHERE email = ? ORDER BY id', [email]);
const clearRates = () => exec('DELETE FROM enquiry_rate_events');

// ------------------------------------------------------------------ processes
const procs = [];
function startPhp(port, extra = {}) {
  const env = { ...process.env, ...BASE_ENV, ...extra };
  const logTo = process.env.PHP_LOG_DIR ? fs.openSync(path.join(process.env.PHP_LOG_DIR, `p1310-php-${port}-${RUN}.log`), 'a') : 'ignore';
  const p = spawn(PHP, ['-S', `127.0.0.1:${port}`, '-t', 'public', 'public/index.php'], { cwd: API_ROOT, env, stdio: ['ignore', logTo, logTo] });
  procs.push(p);
  return p;
}
function startGateway(port, phpPort) {
  const g = spawn(process.execPath, ['local-server.cjs'], { cwd: WEB_ROOT, env: { ...process.env, PORT: String(port), PHP_PORT: String(phpPort), VITE_PORT: '5310' }, stdio: ['ignore', 'ignore', 'ignore'] });
  procs.push(g);
  return g;
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function req(port, method, p, { headers = {}, body, timeout = 20000 } = {}) {
  return new Promise((resolve) => {
    const h = { Accept: 'application/json', ...headers };
    const payload = body !== undefined ? Buffer.from(JSON.stringify(body)) : null;
    if (payload) { h['Content-Type'] = 'application/json'; h['Content-Length'] = payload.length; }
    const r = http.request({ method, hostname: '127.0.0.1', port, path: p, headers: h, agent: false }, (res) => {
      const parts = [];
      res.on('data', (c) => parts.push(c));
      res.on('end', () => {
        const text = Buffer.concat(parts).toString('utf8');
        resolve({ status: res.statusCode, headers: res.headers, text, json() { try { return JSON.parse(text); } catch { return null; } } });
      });
    });
    r.setTimeout(timeout, () => r.destroy(new Error('timeout')));
    r.on('error', (e) => resolve({ status: 'ERR ' + (e.code || e.message), headers: {}, text: '', json: () => null }));
    if (payload) r.write(payload);
    r.end();
  });
}
async function waitFor(port, p = '/api/health', ms = 40000) {
  const start = Date.now();
  while (Date.now() - start < ms) { const r = await req(port, 'GET', p, { timeout: 3000 }); if (r.status === 200) return true; await sleep(300); }
  return false;
}
const cookieOf = (set, name) => ((([].concat(set || [])).find((c) => c.startsWith(name + '=')) || '').split(';')[0]).slice(name.length + 1);

// ------------------------------------------------------------------ fake Cloudflare siteverify (server side)
const mock = { calls: [], used: new Map() };
function startMock() {
  const ok = () => ({ success: true, challenge_ts: new Date().toISOString(), hostname: 'www.tst.test', action: 'enquiry', cdata: '', 'error-codes': [], metadata: {} });
  const server = http.createServer((rq, rs) => {
    let b = '';
    rq.on('data', (c) => { b += c; });
    rq.on('end', () => {
      const f = Object.fromEntries(new URLSearchParams(b));
      const t = f.response || '';
      mock.calls.push({ secretOk: f.secret === SECRET, response: t });
      const send = (status, obj) => { rs.writeHead(status, { 'Content-Type': 'application/json' }); rs.end(JSON.stringify(obj)); };
      if (f.secret !== SECRET) return send(200, { success: false, 'error-codes': ['invalid-input-secret'] });
      if (t.startsWith('internal-')) return send(200, { success: false, 'error-codes': ['internal-error'] });
      const prev = mock.used.get(t);
      if (prev) return send(200, f.idempotency_key && prev.key === f.idempotency_key ? prev.result : { success: false, 'error-codes': ['timeout-or-duplicate'] });
      const result = t.startsWith('ok-') ? ok() : { success: false, 'error-codes': ['invalid-input-response'] };
      mock.used.set(t, { key: f.idempotency_key, result });
      return send(200, result);
    });
  });
  return new Promise((r) => server.listen(MOCK_PORT, '127.0.0.1', () => r(server)));
}

// ------------------------------------------------------------------ fake Turnstile widget (served for challenges.cloudflare.com)
// Tokens come from window.__tsTokens (in order), then 'ok-<random>'. A token 'none' renders the widget without ever
// completing it. Renders, resets and the options passed are recorded for the checks.
const FAKE_TURNSTILE = `(function(){
  var src=(document.currentScript&&document.currentScript.src)||'';var m=/[?&]onload=([A-Za-z0-9_]+)/.exec(src);var seq=0,w={};
  window.__tsRenders=window.__tsRenders||[];window.__tsResets=0;
  function next(){var q=window.__tsTokens||[];return q.length?q.shift():'ok-'+Math.random().toString(36).slice(2)+Date.now().toString(36);}
  function issue(id){var x=w[id];if(!x)return;var t=next();x.token=t;x.input.value=t==='none'?'':t;if(t==='none')return;setTimeout(function(){if(w[id]&&x.opts.callback)x.opts.callback(t);},60);}
  window.turnstile={render:function(el,opts){var id='fake-'+(++seq);var box=document.createElement('div');box.setAttribute('data-fake-turnstile',id);box.style.cssText='height:65px;width:100%;max-width:300px;border:1px dashed #999;box-sizing:border-box';var i=document.createElement('input');i.type='hidden';i.name='cf-turnstile-response';box.appendChild(i);el.appendChild(box);w[id]={el:el,opts:opts,input:i};window.__tsRenders.push({sitekey:opts.sitekey,action:opts.action,language:opts.language,size:opts.size});issue(id);return id;},
    reset:function(id){window.__tsResets++;issue(id);},remove:function(id){var x=w[id];if(x){x.el.innerHTML='';delete w[id];}},getResponse:function(id){return w[id]&&w[id].token;}};
  if(m&&typeof window[m[1]]==='function')window[m[1]]();
})();`;

// ------------------------------------------------------------------ browser helpers
let browser;
const pageErrors = [];
async function open(url, { gw = GW_MAIN, mobile = false, tokens = [], blockTurnstile = false } = {}) {
  const ctx = await browser.newContext(mobile ? { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true } : { viewport: { width: 1366, height: 900 } });
  const rec = { ts: [], intake: [], config: [], responses: [], external: [] };
  // A cookie on the site's origin: the intake must never receive it (requests are sent without credentials).
  await ctx.addCookies([{ name: 'tst_session', value: 'site-cookie-must-not-be-sent', url: origin(gw) }]);
  await ctx.route((u) => !['127.0.0.1', 'localhost'].includes(u.hostname), (route) => {
    const u = route.request().url();
    if (u.startsWith('https://challenges.cloudflare.com/')) {
      rec.ts.push(u);
      return blockTurnstile ? route.abort('failed') : route.fulfill({ status: 200, contentType: 'application/javascript', body: FAKE_TURNSTILE });
    }
    rec.external.push(u);
    return route.abort();
  });
  await ctx.addInitScript((t) => {
    window.__tsTokens = t;
    // Record e-mail drafts instead of handing them to a mail application.
    window.__mailto = [];
    const click = HTMLAnchorElement.prototype.click;
    HTMLAnchorElement.prototype.click = function () { if (String(this.href).startsWith('mailto:')) { window.__mailto.push(this.href); return; } return click.call(this); };
  }, tokens);
  const page = await ctx.newPage();
  page.on('pageerror', (e) => pageErrors.push(`${url}: ${String(e.message || e).slice(0, 200)}`));
  page.on('request', (r) => {
    const u = r.url();
    if (/\/api\/public\/enquiries\/config$/.test(u)) rec.config.push(r);
    else if (/\/api\/public\/enquiries$/.test(u)) rec.intake.push(r);
  });
  page.on('response', async (res) => {
    if (/\/api\/public\/enquiries$/.test(res.url()) && res.request().method() === 'POST') {
      let text = ''; try { text = await res.text(); } catch { /* aborted */ }
      rec.responses.push({ status: res.status(), headers: await res.allHeaders().catch(() => ({})), text });
    }
  });
  await page.goto(origin(gw) + url, { waitUntil: 'domcontentloaded' });
  return { ctx, page, rec };
}
const online = (page, sel, ms = 20000) => page.waitForSelector(`${sel}[data-enquiry-mode="online"]`, { timeout: ms });
async function widget(page, sel) {
  await page.locator(`${sel} [data-enq-turnstile]`).scrollIntoViewIfNeeded();
  await page.waitForSelector(`${sel} [data-fake-turnstile]`, { timeout: 15000 });
  await page.waitForTimeout(200); // the fake completes 60 ms after rendering
}
async function submit(page, sel, button) {
  const resP = page.waitForResponse((r) => /\/api\/public\/enquiries$/.test(r.url()) && r.request().method() === 'POST', { timeout: 25000 });
  await page.click(button || `${sel} [type="submit"]`);
  const res = await resP;
  let text = ''; try { text = await res.text(); } catch { /* aborted */ }
  return { status: res.status(), text, req: res.request(), headers: await res.allHeaders() };
}
// The confirmation must appear AND be on screen (the form above it collapses when it is shown).
const success = (page, sel) => page.waitForSelector(`${sel} [data-enq-success]`, { timeout: 10000 }).then(async () => {
  await page.waitForTimeout(150);
  return page.$eval(`${sel} [data-enq-success]`, (p) => { const r = p.getBoundingClientRect(); return r.height > 0 && r.top >= 0 && r.bottom <= window.innerHeight + 1; });
}, () => false);
const alertText = (page, sel) => page.$eval(`${sel} [data-enq-alert]`, (a) => (a.hidden ? '' : a.textContent)).catch(() => '');
const noOverflow = (page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
async function shot(page, name) { if (SHOTS) { fs.mkdirSync(SHOTS, { recursive: true }); await page.screenshot({ path: path.join(SHOTS, `p1310-${name}.png`), fullPage: false }); } }
let n = 0;
const person = (slug) => { n++; return { name: `Web Test ${slug} ${RUN}`, email: `${slug}.${n}.${RUN}@web-test.invalid`, phone: `+84 9${RUN_DIGITS}${String(n).padStart(4, '0')}` }; };
const UUID4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

// Form fillers (field names as the website renders them).
async function fillContact(page, p, { country = 'VN', message = 'We need IOSH training for 12 supervisors.' } = {}) {
  const f = '#enquiry-form';
  await page.fill(`${f} [name=name]`, p.name); await page.fill(`${f} [name=email]`, p.email);
  await page.fill(`${f} [name=organisation]`, 'Web Test Organisation'); await page.fill(`${f} [name=role]`, 'HSE Manager');
  await page.selectOption(`${f} [name=country]`, country); await page.fill(`${f} [name=phone]`, p.phone);
  await page.selectOption(`${f} [name=service]`, { index: 1 }); await page.fill(`${f} [name=message]`, message);
}
async function fillCourseInterest(page, p, { location = 'Ho Chi Minh City' } = {}) {
  const f = '#tst-course-interest';
  await page.selectOption(`${f} [name=course]`, { index: 1 }); await page.fill(`${f} [name=month]`, '2027-03');
  await page.fill(`${f} [name=location]`, location); await page.fill(`${f} [name=name]`, p.name);
  await page.fill(`${f} [name=email]`, p.email); await page.fill(`${f} [name=notes]`, 'Group of 8 learners.');
}
async function openCheckout(page) {
  await page.waitForSelector('[data-course-checkout]', { timeout: 20000 });
  await page.locator('[data-course-checkout]').first().click();
  await page.waitForSelector('#course-checkout-dialog[open] #co-form', { timeout: 10000 });
}
async function fillCheckout(page, p, { currency = 'USD', country = 'VN', invoice = false, name } = {}) {
  const f = '#co-form';
  await page.selectOption(`${f} [name=currency]`, currency);
  await page.fill(`${f} [name=name]`, name || p.name); await page.fill(`${f} [name=email]`, p.email);
  await page.selectOption(`${f} [name=country]`, country); await page.fill(`${f} [name=phone]`, p.phone);
  await page.fill(`${f} [name=date]`, '2027-04-12');
  if (invoice) {
    await page.check(`${f} [name=invoice]`);
    await page.fill(`${f} [name=company]`, 'Web Test Company Ltd'); await page.fill(`${f} [name=taxCode]`, '0101234567');
    await page.fill(`${f} [name=address]`, '1 Test Street'); await page.fill(`${f} [name=invoiceEmail]`, `ap.${RUN}@web-test.invalid`);
  }
  await page.fill(`${f} [name=note]`, 'Two learners, morning sessions preferred.');
  await page.click('[data-co-next]');
  await page.waitForSelector('#co-form [data-co-stage="2"]:not([hidden])', { timeout: 5000 });
}
async function fillNetwork(page, p, kind, { location = 'Hanoi' } = {}) {
  const f = '#network-application';
  await page.fill(`${f} [name=name]`, p.name); await page.fill(`${f} [name=email]`, p.email);
  await page.fill(`${f} [name=organisation]`, 'Independent HSE consultant'); await page.fill(`${f} [name=location]`, location);
  await page.selectOption(`${f} [name=specialism]`, { index: 1 });
  if (kind === 'consultant') { await page.selectOption(`${f} [name=experience]`, { index: 1 }); await page.selectOption(`${f} [name=availability]`, { index: 1 }); }
  else { await page.selectOption(`${f} [name=audience]`, { index: 1 }); await page.fill(`${f} [name=market]`, 'Construction companies'); }
  await page.fill(`${f} [name=message]`, `Stage 1.3.10 test application (${kind}).`);
}
async function fillCareers(page, p, kind, { location = 'Da Nang' } = {}) {
  const f = '#ca-enquiry';
  await page.fill(`${f} [name=name]`, p.name); await page.fill(`${f} [name=email]`, p.email); await page.fill(`${f} [name=phone]`, p.phone);
  if (kind === 'employers') {
    await page.fill(`${f} [name=company]`, 'Web Test Employer'); await page.fill(`${f} [name=role]`, 'Site HSE Lead'); await page.fill(`${f} [name=location]`, location);
    await page.fill(`${f} [name=pay]`, '30-40m VND'); await page.fill(`${f} [name=deadline]`, '2027-01-31');
  } else {
    await page.fill(`${f} [name=location]`, location); await page.fill(`${f} [name=role]`, kind === 'experts' ? 'Fire engineering' : 'HSE Officer');
    await page.selectOption(`${f} [name=experience]`, { index: 2 });
  }
  await page.selectOption(`${f} [name=arrangement]`, { index: 0 });
  await page.fill(`${f} [name=skills]`, 'NEBOSH IGC, ISO 45001 internal auditor.');
  if (kind !== 'employers') await page.fill(`${f} [name=interests]`, 'Available from April 2027.');
}

// ------------------------------------------------------------------ suite
(async () => {
  console.log(`Stage 1.3.10 website forms suite (run ${RUN}) — gateways ${GW_MAIN}/${GW_OFF}/${GW_RATE}/${GW_FOREIGN}, PHP ${PHP_MAIN}-${PHP_NOKEY}, fake siteverify ${MOCK_PORT}`);
  const before = { leads: count('sales_leads'), users: count('users'), outbox: count('mail_outbox') };
  const valid = []; // { label, email, type, market, currency, language, page, details, marketing }
  let mockServer, sa = null;
  try {
    if (count('schema_migrations', 'migration = ?', ['030_website_enquiries.sql']) !== 1) throw new Error('Migration 030 is not applied to this test database.');
    mockServer = await startMock();
    startPhp(PHP_MAIN);
    startPhp(PHP_OFF, { PUBLIC_ENQUIRIES_ENABLED: '' });
    startPhp(PHP_RATE, { ENQUIRY_MAX_PER_IP_PER_HOUR: '2' });
    startPhp(PHP_NOKEY, { TURNSTILE_SITE_KEY: '' });
    for (const p of [PHP_MAIN, PHP_OFF, PHP_RATE, PHP_NOKEY]) if (!(await waitFor(p))) throw new Error(`PHP ${p} did not start`);
    startGateway(GW_MAIN, PHP_MAIN); startGateway(GW_OFF, PHP_OFF); startGateway(GW_RATE, PHP_RATE); startGateway(GW_FOREIGN, PHP_MAIN);
    for (const g of [GW_MAIN, GW_OFF, GW_RATE, GW_FOREIGN]) if (!(await waitFor(g))) throw new Error(`gateway ${g} did not start`);
    clearRates();
    browser = await chromium.launch({ channel: 'msedge', headless: true });

    // ================================================================ A. the forms' settings endpoint
    begin('A. Form settings endpoint (GET /api/public/enquiries/config)');
    {
      const r = await req(PHP_MAIN, 'GET', '/api/public/enquiries/config');
      const d = r.json()?.data || {};
      check('intake on and configured: accepting, test site key, action, notice version, message limit',
        r.status === 200 && d.accepting === true && d.turnstile?.siteKey === SITE_KEY && d.turnstile?.action === 'enquiry' && d.privacyNoticeVersion === NOTICE && d.maxMessage === 2000, r.text.slice(0, 300));
      check('markets: Vietnam (VND, USD) and Pakistan (PKR)',
        JSON.stringify(d.markets?.vn?.currencies) === '["VND","USD"]' && JSON.stringify(d.markets?.pk?.currencies) === '["PKR"]' && d.markets?.vn?.defaultCurrency === 'VND' && d.markets?.pk?.defaultCurrency === 'PKR', JSON.stringify(d.markets));
      check('no secret, hash key or server detail in the answer; not cached; no cookie',
        !r.text.includes(SECRET) && !r.text.includes(HASH_KEY) && !/secret|hash|verify_url|siteverify|allowed_hostnames/i.test(r.text) && /no-store/.test(r.headers['cache-control'] || '') && !r.headers['set-cookie'], r.text.slice(0, 300));
      const off = await req(PHP_OFF, 'GET', '/api/public/enquiries/config');
      const od = off.json()?.data || {};
      check('intake switched off: accepting false, no site key or notice version',
        off.status === 200 && od.accepting === false && !('turnstile' in od) && !('privacyNoticeVersion' in od), off.text.slice(0, 200));
      const nk = await req(PHP_NOKEY, 'GET', '/api/public/enquiries/config');
      check('intake on but no site key: accepting false (forms keep the email draft)', nk.status === 200 && nk.json()?.data?.accepting === false && !('turnstile' in (nk.json()?.data || {})), nk.text.slice(0, 200));
      const c1 = await req(PHP_MAIN, 'GET', '/api/public/enquiries/config', { headers: { Origin: 'https://www.tst.test' } });
      check('website origin: CORS allowed for GET, without credentials',
        c1.status === 200 && c1.headers['access-control-allow-origin'] === 'https://www.tst.test' && !c1.headers['access-control-allow-credentials'], JSON.stringify(c1.headers));
      const c2 = await req(PHP_MAIN, 'OPTIONS', '/api/public/enquiries/config', { headers: { Origin: 'https://www.tst.test', 'Access-Control-Request-Method': 'GET' } });
      check('preflight from the website origin allows GET only', c2.status === 204 && c2.headers['access-control-allow-methods'] === 'GET, OPTIONS', `${c2.status} ${c2.headers['access-control-allow-methods']}`);
      const c3 = await req(PHP_MAIN, 'GET', '/api/public/enquiries/config', { headers: { Origin: 'https://evil.example' } });
      check('other origins get no CORS header', c3.status === 200 && !c3.headers['access-control-allow-origin'], JSON.stringify(c3.headers['access-control-allow-origin'] || null));
      const c4 = await req(PHP_MAIN, 'POST', '/api/public/enquiries/config', { headers: { Origin: 'https://www.tst.test' }, body: {} });
      const c5 = await req(PHP_MAIN, 'POST', '/api/public/enquiries/config', { body: {} });
      check('the settings endpoint is read-only (POST refused)', c4.status === 403 && [404, 405].includes(c5.status), `${c4.status} / ${c5.status}`);
    }

    // ================================================================ B. intake off: the forms are left exactly as they were
    begin('B. Intake off: forms keep the existing email draft (no API submission, no Turnstile)');
    {
      const pages = [
        ['contact', '/en/contact/', '#enquiry-form'], ['course interest', '/en/course-calendar/', '#tst-course-interest'],
        ['consultant', '/en/consultants/', '#network-application'], ['partner', '/en/partners/', '#network-application'],
        ['careers candidate', '/en/hse-careers-candidates/', '#ca-enquiry'], ['careers expert', '/en/hse-careers-experts/', '#ca-enquiry'],
        ['careers employer', '/en/hse-careers-employers/', '#ca-enquiry'], ['quotation', '/en/global-courses/iosh-managing-safely-ms/', '#co-form'],
      ];
      for (const [label, url, sel] of pages) {
        const { ctx, page, rec } = await open(url, { gw: GW_OFF });
        if (sel === '#co-form') await openCheckout(page); else await page.waitForSelector(sel, { timeout: 20000 });
        await page.waitForFunction(() => performance.getEntriesByType('resource').some((e) => e.name.includes('/api/public/enquiries/config')), null, { timeout: 15000 }).catch(() => {});
        await page.waitForTimeout(600);
        const st = await page.$eval(sel, (f) => ({ mode: f.getAttribute('data-enquiry-mode'), added: f.querySelectorAll('[data-enq-added],.enq-block,[data-enq-alert]').length, website: !!f.querySelector('[name=website]'), button: (f.querySelector('[type=submit]') || {}).textContent || '' }));
        check(`${label}: untouched (no online mode, no added fields, original button "${st.button.trim().slice(0, 40)}"), no Turnstile`,
          st.mode === null && st.added === 0 && !st.website && st.button.trim() !== '' && !/^(Send enquiry|Send application|Send registration enquiry|Send to TST)\b/.test(st.button.trim()) && rec.ts.length === 0 && rec.config.length >= 1, JSON.stringify({ ...st, ts: rec.ts.length, config: rec.config.length }));
        if (label === 'contact') {
          const p = person('off');
          await fillContact(page, p); await page.check('#enquiry-form [name=consent]');
          await page.click('#enquiry-form [type=submit]');
          await page.waitForSelector('#enquiry-result:not([hidden])', { timeout: 5000 }).catch(() => {});
          const draft = await page.$eval('#enquiry-result', (e) => (e.hidden ? '' : e.textContent)).catch(() => '');
          check('contact (intake off): the existing email draft is prepared, nothing is sent to the API', /email enquiry is ready/i.test(draft) && rec.intake.length === 0 && rowsFor(p.email).length === 0, draft.slice(0, 120));
        }
        if (label === 'careers candidate') {
          const p = person('offca');
          await fillCareers(page, p, 'candidates');
          await page.click('#ca-enquiry [type=submit]');
          await page.waitForTimeout(400);
          const mails = await page.evaluate(() => window.__mailto);
          check('careers (intake off): the existing mailto draft opens, nothing is sent to the API', mails.length === 1 && mails[0].startsWith('mailto:support@tst.edu.vn') && rec.intake.length === 0, JSON.stringify(mails).slice(0, 160));
        }
        await ctx.close();
      }
    }

    // ================================================================ C. valid submissions on all eight forms
    begin('C. Valid submissions: all eight forms reach the central inbox, unassigned');
    async function validRun(label, url, sel, type, fill, expect, opts = {}) {
      const { ctx, page, rec } = await open(url, opts);
      if (sel === '#co-form') await openCheckout(page);
      await online(page, sel);
      const p = person(type.replace(/_/g, ''));
      await fill(page, p);
      await page.check(`${sel} input[name=consent]`); // the form's own consent box (reworded) or the one added online
      if (expect.marketing) await page.check(`${sel} input[name=marketing_consent]`);
      if (expect.office) await page.selectOption(`${sel} [name=tst_market]`, expect.office);
      await widget(page, sel);
      if (!opts.mobile) { await page.locator(`${sel} .enq-block`).scrollIntoViewIfNeeded(); await shot(page, `desktop-${type}-${url.startsWith('/en/') ? 'en' : 'vi'}`); }
      const r = await submit(page, sel, sel === '#co-form' ? '[data-co-submit]' : undefined);
      const ok = await success(page, sel);
      const body = r.req.postDataJSON();
      const headers = await r.req.allHeaders();
      const rows = rowsFor(p.email);
      const row = rows[0] || {};
      let details = {}; try { details = JSON.parse(row.details || '{}') || {}; } catch { /* none */ }
      const language = url.startsWith('/en/') ? 'en' : 'vi';
      check(`${label}: 202, success message shown, one row: ${type} / ${expect.market}${expect.currency ? ' / ' + expect.currency : ''} / ${language}, status new, unassigned, no lead`,
        r.status === 202 && ok && rows.length === 1 && row.enquiry_type === type && row.market === expect.market && (!expect.currency || row.currency === expect.currency)
          && row.language === language && row.status === 'new' && row.assigned_agent_id === null && row.lead_id === null && row.source === 'website' && row.source_page === url,
        JSON.stringify({ status: r.status, ok, rows: rows.length, type: row.enquiry_type, market: row.market, currency: row.currency, language: row.language, st: row.status, agent: row.assigned_agent_id, lead: row.lead_id, src: row.source, page: row.source_page }));
      check(`${label}: consent recorded with notice ${NOTICE}; marketing consent ${expect.marketing ? 'given' : 'not given'} (separate)`,
        row.consent_at && row.consent_version === NOTICE && Number(row.marketing_consent) === (expect.marketing ? 1 : 0), JSON.stringify({ c: row.consent_at, v: row.consent_version, m: row.marketing_consent }));
      const wantKeys = expect.details || [];
      check(`${label}: details kept (${wantKeys.join(', ') || 'none'}), no CV / profile link`,
        wantKeys.every((k) => details[k]) && !JSON.stringify(row).includes('http') && !('profile' in body), JSON.stringify(details));
      check(`${label}: request — JSON, no cookie, honeypot empty, Turnstile token, UUID submission id, consent true`,
        !('cookie' in headers) && /application\/json/.test(headers['content-type'] || '') && body.website === '' && /^ok-/.test(body.turnstile_token) && UUID4.test(body.submission_id) && body.consent === true && body.enquiry_type === type,
        JSON.stringify({ cookie: headers.cookie || null, ct: headers['content-type'], website: body.website, token: String(body.turnstile_token).slice(0, 4), sid: body.submission_id }));
      check(`${label}: response holds no submitted data and sets no cookie`,
        r.text.includes('"data":null') && !r.text.includes(p.email) && !r.text.includes(p.name) && !r.headers['set-cookie'] && rec.intake.length === 1, r.text.slice(0, 160));
      const renders = await page.evaluate(() => window.__tsRenders);
      check(`${label}: Turnstile rendered once with the configured site key and action, script from challenges.cloudflare.com`,
        renders.length >= 1 && renders.every((x) => x.sitekey === SITE_KEY && x.action === 'enquiry') && rec.ts.length === 1 && /^https:\/\/challenges\.cloudflare\.com\/turnstile\/v0\/api\.js\?render=explicit&onload=/.test(rec.ts[0]),
        JSON.stringify({ renders, ts: rec.ts }));
      const stored = await page.evaluate((e) => JSON.stringify({ ...localStorage }) + JSON.stringify({ ...sessionStorage }) + document.cookie, p.email);
      check(`${label}: nothing about the enquiry kept in browser storage`, !stored.includes(p.email) && !stored.includes(RUN), stored.slice(0, 120));
      valid.push({ label, email: p.email, type, market: expect.market });
      if (opts.after) await opts.after(page, sel, p);
      await ctx.close();
      return p;
    }
    await validRun('contact (EN, Vietnam)', '/en/contact/', '#enquiry-form', 'contact', (pg, p) => fillContact(pg, p), { market: 'vn', currency: 'VND', details: ['role', 'service'], marketing: true });
    await validRun('contact (VI, country Pakistan → Pakistan office)', '/contact/', '#enquiry-form', 'contact', (pg, p) => fillContact(pg, p, { country: 'PK' }), { market: 'pk', currency: 'PKR', details: ['role', 'service'] }, {
      after: async (page, sel) => {
        const t = await page.$eval(`${sel} [data-enq-success] h3`, (h) => h.textContent);
        check('Vietnamese page: the confirmation is shown in Vietnamese', t === 'Cảm ơn bạn. Chúng tôi đã nhận được yêu cầu của bạn.', t);
      },
    });
    await validRun('course interest (EN, Karachi → Pakistan office)', '/en/course-calendar/', '#tst-course-interest', 'course_interest', (pg, p) => fillCourseInterest(pg, p, { location: 'Karachi' }), { market: 'pk', currency: 'PKR', details: ['month', 'location', 'format'] });
    await validRun('course interest (VI, Vietnam)', '/course-calendar/', '#tst-course-interest', 'course_interest', (pg, p) => fillCourseInterest(pg, p), { market: 'vn', details: ['month', 'location', 'format'], marketing: true });
    await validRun('quotation (EN, USD, company invoice)', '/en/global-courses/iosh-managing-safely-ms/', '#co-form', 'quotation', (pg, p) => fillCheckout(pg, p, { currency: 'USD', invoice: true }), { market: 'vn', currency: 'USD', details: ['format', 'preferred_date', 'payment_method'] }, {
      after: async (page) => {
        const row = rowsFor(valid[valid.length - 1].email)[0];
        check('quotation: course, organisation (invoice company), listed fee and invoice details reach the enquiry',
          /IOSH Managing safely/i.test(row.course_interest || '') && row.organisation === 'Web Test Company Ltd' && /Listed fee: /.test(row.message || '') && /Tax code: 0101234567/.test(row.message || ''), JSON.stringify({ c: row.course_interest, o: row.organisation, m: (row.message || '').slice(0, 160) }));
        await page.click('#co-form [data-enq-success] [data-co-close]');
        await page.waitForTimeout(300);
        check('quotation: "Close" closes the registration dialog', !(await page.$('#course-checkout-dialog[open]')));
      },
    });
    await validRun('quotation (VI, GWO, PKR → Pakistan office)', '/global-courses/gwo-basic-safety-training-for-onshore-gwoonshore/', '#co-form', 'quotation', async (pg, p) => {
      await fillCheckout(pg, p, { currency: 'PKR', country: 'PK' });
      const fee = await pg.$eval('#co-summary', (e) => e.textContent);
      check('quotation in PKR: no PKR fee is invented — the course fee reads "Contact for quotation" (VI: "Liên hệ báo giá")', /Contact for quotation|Liên hệ báo giá/.test(fee) && !/PKR\s*0|0\s*PKR|Rs\s*0|₨/.test(fee), fee.slice(0, 200));
    }, { market: 'pk', currency: 'PKR', details: ['format', 'preferred_date', 'payment_method'] }, {
      after: async () => {
        const row = rowsFor(valid[valid.length - 1].email)[0];
        const d = JSON.parse(row.details || '{}');
        check('quotation in PKR: recorded as a company bank transfer (no PKR online payment), course kept', d.payment_method === 'Company bank transfer' && /GWO/i.test(row.course_interest || ''), JSON.stringify({ d, c: row.course_interest }));
      },
    });
    await validRun('quotation (EN, VND)', '/en/global-courses/iosh-managing-safely-ms/', '#co-form', 'quotation', (pg, p) => fillCheckout(pg, p, { currency: 'VND' }), { market: 'vn', currency: 'VND', details: ['format', 'preferred_date', 'payment_method'] });
    await validRun('become a consultant (EN)', '/en/consultants/', '#network-application', 'consultant', (pg, p) => fillNetwork(pg, p, 'consultant'), { market: 'vn', details: ['location', 'specialism', 'experience', 'availability'] }, {
      after: async (page, sel) => check('consultant: CV / profile URL field removed online (owner decision D7 pending)', !(await page.$(`${sel} [name=profile]`))),
    });
    await validRun('become a partner (EN, Lahore → Pakistan office)', '/en/partners/', '#network-application', 'partner', (pg, p) => fillNetwork(pg, p, 'partner', { location: 'Lahore' }), { market: 'pk', details: ['location', 'role', 'audience', 'market'] });
    await validRun('HSE careers form 1 — candidates (EN)', '/en/hse-careers-candidates/', '#ca-enquiry', 'careers_candidate', (pg, p) => fillCareers(pg, p, 'candidates'), { market: 'vn', details: ['role', 'location', 'experience'] });
    await validRun('HSE careers form 2 — experts (EN, Islamabad → Pakistan office)', '/en/hse-careers-experts/', '#ca-enquiry', 'careers_expert', (pg, p) => fillCareers(pg, p, 'experts', { location: 'Islamabad' }), { market: 'pk', details: ['specialism', 'location', 'experience'] });
    await validRun('HSE careers form 3 — employers (VI)', '/hse-careers-employers/', '#ca-enquiry', 'careers_employer', (pg, p) => fillCareers(pg, p, 'employers'), { market: 'vn', details: ['role', 'location'] });
    await validRun('careers candidate (EN, Hanoi, office changed by hand to Pakistan)', '/en/hse-careers-candidates/', '#ca-enquiry', 'careers_candidate', (pg, p) => fillCareers(pg, p, 'candidates', { location: 'Hanoi' }), { market: 'pk', office: 'pk', details: ['role', 'location', 'experience'] });

    // ================================================================ D. presentation, privacy notice and language
    begin('D. Privacy notice, consent wording, honeypot and language');
    {
      const { ctx, page } = await open('/contact/');
      await online(page, '#enquiry-form');
      const v = await page.$eval('#enquiry-form', (f) => {
        const hp = f.querySelector('.enq-hp'); const r = hp.getBoundingClientRect(); const input = hp.querySelector('input');
        const link = f.querySelector('.enq-privacy a');
        return {
          consent: f.querySelector('input[name=consent]').closest('label').textContent.trim(), consentRequired: f.querySelector('input[name=consent]').required,
          marketingRequired: f.querySelector('input[name=marketing_consent]').required, marketingChecked: f.querySelector('input[name=marketing_consent]').checked,
          notice: f.querySelector('.enq-privacy').textContent, href: link.getAttribute('href'), version: f.querySelector('.enq-version').textContent,
          hpHidden: hp.getAttribute('aria-hidden') === 'true' && input.tabIndex === -1 && (r.right < 0 || r.width <= 1), hpName: input.name,
          button: f.querySelector('[type=submit]').textContent.trim(), note: (f.querySelector('.form-note') || {}).textContent || '',
        };
      });
      check('VI page: consent, privacy notice and button in Vietnamese', v.consent.startsWith('Tôi đồng ý') && /TST chỉ sử dụng/.test(v.notice) && v.button.startsWith('Gửi yêu cầu'), JSON.stringify({ c: v.consent.slice(0, 40), b: v.button }));
      check('privacy notice links to the privacy policy and shows the notice version', v.href === '/privacy-policy/' && v.version.includes(NOTICE), JSON.stringify({ href: v.href, version: v.version }));
      check('enquiry consent required; marketing consent optional, separate and unticked', v.consentRequired && !v.marketingRequired && !v.marketingChecked);
      check('honeypot field "website" is hidden from people, keyboard and screen readers', v.hpHidden && v.hpName === 'website');
      check('no remaining "opens your email app" wording in online mode', !/email app|ứng dụng email của bạn sẽ mở/i.test(v.note), v.note.slice(0, 100));
      await ctx.close();
      const en = await open('/en/contact/');
      await online(en.page, '#enquiry-form');
      const href = await en.page.$eval('#enquiry-form .enq-privacy a', (a) => a.getAttribute('href'));
      check('EN page: privacy link goes to the English privacy policy', href === '/en/privacy-policy/', href);
      await en.ctx.close();
    }

    // ================================================================ E. invalid and missing fields
    begin('E. Invalid and missing fields');
    {
      const { ctx, page, rec } = await open('/en/contact/');
      await online(page, '#enquiry-form');
      const p = person('missing');
      await fillContact(page, p);
      await page.fill('#enquiry-form [name=organisation]', '');
      await page.check('#enquiry-form [name=consent]');
      await widget(page, '#enquiry-form');
      await page.click('#enquiry-form [type=submit]');
      await page.waitForTimeout(400);
      const miss = await page.$eval('#enquiry-form [name=organisation]', (i) => i.validity.valueMissing);
      check('missing required field: the browser stops the form, nothing is sent', miss && rec.intake.length === 0);
      await page.fill('#enquiry-form [name=organisation]', 'Web Test Organisation');
      await page.fill('#enquiry-form [name=email]', 'test@example');
      const r1 = await submit(page, '#enquiry-form');
      await page.waitForTimeout(200);
      const err = await page.evaluate(() => { const i = document.querySelector('#enquiry-form [name=email]'); const m = document.getElementById(i.getAttribute('aria-describedby') || '-'); return { invalid: i.getAttribute('aria-invalid'), msg: m ? m.textContent : '', focused: document.activeElement === i }; });
      check('server validation (422): the message is shown under the field, which is marked invalid and focused; nothing stored',
        r1.status === 422 && err.invalid === 'true' && err.msg === 'Enter a valid email address.' && err.focused && rowsFor('test@example').length === 0, JSON.stringify({ status: r1.status, ...err }));
      check('422 answer has no stored data and no cookie', !r1.text.includes(p.name) && !r1.headers['set-cookie'], r1.text.slice(0, 160));
      const firstToken = r1.req.postDataJSON().turnstile_token, firstSid = r1.req.postDataJSON().submission_id;
      await page.fill('#enquiry-form [name=email]', p.email);
      const r2 = await submit(page, '#enquiry-form');
      const b2 = r2.req.postDataJSON();
      check('corrected and re-sent: accepted once; the same (still unused) security token and submission id are reused',
        r2.status === 202 && (await success(page, '#enquiry-form')) && rowsFor(p.email).length === 1 && b2.turnstile_token === firstToken && b2.submission_id === firstSid, `${r2.status}`);
      valid.push({ label: 'contact after 422', email: p.email, type: 'contact', market: 'vn' });
      await page.click('#enquiry-form [data-enq-again]');
      const cleared = await page.$eval('#enquiry-form', (f) => !f.classList.contains('enq-sent') && f.querySelector('[name=name]').value === '' && !f.querySelector('[data-enq-success]'));
      check('"Send another enquiry" returns to an empty form', cleared);
      // Message longer than the server accepts (maxlength bypassed by script): stopped in the browser.
      const p2 = person('long');
      await fillContact(page, p2);
      await page.check('#enquiry-form [name=consent]');
      await page.$eval('#enquiry-form [name=message]', (t) => { t.value = 'x'.repeat(2100); });
      await page.waitForTimeout(300);
      const before = rec.intake.length;
      await page.click('#enquiry-form [type=submit]');
      await page.waitForTimeout(400);
      check('message over 2000 characters: clear error, nothing sent', /under 2000 characters/.test(await alertText(page, '#enquiry-form')) && rec.intake.length === before);
      await ctx.close();

      // Quotation: a server error on a first-step field returns the visitor to step 1.
      const qt = await open('/en/global-courses/iosh-managing-safely-ms/');
      await openCheckout(qt.page); await online(qt.page, '#co-form');
      const p3 = person('qbad');
      await fillCheckout(qt.page, p3, { currency: 'USD', name: 'Visit http://spam.example now' });
      await qt.page.check('#co-form .enq-block input[name=consent]');
      await widget(qt.page, '#co-form');
      const r3 = await submit(qt.page, '#co-form', '[data-co-submit]');
      await qt.page.waitForTimeout(300);
      const s3 = await qt.page.evaluate(() => ({ step1: !document.querySelector('#co-form [data-co-stage="1"]').hidden, invalid: document.querySelector('#co-form [name=name]').getAttribute('aria-invalid') }));
      check('quotation: server error on the name returns to step 1 with the field marked', r3.status === 422 && s3.step1 && s3.invalid === 'true' && rowsFor(p3.email).length === 0, JSON.stringify({ status: r3.status, ...s3 }));
      await qt.ctx.close();
    }

    // ================================================================ F. consent validation
    begin('F. Consent validation');
    {
      const { ctx, page, rec } = await open('/en/contact/');
      await online(page, '#enquiry-form');
      await fillContact(page, person('noconsent'));
      await widget(page, '#enquiry-form');
      await page.click('#enquiry-form [type=submit]');
      await page.waitForTimeout(400);
      check('contact without consent: blocked (required), nothing sent', (await page.$eval('#enquiry-form [name=consent]', (c) => c.validity.valueMissing)) && rec.intake.length === 0);
      await ctx.close();
      const ci = await open('/en/course-calendar/');
      await online(ci.page, '#tst-course-interest');
      await fillCourseInterest(ci.page, person('noconsentci'));
      await widget(ci.page, '#tst-course-interest');
      await ci.page.click('#tst-course-interest [type=submit]');
      await ci.page.waitForTimeout(400);
      check('course interest without consent (added checkbox): blocked, nothing sent', (await ci.page.$eval('#tst-course-interest .enq-block [name=consent]', (c) => c.validity.valueMissing)) && ci.rec.intake.length === 0);
      await ci.ctx.close();
      const qt = await open('/en/global-courses/iosh-managing-safely-ms/');
      await openCheckout(qt.page); await online(qt.page, '#co-form');
      await fillCheckout(qt.page, person('noconsentq'));
      await widget(qt.page, '#co-form');
      await qt.page.click('[data-co-submit]');
      await qt.page.waitForTimeout(400);
      check('quotation without consent: the dialog shows the consent message, nothing sent',
        /agree to the privacy notice/.test(await alertText(qt.page, '#co-form')) && qt.rec.intake.length === 0 && !!(await qt.page.$('#co-form .enq-field-error')));
      // Enter in a first-step field goes to the review step instead of sending.
      await qt.page.click('[data-co-back]');
      await qt.page.press('#co-form [name=name]', 'Enter');
      await qt.page.waitForTimeout(300);
      const toReview = !(await qt.page.$eval('#co-form [data-co-stage="2"]', (s) => s.hidden));
      check('quotation: Enter on step 1 never sends from step 1 (goes to the review step where the browser submits implicitly)', qt.rec.intake.length === 0, `review step shown: ${toReview}`);
      await qt.ctx.close();
    }

    // ================================================================ G. Turnstile
    begin('G. Turnstile: invalid token, unfinished check, verification outage, script blocked');
    {
      const { ctx, page, rec } = await open('/en/consultants/', { tokens: ['bad-token-1'] });
      await online(page, '#network-application');
      const p = person('badtoken');
      await fillNetwork(page, p, 'consultant');
      await page.check('#network-application input[name=consent]');
      await widget(page, '#network-application');
      const r1 = await submit(page, '#network-application');
      await page.waitForTimeout(300);
      check('invalid token: 403, "could not confirm" message, nothing stored, widget reset for a new check',
        r1.status === 403 && /could not confirm/.test(await alertText(page, '#network-application')) && rowsFor(p.email).length === 0 && (await page.evaluate(() => window.__tsResets)) >= 1, `${r1.status}`);
      await page.waitForTimeout(200);
      const r2 = await submit(page, '#network-application');
      check('after a new check the same application is accepted once', r2.status === 202 && (await success(page, '#network-application')) && rowsFor(p.email).length === 1 && rec.intake.length === 2, `${r2.status}`);
      valid.push({ label: 'consultant after bad token', email: p.email, type: 'consultant', market: 'vn' });
      await ctx.close();

      const u = await open('/en/partners/', { tokens: ['none'] });
      await online(u.page, '#network-application');
      await fillNetwork(u.page, person('unfinished'), 'partner');
      await u.page.check('#network-application input[name=consent]');
      await widget(u.page, '#network-application');
      await u.page.click('#network-application [type=submit]');
      await u.page.waitForTimeout(300);
      check('security check not completed: "Please complete the security check", nothing sent', /complete the security check/.test(await alertText(u.page, '#network-application')) && u.rec.intake.length === 0);
      await u.ctx.close();

      const o = await open('/en/course-calendar/', { tokens: ['internal-1'] });
      await online(o.page, '#tst-course-interest');
      const po = person('outage');
      await fillCourseInterest(o.page, po);
      await o.page.check('#tst-course-interest .enq-block [name=consent]');
      await widget(o.page, '#tst-course-interest');
      const r3 = await submit(o.page, '#tst-course-interest');
      await o.page.waitForTimeout(300);
      check('Cloudflare verification outage: 503, "temporarily unavailable" message, nothing stored',
        r3.status === 503 && /temporarily unavailable/.test(await alertText(o.page, '#tst-course-interest')) && rowsFor(po.email).length === 0, `${r3.status}`);
      await o.ctx.close();

      const b = await open('/en/hse-careers-experts/', { blockTurnstile: true });
      await online(b.page, '#ca-enquiry');
      await b.page.locator('#ca-enquiry [data-enq-turnstile]').scrollIntoViewIfNeeded();
      await b.page.waitForSelector('#ca-enquiry [data-enq-alert]:not([hidden]) [data-enq-fallback]', { timeout: 25000 }).catch(() => {});
      check('Turnstile script blocked: the visitor is told and offered the email draft; nothing sent',
        /could not be loaded/.test(await alertText(b.page, '#ca-enquiry')) && !!(await b.page.$('#ca-enquiry [data-enq-fallback]')) && b.rec.intake.length === 0);
      await b.ctx.close();
    }

    // ================================================================ H. honeypot
    begin('H. Honeypot');
    {
      const { ctx, page, rec } = await open('/en/hse-careers-employers/');
      await online(page, '#ca-enquiry');
      const p = person('honeypot');
      await fillCareers(page, p, 'employers');
      await page.check('#ca-enquiry .enq-block [name=consent]');
      await page.$eval('#ca-enquiry [name=website]', (i) => { i.value = 'https://spam.example'; });
      await widget(page, '#ca-enquiry');
      const callsBefore = mock.calls.length;
      const r = await submit(page, '#ca-enquiry');
      check('honeypot filled (as a bot would): same 202 answer, nothing stored, Turnstile not even called',
        r.status === 202 && r.req.postDataJSON().website === 'https://spam.example' && rowsFor(p.email).length === 0 && mock.calls.length === callsBefore && rec.intake.length === 1, `${r.status}`);
      await ctx.close();
    }

    // ================================================================ I. duplicates
    begin('I. Duplicate submissions');
    {
      const { ctx, page, rec } = await open('/en/contact/');
      await online(page, '#enquiry-form');
      const p = person('double');
      await fillContact(page, p);
      await page.check('#enquiry-form [name=consent]');
      await widget(page, '#enquiry-form');
      await page.route('**/api/public/enquiries', async (r) => { await sleep(700); await r.continue(); }, { times: 1 }); // a slow answer
      const resP = page.waitForResponse((r) => /\/api\/public\/enquiries$/.test(r.url()), { timeout: 25000 });
      await page.evaluate(() => { const b = document.querySelector('#enquiry-form [type=submit]'); b.click(); b.click(); b.click(); });
      const busy = await page.$eval('#enquiry-form [type=submit]', (b) => ({ disabled: b.disabled, text: b.textContent.trim() })).catch(() => ({}));
      await resP;
      await success(page, '#enquiry-form');
      await page.waitForTimeout(400);
      check('triple click while sending: one request, one enquiry; button disabled with "Sending…"', rec.intake.length === 1 && rowsFor(p.email).length === 1 && busy.disabled === true && /Sending/.test(busy.text), JSON.stringify({ requests: rec.intake.length, busy }));
      await page.click('#enquiry-form [data-enq-again]');
      await fillContact(page, p);
      await page.check('#enquiry-form [name=consent]');
      await page.waitForTimeout(250);
      const r2 = await submit(page, '#enquiry-form');
      const rows = rowsFor(p.email);
      check('the same enquiry sent again (new submission id): same thank-you, still one row, duplicate counted',
        r2.status === 202 && (await success(page, '#enquiry-form')) && rows.length === 1 && Number(rows[0].duplicate_count) === 1 && r2.req.postDataJSON().submission_id !== rec.intake[0].postDataJSON().submission_id, JSON.stringify({ status: r2.status, rows: rows.length, dup: rows[0]?.duplicate_count }));
      valid.push({ label: 'contact duplicate', email: p.email, type: 'contact', market: 'vn' });
      await ctx.close();
    }

    // ================================================================ J. network failures
    begin('J. Network failures');
    {
      const { ctx, page, rec } = await open('/en/contact/');
      await online(page, '#enquiry-form');
      const p = person('offline');
      await fillContact(page, p);
      await page.check('#enquiry-form [name=consent]');
      await widget(page, '#enquiry-form');
      await page.route('**/api/public/enquiries', (r) => r.abort('internetdisconnected'), { times: 1 });
      await page.click('#enquiry-form [type=submit]');
      await page.waitForSelector('#enquiry-form [data-enq-alert]:not([hidden])', { timeout: 10000 });
      const kept = await page.$eval('#enquiry-form [name=name]', (i) => i.value);
      check('connection lost before reaching TST: clear message, details kept in the form, email-draft option offered, nothing stored',
        /could not reach TST/.test(await alertText(page, '#enquiry-form')) && kept === p.name && !!(await page.$('#enquiry-form [data-enq-fallback]')) && rowsFor(p.email).length === 0);
      await page.waitForTimeout(250);
      const r2 = await submit(page, '#enquiry-form');
      check('trying again: accepted once with the same submission id', r2.status === 202 && rowsFor(p.email).length === 1 && rec.intake.length === 2 && rec.intake[0].postDataJSON().submission_id === rec.intake[1].postDataJSON().submission_id, `${r2.status}`);
      valid.push({ label: 'contact after network failure', email: p.email, type: 'contact', market: 'vn' });
      await ctx.close();

      // The request reaches TST but the answer is lost: the retry is recognised by its submission id.
      const l = await open('/en/partners/');
      await online(l.page, '#network-application');
      const pl = person('lostanswer');
      await fillNetwork(l.page, pl, 'partner');
      await l.page.check('#network-application input[name=consent]');
      await widget(l.page, '#network-application');
      let lost = null;
      await l.page.route('**/api/public/enquiries', async (r) => { const resp = await r.fetch(); lost = resp.status(); await r.abort('connectionreset'); }, { times: 1 });
      await l.page.click('#network-application [type=submit]');
      await l.page.waitForSelector('#network-application [data-enq-alert]:not([hidden])', { timeout: 10000 });
      const afterLost = rowsFor(pl.email).length;
      await l.page.waitForTimeout(250);
      const r3 = await submit(l.page, '#network-application');
      const rows = rowsFor(pl.email);
      check('answer lost after TST stored the enquiry: the retry gets the thank-you and is NOT stored twice',
        lost === 202 && afterLost === 1 && r3.status === 202 && rows.length === 1 && Number(rows[0].duplicate_count) === 0 && l.rec.intake[0].postDataJSON().submission_id === l.rec.intake[1].postDataJSON().submission_id,
        JSON.stringify({ lost, afterLost, status: r3.status, rows: rows.length }));
      valid.push({ label: 'partner after lost answer', email: pl.email, type: 'partner', market: 'vn' });
      await l.ctx.close();

      // Intake switched off after the page loaded, then the visitor uses the email-draft fallback.
      const f = await open('/en/hse-careers-candidates/');
      await online(f.page, '#ca-enquiry');
      const pf = person('fallback');
      await fillCareers(f.page, pf, 'candidates');
      await f.page.check('#ca-enquiry .enq-block [name=consent]');
      await f.page.check('#ca-enquiry [name=marketing_consent]');
      await widget(f.page, '#ca-enquiry');
      await f.page.route('**/api/public/enquiries', (r) => r.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ success: false, code: 'enquiries_unavailable', message: 'Online enquiries are not available right now.' }) }), { times: 1 });
      await f.page.click('#ca-enquiry [type=submit]');
      await f.page.waitForSelector('#ca-enquiry [data-enq-fallback]', { timeout: 10000 });
      check('intake unavailable (503): message plus "Prepare an email instead"', /not available right now/.test(await alertText(f.page, '#ca-enquiry')));
      await f.page.click('#ca-enquiry [data-enq-fallback]');
      await f.page.waitForTimeout(400);
      const mails = await f.page.evaluate(() => window.__mailto);
      const body = decodeURIComponent((mails[0] || '').split('body=')[1] || '');
      check('fallback: the original email draft opens, without the online-only fields; no second API request',
        mails.length === 1 && body.includes(pf.email) && !/website|tst_market|marketing_consent|cf-turnstile-response/.test(body) && f.rec.intake.length === 1, body.slice(0, 200));
      await f.ctx.close();
    }

    // ================================================================ K. rate limiting (real limits: 2 per IP per hour on this server)
    begin('K. Rate limiting');
    {
      clearRates();
      const { ctx, page } = await open('/en/contact/', { gw: GW_RATE });
      await online(page, '#enquiry-form');
      const statuses = [];
      const emails = [];
      for (let i = 0; i < 3; i++) {
        const p = person('rate'); emails.push(p.email);
        await fillContact(page, p, { message: `Rate test ${i} ${RUN}` });
        await page.check('#enquiry-form [name=consent]');
        await widget(page, '#enquiry-form');
        const r = await submit(page, '#enquiry-form');
        statuses.push({ status: r.status, retry: r.headers['retry-after'] });
        if (r.status === 202) { await success(page, '#enquiry-form'); await page.click('#enquiry-form [data-enq-again]'); }
      }
      const msg = await alertText(page, '#enquiry-form');
      const at = await page.$eval('#enquiry-form [data-enq-alert] strong', (s) => s.textContent).catch(() => '');
      check('third enquiry within the hour from one address: 429 with Retry-After; "too many" message with the time to retry',
        statuses[0].status === 202 && statuses[1].status === 202 && statuses[2].status === 429 && Number(statuses[2].retry) > 0 && /Too many enquiries/.test(msg) && /^\d{2}:\d{2}/.test(at), JSON.stringify({ statuses, at }));
      check('only the two accepted enquiries were stored', rowsFor(emails[0]).length === 1 && rowsFor(emails[1]).length === 1 && rowsFor(emails[2]).length === 0);
      valid.push({ label: 'rate 1', email: emails[0], type: 'contact', market: 'vn' }, { label: 'rate 2', email: emails[1], type: 'contact', market: 'vn' });
      await ctx.close();
      clearRates();
    }

    // ================================================================ L. a website origin that is not configured
    begin('L. Website origin not configured on the API');
    {
      const { ctx, page } = await open('/en/contact/', { gw: GW_FOREIGN });
      await online(page, '#enquiry-form');
      const p = person('foreign');
      await fillContact(page, p);
      await page.check('#enquiry-form [name=consent]');
      await widget(page, '#enquiry-form');
      const r = await submit(page, '#enquiry-form');
      await page.waitForTimeout(300);
      check('origin missing from ENQUIRY_ALLOWED_ORIGINS / FRONTEND_ORIGINS: refused (403), visitor offered the email draft, nothing stored',
        r.status === 403 && !!(await page.$('#enquiry-form [data-enq-fallback]')) && rowsFor(p.email).length === 0, `${r.status}`);
      await ctx.close();
    }

    // ================================================================ M. mobile
    begin('M. Mobile (390 × 844)');
    {
      const views = [
        ['contact (VI)', '/contact/', '#enquiry-form'], ['course interest', '/en/course-calendar/', '#tst-course-interest'],
        ['consultant', '/en/consultants/', '#network-application'], ['partner (VI)', '/partners/', '#network-application'],
        ['careers candidates', '/en/hse-careers-candidates/', '#ca-enquiry'], ['careers experts (VI)', '/hse-careers-experts/', '#ca-enquiry'],
        ['careers employers', '/en/hse-careers-employers/', '#ca-enquiry'], ['quotation', '/en/global-courses/iosh-managing-safely-ms/', '#co-form'],
      ];
      for (const [label, url, sel] of views) {
        const { ctx, page } = await open(url, { mobile: true });
        if (sel === '#co-form') await openCheckout(page);
        await online(page, sel);
        const pm = person('mobile');
        if (sel === '#co-form') await fillCheckout(page, pm);
        await widget(page, sel);
        const m = await page.$eval(sel, (f) => {
          const w = window.innerWidth; const fit = (el) => !el || (el.getBoundingClientRect().left >= -1 && el.getBoundingClientRect().right <= w + 1);
          // Each added checkbox sits on the same line as its text (not stacked by the page's own label styles).
          const inline = [...f.querySelectorAll('.enq-check')].every((l) => { const box = l.querySelector('input').getBoundingClientRect(); const text = l.querySelector('span').getBoundingClientRect(); return getComputedStyle(l).flexDirection === 'row' && text.left > box.right && Math.abs(text.top - box.top) < 12; });
          return { block: fit(f.querySelector('.enq-block')), ts: fit(f.querySelector('[data-enq-turnstile]')), button: fit(f.querySelector('[type=submit]')), consent: fit(f.querySelector('.enq-block .enq-check, input[name=consent]')), inline };
        });
        check(`${label}: no horizontal overflow; consent, notice, security check and button fit the screen; checkboxes beside their text`, (await noOverflow(page)) && m.block && m.ts && m.button && m.consent && m.inline, JSON.stringify(m));
        if (label === 'contact (VI)' || label === 'quotation') {
          const p = pm;
          if (sel === '#co-form') await page.check('#co-form .enq-block input[name=consent]');
          else { await fillContact(page, p); await page.check(`${sel} [name=consent]`); }
          await shot(page, `mobile-${sel.slice(1)}-form`);
          const r = await submit(page, sel, sel === '#co-form' ? '[data-co-submit]' : undefined);
          const ok = await success(page, sel);
          await shot(page, `mobile-${sel.slice(1)}-sent`);
          check(`${label}: sent from a phone, confirmation visible and fits`, r.status === 202 && ok && (await noOverflow(page)) && rowsFor(p.email).length === 1, `${r.status}`);
          valid.push({ label: `mobile ${label}`, email: p.email, type: sel === '#co-form' ? 'quotation' : 'contact', market: 'vn' });
        }
        await ctx.close();
      }
    }

    // ================================================================ N. central inbox and side effects
    begin('N. Central enquiry inbox (Super Admin) and side effects');
    {
      sa = JSON.parse(execFileSync(PHP, [FIXTURES, 'sa'], { encoding: 'utf8', env: process.env }));
      const lr = await req(PHP_MAIN, 'POST', '/api/auth/login', { body: { email: sa.email, password: sa.password, entry: 'common' } });
      const tok = cookieOf(lr.headers['set-cookie'], 'tst_session');
      const list = await req(PHP_MAIN, 'GET', `/api/enquiries?q=${RUN}&status=unassigned&per_page=100`, { headers: { Cookie: `tst_session=${tok}` } });
      const items = list.json()?.data?.items || [];
      const emails = new Set(items.map((i) => i.email));
      const missing = valid.filter((v) => !emails.has(v.email)).map((v) => v.label);
      check(`every accepted website enquiry (${valid.length}) is in the Super Admin inbox under "unassigned"`, lr.status === 200 && list.status === 200 && missing.length === 0, `login ${lr.status}, list ${list.status}, items ${items.length}, missing: ${missing.join('; ')}`);
      check('inbox items: status new, no agent, no lead, type and market as submitted',
        items.length > 0 && items.every((i) => i.status === 'new' && !i.assignedAgent && !i.lead) && valid.every((v) => { const i = items.find((x) => x.email === v.email); return i && i.type === v.type && i.market === v.market; }),
        JSON.stringify(items.slice(0, 2)));
      const total = count('website_enquiries', 'email LIKE ?', [`%.${RUN}@web-test.invalid`]);
      check('stored enquiries = accepted submissions (no extra rows from retries, duplicates, honeypot or refusals)', total === valid.length, `${total} vs ${valid.length}`);
      check('no CRM lead, user account or email created by the website forms',
        count('sales_leads') === before.leads && count('users') === before.users + 1 && count('mail_outbox') === before.outbox, JSON.stringify({ leads: [before.leads, count('sales_leads')], users: [before.users, count('users')], outbox: [before.outbox, count('mail_outbox')] }));
      check('siteverify always received the server-side secret (never from the page)', mock.calls.length > 0 && mock.calls.every((c) => c.secretOk), `${mock.calls.length} calls`);
      check('no JavaScript errors on any page visited', pageErrors.length === 0, pageErrors.slice(0, 5).join(' | '));
    }
  } catch (e) {
    check('suite ran to the end', false, e.stack || String(e));
  } finally {
    try { if (browser) await browser.close(); } catch { /* closed */ }
    try {
      const rows = q('SELECT * FROM website_enquiries WHERE email LIKE ? ORDER BY id', [`%.${RUN}@web-test.invalid`]);
      fs.mkdirSync(path.dirname(EXPORT), { recursive: true });
      fs.writeFileSync(EXPORT, JSON.stringify({ run: RUN, exportedAt: new Date().toISOString(), database: process.env.DB_DATABASE, note: 'Synthetic test enquiries from scripts/test-website-forms-phase1310.cjs (test database only), exported before cleanup.', rows }, null, 2));
      exec('DELETE FROM website_enquiries WHERE id IN (' + (rows.map((r) => Number(r.id)).join(',') || '0') + ')');
      clearRates();
      execFileSync(PHP, [FIXTURES, 'teardown'], { encoding: 'utf8', env: process.env });
      exec("DELETE FROM login_attempts WHERE email LIKE '%@sec-test.invalid'");
      check('cleanup: test enquiries exported to the stage backup folder and removed; temporary accounts removed',
        count('website_enquiries', 'email LIKE ?', [`%.${RUN}@web-test.invalid`]) === 0 && count('users', "email LIKE '%@sec-test.invalid'") === 0, `${rows.length} rows exported`);
    } catch (e) { check('cleanup', false, e.message); }
    for (const p of procs) { try { p.kill(); } catch { /* gone */ } }
    try { mockServer && mockServer.close(); } catch { /* closed */ }
    fs.mkdirSync(path.dirname(OUT), { recursive: true });
    fs.writeFileSync(OUT, JSON.stringify({ suite: 'Stage 1.3.10 website forms', run: RUN, date: new Date().toISOString(), database: process.env.DB_DATABASE, pass, fail, results }, null, 2));
    console.log(`\n${pass} passed, ${fail} failed — ${OUT}`);
    process.exit(fail ? 1 : 0);
  }
})();
