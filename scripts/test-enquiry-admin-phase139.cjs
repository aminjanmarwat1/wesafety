/**
 * Stage 1.3.9 API suite: the Super Admin enquiry management interface's backend — listing, search, filters,
 * sorting, pagination, details and history, eligible agents, assignment and CRM lead creation, duplicate-lead
 * prevention (including concurrent requests), closing / spam / reopening, audit logging and access denial.
 * Black box over HTTP against the local test API (API_PORT, default 8139); one extra php -S on the same TEST
 * database (EXTRA_PORT, default 8142) makes concurrent requests really run in parallel.
 *
 *   DB_DATABASE=tst_... DB_HOST=127.0.0.1 node scripts/test-enquiry-admin-phase139.cjs
 *
 * The public intake stays OFF: enquiries are synthetic rows written by scripts/enquiry-fixtures.php (test DB only).
 * SIDE EFFECTS (test database only): fixture enquiries, sales leads (soft-deleted afterwards), audit rows and
 * temporary @sec-test.invalid accounts (removed afterwards). The rows are exported to the stage backup folder first.
 * Output: console + docs/architecture/phase-1-3-9-api-test-results.json. Exit 1 if any check FAILS.
 */
'use strict';
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawn, spawnSync, execFileSync } = require('node:child_process');

const ROOT = path.resolve(__dirname, '..');
const API_ROOT = path.join(ROOT, 'apps', 'platform', 'api');
const PHP = process.env.PHP_BIN || (fs.existsSync('C:\\xampp\\php\\php.exe') ? 'C:\\xampp\\php\\php.exe' : 'php');
const FIXTURES = path.join(__dirname, 'security-fixtures.php');
const ENQ_FIXTURES = path.join(__dirname, 'enquiry-fixtures.php');
const OUT = path.join(ROOT, 'docs', 'architecture', 'phase-1-3-9-api-test-results.json');
const EXPORT = path.join(ROOT, 'backups', 'phase-1.3.9-enquiry-admin-2026-12-20', 'api-test-data-export.json');
const API = Number(process.env.API_PORT || 8139);
const EXTRA = Number(process.env.EXTRA_PORT || 8142);
const RUN = crypto.randomBytes(3).toString('hex');

// ------------------------------------------------------------------ safety
if (process.env.APP_ENV === 'production' || !/^tst_/.test(process.env.DB_DATABASE || '') || !['127.0.0.1', 'localhost'].includes(process.env.DB_HOST || '')) {
  console.error('Refusing to run: needs a non-production APP_ENV, a tst_* DB_DATABASE and a loopback DB_HOST (this suite writes test data).');
  process.exit(2);
}

// ------------------------------------------------------------------ results
let pass = 0, fail = 0, section = '';
const results = [];
function begin(name) { section = name; console.log('\n' + name); }
function check(name, ok, detail = '') {
  results.push({ section, name, result: ok ? 'PASS' : 'FAIL', detail: String(detail).slice(0, 600) });
  if (ok) { pass++; console.log('  PASS  ' + name); } else { fail++; console.log('  FAIL  ' + name + (detail ? '  -> ' + String(detail).slice(0, 300) : '')); }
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
const enquiryRow = (uuid) => one('SELECT * FROM website_enquiries WHERE uuid = ?', [uuid]);
const openLeadsByEmail = (email) => count('sales_leads', "email = ? AND deleted_at IS NULL AND status NOT IN ('converted', 'lost')", [email]);

// ------------------------------------------------------------------ HTTP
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
const cookieOf = (set, name) => ((([].concat(set || [])).find((c) => c.startsWith(name + '=')) || '').split(';')[0]).slice(name.length + 1);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let extraProc = null;
async function startExtra() {
  extraProc = spawn(PHP, ['-S', `127.0.0.1:${EXTRA}`, '-t', 'public', 'public/index.php'], { cwd: API_ROOT, env: process.env, stdio: 'ignore' });
  for (let i = 0; i < 60; i++) {
    const r = await req(EXTRA, 'GET', '/api/health', { timeout: 2000 });
    if (r.status === 200) return true;
    await sleep(300);
  }
  return false;
}

(async () => {
  console.log(`Stage 1.3.9 enquiry admin API suite (run ${RUN}) against 127.0.0.1:${API} (+${EXTRA})`);
  const health = await req(API, 'GET', '/api/health');
  if (health.status !== 200) { console.error('API not reachable on ' + API); process.exit(2); }
  let fx = null, efx = null;
  try {
    // ================================================================ setup
    begin('Setup: fixture accounts, agents and synthetic enquiries');
    fx = JSON.parse(execFileSync(PHP, [FIXTURES, 'portals'], { encoding: 'utf8', env: process.env }));
    exec("DELETE FROM login_attempts WHERE email LIKE '%@sec-test.invalid'");
    efx = JSON.parse(execFileSync(PHP, [ENQ_FIXTURES, 'seed'], { encoding: 'utf8', env: process.env }));
    const E = efx.enquiries;
    check('30 synthetic enquiries seeded straight into the test database (public intake untouched)', Object.keys(E).length === 30 && count('website_enquiries', "source = 'fixture-139'") === 30);
    const A = fx.accounts;
    const login = async (email, password = fx.password) => {
      const r = await req(API, 'POST', '/api/auth/login', { body: { email, password, entry: 'common' } });
      return { status: r.status, token: cookieOf(r.headers['set-cookie'], 'tst_session'), csrf: cookieOf(r.headers['set-cookie'], 'tst_csrf') };
    };
    const H = (s, csrf = false) => ({ Cookie: `tst_session=${s.token}`, ...(csrf ? { 'X-CSRF-Token': s.csrf } : {}) });
    const sa = await login(A.sa);
    const S = {};
    for (const k of ['admin', 'support', 'finance', 'marketing', 'affiliate', 'agent']) S[k] = await login(A[k]);
    const lr = await req(API, 'POST', '/api/auth/register', { body: { firstName: 'Denial', lastName: 'Learner', email: `learner.${RUN}@sec-test.invalid`, phone: `+92 300 ${RUN.slice(0, 3).replace(/\D/g, '1').padEnd(3, '1')} 7788`, password: fx.password } });
    S.student = { status: lr.status, token: cookieOf(lr.headers['set-cookie'], 'tst_session'), csrf: cookieOf(lr.headers['set-cookie'], 'tst_csrf') };
    check('Super Admin, staff, agent, affiliate and learner test accounts sign in', sa.status === 200 && Object.values(S).every((s) => [200, 201].includes(s.status) && s.token),
      JSON.stringify({ sa: sa.status, ...Object.fromEntries(Object.entries(S).map(([k, s]) => [k, s.status])) }));
    const saName = one('SELECT full_name FROM users WHERE email = ?', [A.sa]).full_name;
    const agent = one('SELECT u.id, u.full_name, p.agent_code FROM users u JOIN sales_agent_profiles p ON p.user_id = u.id WHERE u.email = ?', [A.agent]);
    const mkAgent = (key, status, availability, deleted) => Number(phpCode(`${BOOT} use App\\Helpers\\Str;
      DB::query("INSERT INTO users (uuid, full_name, email, username, password_hash, role_id, status, deleted_at) VALUES (?, ?, ?, ?, ?, (SELECT id FROM roles WHERE slug = 'sales_agent'), ?, ?)",
        [Str::uuid(), ${JSON.stringify(`Sec Test ${key} ${RUN}`)}, ${JSON.stringify(`${key.toLowerCase()}_${RUN}@sec-test.invalid`)}, ${JSON.stringify(`sectest_${key.toLowerCase()}_${RUN}`)}, password_hash(bin2hex(random_bytes(12)), PASSWORD_DEFAULT), ${JSON.stringify(status)}, ${deleted ? "gmdate('Y-m-d H:i:s')" : 'null'}]);
      $id = DB::lastId();
      DB::query("INSERT INTO sales_agent_profiles (user_id, agent_code, region, commission_rate, availability) VALUES (?, CONCAT('AGT-', LPAD(?, 4, '0')), 'Hanoi', 5, ?)", [$id, $id, ${JSON.stringify(availability)}]);
      echo $id;`));
    const leaveId = mkAgent('Leave', 'active', 'on_leave', false);
    const offId = mkAgent('Off', 'suspended', 'active', false);
    const goneId = mkAgent('Gone', 'active', 'active', true);
    const codeOf = (id) => one('SELECT agent_code FROM sales_agent_profiles WHERE user_id = ?', [id]).agent_code;
    const leaveCode = codeOf(leaveId), offCode = codeOf(offId), goneCode = codeOf(goneId);
    check('extra agents created: on leave (eligible), suspended and deleted (not eligible)', !!leaveCode && !!offCode && !!goneCode);

    const get = (p, s = sa) => req(API, 'GET', p, { headers: H(s) });
    const list = async (qs = '') => { const r = await get('/api/enquiries' + (qs ? '?' + qs : '')); return { r, d: r.json()?.data }; };
    const assign = (id, body, s = sa, port = API) => req(port, 'POST', `/api/enquiries/${id}/assign`, { headers: H(s, true), body });
    const status = (id, body, s = sa) => req(API, 'POST', `/api/enquiries/${id}/status`, { headers: H(s, true), body });

    // ================================================================ A. intake stays off
    begin('A. The public intake stays switched off');
    const pub = await req(API, 'POST', '/api/public/enquiries', { body: { enquiry_type: 'contact', market: 'vn' } });
    check('POST /api/public/enquiries -> 503 enquiries_unavailable (PUBLIC_ENQUIRIES_ENABLED left off)', pub.status === 503 && pub.json()?.code === 'enquiries_unavailable', `${pub.status} ${pub.json()?.code}`);
    const base = await list();
    check('the inbox reports the intake as off (booleans only, no setting names or values)',
      base.d?.intake?.enabled === false && Object.keys(base.d.intake).sort().join() === 'configured,enabled' && !/TURNSTILE|ENQUIRY_HASH|secret/i.test(JSON.stringify(base.d.intake)), JSON.stringify(base.d?.intake));
    check('no enquiry was stored by the public endpoint', count('website_enquiries', "source <> 'fixture-139'") === 0);

    // ================================================================ B. listing
    begin('B. Listing, counts, groups and pagination');
    check('default list: every enquiry, newest first, 25 per page', base.r.status === 200 && base.d.pagination.total === 30 && base.d.items.length === 25 && base.d.sort.key === 'created' && base.d.sort.dir === 'desc', `${base.r.status} ${base.d?.pagination?.total}`);
    const it = base.d.items[0];
    check('each row carries contact name, email, phone, market, enquiry type, submission date and status',
      ['name', 'email', 'phone', 'market', 'marketLabel', 'type', 'typeLabel', 'createdAt', 'status', 'number', 'id'].every((k) => k in it) && !!it.name && !!it.email && !!it.phone);
    check('counts by status: 27 unassigned, 0 assigned, 2 closed, 1 spam', JSON.stringify(base.d.counts) === JSON.stringify({ new: 27, assigned: 0, closed: 2, spam: 1 }), JSON.stringify(base.d.counts));
    const act = await list('group=active&per_page=100');
    const clo = await list('group=closed&per_page=100');
    check('Active tab = unassigned + assigned only (27)', act.d.pagination.total === 27 && act.d.items.every((i) => ['new', 'assigned'].includes(i.status)));
    check('Closed tab = closed + spam only (3), shown separately from active', clo.d.pagination.total === 3 && clo.d.items.every((i) => ['closed', 'spam'].includes(i.status)) && !clo.d.items.some((i) => act.d.items.find((a) => a.id === i.id)));
    const p1 = await list('per_page=10&page=1'), p3 = await list('per_page=10&page=3'), p4 = await list('per_page=10&page=4');
    check('pagination: 10 per page -> 3 pages; pages do not overlap; past the end is empty', p1.d.pagination.totalPages === 3 && p3.d.items.length === 10 && p4.d.items.length === 0 && p4.d.pagination.total === 30
      && !p1.d.items.some((i) => p3.d.items.find((x) => x.id === i.id)), `${p1.d.pagination.totalPages} ${p3.d.items.length} ${p4.d.items.length}`);
    const big = await list('per_page=1000');
    check('page size is capped at 100', big.d.pagination.perPage === 100);
    check('staff list never includes the IP hash, fingerprint or submission id', !/ip_?hash|fingerprint|submission/i.test(big.r.text));

    // ================================================================ C. sorting
    begin('C. Sorting');
    const all = async (qs) => (await list(`per_page=100&${qs}`)).d.items;
    const isSorted = (arr, cmp) => arr.every((v, i) => i === 0 || cmp(arr[i - 1], v) <= 0);
    const byText = (a, b) => (a ?? '').localeCompare(b ?? '', 'en', { sensitivity: 'base' });
    let rows = await all('sort=created&dir=desc');
    check('submission date, newest first', isSorted(rows, (a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt)));
    rows = await all('sort=created&dir=asc');
    check('submission date, oldest first', isSorted(rows, (a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt)));
    rows = await all('sort=name&dir=asc');
    check('contact name A–Z (anonymised, nameless rows first)', isSorted(rows, (a, b) => byText(a.name, b.name)), rows.slice(0, 4).map((r) => r.name).join('|'));
    rows = await all('sort=name&dir=desc');
    check('contact name Z–A', isSorted(rows, (a, b) => byText(b.name, a.name)));
    rows = await all('sort=status');
    const rank = { new: 0, assigned: 1, closed: 2, spam: 3 };
    check('status in workflow order (unassigned, assigned, closed, spam)', isSorted(rows, (a, b) => rank[a.status] - rank[b.status]));
    rows = await all('sort=market');
    check('market by label (Pakistan before Vietnam)', isSorted(rows, (a, b) => byText(a.marketLabel, b.marketLabel)) && rows[0].market === 'pk');
    rows = await all('sort=type&dir=desc');
    check('enquiry type by label, descending', isSorted(rows, (a, b) => byText(b.typeLabel, a.typeLabel)));
    const badSort = await list('sort=password'), badDir = await list('sort=name&dir=sideways'), badGroup = await list('group=archived');
    check('unknown sort, direction or group -> 422 (no SQL built from input)', badSort.r.status === 422 && badDir.r.status === 422 && badGroup.r.status === 422, `${badSort.r.status}/${badDir.r.status}/${badGroup.r.status}`);
    const inj = await list(`sort=${encodeURIComponent('created; DROP TABLE users')}`);
    check('an injection attempt in sort is refused (422) and the table is intact', inj.r.status === 422 && count('users') > 0);

    // ================================================================ D. filters and search
    begin('D. Filters and search');
    rows = await all('market=pk');
    check('market filter: Pakistan only', rows.length > 0 && rows.every((r) => r.market === 'pk'));
    rows = await all('type=callback');
    check('enquiry type filter: callback only', rows.length > 0 && rows.every((r) => r.type === 'callback'));
    rows = await all('status=spam');
    check('status filter: spam only (1)', rows.length === 1 && rows[0].id === E.foxtrot.uuid);
    rows = await all('status=unassigned');
    check('"unassigned" means status new', rows.length === 27 && rows.every((r) => r.status === 'new'));
    rows = await all('group=closed&status=new');
    check('status outside the chosen group matches nothing', rows.length === 0);
    rows = await all('q=Kilo');
    check('search by name finds both enquiries of one contact', rows.length === 2 && rows.every((r) => r.name === 'Fx Kilo Hoang'));
    rows = await all(`q=${encodeURIComponent(E.bravo.email)}`);
    check('search by full email', rows.length === 1 && rows[0].id === E.bravo.uuid);
    rows = await all(`q=${encodeURIComponent(E.delta.phone.replace(/\D/g, '').slice(-9))}`);
    check('search by phone digits, typed without spaces or country code', rows.length === 1 && rows[0].id === E.delta.uuid, rows.map((r) => r.number).join());
    rows = await all('q=Lahore');
    check('search by organisation', rows.length === 1 && rows[0].id === E.bravo.uuid);
    rows = await all(`q=${E.echo.number.toLowerCase()}`);
    check('search by enquiry number (any case) finds exactly that enquiry', rows.length === 1 && rows[0].id === E.echo.uuid);
    rows = await all('q=%25');
    check('a "%" search is literal (no match-everything wildcard)', rows.length === 0);
    rows = await all(`market=vn&type=quotation&q=Kilo`);
    check('filters and search combine', rows.length === 1 && rows[0].id === E.kilo1.uuid);
    const badMarket = await list('market=us'), badType = await list('type=sales'), badStatus = await list('status=deleted');
    check('unknown market, type or status -> 422', badMarket.r.status === 422 && badType.r.status === 422 && badStatus.r.status === 422);

    // ================================================================ E. details
    begin('E. Viewing an enquiry');
    const show = async (uuid) => { const r = await get(`/api/enquiries/${uuid}`); return { r, d: r.json()?.data }; };
    const alpha = await show(E.alpha.uuid);
    check('complete details: contact, organisation, course, preferred contact, language, source page, details',
      alpha.r.status === 200 && alpha.d.name === 'Fx Alpha Tran' && alpha.d.email === E.alpha.email && alpha.d.phone === E.alpha.phone && alpha.d.organisation === 'Saigon Build Co'
      && alpha.d.courseInterest === 'IOSH Managing Safely' && alpha.d.preferredContact === 'zalo' && alpha.d.language === 'vi' && alpha.d.sourcePage === '/courses' && alpha.d.details?.seats === 4, JSON.stringify(alpha.d).slice(0, 300));
    check('consent status and timestamps: contact consent given + privacy-notice version, marketing consent with its own time',
      alpha.d.consent.given === true && !!alpha.d.consent.at && alpha.d.consent.version === '2026-12-test' && alpha.d.marketingConsent.given === true && !!alpha.d.marketingConsent.at);
    check('submission timestamp and market/currency', alpha.d.createdAt.startsWith(E.alpha.createdAt.slice(0, 10)) && alpha.d.marketLabel === 'Vietnam' && alpha.d.currency === 'VND');
    check('history starts with the submission', alpha.d.history.length === 1 && alpha.d.history[0].kind === 'submitted' && alpha.d.history[0].at === alpha.d.createdAt);
    const golf = await show(E.golf.uuid);
    check('history shows identical resubmissions', golf.d.history.some((h) => h.kind === 'resubmitted' && /2 times/.test(h.title)) && golf.d.duplicateCount === 2);
    const kilo1 = await show(E.kilo1.uuid);
    check('the same contact\'s other enquiries are listed', kilo1.d.related.length === 1 && kilo1.d.related[0].id === E.kilo2.uuid);
    const anon = await show(E.anon.uuid);
    check('anonymised enquiry: no personal data, flagged, history says so', anon.d.anonymised === true && anon.d.name === null && anon.d.email === null && anon.d.phone === null && anon.d.message === null && anon.d.history.some((h) => h.kind === 'anonymised'));
    check('detail never includes the IP hash, fingerprint or submission id', !/ip_?hash|fingerprint|submission/i.test(alpha.r.text));
    const nf = await get('/api/enquiries/00000000-0000-4000-8000-000000000000'), bad = await get('/api/enquiries/ENQ-00001');
    check('unknown or malformed id -> 404', nf.status === 404 && bad.status === 404, `${nf.status}/${bad.status}`);
    check('responses are never cached (Cache-Control: no-store)', /no-store/.test(alpha.r.headers['cache-control'] || '') && /no-store/.test(base.r.headers['cache-control'] || ''));

    // ================================================================ F. eligible agents
    begin('F. Eligible sales agents');
    const ag = await get('/api/enquiries/agents');
    const agents = ag.json()?.data?.items || [];
    const codes = agents.map((a) => a.code);
    check('active agents are listed (the fixture agent)', ag.status === 200 && codes.includes(agent.agent_code), codes.join());
    check('an agent on leave is listed and flagged (the CRM allows leads for agents on leave)', agents.find((a) => a.code === leaveCode)?.onLeave === true);
    check('suspended and deleted agents are not listed', !codes.includes(offCode) && !codes.includes(goneCode));
    check('only agents are listed (no other roles)', agents.every((a) => /^AGT-/.test(a.code)) && agents.length === count('users u JOIN roles r ON r.id = u.role_id JOIN sales_agent_profiles p ON p.user_id = u.id', "r.slug = 'sales_agent' AND u.deleted_at IS NULL AND u.status = 'active'"));
    check('agent list holds no contact or payout data', agents.every((a) => Object.keys(a).sort().join() === 'code,name,onLeave,openLeads,region') && !/@|payout|phone/i.test(ag.text));

    // ================================================================ G. assignment and CRM lead creation
    begin('G. Assignment and CRM lead creation');
    const mailBefore = count('mail_outbox');
    const agentNotesBefore = count('notifications', 'user_id = ?', [agent.id]);
    const leadsBefore = count('sales_leads');
    const asg = await assign(E.alpha.uuid, { agent: agent.agent_code });
    const ad = asg.json()?.data || {};
    const aRow = enquiryRow(E.alpha.uuid);
    const lead = aRow?.lead_id ? one('SELECT * FROM sales_leads WHERE id = ?', [aRow.lead_id]) : null;
    check('assign -> 200 with confirmation: status assigned, agent and CRM lead reference', asg.status === 200 && ad.status === 'assigned' && ad.assignedAgent?.code === agent.agent_code && /^LD-\d{5}$/.test(ad.lead?.number || '') && ad.linkedExistingLead === false, `${asg.status} ${JSON.stringify(ad).slice(0, 200)}`);
    check('exactly one CRM lead created through the existing workflow (source Website, the agent, contact copied, status new)',
      count('sales_leads') === leadsBefore + 1 && lead && lead.source === 'Website' && Number(lead.sales_agent_id) === Number(agent.id) && lead.email === E.alpha.email && lead.phone === E.alpha.phone && lead.status === 'new' && Number(lead.expected_value) === 0);
    check('the lead reference shown equals the stored lead', ad.lead?.number === `LD-${String(aRow.lead_id).padStart(5, '0')}`);
    check('the lead notes carry the enquiry number, type and market (no IP or hashes)', lead && lead.notes.includes(E.alpha.number) && /Vietnam/.test(lead.notes) && !/[0-9a-f]{64}/.test(lead.notes));
    check('the lead history records the assignment', count('sales_lead_activities', "lead_id = ? AND kind = 'assigned'", [aRow.lead_id]) === 1);
    const audit = one("SELECT * FROM user_activity_logs WHERE action = 'enquiries.assigned' AND JSON_UNQUOTE(JSON_EXTRACT(metadata, '$.enquiry')) = ? ORDER BY id DESC LIMIT 1", [E.alpha.number]);
    check('audit log: enquiries.assigned by the Super Admin, with enquiry and lead numbers, no contact details',
      audit && Number(audit.user_id) === Number(one('SELECT id FROM users WHERE email = ?', [A.sa]).id) && JSON.parse(audit.metadata).lead === ad.lead.number && !audit.description.includes(E.alpha.email) && !audit.description.includes('Alpha'), audit?.description);
    const alpha2 = await show(E.alpha.uuid);
    const hAssigned = alpha2.d.history.find((h) => h.kind === 'assigned');
    check('enquiry history shows the assignment: lead, agent, who and when', hAssigned && hAssigned.title.includes(ad.lead.number) && hAssigned.detail.includes(agent.agent_code) && hAssigned.actor === saName && !!hAssigned.at, JSON.stringify(hAssigned));
    check('assignment status in the detail: agent, lead and its CRM status, assigned by and when', alpha2.d.assignedBy === saName && !!alpha2.d.assignedAt && alpha2.d.lead?.status === 'new');
    // Stage 1.3.11 changed this on purpose: the assigned agent is now notified (one in-app notification; no email here,
    // because email delivery is off in this suite).
    check('the agent got exactly one notification about the assignment and no email was queued (email delivery is off here)',
      count('mail_outbox') === mailBefore && count('notifications', 'user_id = ?', [agent.id]) === agentNotesBefore + 1
        && count('notifications', "user_id = ? AND type = 'enquiry.assigned' AND body LIKE ?", [agent.id, `%${E.alpha.number}%`]) === 1);
    const ag2 = (await get('/api/enquiries/agents')).json().data.items;
    check("the agent's open-lead count went up by one", ag2.find((a) => a.code === agent.agent_code).openLeads === agents.find((a) => a.code === agent.agent_code).openLeads + 1);
    const offTry = await assign(E.bravo.uuid, { agent: offCode });
    const goneTry = await assign(E.bravo.uuid, { agent: goneCode });
    check('a suspended or deleted agent is refused (422) and the enquiry stays unassigned', offTry.status === 422 && goneTry.status === 422 && enquiryRow(E.bravo.uuid).status === 'new', `${offTry.status}/${goneTry.status}`);
    const leaveTry = await assign(E.bravo.uuid, { agent: leaveCode });
    check('an agent on leave can receive it (same rule as CRM lead assignment)', leaveTry.status === 200 && leaveTry.json()?.data?.assignedAgent?.code === leaveCode, `${leaveTry.status}`);
    const neither = await assign(E.india.uuid, {}), both = await assign(E.india.uuid, { agent: agent.agent_code, lead: ad.lead.number });
    check('assign needs exactly one of agent / lead (422)', neither.status === 422 && both.status === 422);
    const noCsrf = await req(API, 'POST', `/api/enquiries/${E.india.uuid}/assign`, { headers: H(sa), body: { agent: agent.agent_code } });
    check('assign without the CSRF token -> 419, nothing changes', noCsrf.status === 419 && enquiryRow(E.india.uuid).status === 'new');

    // ================================================================ H. duplicate-lead prevention
    begin('H. Duplicate prevention');
    const again = await assign(E.alpha.uuid, { agent: leaveCode });
    check('assigning an already-assigned enquiry -> 409 already_assigned; no second lead', again.status === 409 && again.json()?.code === 'already_assigned' && openLeadsByEmail(E.alpha.email) === 1);
    const k1 = await assign(E.kilo1.uuid, { agent: agent.agent_code });
    const k1Lead = k1.json()?.data?.lead?.number;
    check('first enquiry of a contact creates its lead', k1.status === 200 && !!k1Lead && openLeadsByEmail(E.kilo1.email) === 1);
    const k2show = await show(E.kilo2.uuid);
    check("the contact's second enquiry shows the open lead to link to", k2show.d.matchingLeads.length === 1 && k2show.d.matchingLeads[0].number === k1Lead && k2show.d.matchingLeads[0].agent?.code === agent.agent_code);
    const k2agent = await assign(E.kilo2.uuid, { agent: leaveCode });
    check('creating a second lead for that contact is refused: 409 existing_lead naming the lead; nothing created',
      k2agent.status === 409 && k2agent.json()?.code === 'existing_lead' && (k2agent.json()?.errors?.lead || '').includes(k1Lead) && openLeadsByEmail(E.kilo1.email) === 1 && enquiryRow(E.kilo2.uuid).status === 'new');
    const k2link = await assign(E.kilo2.uuid, { lead: k1Lead });
    check('linking to the existing lead works: same lead reference, still one lead, its agent kept',
      k2link.status === 200 && k2link.json()?.data?.linkedExistingLead === true && k2link.json()?.data?.lead?.number === k1Lead && k2link.json()?.data?.assignedAgent?.code === agent.agent_code && openLeadsByEmail(E.kilo1.email) === 1);
    const k2hist = (await show(E.kilo2.uuid)).d.history;
    check('history records the link', k2hist.some((h) => h.kind === 'linked' && h.title.includes(k1Lead)));
    // A contact who already has an open CRM lead, created through the existing CRM workflow.
    const crm = await req(API, 'POST', `/api/sales-agents/${agent.agent_code}/leads`, { headers: H(sa, true), body: { name: 'Fx Lima Butt', email: E.lima.email, phone: '', source: 'Phone' } });
    const crmLead = crm.json()?.data?.id || crm.json()?.data?.number || crm.json()?.data?.lead;
    check('setup: an open CRM lead exists for the Lima contact (created through POST /api/sales-agents/{code}/leads)', [200, 201].includes(crm.status) && openLeadsByEmail(E.lima.email) === 1, `${crm.status} ${crm.text.slice(0, 120)}`);
    const limaTry = await assign(E.lima.uuid, { agent: leaveCode });
    check('website enquiry from a contact with an existing CRM lead -> 409 existing_lead (no duplicate)', limaTry.status === 409 && limaTry.json()?.code === 'existing_lead' && openLeadsByEmail(E.lima.email) === 1);
    const limaLeadNo = (await show(E.lima.uuid)).d.matchingLeads[0]?.number;
    const wrongLink = await assign(E.india.uuid, { lead: limaLeadNo });
    check("linking to another contact's lead is refused (422)", wrongLink.status === 422 && enquiryRow(E.india.uuid).status === 'new', `${wrongLink.status}`);
    const limaLink = await assign(E.lima.uuid, { lead: limaLeadNo });
    check('…and linking it to that lead works', limaLink.status === 200 && limaLink.json()?.data?.lead?.number === limaLeadNo && openLeadsByEmail(E.lima.email) === 1, `${limaLink.status} ${crmLead}`);
    // Concurrency: the same enquiry assigned twice at the same instant, on two server processes.
    const extraUp = await startExtra();
    check('second API process on the same test database is up (real parallel requests)', extraUp);
    const leadsC = count('sales_leads', 'email = ?', [E.charlie.email]);
    const [c1, c2] = await Promise.all([assign(E.charlie.uuid, { agent: agent.agent_code }, sa, API), assign(E.charlie.uuid, { agent: leaveCode }, sa, EXTRA)]);
    const statuses = [c1.status, c2.status].sort().join(',');
    check('two simultaneous assignments: one succeeds, the other is refused (409); exactly one lead', statuses === '200,409' && count('sales_leads', 'email = ?', [E.charlie.email]) === leadsC + 1, `${statuses} leads=${count('sales_leads', 'email = ?', [E.charlie.email]) - leadsC}`);
    const [d1, d2] = await Promise.all([status(E.delta.uuid, { status: 'closed' }), assign(E.delta.uuid, { agent: agent.agent_code }, sa, EXTRA)]);
    const dRow = enquiryRow(E.delta.uuid);
    check('close and assign at the same instant: exactly one wins and the record is consistent',
      [d1.status, d2.status].filter((s) => s === 200).length === 1 && ((dRow.status === 'closed' && dRow.lead_id === null) || (dRow.status === 'assigned' && dRow.lead_id !== null)), `${d1.status}/${d2.status} ${dRow.status}`);

    // ================================================================ I. closing, spam, reopening
    begin('I. Closing, spam and reopening');
    const target = E.juliet; // untouched so far: still new
    const closeR = await status(target.uuid, { status: 'closed', reason: 'Answered by phone\u0007' });
    const tRow = enquiryRow(target.uuid);
    check('close with a reason -> closed; the reason is stored cleaned', closeR.status === 200 && tRow.status === 'closed' && tRow.status_reason === 'Answered by phone' && !!tRow.handled_at, `${closeR.status} ${JSON.stringify(tRow.status_reason)}`);
    const closedList = (await list('group=closed&per_page=100')).d.items.map((i) => i.id);
    const activeList = (await list('group=active&per_page=100')).d.items.map((i) => i.id);
    check('a closed enquiry moves from the Active list to the Closed list', closedList.includes(target.uuid) && !activeList.includes(target.uuid));
    const tHist = (await show(target.uuid)).d.history.find((h) => h.kind === 'closed');
    check('history shows the close with its reason, who and when', tHist && tHist.detail === 'Reason: Answered by phone' && tHist.actor === saName, JSON.stringify(tHist));
    const sAudit = one("SELECT * FROM user_activity_logs WHERE action = 'enquiries.status' AND target_type = 'website_enquiry' AND target_id = ? ORDER BY id DESC LIMIT 1", [tRow.id]);
    check('audit log: enquiries.status with from/to and the reason', sAudit && JSON.parse(sAudit.metadata).to === 'closed' && JSON.parse(sAudit.metadata).from === 'new' && JSON.parse(sAudit.metadata).reason === 'Answered by phone');
    const twice = await status(target.uuid, { status: 'closed' }), spamFromClosed = await status(target.uuid, { status: 'spam' });
    check('closing twice or marking a closed enquiry as spam -> 422', twice.status === 422 && spamFromClosed.status === 422);
    const reopen = await status(target.uuid, { status: 'new' });
    check('reopen -> back to unassigned (Active), history says reopened', reopen.status === 200 && enquiryRow(target.uuid).status === 'new' && (await show(target.uuid)).d.history.some((h) => h.kind === 'reopened'));
    const spam = await status(E.hotel.uuid, { status: 'spam', reason: 'x'.repeat(400) });
    check('mark as spam -> spam; an over-long reason is cut to 255 characters', spam.status === 200 && enquiryRow(E.hotel.uuid).status === 'spam' && enquiryRow(E.hotel.uuid).status_reason.length === 255);
    const closeAssigned = await status(E.alpha.uuid, { status: 'closed' });
    check('an assigned enquiry cannot be closed here (409: follow it up on its lead)', closeAssigned.status === 409 && enquiryRow(E.alpha.uuid).status === 'assigned');
    const anonR = await status(E.anon.uuid, { status: 'new' }), anonA = await assign(E.anon.uuid, { agent: agent.agent_code });
    check('an anonymised enquiry can be neither reopened nor assigned (409)', anonR.status === 409 && anonA.status === 409 && anonA.json()?.code === 'enquiry_anonymised');
    const badStatus2 = await status(E.india.uuid, { status: 'assigned' });
    check('status can only be closed, spam or new (422)', badStatus2.status === 422);
    const noCsrf2 = await req(API, 'POST', `/api/enquiries/${E.india.uuid}/status`, { headers: H(sa), body: { status: 'closed' } });
    check('status change without the CSRF token -> 419', noCsrf2.status === 419 && enquiryRow(E.india.uuid).status === 'new');

    // ================================================================ J. audit log view
    begin('J. Audit log');
    const act1 = await req(API, 'GET', `/api/activity?category=all&search=${encodeURIComponent(E.alpha.number)}&pageSize=50`, { headers: H(sa) });
    const items1 = act1.json()?.data?.items || [];
    check('Super Admin audit log lists the assignment as "Website enquiry assigned"', act1.status === 200 && items1.some((i) => i.action === 'enquiries.assigned' && i.title === 'Website enquiry assigned'), items1.map((i) => i.title).join('|'));
    const act2 = await req(API, 'GET', `/api/activity?category=all&search=${encodeURIComponent(target.number)}&pageSize=50`, { headers: H(sa) });
    const items2 = act2.json()?.data?.items || [];
    const st = items2.find((i) => i.action === 'enquiries.status');
    check('status changes appear as "Website enquiry status changed", record = the enquiry number', st && st.title === 'Website enquiry status changed' && st.record?.id === target.number && st.record?.label === target.number, JSON.stringify(st?.record));
    check('audit entries hold no contact details', ![...items1, ...items2].some((i) => JSON.stringify(i).includes(E.alpha.email) || JSON.stringify(i).includes(target.email)));
    const actAdmin = await req(API, 'GET', '/api/activity?category=all&search=Website%20enquiry&pageSize=50', { headers: H(S.admin) });
    check('Admin-portal staff do not see enquiry audit entries', [200, 403].includes(actAdmin.status) && !(actAdmin.json()?.data?.items || []).some((i) => i.module === 'enquiries'), `${actAdmin.status}`);

    // ================================================================ K. access denial
    begin('K. Unauthorised access');
    const someId = E.india.uuid;
    const routes = (s) => [
      req(API, 'GET', '/api/enquiries', { headers: s ? H(s) : {} }),
      req(API, 'GET', `/api/enquiries/${someId}`, { headers: s ? H(s) : {} }),
      req(API, 'GET', '/api/enquiries/agents', { headers: s ? H(s) : {} }),
      req(API, 'POST', `/api/enquiries/${someId}/assign`, { headers: s ? H(s, true) : {}, body: { agent: agent.agent_code } }),
      req(API, 'POST', `/api/enquiries/${someId}/status`, { headers: s ? H(s, true) : {}, body: { status: 'spam' } }),
    ];
    const anonymous = await Promise.all(routes(null));
    check('anonymous visitor -> 401 on list, detail, agents, assign and status', anonymous.every((r) => r.status === 401), anonymous.map((r) => r.status).join('/'));
    for (const k of ['admin', 'support', 'finance', 'marketing', 'agent', 'affiliate', 'student']) {
      const rs = await Promise.all(routes(S[k]));
      check(`${k}: 403 on all five enquiry endpoints; no enquiry data in the answers`,
        rs.every((r) => r.status === 403) && !rs.some((r) => r.text.includes(E.india.email) || r.text.includes('Fx ')), rs.map((r) => r.status).join('/'));
    }
    check('denied answers are not cacheable either', /no-store/.test(anonymous[0].headers['cache-control'] || ''));
    check('the enquiry is untouched by every denied attempt', enquiryRow(someId).status === 'new' && enquiryRow(someId).lead_id === null);
    const forged = await req(API, 'GET', '/api/enquiries', { headers: { ...H(S.admin), 'X-Role': 'super_admin', 'X-Permissions': 'enquiries.view' } });
    check('browser-supplied role or permission headers change nothing (still 403)', forged.status === 403);
  } catch (e) {
    check('suite ran to completion', false, e.stack || String(e));
  } finally {
    if (extraProc) try { extraProc.kill(); } catch { /* gone */ }
    begin('Cleanup');
    try {
      const data = JSON.parse(execFileSync(PHP, [ENQ_FIXTURES, 'export'], { encoding: 'utf8', env: process.env }));
      fs.mkdirSync(path.dirname(EXPORT), { recursive: true });
      fs.writeFileSync(EXPORT, JSON.stringify({ run: RUN, note: 'Synthetic Stage 1.3.9 API test data (test database only), exported before cleanup.', ...data }, null, 2));
      const td = JSON.parse(execFileSync(PHP, [ENQ_FIXTURES, 'teardown'], { encoding: 'utf8', env: process.env }));
      execFileSync(PHP, [FIXTURES, 'teardown'], { encoding: 'utf8', env: process.env });
      exec("DELETE FROM login_attempts WHERE email LIKE '%@sec-test.invalid'");
      check('test data exported, fixture enquiries removed, their leads soft-deleted, fixture accounts removed',
        count('website_enquiries', "source = 'fixture-139'") === 0 && count('sales_leads', "email LIKE '%@enq-test.invalid' AND deleted_at IS NULL") === 0 && count('users', "email LIKE '%@sec-test.invalid' AND deleted_at IS NULL") === 0, JSON.stringify(td));
    } catch (e) {
      check('cleanup', false, e.message);
    }
    const summary = { suite: 'Stage 1.3.9 enquiry admin API', run: RUN, ranAt: new Date().toISOString(), pass, fail, results };
    fs.writeFileSync(OUT, JSON.stringify(summary, null, 2));
    console.log(`\n${pass} passed, ${fail} failed -> ${path.relative(ROOT, OUT)}`);
    process.exit(fail ? 1 : 0);
  }
})();
