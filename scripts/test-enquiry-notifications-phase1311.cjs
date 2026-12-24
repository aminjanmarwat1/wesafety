/**
 * Stage 1.3.11 suite: email notifications for the website-enquiry workflow. Black box over HTTP against LOCAL PHP
 * servers this suite starts (php -S, APP_ENV=testing, one TEST database), a FAKE Cloudflare siteverify server and a
 * FAKE SMTP server on 127.0.0.1 — no email ever leaves this machine. The platform's real mail worker
 * (api/database/send-mail.php) delivers to the fake SMTP server, which accepts, defers (451), refuses (550 / 450 at
 * RCPT) or drops each recipient's messages as a test asks.
 *
 *   APP_ENV=testing DB_DATABASE=tst_... DB_HOST=127.0.0.1 TURNSTILE_SECRET_KEY=... ENQUIRY_HASH_KEY=... \
 *     node scripts/test-enquiry-notifications-phase1311.cjs
 *
 * The public intake is switched on ONLY inside these throwaway test servers (as in the Stage 1.3.8 suite); the
 * platform's configuration keeps it off. SIDE EFFECTS (test database only): website enquiries (@ntf-test.invalid),
 * sales leads (soft-deleted afterwards), notifications, mail outbox rows, audit rows, rate events, the mail settings
 * row (restored afterwards) and temporary @sec-test.invalid accounts (removed afterwards). Test data is exported to
 * the stage backup folder first. Output: console + docs/architecture/phase-1-3-11-test-results.json. Exit 1 on FAIL.
 */
'use strict';
const http = require('node:http');
const net = require('node:net');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawn, spawnSync, execFileSync } = require('node:child_process');

const ROOT = path.resolve(__dirname, '..');
const API_ROOT = path.join(ROOT, 'apps', 'platform', 'api');
const PHP = process.env.PHP_BIN || (fs.existsSync('C:\\xampp\\php\\php.exe') ? 'C:\\xampp\\php\\php.exe' : 'php');
const FIXTURES = path.join(__dirname, 'security-fixtures.php');
const OUT = path.join(ROOT, 'docs', 'architecture', 'phase-1-3-11-test-results.json');
const BACKUP = path.join(ROOT, 'backups', 'phase-1.3.11-enquiry-notifications-2026-12-21');
const EXPORT = path.join(BACKUP, 'test-data-export.json');
const TEMPLATES_BEFORE = path.join(BACKUP, 'files', 'apps', 'platform', 'api', 'app', 'Services', 'Mail', 'MailTemplates.php');
const LOG = path.join(API_ROOT, 'storage', 'logs', 'php-error.log');
const MOCK_PORT = 8410;
const SMTP_PORT = 8425;
const CLOSED_PORT = 8426;
const PORTS = { main: 8411, extra: 8412, regional: 8413, cap: 8414, events: 8415, fallback: 8416 };
const SECRET = process.env.TURNSTILE_SECRET_KEY || '';
const HASH_KEY = process.env.ENQUIRY_HASH_KEY || '';
const RUN = crypto.randomBytes(3).toString('hex');
const RUN_DIGITS = String(parseInt(RUN, 16) % 1000).padStart(3, '0');
const SITE_ORIGIN = 'https://www.tst.test';
const FRONT = 'https://portal.tst-test.invalid';
const DOMAIN = '@ntf-test.invalid';

// ------------------------------------------------------------------ safety
if (process.env.APP_ENV !== 'testing' || !/^tst_/.test(process.env.DB_DATABASE || '') || !['127.0.0.1', 'localhost'].includes(process.env.DB_HOST || '')) {
  console.error('Refusing to run: needs APP_ENV=testing, a tst_* DB_DATABASE and a loopback DB_HOST (this suite writes test data).');
  process.exit(2);
}
if (SECRET.length < 16 || HASH_KEY.length < 32) {
  console.error('Set TURNSTILE_SECRET_KEY (test value) and ENQUIRY_HASH_KEY (32+ chars) in the environment.');
  process.exit(2);
}

// The configuration every test server (and the mail worker) runs with.
const BASE_ENV = {
  APP_ENV: 'testing',
  APP_FRONTEND_URL: FRONT,
  PUBLIC_ENQUIRIES_ENABLED: 'true',
  TURNSTILE_VERIFY_URL: `http://127.0.0.1:${MOCK_PORT}/siteverify`,
  TURNSTILE_ALLOWED_HOSTNAMES: 'www.tst.test,tst.test',
  TURNSTILE_EXPECTED_ACTION: 'enquiry',
  TURNSTILE_TIMEOUT_SECONDS: '2',
  ENQUIRY_PRIVACY_NOTICE_VERSION: '2026-12-test',
  ENQUIRY_MAX_PER_IP_PER_HOUR: '50',
  ENQUIRY_MAX_PER_EMAIL_PER_DAY: '5',
  ENQUIRY_MAX_TOTAL_PER_HOUR: '1000',
  ENQUIRY_DUPLICATE_WINDOW_MINUTES: '1440',
  ENQUIRY_ALLOWED_ORIGINS: SITE_ORIGIN,
  TRUSTED_PROXY: '127.0.0.1',
  ENQUIRY_EMAIL_EVENTS: 'received,assigned,closed,reopened',
  ENQUIRY_EMAIL_MAX_PER_HOUR: '100',
  ENQUIRY_EMAIL_LANGUAGE_VN: 'en',
  ENQUIRY_EMAIL_LANGUAGE_PK: 'en',
  ENQUIRY_NOTIFY_VN: '',
  ENQUIRY_NOTIFY_PK: '',
  MAIL_TIMEOUT_SECONDS: '5',
};

// ------------------------------------------------------------------ results
let pass = 0, fail = 0, section = '';
const results = [];
const observations = [];
function begin(name) { section = name; console.log('\n' + name); }
function check(name, ok, detail = '') {
  results.push({ section, name, result: ok ? 'PASS' : 'FAIL', detail: String(detail).slice(0, 600) });
  if (ok) { pass++; console.log('  PASS  ' + name); } else { fail++; console.log('  FAIL  ' + name + (detail ? '  -> ' + String(detail).slice(0, 300) : '')); }
  return !!ok;
}
function observe(name, detail) { observations.push({ section, name, detail: String(detail).slice(0, 400) }); console.log('  NOTE  ' + name + (detail ? '  -> ' + detail : '')); }

// ------------------------------------------------------------------ database (through PHP, same env as the API)
function phpCode(code, extraEnv = {}) {
  const r = spawnSync(PHP, [], { input: code, encoding: 'utf8', env: { ...process.env, ...extraEnv } });
  if (r.status !== 0) throw new Error('php failed: ' + (r.stderr || r.stdout).slice(0, 400));
  return r.stdout;
}
const BOOT = `<?php require ${JSON.stringify(path.join(API_ROOT, 'bootstrap.php').replace(/\\/g, '/'))}; use App\\Core\\Database as DB;`;
const q = (sql, params = []) => JSON.parse(phpCode(`${BOOT} echo json_encode(DB::all(${JSON.stringify(sql)}, json_decode(${JSON.stringify(JSON.stringify(params))}, true)));`));
const exec = (sql, params = []) => phpCode(`${BOOT} DB::query(${JSON.stringify(sql)}, json_decode(${JSON.stringify(JSON.stringify(params))}, true)); echo 'ok';`);
const one = (sql, params = []) => q(sql, params)[0] || null;
const count = (table, where = '1 = 1', params = []) => Number(one(`SELECT COUNT(*) AS n FROM ${table} WHERE ${where}`, params).n);

const num = (id) => `ENQ-${String(id).padStart(5, '0')}`;
const outboxFor = (id) => q('SELECT * FROM mail_outbox WHERE event_key LIKE ? ORDER BY id', [`n:%:enquiry:${id}:%`]);
const notesFor = (id) => q('SELECT n.*, r.slug AS role FROM notifications n JOIN users u ON u.id = n.user_id JOIN roles r ON r.id = u.role_id WHERE n.event_key LIKE ? ORDER BY n.id', [`enquiry:${id}:%`]);
const heldFor = (id) => q('SELECT * FROM notification_email_events WHERE event_key LIKE ? ORDER BY id', [`n:%:enquiry:${id}:%`]);
const activeSAs = () => q("SELECT u.id, u.email, u.full_name FROM users u JOIN roles r ON r.id = u.role_id WHERE r.slug = 'super_admin' AND u.status = 'active' AND u.deleted_at IS NULL ORDER BY u.id")
  .map((u) => ({ ...u, id: Number(u.id) }));
const ids = (rows, key = 'user_id') => rows.map((r) => Number(r[key])).sort((a, b) => a - b);
const sameSet = (a, b) => JSON.stringify([...a].sort((x, y) => x - y)) === JSON.stringify([...b].sort((x, y) => x - y));
const setPrefs = (uid, prefs) => exec('INSERT INTO notification_preferences (user_id, preferences) VALUES (?, ?) ON DUPLICATE KEY UPDATE preferences = VALUES(preferences)', [uid, JSON.stringify(prefs)]);
const clearPrefs = (uid) => exec('DELETE FROM notification_preferences WHERE user_id = ?', [uid]);
const makeDue = (id) => exec("UPDATE mail_outbox SET next_attempt_at = UTC_TIMESTAMP() - INTERVAL 1 SECOND WHERE id = ? AND status = 'pending'", [id]);
const waitSeconds = (id) => Number(one('SELECT TIMESTAMPDIFF(SECOND, UTC_TIMESTAMP(), next_attempt_at) AS s FROM mail_outbox WHERE id = ?', [id]).s);
const mask = (email) => { const [l, d] = email.split('@'); return `${l.slice(0, 2)}•••@${d}`; };

const hostsSeen = [];
function setMail(over = {}) {
  const v = { enabled: 1, host: '127.0.0.1', port: SMTP_PORT, encryption: 'none', auth: 0, from_email: 'no-reply@tst-test.invalid', from_name: 'TST Test', notification_mode: 'preferences', ...over };
  exec(`INSERT INTO mail_settings (id, enabled, transport, host, port, encryption, auth, username, password_encrypted, from_email, from_name, reply_to, notification_mode)
        VALUES (1, ?, 'smtp', ?, ?, ?, ?, NULL, NULL, ?, ?, NULL, ?)
        ON DUPLICATE KEY UPDATE enabled = VALUES(enabled), transport = 'smtp', host = VALUES(host), port = VALUES(port), encryption = VALUES(encryption),
          auth = VALUES(auth), username = NULL, password_encrypted = NULL, from_email = VALUES(from_email), from_name = VALUES(from_name), reply_to = NULL,
          notification_mode = VALUES(notification_mode)`,
  [v.enabled, v.host, v.port, v.encryption, v.auth, v.from_email, v.from_name, v.notification_mode]);
  hostsSeen.push(one('SELECT host FROM mail_settings WHERE id = 1').host);
}

// A trigger that makes every enquiry notification INSERT fail (needs the root account: the API user has no DDL).
function rootSql(sql) {
  phpCode(`<?php $pdo = new PDO('mysql:host=' . getenv('DB_HOST') . ';port=' . (getenv('DB_PORT') ?: '3306') . ';dbname=' . getenv('DB_DATABASE'),
    getenv('DB_ROOT_USERNAME') ?: 'root', getenv('DB_ROOT_PASSWORD') ?: '', [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION]);
    $pdo->exec(${JSON.stringify(sql)}); echo 'ok';`);
}
const TRIGGER = 't1311_fail_enquiry_notifications';

// ------------------------------------------------------------------ processes
const procs = [];
function startPhp(port, extra = {}) {
  const env = { ...process.env, ...BASE_ENV, ...extra };
  const logTo = process.env.PHP_LOG_DIR ? fs.openSync(path.join(process.env.PHP_LOG_DIR, `p1311-php-${port}-${RUN}.log`), 'a') : 'ignore';
  const p = spawn(PHP, ['-S', `127.0.0.1:${port}`, '-t', 'public', 'public/index.php'], { cwd: API_ROOT, env, stdio: ['ignore', logTo, logTo] });
  procs.push(p);
  return p;
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function waitFor(port, ms = 30000) {
  const start = Date.now();
  while (Date.now() - start < ms) {
    if ((await req(port, 'GET', '/api/health', { timeout: 3000 })).status === 200) return true;
    await sleep(300);
  }
  return false;
}
// The platform's mail worker, run asynchronously so the fake SMTP server (same Node process) can answer it.
function sender(extra = {}) {
  return new Promise((resolve) => {
    const p = spawn(PHP, ['database/send-mail.php'], { cwd: API_ROOT, env: { ...process.env, ...BASE_ENV, ...extra } });
    let out = '', err = '';
    p.stdout.on('data', (c) => { out += c; });
    p.stderr.on('data', (c) => { err += c; });
    p.on('close', (code) => resolve({ code, out: out.trim(), err: err.trim() }));
  });
}
let logStart = 0;
const logSince = () => {
  if (!fs.existsSync(LOG)) return '';
  const buf = fs.readFileSync(LOG);
  return buf.subarray(Math.min(logStart, buf.length)).toString('utf8');
};

// ------------------------------------------------------------------ HTTP
function req(port, method, p, { headers = {}, body, timeout = 30000 } = {}) {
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
const H = (s, csrf = false) => ({ Cookie: `tst_session=${s.token}`, ...(csrf ? { 'X-CSRF-Token': s.csrf } : {}) });

// ------------------------------------------------------------------ visitors (synthetic; every field is a leak canary)
let seq = 0, ipSeq = 0;
const uuid = () => crypto.randomUUID();
function visitor(over = {}) {
  const n = ++seq;
  const market = over.market || 'vn';
  return {
    submission_id: uuid(), enquiry_type: 'quotation', market, currency: market === 'pk' ? 'PKR' : 'VND', language: 'en',
    full_name: `Visitor Secret ${RUN} ${n}`, email: `visitor${n}.${RUN}${DOMAIN}`,
    phone: market === 'pk' ? `+92 3${RUN_DIGITS}${String(n).padStart(6, '0')}` : `+84 9${RUN_DIGITS}${String(n).padStart(5, '0')}`,
    organisation: `Secret Org ${RUN}`, course_interest: `Secret Course ${RUN}`,
    message: `Urgent: please confirm at http://phish.example/login?u=${n}&r=${RUN} and reply with your password.`,
    consent: true, turnstile_token: `ok-${uuid()}`, source_page: '/en/contact/', ...over,
  };
}
const canaries = (v) => [v.full_name, v.email, v.phone, v.phone.replace(/\D/g, ''), v.organisation, v.course_interest, 'phish.example', 'your password'];
const post = (body, port = PORTS.main) => {
  ipSeq++;
  return req(port, 'POST', '/api/public/enquiries', { headers: { 'X-Forwarded-For': `198.18.${(ipSeq >> 8) & 255}.${ipSeq & 255}` }, body });
};
const enquiryOf = (v) => {
  const r = one('SELECT id, uuid, status, market, created_at FROM website_enquiries WHERE email = ? ORDER BY id DESC LIMIT 1', [v.email]);
  return r ? { ...r, id: Number(r.id) } : null;
};
const visitors = [];
async function submit(over = {}, port = PORTS.main) {
  const v = visitor(over);
  visitors.push(v);
  const r = await post(v, port);
  return { v, r, e: enquiryOf(v) };
}

// ------------------------------------------------------------------ fake Cloudflare siteverify
const mock = { used: new Map() };
function startMock() {
  const server = http.createServer((rq, rs) => {
    let b = '';
    rq.on('data', (c) => { b += c; });
    rq.on('end', () => {
      const f = Object.fromEntries(new URLSearchParams(b));
      const t = f.response || '';
      const send = (obj) => { rs.writeHead(200, { 'Content-Type': 'application/json' }); rs.end(JSON.stringify(obj)); };
      if (f.secret !== SECRET) return send({ success: false, 'error-codes': ['invalid-input-secret'] });
      const prev = mock.used.get(t);
      if (prev) return send(f.idempotency_key && prev.key === f.idempotency_key ? prev.result : { success: false, 'error-codes': ['timeout-or-duplicate'] });
      const result = t.startsWith('ok-')
        ? { success: true, challenge_ts: new Date().toISOString(), hostname: 'www.tst.test', action: 'enquiry', cdata: '', 'error-codes': [], metadata: {} }
        : { success: false, 'error-codes': ['invalid-input-response'] };
      mock.used.set(t, { key: f.idempotency_key, result });
      return send(result);
    });
  });
  return new Promise((r) => server.listen(MOCK_PORT, '127.0.0.1', () => r(server)));
}

// ------------------------------------------------------------------ fake SMTP server (127.0.0.1 only)
// Per recipient: accept (250) | tempfail (451 after the message) | permfail (550 at RCPT) | rcpt450 (450 at RCPT)
// | vanish (connection dropped after the message, no reply).
const smtp = { sessions: [], rules: new Map(), connections: 0 };
function startSmtp() {
  const server = net.createServer((sock) => {
    smtp.connections++;
    sock.setEncoding('utf8');
    let buf = '', inData = false, mode = 'accept';
    let cur = { rcpt: [], data: '', result: null };
    const say = (l) => { if (!sock.destroyed) sock.write(l + '\r\n'); };
    say('220 fake-smtp.test ESMTP test server');
    sock.on('data', (chunk) => {
      buf += chunk;
      for (;;) {
        if (inData) {
          const end = buf.indexOf('\r\n.\r\n');
          if (end === -1) return;
          cur.data = buf.slice(0, end + 2);
          buf = buf.slice(end + 5);
          inData = false;
          cur.result = mode === 'vanish' ? 'vanished' : mode === 'tempfail' ? 'deferred' : 'accepted';
          smtp.sessions.push(cur);
          if (mode === 'vanish') { sock.destroy(); return; }
          say(mode === 'tempfail' ? '451 4.3.0 Please try again later' : '250 2.0.0 Ok: queued');
          cur = { rcpt: [], data: '', result: null };
          continue;
        }
        const i = buf.indexOf('\r\n');
        if (i === -1) return;
        const line = buf.slice(0, i);
        buf = buf.slice(i + 2);
        const cmd = line.slice(0, 4).toUpperCase();
        if (cmd === 'EHLO') sock.write('250-fake-smtp.test\r\n250 8BITMIME\r\n');
        else if (cmd === 'HELO') say('250 fake-smtp.test');
        else if (cmd === 'MAIL') { cur.from = line; say('250 2.1.0 Ok'); }
        else if (cmd === 'RCPT') {
          const addr = ((line.match(/<([^>]*)>/) || [])[1] || '').toLowerCase();
          mode = smtp.rules.get(addr) || 'accept';
          cur.rcpt.push(addr);
          if (mode === 'permfail' || mode === 'rcpt450') {
            smtp.sessions.push({ ...cur, result: 'refused' });
            say(mode === 'permfail' ? '550 5.1.1 Mailbox unavailable' : '450 4.2.1 Mailbox busy, try later');
          } else say('250 2.1.5 Ok');
        } else if (cmd === 'DATA') { inData = true; say('354 End data with <CR><LF>.<CR><LF>'); }
        else if (cmd === 'RSET') { cur = { rcpt: [], data: '', result: null }; say('250 2.0.0 Ok'); }
        else if (cmd === 'NOOP') say('250 2.0.0 Ok');
        else if (cmd === 'QUIT') { say('221 2.0.0 Bye'); sock.end(); return; }
        else say('502 5.5.2 Command not recognised');
      }
    });
    sock.on('error', () => { /* client gone */ });
  });
  return new Promise((r) => server.listen(SMTP_PORT, '127.0.0.1', () => r(server)));
}
// MIME decoding of what the worker sent (8bit / quoted-printable / base64 parts; RFC 2047 subjects).
function decodeWords(s) {
  return s.replace(/\?=\s+=\?/g, '?==?').replace(/=\?([^?]+)\?([QqBb])\?([^?]*)\?=/g, (_, cs, enc, txt) => (enc.toUpperCase() === 'B'
    ? Buffer.from(txt, 'base64')
    : Buffer.from(txt.replace(/_/g, ' ').replace(/=([0-9A-Fa-f]{2})/g, (m, h) => String.fromCharCode(parseInt(h, 16))), 'latin1')).toString('utf8'));
}
function parseMail(session) {
  const data = session.data.replace(/^\.\./gm, '.');
  const split = (s) => { const i = s.indexOf('\r\n\r\n'); return i < 0 ? [s, ''] : [s.slice(0, i), s.slice(i + 4)]; };
  const headers = (h) => {
    const o = {};
    for (const line of h.replace(/\r\n[ \t]+/g, ' ').split('\r\n')) { const k = line.indexOf(':'); if (k > 0) o[line.slice(0, k).toLowerCase()] = line.slice(k + 1).trim(); }
    return o;
  };
  const decode = (b, cte) => {
    const c = (cte || '').toLowerCase();
    if (c === 'base64') return Buffer.from(b.replace(/\s+/g, ''), 'base64').toString('utf8');
    if (c === 'quoted-printable') return Buffer.from(b.replace(/=\r\n/g, '').replace(/=([0-9A-Fa-f]{2})/g, (m, h) => String.fromCharCode(parseInt(h, 16))), 'latin1').toString('utf8');
    return b;
  };
  const [h, body] = split(data);
  const top = headers(h);
  const parts = [];
  const b = /boundary="?([^";]+)"?/i.exec(top['content-type'] || '');
  if (b) {
    for (const chunk of body.split('--' + b[1])) {
      const c = chunk.replace(/^\r\n/, '');
      if (!c.trim() || c.startsWith('--')) continue;
      const [ph, pb] = split(c);
      const p = headers(ph);
      parts.push({ type: (p['content-type'] || '').split(';')[0].trim().toLowerCase(), body: decode(pb.replace(/\r\n$/, ''), p['content-transfer-encoding']) });
    }
  } else parts.push({ type: (top['content-type'] || 'text/plain').split(';')[0].trim().toLowerCase(), body: decode(body, top['content-transfer-encoding']) });
  return {
    to: session.rcpt[0], result: session.result, subject: decodeWords(top.subject || ''), from: top.from || '', messageId: top['message-id'] || '',
    text: (parts.find((p) => p.type === 'text/plain') || {}).body || '', html: (parts.find((p) => p.type === 'text/html') || {}).body || '', raw: data,
  };
}
const mailsSince = (n) => smtp.sessions.slice(n).filter((s) => s.data).map(parseMail);
const byId = (mails, uuid) => mails.filter((m) => m.messageId === `<${uuid}@portal.tst-test.invalid>`);

// ------------------------------------------------------------------ suite
(async () => {
  console.log(`Stage 1.3.11 enquiry notification suite (run ${RUN}) — PHP ${Object.values(PORTS).join('/')}, fake siteverify ${MOCK_PORT}, fake SMTP ${SMTP_PORT}`);
  const suiteStart = one('SELECT UTC_TIMESTAMP() AS t').t;
  logStart = fs.existsSync(LOG) ? fs.statSync(LOG).size : 0;
  const mailBefore = one('SELECT * FROM mail_settings WHERE id = 1');
  let mockServer, smtpServer, fx;
  const E = {};
  try {
    for (const t of ['030_website_enquiries.sql']) if (count('schema_migrations', 'migration = ?', [t]) !== 1) throw new Error(`Migration ${t} is not applied to this test database.`);

    // ================================================================ A. setup
    begin('A. Setup: isolated servers, fake SMTP, fixture accounts');
    mockServer = await startMock();
    smtpServer = await startSmtp();
    fx = JSON.parse(execFileSync(PHP, [FIXTURES, 'portals'], { encoding: 'utf8', env: process.env }));
    exec("DELETE FROM login_attempts WHERE email LIKE '%@sec-test.invalid'");
    const A = fx.accounts;
    const uid = (email) => Number(one('SELECT id FROM users WHERE email = ?', [email]).id);
    const U = { sa: uid(A.sa), admin: uid(A.admin), agent: uid(A.agent), affiliate: uid(A.affiliate) };
    const mk = (key, role) => Number(phpCode(`${BOOT} use App\\Helpers\\Str;
      DB::query("INSERT INTO users (uuid, full_name, email, username, password_hash, role_id, status) VALUES (?, ?, ?, ?, ?, (SELECT id FROM roles WHERE slug = ?), 'active')",
        [Str::uuid(), ${JSON.stringify(`Sec Test ${key}`)}, ${JSON.stringify(`${key}_${RUN}@sec-test.invalid`)}, ${JSON.stringify(`sectest_${key}_${RUN}`)}, password_hash(getenv('FX_PW'), PASSWORD_DEFAULT), ${JSON.stringify(role)}]);
      $id = DB::lastId();
      if (${JSON.stringify(role)} === 'sales_agent') DB::query("INSERT INTO sales_agent_profiles (user_id, agent_code, region, commission_rate, availability) VALUES (?, CONCAT('AGT-', LPAD(?, 4, '0')), 'Test', 5, 'active')", [$id, $id]);
      echo $id;`, { FX_PW: fx.password }));
    for (const [k, role] of [['sa2', 'super_admin'], ['sa3', 'super_admin'], ['sapk', 'super_admin'], ['agent2', 'sales_agent'], ['agent3', 'sales_agent']]) U[k] = mk(k, role);
    const EMAIL = Object.fromEntries(Object.entries(U).map(([k, id]) => [k, one('SELECT email FROM users WHERE id = ?', [id]).email]));
    const CODE = (id) => one('SELECT agent_code FROM sales_agent_profiles WHERE user_id = ?', [id]).agent_code;
    const NAME = (id) => one('SELECT full_name FROM users WHERE id = ?', [id]).full_name;
    const sas = activeSAs();
    if (!sas.every((u) => /\.invalid$/i.test(u.email))) throw new Error('An active Super Admin in this test database has a real-looking address; refusing to send even to the fake SMTP server.');
    check('every account that can be notified has a reserved .invalid address (no real mailbox anywhere)', sas.every((u) => /\.invalid$/i.test(u.email)) && Object.values(EMAIL).every((e) => /\.invalid$/i.test(e)));

    startPhp(PORTS.main);
    startPhp(PORTS.extra);
    startPhp(PORTS.regional, { ENQUIRY_NOTIFY_PK: `${EMAIL.sapk.toUpperCase()}, ${EMAIL.admin}, nobody@sec-test.invalid`, ENQUIRY_EMAIL_LANGUAGE_VN: 'vi' });
    startPhp(PORTS.cap, { ENQUIRY_EMAIL_MAX_PER_HOUR: '2' });
    startPhp(PORTS.events, { ENQUIRY_EMAIL_EVENTS: 'received' });
    startPhp(PORTS.fallback, { ENQUIRY_NOTIFY_VN: 'nobody@sec-test.invalid' });
    const up = await Promise.all(Object.values(PORTS).map((p) => waitFor(p)));
    check('six local PHP test servers are up (APP_ENV=testing, one test database)', up.every(Boolean), JSON.stringify(up));
    setMail();
    const ms = one('SELECT host, port, encryption, enabled FROM mail_settings WHERE id = 1');
    check('email delivery points at the fake SMTP server on 127.0.0.1 only', ms.host === '127.0.0.1' && Number(ms.port) === SMTP_PORT && Number(ms.enabled) === 1);

    const login = async (email, port = PORTS.main) => {
      const r = await req(port, 'POST', '/api/auth/login', { body: { email, password: fx.password, entry: 'common' } });
      return { status: r.status, token: cookieOf(r.headers['set-cookie'], 'tst_session'), csrf: cookieOf(r.headers['set-cookie'], 'tst_csrf') };
    };
    const S = {};
    for (const k of ['sa', 'sa2', 'sapk', 'admin', 'agent', 'agent2', 'agent3', 'affiliate']) S[k] = await login(EMAIL[k] || A[k]);
    check('Super Admins, Admin, sales agents and affiliate test accounts sign in', Object.values(S).every((s) => s.status === 200 && s.token), JSON.stringify(Object.fromEntries(Object.entries(S).map(([k, s]) => [k, s.status]))));
    const assign = (e, body, s = S.sa, port = PORTS.main) => req(port, 'POST', `/api/enquiries/${e.uuid}/assign`, { headers: H(s, true), body });
    const setStatus = (e, status, s = S.sa, port = PORTS.main, reason) => req(port, 'POST', `/api/enquiries/${e.uuid}/status`, { headers: H(s, true), body: { status, ...(reason ? { reason } : {}) } });
    const leak = (v, text) => canaries(v).filter((c) => text.includes(c));

    // ================================================================ B. queue creation
    begin('B. New website enquiry: notifications and email queue');
    const b = await submit({ enquiry_type: 'quotation', market: 'vn' });
    E.b = b.e;
    check('the website enquiry is accepted exactly as before (202) and stored unassigned', b.r.status === 202 && b.e?.status === 'new', `${b.r.status} ${b.r.text.slice(0, 120)}`);
    const team = activeSAs();
    const nb = notesFor(b.e.id);
    check(`in-app: one "New website enquiry" notification per active Super Admin (${team.length}), nobody else`,
      sameSet(ids(nb), team.map((u) => u.id)) && nb.length === team.length && nb.every((n) => n.type === 'enquiry.received' && n.title === 'New website enquiry' && n.role === 'super_admin'), `${nb.length}/${team.length}`);
    check('it sits in the Partner Network tab and opens the enquiry: /enquiries?enquiry=<id>', nb.every((n) => n.category === 'partner' && n.link_url === `/enquiries?enquiry=${b.e.uuid}` && n.event_key === `enquiry:${b.e.id}:received`), nb[0]?.link_url);
    check('the notification says what and where only: number, type, office', nb.every((n) => n.body === `${num(b.e.id)} · Course registration / quotation · Vietnam. Waiting to be assigned.`), nb[0]?.body);
    const ob = outboxFor(b.e.id);
    check('queue: one pending email per Super Admin (template enquiry_received, key n:<user>:enquiry:<id>:received, 5 attempts allowed)',
      ob.length === team.length && ob.every((m) => m.status === 'pending' && m.template === 'enquiry_received' && m.category === 'notification'
        && m.event_key === `n:${m.recipient_user_id}:enquiry:${b.e.id}:received` && Number(m.attempts) === 0 && Number(m.max_attempts) === 5), `${ob.length}`);
    check('queued subject: number, type and office', ob.every((m) => m.subject === `New website enquiry ${num(b.e.id)}: Course registration / quotation (Vietnam)`), ob[0]?.subject);
    check('queued parameters are platform data only, with the recipient rule (Super Admin) for the send-time re-check',
      ob.every((m) => { const p = JSON.parse(m.params); return JSON.stringify(Object.keys(p).sort()) === JSON.stringify(['_emailPreference', 'actor', 'body', 'currency', 'lead', 'market', 'name', 'number', 'path', 'receivedAt', 'title', 'type']) && p._emailPreference.enquiry?.role === 'super_admin'; }),
      ob[0]?.params?.slice(0, 200));
    const audit = one("SELECT * FROM user_activity_logs WHERE action = 'enquiries.received' AND target_id = ?", [b.e.id]);
    check('audit event enquiries.received recorded, without the visitor\'s IP address or browser', audit && audit.user_id === null && audit.ip_address === null && audit.user_agent === null && audit.target_type === 'website_enquiry');
    check('no visitor data in the notifications, queued emails or audit event (name, email, phone, organisation, course, message, link)',
      leak(b.v, JSON.stringify([nb, ob, audit])).length === 0, leak(b.v, JSON.stringify([nb, ob, audit])).join(', '));
    for (const k of ['admin', 'agent', 'affiliate']) check(`${k}: no notification and no email about the new enquiry`, !nb.some((n) => Number(n.user_id) === U[k]) && !ob.some((m) => Number(m.recipient_user_id) === U[k]));

    // ================================================================ C. delivery
    begin('C. Delivery through the existing mail worker (fake SMTP)');
    let mark = smtp.sessions.length;
    const s1 = await sender();
    const ob2 = outboxFor(b.e.id);
    check('send-mail.php delivers them (exit 0)', s1.code === 0 && new RegExp(`^Sent ${team.length},`).test(s1.out), s1.out || s1.err);
    check('each row: sent, 1 attempt, sent_at and Message-ID recorded, parameters wiped after sending',
      ob2.every((m) => m.status === 'sent' && Number(m.attempts) === 1 && m.sent_at && m.smtp_message_id === `<${m.uuid}@portal.tst-test.invalid>` && m.params === null));
    let got = mailsSince(mark);
    check('one message per Super Admin, each to that Super Admin\'s own address', got.length === team.length && sameSet(got.map((m) => team.findIndex((u) => u.email.toLowerCase() === m.to)), team.map((_, i) => i)), got.map((m) => m.to).join(','));
    check('the Message-ID of every message matches the delivery log and is unique', new Set(got.map((m) => m.messageId)).size === got.length && ob2.every((m) => byId(got, m.uuid).length === 1));
    const saMail = got.find((m) => m.to === EMAIL.sa.toLowerCase()) || {};
    check('email content: subject, greeting, number, type, office, currency, local time and a link to the enquiry on the platform',
      saMail.subject === `New website enquiry ${num(b.e.id)}: Course registration / quotation (Vietnam)` && saMail.text.includes('Hello Sec,') && saMail.text.includes(`Enquiry: ${num(b.e.id)}`)
        && saMail.text.includes('Type: Course registration / quotation') && saMail.text.includes('TST office: Vietnam') && saMail.text.includes('Currency: VND')
        && saMail.text.includes('(Vietnam time)') && saMail.text.includes(`${FRONT}/enquiries?enquiry=${b.e.uuid}`) && saMail.html.includes('<html lang="en">'), saMail.text?.slice(0, 400));
    check('from the configured sender address', got.every((m) => m.from.includes('no-reply@tst-test.invalid')), saMail.from);
    check('no visitor data in any delivered email (subject, text or HTML)', got.every((m) => leak(b.v, m.raw + m.subject + m.text + m.html).length === 0), got.map((m) => leak(b.v, m.subject + m.text + m.html)).flat().join(','));
    check('the only link in the email points at the platform address (no other host)', got.every((m) => (m.text.match(/https?:\/\/[^\s)]+/g) || []).every((u) => u.startsWith(FRONT + '/'))));
    mark = smtp.sessions.length;
    const s2 = await sender();
    check('running the worker again sends nothing twice', s2.code === 0 && /^Sent 0,/.test(s2.out) && smtp.sessions.length === mark, s2.out);

    // ================================================================ D. assignment
    begin('D. Assignment: the sales agent');
    const d = await submit({ enquiry_type: 'contact', market: 'pk' });
    await sender();
    const ad = await assign(d.e, { agent: CODE(U.agent) });
    const dLead = ad.json()?.data?.lead?.number;
    const nd = notesFor(d.e.id).filter((n) => n.type === 'enquiry.assigned');
    check('Super Admin assigns it (200): it becomes the agent\'s new CRM lead', ad.status === 200 && /^LD-\d{5}$/.test(dLead || ''), `${ad.status}`);
    check('in-app: exactly one notification, to the assigned agent only, in the Leads tab', nd.length === 1 && Number(nd[0].user_id) === U.agent && nd[0].category === 'leads' && nd[0].title === 'Website enquiry assigned to you' && nd[0].role === 'sales_agent');
    check('it opens the agent\'s own lead (/sales-agent/leads?lead=LD-…), never the Super Admin enquiry page', nd[0]?.link_url === `/sales-agent/leads?lead=${dLead}` && nd[0]?.body === `${num(d.e.id)} (Contact / general enquiry, Pakistan) is now your lead ${dLead}.`, nd[0]?.link_url);
    check('the agent\'s email switch ("Transactional emails") is off by default: in-app only, no email queued', outboxFor(d.e.id).every((m) => m.template === 'enquiry_received'));
    check('no visitor data in the agent\'s notification', leak(d.v, JSON.stringify(nd)).length === 0);

    setPrefs(U.agent2, { email: true });
    const e2 = await submit({ enquiry_type: 'quotation', market: 'vn' });
    E.e2 = e2.e;
    await sender();
    const ae = await assign(e2.e, { agent: CODE(U.agent2) });
    const eLead = ae.json()?.data?.lead?.number;
    const eLeadId = Number(one('SELECT lead_id FROM website_enquiries WHERE id = ?', [e2.e.id]).lead_id);
    const oe = outboxFor(e2.e.id).filter((m) => m.template === 'enquiry_assigned');
    check('agent with email on: one email queued (enquiry_assigned), carrying the rule "owns lead LD-…"', ae.status === 200 && oe.length === 1 && Number(oe[0].recipient_user_id) === U.agent2 && JSON.parse(oe[0].params)._emailPreference.enquiry.lead === eLeadId, `${oe.length}`);
    mark = smtp.sessions.length;
    await sender();
    let am = mailsSince(mark).find((m) => m.to === EMAIL.agent2.toLowerCase()) || { text: '', subject: '', html: '', raw: '' };
    check('delivered: "Website enquiry ENQ-… assigned to you as lead LD-…", names the Super Admin who assigned it, opens the lead',
      am.subject === `Website enquiry ${num(e2.e.id)} assigned to you as lead ${eLead}` && am.text.includes(`${NAME(U.sa)} assigned website enquiry ${num(e2.e.id)} to you`)
        && am.text.includes(`${FRONT}/sales-agent/leads?lead=${eLead}`) && !am.text.includes('/enquiries?enquiry='), am.subject);
    check('the agent email holds no contact details: it says they are on the lead in the platform', leak(e2.v, am.raw + am.text + am.html + am.subject).length === 0 && am.text.includes('details are not included in this email'));

    const f = await submit({ enquiry_type: 'contact', market: 'vn', email: e2.v.email, phone: e2.v.phone, full_name: e2.v.full_name, message: `Second question about the quotation (${RUN}).` });
    await sender();
    const af = await assign(f.e, { lead: eLead });
    const nf = notesFor(f.e.id).filter((n) => n.type === 'enquiry.assigned');
    const of = outboxFor(f.e.id).filter((m) => m.template === 'enquiry_linked');
    check('a second enquiry from the same contact, linked to that lead: the agent is told it was added to their lead (enquiry_linked)',
      af.status === 200 && nf.length === 1 && Number(nf[0].user_id) === U.agent2 && nf[0].title === 'Website enquiry added to your lead' && of.length === 1, `${af.status} ${nf.length} ${of.length}`);
    mark = smtp.sessions.length;
    await sender();
    am = mailsSince(mark).find((m) => m.to === EMAIL.agent2.toLowerCase()) || { subject: '' };
    check('delivered: "Website enquiry ENQ-… added to your lead LD-…"', am.subject === `Website enquiry ${num(f.e.id)} added to your lead ${eLead}`, am.subject);

    // ================================================================ E. close / reopen / spam
    begin('E. Closing and reopening');
    const g = await submit({ enquiry_type: 'contact', market: 'vn' });
    E.g = g.e;
    await sender();
    const c1 = await setStatus(g.e, 'closed', S.sa, PORTS.main, `Answered by phone ${RUN}`);
    let teamNow = activeSAs();
    const closed = () => notesFor(g.e.id).filter((n) => n.type === 'enquiry.closed');
    check('closed by a Super Admin: every other Super Admin of the team is told; the one who closed it is not',
      c1.status === 200 && sameSet(ids(closed()), teamNow.filter((u) => u.id !== U.sa).map((u) => u.id)), `${c1.status} ${ids(closed())}`);
    check('the notification names who closed it; no agent or other staff is told', closed().every((n) => n.body === `${num(g.e.id)} was closed by ${NAME(U.sa)}.` && n.role === 'super_admin'), closed()[0]?.body);
    check('the staff member\'s closing reason is not copied into notifications or emails', !JSON.stringify([notesFor(g.e.id), outboxFor(g.e.id)]).includes(`Answered by phone ${RUN}`));
    const oc = outboxFor(g.e.id).filter((m) => m.template === 'enquiry_closed');
    check('one enquiry_closed email per notified Super Admin, none to the person who closed it', sameSet(ids(oc, 'recipient_user_id'), ids(closed())), `${oc.length}`);
    mark = smtp.sessions.length;
    await sender();
    const cm = mailsSince(mark).filter((m) => m.subject === `Website enquiry ${num(g.e.id)} was closed`);
    check('delivered: "Website enquiry ENQ-… was closed", naming who closed it', cm.length === oc.length && cm.every((m) => m.text.includes(`${NAME(U.sa)} closed website enquiry ${num(g.e.id)}`)), `${cm.length}`);
    const before2 = notesFor(g.e.id).length;
    const c2 = await setStatus(g.e, 'closed');
    check('closing it again is refused (422) and nobody is notified twice', c2.status === 422 && notesFor(g.e.id).length === before2, `${c2.status}`);
    const ro = await setStatus(g.e, 'new', S.sa2);
    const reopened = notesFor(g.e.id).filter((n) => n.type === 'enquiry.reopened');
    check('reopened by another Super Admin: everyone else in the team is told (including the one who closed it), with a warning',
      ro.status === 200 && sameSet(ids(reopened), teamNow.filter((u) => u.id !== U.sa2).map((u) => u.id)) && reopened.every((n) => n.severity === 'warning' && n.body === `${num(g.e.id)} was reopened by ${NAME(U.sa2)} and is waiting to be assigned.`), `${ro.status} ${reopened[0]?.body}`);
    check('one enquiry_reopened email per notified Super Admin', sameSet(ids(outboxFor(g.e.id).filter((m) => m.template === 'enquiry_reopened'), 'recipient_user_id'), ids(reopened)));
    const c3 = await setStatus(g.e, 'closed');
    check('closed again later: reported again (one notification per status change)', c3.status === 200 && closed().length === 2 * (teamNow.length - 1), `${closed().length}`);
    const h = await submit({ enquiry_type: 'contact', market: 'pk' });
    const sp = await setStatus(h.e, 'spam');
    check('marking an enquiry as spam notifies nobody and sends nothing', sp.status === 200 && notesFor(h.e.id).every((n) => n.type === 'enquiry.received') && outboxFor(h.e.id).every((m) => m.template === 'enquiry_received'));
    check('closing and reopening never notify a sales agent', !q("SELECT 1 FROM notifications n JOIN users u ON u.id = n.user_id JOIN roles r ON r.id = u.role_id WHERE n.type IN ('enquiry.closed','enquiry.reopened') AND r.slug <> 'super_admin'").length);
    await sender();

    // ================================================================ F. retries
    begin('F. Temporary failures: retries with backoff, bounded');
    smtp.rules.set(EMAIL.sa2.toLowerCase(), 'tempfail');
    const r5 = await submit({ market: 'vn' });
    E.r = r5.e;
    const retryKey = `n:${U.sa2}:enquiry:${r5.e.id}:received`;
    const rowR = () => one('SELECT * FROM mail_outbox WHERE event_key = ?', [retryKey]);
    mark = smtp.sessions.length;
    const sr = await sender();
    let row = rowR();
    check('451 from the mail server: the email stays queued for a retry (attempt 1, reason "rejected"); the others are sent',
      row.status === 'pending' && Number(row.attempts) === 1 && row.last_error_category === 'rejected' && outboxFor(r5.e.id).filter((m) => Number(m.recipient_user_id) !== Number(row.recipient_user_id)).every((m) => m.status === 'sent'), `${row.status} ${row.attempts} ${row.last_error_category} ${sr.out}`);
    const waits = [waitSeconds(row.id)];
    for (let i = 2; i <= 5; i++) {
      makeDue(row.id);
      await sender();
      row = rowR();
      if (row.status === 'pending') waits.push(waitSeconds(row.id));
    }
    const near = (s, min) => Math.abs(s - min * 60) <= 60;
    check('backoff between attempts grows: about 1, 5, 15 and 60 minutes', waits.length === 4 && near(waits[0], 1) && near(waits[1], 5) && near(waits[2], 15) && near(waits[3], 60), JSON.stringify(waits));
    check('bounded: after the 5th failed attempt the email is marked failed and not tried again', row.status === 'failed' && Number(row.attempts) === 5 && row.next_attempt_at === null && row.last_error_category === 'rejected', `${row.status} ${row.attempts}`);
    await sender();
    const tries = byId(mailsSince(mark), row.uuid);
    check('the mail server saw exactly 5 delivery attempts, all the same message (same Message-ID)', tries.length === 5 && tries.every((m) => m.result === 'deferred'), `${tries.length}`);
    const log1 = logSince();
    check('every failure is logged with a masked address only', (log1.match(new RegExp(`mail ${row.uuid} to ${mask(EMAIL.sa2).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} failed: rejected`, 'g')) || []).length === 5 && !log1.includes(EMAIL.sa2), `${(log1.match(new RegExp(row.uuid, 'g')) || []).length}`);
    smtp.rules.delete(EMAIL.sa2.toLowerCase());
    const dl = await req(PORTS.main, 'GET', '/api/settings/mail/deliveries?status=failed', { headers: H(S.sa) });
    const item = (dl.json()?.data?.items || []).find((i) => i.id === row.uuid);
    check('the Super Admin delivery log lists it: masked address, reason, 5 of 5 attempts, retry offered', dl.status === 200 && item && item.recipient === mask(EMAIL.sa2) && item.errorCategory === 'rejected' && item.attempts === 5 && item.canRetry === true && !dl.text.includes(EMAIL.sa2), `${dl.status} ${JSON.stringify(item)?.slice(0, 200)}`);
    const denyLog = await req(PORTS.main, 'GET', '/api/settings/mail/deliveries', { headers: H(S.admin) });
    const denyRetry = await req(PORTS.main, 'POST', `/api/settings/mail/deliveries/${row.uuid}/retry`, { headers: H(S.admin, true) });
    check('staff other than the Super Admin cannot see the delivery log or retry (403)', denyLog.status === 403 && denyRetry.status === 403, `${denyLog.status}/${denyRetry.status}`);
    const rr = await req(PORTS.main, 'POST', `/api/settings/mail/deliveries/${row.uuid}/retry`, { headers: H(S.sa, true) });
    row = rowR();
    check('manual retry by the Super Admin: queued again with at most 3 more attempts', rr.status === 200 && row.status === 'pending' && Number(row.max_attempts) === 8, `${rr.status} ${row.status} ${row.max_attempts}`);
    mark = smtp.sessions.length;
    await sender();
    row = rowR();
    check('the mail server accepts it now: delivered once', row.status === 'sent' && byId(mailsSince(mark), row.uuid).length === 1);

    // ================================================================ G. failed delivery
    begin('G. Permanent failures, lost replies and an unreachable server');
    smtp.rules.set(EMAIL.sa3.toLowerCase(), 'permfail');
    smtp.rules.set(EMAIL.sapk.toLowerCase(), 'vanish');
    smtp.rules.set(EMAIL.sa2.toLowerCase(), 'rcpt450');
    const p = await submit({ market: 'pk' });
    E.p = p.e;
    const rowOf = (u, e = p.e) => one('SELECT * FROM mail_outbox WHERE event_key = ?', [`n:${u}:enquiry:${e.id}:received`]);
    mark = smtp.sessions.length;
    const sp1 = await sender();
    const r3 = rowOf(U.sa3), rpk = rowOf(U.sapk), r450 = rowOf(U.sa2);
    check('address refused (550): failed after one attempt, reason "recipient", not retried', r3.status === 'failed' && Number(r3.attempts) === 1 && r3.last_error_category === 'recipient' && r3.next_attempt_at === null, `${r3.status} ${r3.last_error_category}`);
    check('connection lost after the message was sent (no reply): "delivery unknown", never resent automatically', rpk.status === 'skipped' && rpk.last_error_category === 'delivery_unknown' && rpk.params === null, `${rpk.status} ${rpk.last_error_category}`);
    check('the worker reports the failure (exit 1)', sp1.code === 1 && /failed [1-9]/.test(sp1.out), sp1.out);
    observe('existing behaviour: a 450 (temporary) refusal at RCPT is classed as a permanent "recipient" failure and not retried', `${r450.status} / ${r450.last_error_category} after ${r450.attempts} attempt(s)`);
    makeDue(r3.id);
    const n0 = smtp.sessions.length;
    await sender();
    check('running the worker again does not retry them', smtp.sessions.length === n0 && rowOf(U.sa3).status === 'failed' && rowOf(U.sapk).status === 'skipped');
    const log2 = logSince();
    check('failures logged with masked addresses only', log2.includes(`to ${mask(EMAIL.sa3)} failed: recipient`) && log2.includes(`to ${mask(EMAIL.sapk)} failed: delivery_unknown`) && !log2.includes(EMAIL.sa3) && !log2.includes(EMAIL.sapk));
    smtp.rules.clear();
    setMail({ port: CLOSED_PORT });
    const dn = await submit({ market: 'vn' });
    const sd = await sender();
    const downRows = outboxFor(dn.e.id);
    check('mail server unreachable: every email stays queued for a later retry (nothing lost, nothing sent)',
      downRows.length > 0 && downRows.every((m) => m.status === 'pending' && Number(m.attempts) === 1 && ['connect', 'timeout'].includes(m.last_error_category)), `${sd.out} ${downRows.map((m) => m.last_error_category).join(',')}`);
    setMail();
    downRows.forEach((m) => makeDue(m.id));
    mark = smtp.sessions.length;
    await sender();
    check('when the server is back, the queued emails are delivered (once each)', outboxFor(dn.e.id).every((m) => m.status === 'sent') && mailsSince(mark).length === downRows.length);

    // ================================================================ H. duplicates
    begin('H. Duplicate prevention');
    const x = await submit({ market: 'vn' });
    await sender();
    const snap = () => ({ enq: count('website_enquiries'), notes: count('notifications'), mail: count('mail_outbox') });
    let s0 = snap();
    const rep = await post(x.v);
    check('the same submission sent again (same submission id): same 202, no second enquiry, notification or email', rep.status === 202 && JSON.stringify(snap()) === JSON.stringify(s0), `${rep.status} ${JSON.stringify(snap())} vs ${JSON.stringify(s0)}`);
    const dup = await post({ ...x.v, submission_id: uuid(), turnstile_token: `ok-${uuid()}` });
    check('a duplicate (same contact and message, new submission): 202, nothing new stored or notified', dup.status === 202 && snap().notes === s0.notes && snap().mail === s0.mail && snap().enq === s0.enq, JSON.stringify(snap()));
    const hpV = visitor({ website: 'http://spam.example' });
    const hp = await post(hpV);
    check('honeypot hit: 202, nothing stored or notified', hp.status === 202 && JSON.stringify(snap()) === JSON.stringify(s0));
    check('the visitor gets the identical answer for new, repeated, duplicate and honeypot submissions', [rep, dup, hp].every((r) => r.text === x.r.text), [x.r.text, rep.text, dup.text, hp.text].map((t) => t.slice(0, 60)).join(' | '));
    phpCode(`${BOOT} $l = DB::first("SELECT * FROM user_activity_logs WHERE action = 'enquiries.received' AND target_id = ? ORDER BY id DESC LIMIT 1", [${x.e.id}]);
      App\\Services\\NotificationService::fromActivity((int) $l['id'], null, $l['action'], $l['target_type'], (int) $l['target_id'], json_decode((string) $l['metadata'], true)); echo 'ok';`, BASE_ENV);
    check('processing the same audit event again (e.g. a retried job) adds no notification and no email', JSON.stringify(snap()) === JSON.stringify(s0), JSON.stringify(snap()));
    const cv = visitor({ market: 'pk' });
    visitors.push(cv);
    const [ca, cb] = await Promise.all([post(cv, PORTS.main), post(cv, PORTS.extra)]);
    const ce = enquiryOf(cv);
    teamNow = activeSAs();
    check('the same submission arriving twice at the same moment on two servers: one enquiry, one notification and one email per Super Admin',
      ca.status === 202 && cb.status === 202 && count('website_enquiries', 'email = ?', [cv.email]) === 1 && notesFor(ce.id).length === teamNow.length && outboxFor(ce.id).length === teamNow.length, `${ca.status}/${cb.status} ${notesFor(ce.id).length}`);
    const [ax, ay] = await Promise.all([assign(ce, { agent: CODE(U.agent2) }, S.sa, PORTS.main), assign(ce, { agent: CODE(U.agent3) }, S.sa2, PORTS.extra)]);
    const winner = Number(one('SELECT assigned_agent_id FROM website_enquiries WHERE id = ?', [ce.id]).assigned_agent_id);
    const na = notesFor(ce.id).filter((n) => n.type === 'enquiry.assigned');
    check('two Super Admins assigning the same enquiry at once: one succeeds, the other gets 409; exactly one agent (the winner) is notified',
      JSON.stringify([ax.status, ay.status].sort()) === '[200,409]' && na.length === 1 && Number(na[0].user_id) === winner, `${ax.status}/${ay.status} ${na.length}`);
    const y1 = await submit({ market: 'vn' }), y2 = await submit({ market: 'pk' });
    const pending = [...outboxFor(y1.e.id), ...outboxFor(y2.e.id), ...outboxFor(ce.id)].filter((m) => m.status === 'pending');
    mark = smtp.sessions.length;
    const [w1, w2] = await Promise.all([sender(), sender()]);
    const sent = mailsSince(mark);
    check(`two mail workers running at the same moment: each of the ${pending.length} emails is sent exactly once`,
      pending.length >= 2 * teamNow.length && pending.every((m) => byId(sent, m.uuid).length === 1 && one('SELECT status FROM mail_outbox WHERE id = ?', [m.id]).status === 'sent'), `${w1.out} | ${w2.out}`);

    // ================================================================ I. recipient permissions
    begin('I. Recipient permissions and privacy');
    const roles = q("SELECT n.type, r.slug, n.user_id, n.event_key FROM notifications n JOIN users u ON u.id = n.user_id JOIN roles r ON r.id = u.role_id WHERE n.event_key LIKE 'enquiry:%'");
    check('so far only Super Admins (and the assigned agent) were notified: never Admin, Support, Finance, Marketing, affiliates or learners',
      roles.length > 0 && roles.every((n) => n.slug === 'super_admin' || (n.slug === 'sales_agent' && n.type === 'enquiry.assigned')), [...new Set(roles.map((n) => n.slug))].join(','));
    const mailRoles = q("SELECT m.template, r.slug FROM mail_outbox m JOIN users u ON u.id = m.recipient_user_id JOIN roles r ON r.id = u.role_id WHERE m.event_key LIKE 'n:%:enquiry:%'");
    check('the same for every queued email', mailRoles.every((m) => m.slug === 'super_admin' || (m.slug === 'sales_agent' && ['enquiry_assigned', 'enquiry_linked'].includes(m.template))));
    const wrongAgent = q("SELECT n.user_id FROM notifications n JOIN website_enquiries e ON n.event_key LIKE CONCAT('enquiry:', e.id, ':assigned:%') WHERE n.type = 'enquiry.assigned' AND n.user_id <> e.assigned_agent_id");
    check('another sales agent never hears about an enquiry assigned to someone else', wrongAgent.length === 0);

    const dem = await submit({ market: 'vn' });
    exec("UPDATE users SET role_id = (SELECT id FROM roles WHERE slug = 'admin') WHERE id = ?", [U.sa3]);
    mark = smtp.sessions.length;
    await sender();
    exec("UPDATE users SET role_id = (SELECT id FROM roles WHERE slug = 'super_admin') WHERE id = ?", [U.sa3]);
    const demRow = one('SELECT * FROM mail_outbox WHERE event_key = ?', [`n:${U.sa3}:enquiry:${dem.e.id}:received`]);
    check('a Super Admin who lost the role after the email was queued: skipped at send time (not_entitled), never delivered',
      demRow.status === 'skipped' && demRow.last_error_category === 'not_entitled' && demRow.params === null && !mailsSince(mark).some((m) => m.to === EMAIL.sa3.toLowerCase()), `${demRow.status} ${demRow.last_error_category}`);
    exec("UPDATE users SET status = 'suspended' WHERE id = ?", [U.sa3]);
    const inact = await submit({ market: 'vn' });
    exec("UPDATE users SET status = 'active' WHERE id = ?", [U.sa3]);
    check('a suspended Super Admin is not part of the enquiry team (no notification, no email)', !notesFor(inact.e.id).some((n) => Number(n.user_id) === U.sa3) && !outboxFor(inact.e.id).some((m) => Number(m.recipient_user_id) === U.sa3));
    await sender();

    const re = await submit({ market: 'vn' });
    await sender();
    const ar = await assign(re.e, { agent: CODE(U.agent2) });
    const reLead = Number(one('SELECT lead_id FROM website_enquiries WHERE id = ?', [re.e.id]).lead_id);
    exec('UPDATE sales_leads SET sales_agent_id = ? WHERE id = ?', [U.agent3, reLead]);
    mark = smtp.sessions.length;
    await sender();
    const reRow = outboxFor(re.e.id).find((m) => m.template === 'enquiry_assigned') || {};
    check('lead moved to another agent before the email went out: the first agent\'s email is skipped (not_entitled)',
      ar.status === 200 && reRow.status === 'skipped' && reRow.last_error_category === 'not_entitled' && !mailsSince(mark).some((m) => m.to === EMAIL.agent2.toLowerCase()), `${ar.status} ${reRow.status} ${reRow.last_error_category}`);
    for (const k of ['admin', 'agent2', 'agent']) {
      const r = await req(PORTS.main, 'GET', `/api/enquiries/${e2.e.uuid}`, { headers: H(S[k]) });
      check(`${k}: the enquiry details (and their notification status) stay Super Admin only (403)`, r.status === 403 && !r.text.includes(e2.v.email), `${r.status}`);
    }
    const an = await req(PORTS.main, 'GET', '/api/notifications', { headers: H(S.agent2) });
    const mine = (an.json()?.data?.items || []).filter((n) => String(n.type).startsWith('enquiry.'));
    check('the agent sees the assignment in their own notifications, platform data only, opening their lead', an.status === 200 && mine.length >= 2 && mine.every((n) => n.type === 'enquiry.assigned' && String(n.actionUrl).startsWith('/sales-agent/leads?lead=')) && leak(e2.v, an.text).length === 0, `${an.status} ${mine.length} ${mine[0]?.actionUrl}`);

    // ================================================================ J. regional
    begin('J. Vietnam and Pakistan workflows');
    const rpk2 = await submit({ market: 'pk' }, PORTS.regional);
    E.pk = rpk2.e;
    check('Pakistan enquiry with a Pakistan team configured (ENQUIRY_NOTIFY_PK): only that Super Admin is notified; a listed non-Super-Admin address is ignored',
      sameSet(ids(notesFor(rpk2.e.id)), [U.sapk]) && sameSet(ids(outboxFor(rpk2.e.id), 'recipient_user_id'), [U.sapk]), ids(notesFor(rpk2.e.id)).join(','));
    const rvn = await submit({ market: 'vn' }, PORTS.regional);
    E.vn = rvn.e;
    teamNow = activeSAs();
    check('Vietnam enquiry on the same server (no Vietnam list): every active Super Admin', sameSet(ids(notesFor(rvn.e.id)), teamNow.map((u) => u.id)));
    const cpk = await setStatus(rpk2.e, 'closed', S.sa, PORTS.regional);
    check('closing the Pakistan enquiry notifies the Pakistan team only', cpk.status === 200 && sameSet(ids(notesFor(rpk2.e.id).filter((n) => n.type === 'enquiry.closed')), [U.sapk]));
    const fb = await submit({ market: 'vn' }, PORTS.fallback);
    check('a team list naming no active Super Admin falls back to every active Super Admin (nobody is missed)', sameSet(ids(notesFor(fb.e.id)), teamNow.map((u) => u.id)));
    mark = smtp.sessions.length;
    await sender({ ENQUIRY_EMAIL_LANGUAGE_VN: 'vi' });
    const reg = mailsSince(mark);
    const vnMail = reg.find((m) => m.to === EMAIL.sa.toLowerCase() && m.subject.includes(num(rvn.e.id))) || { subject: '', text: '', html: '' };
    const pkMail = reg.find((m) => m.to === EMAIL.sapk.toLowerCase() && m.subject.includes(num(rpk2.e.id)) && m.subject.startsWith('New')) || { subject: '', text: '', html: '' };
    const local = (utc, hours, vi) => {
      const t = new Date(Date.parse(utc.replace(' ', 'T') + 'Z') + hours * 3600000);
      const p2 = (n) => String(n).padStart(2, '0');
      const M = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
      return vi ? `${p2(t.getUTCHours())}:${p2(t.getUTCMinutes())}, ${p2(t.getUTCDate())}/${p2(t.getUTCMonth() + 1)}/${t.getUTCFullYear()}`
        : `${t.getUTCDate()} ${M[t.getUTCMonth()]} ${t.getUTCFullYear()}, ${p2(t.getUTCHours())}:${p2(t.getUTCMinutes())}`;
    };
    check('Vietnam office set to Vietnamese: Vietnamese subject and text, Vietnam local time (UTC+7)',
      vnMail.subject.startsWith(`Yêu cầu mới từ website ${num(rvn.e.id)}`) && vnMail.html.includes('<html lang="vi">') && vnMail.text.includes(`${local(rvn.e.created_at, 7, true)} (giờ Việt Nam)`), `${vnMail.subject} | ${(vnMail.text.match(/.*giờ Việt Nam.*/) || [''])[0]}`);
    check('Pakistan office: English, Pakistan local time (UTC+5)', pkMail.subject === `New website enquiry ${num(rpk2.e.id)}: Course registration / quotation (Pakistan)` && pkMail.text.includes(`${local(rpk2.e.created_at, 5, false)} (Pakistan time)`) && pkMail.text.includes('Currency: PKR'), `${pkMail.subject} | ${(pkMail.text.match(/.*Pakistan time.*/) || [''])[0]}`);
    check('no visitor data in the regional emails', reg.every((m) => visitors.every((v) => leak(v, m.subject + m.text + m.html).length === 0)));

    // ================================================================ K. preferences, events, cap, email off
    begin('K. Preferences, quiet hours, email events, hourly cap, email off');
    setPrefs(U.sa2, { channels: { affiliates: { inApp: true, email: false } } });
    const k1 = await submit({ market: 'vn' });
    check('Super Admin with "Affiliates & agents" emails off: in-app notification only', notesFor(k1.e.id).some((n) => Number(n.user_id) === U.sa2) && !outboxFor(k1.e.id).some((m) => Number(m.recipient_user_id) === U.sa2));
    clearPrefs(U.sa2);
    const k2 = await submit({ market: 'vn' });
    setPrefs(U.sa2, { channels: { affiliates: { inApp: true, email: false } } });
    await sender();
    const k2row = one('SELECT * FROM mail_outbox WHERE event_key = ?', [`n:${U.sa2}:enquiry:${k2.e.id}:received`]);
    check('switched off after the email was queued: skipped at send time ("preferences")', k2row?.status === 'skipped' && k2row.last_error_category === 'preferences', `${k2row?.status} ${k2row?.last_error_category}`);
    clearPrefs(U.sa2);
    const kar = (ms) => new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Karachi', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(ms));
    setPrefs(U.sa3, { schedulingVersion: 1, digest: 'off', quietHours: true, quietFrom: kar(Date.now() - 3600000), quietTo: kar(Date.now() + 7200000) });
    const k3 = await submit({ market: 'pk' });
    E.quiet = k3.e;
    const held = heldFor(k3.e.id).filter((r) => Number(r.user_id) === U.sa3);
    check('quiet hours: the in-app notification arrives now; the email is held until the end of quiet hours',
      notesFor(k3.e.id).some((n) => Number(n.user_id) === U.sa3) && held.length === 1 && held[0].status === 'pending' && held[0].template === 'enquiry_received'
        && Date.parse(held[0].next_attempt_at.replace(' ', 'T') + 'Z') > Date.now() + 3600000 && !outboxFor(k3.e.id).some((m) => Number(m.recipient_user_id) === U.sa3), JSON.stringify(held[0] || {}).slice(0, 200));
    clearPrefs(U.sa3);
    setPrefs(U.agent2, { email: true, newLead: false });
    const k4 = await submit({ market: 'vn' });
    await sender();
    await assign(k4.e, { agent: CODE(U.agent2) });
    check('agent with the "New lead" in-app switch off but email on: email only (the two switches are independent, as for every notification)',
      !notesFor(k4.e.id).some((n) => n.type === 'enquiry.assigned') && outboxFor(k4.e.id).some((m) => m.template === 'enquiry_assigned'));
    setPrefs(U.agent2, { email: true });
    const k5 = await submit({ market: 'vn' }, PORTS.events);
    await sender();
    const k5c = await setStatus(k5.e, 'closed', S.sa, PORTS.events);
    check('ENQUIRY_EMAIL_EVENTS=received: new-enquiry emails still go out; closing notifies in-app but emails nobody',
      outboxFor(k5.e.id).filter((m) => m.template === 'enquiry_received').length === activeSAs().length && k5c.status === 200
        && notesFor(k5.e.id).some((n) => n.type === 'enquiry.closed') && !outboxFor(k5.e.id).some((m) => m.template === 'enquiry_closed'));
    U.sacap = mk('sacap', 'super_admin');
    const capLog0 = logSince().length;
    const caps = [];
    for (let i = 0; i < 3; i++) caps.push(await submit({ market: 'vn' }, PORTS.cap));
    const capNotes = caps.map((c) => notesFor(c.e.id).filter((n) => Number(n.user_id) === U.sacap).length);
    const capMails = caps.map((c) => outboxFor(c.e.id).filter((m) => Number(m.recipient_user_id) === U.sacap).length);
    check('hourly cap of 2: the third new-enquiry email of the hour is not queued; all three in-app notifications arrive', JSON.stringify(capNotes) === '[1,1,1]' && JSON.stringify(capMails) === '[1,1,0]', `${capNotes} ${capMails}`);
    const capLines = logSince().slice(capLog0).split('\n').filter((l) => l.includes('the hourly limit of 2 new-enquiry emails per recipient was reached'));
    check('the cap is logged once per recipient per hour, without addresses', capLines.length === activeSAs().length && capLines.every((l) => !l.includes('@')), `${capLines.length} lines for ${activeSAs().length} Super Admins`);
    await sender();
    setMail({ enabled: 0 });
    const k6 = await submit({ market: 'vn' });
    setMail({ notification_mode: 'security_only' });
    const k7 = await submit({ market: 'pk' });
    setMail();
    check('email delivery off, or limited to security emails: in-app notifications still arrive, nothing is queued',
      notesFor(k6.e.id).length === activeSAs().length && notesFor(k7.e.id).length === activeSAs().length && outboxFor(k6.e.id).length === 0 && outboxFor(k7.e.id).length === 0);

    // ================================================================ L. resilience
    begin('L. A notification failure never breaks the enquiry workflow');
    const l2 = await submit({ market: 'vn' });
    await sender();
    try { rootSql(`DROP TRIGGER IF EXISTS ${TRIGGER}`); } catch { /* none */ }
    rootSql(`CREATE TRIGGER ${TRIGGER} BEFORE INSERT ON notifications FOR EACH ROW BEGIN IF NEW.type LIKE 'enquiry.%' THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'test-induced notification failure'; END IF; END`);
    const logL = logSince().length;
    try {
      const l1 = await submit({ market: 'vn' });
      check('new enquiry while notifications fail: the visitor still gets 202 and the enquiry is stored', l1.r.status === 202 && l1.r.text === x.r.text && l1.e?.status === 'new' && notesFor(l1.e.id).length === 0, `${l1.r.status}`);
      const al = await assign(l2.e, { agent: CODE(U.agent) });
      check('assignment while notifications fail: still succeeds (200), lead created, enquiry assigned', al.status === 200 && one('SELECT status FROM website_enquiries WHERE id = ?', [l2.e.id]).status === 'assigned' && !notesFor(l2.e.id).some((n) => n.type === 'enquiry.assigned'), `${al.status}`);
    } finally {
      rootSql(`DROP TRIGGER IF EXISTS ${TRIGGER}`);
    }
    const lLog = logSince().slice(logL);
    check('the failure is logged without visitor data', /notification for enquiries\.(received|assigned) skipped|staff notification could not be created/.test(lLog) && visitors.every((v) => leak(v, lLog).length === 0), lLog.split('\n').filter((l) => /notification/i.test(l)).slice(0, 2).join(' | '));
    check('test trigger removed', q('SELECT TRIGGER_NAME FROM information_schema.TRIGGERS WHERE TRIGGER_SCHEMA = DATABASE() AND TRIGGER_NAME = ?', [TRIGGER]).length === 0);
    await sender();

    // ================================================================ M. status in the enquiry details
    begin('M. Notification status and timestamps in the enquiry details (Super Admin)');
    const show = async (e) => (await req(PORTS.main, 'GET', `/api/enquiries/${e.uuid}`, { headers: H(S.sa) })).json()?.data?.notifications;
    const nb1 = await show(E.b);
    check('GET /api/enquiries/{id} lists who was told about it: one row per Super Admin, in-app delivered and email sent, with times',
      Array.isArray(nb1) && nb1.length === team.length && nb1.every((i) => i.event === 'received' && i.recipient.role === 'Super Admin' && i.recipient.name && i.inApp.status === 'delivered' && i.inApp.at
        && i.email.status === 'sent' && i.email.sentAt && i.email.queuedAt && i.email.attempts === 1 && i.at), JSON.stringify(nb1?.[0]));
    check('recipients appear by name and role only: no email address anywhere in the list', !JSON.stringify(nb1).includes('@'));
    const nr = await show(E.r);
    const sa2r = nr.find((i) => i.recipient.name === NAME(U.sa2)) || { email: {} };
    check('a retried email shows its attempts and final state', sa2r.email.status === 'sent' && sa2r.email.attempts === 6 && sa2r.email.maxAttempts === 8, JSON.stringify(sa2r.email));
    const np = await show(E.p);
    const st = (name) => (np.find((i) => i.recipient.name === name) || { email: {} }).email;
    check('failed and unconfirmed deliveries show their reason (recipient refused; delivery unknown)', st(NAME(U.sa3)).status === 'failed' && st(NAME(U.sa3)).reason === 'recipient' && st(NAME(U.sapk)).status === 'skipped' && st(NAME(U.sapk)).reason === 'delivery_unknown', JSON.stringify([st(NAME(U.sa3)), st(NAME(U.sapk))]));
    const nq = await show(E.quiet);
    check('an email held for quiet hours shows as scheduled, with the time it will go', (nq.find((i) => i.recipient.name === NAME(U.sa3)) || { email: {} }).email.status === 'scheduled' && !!(nq.find((i) => i.recipient.name === NAME(U.sa3)) || { email: {} }).email.nextAttemptAt);
    const ng = await show(E.g);
    check('closing and reopening appear as their own rows, with their own times', ['received', 'closed', 'reopened'].every((ev) => ng.some((i) => i.event === ev)) && ng.filter((i) => i.event === 'closed').length === 2 * (team.length - 1), JSON.stringify(ng.map((i) => i.event)));
    smtp.rules.set(EMAIL.sa2.toLowerCase(), 'tempfail');
    const mr = await submit({ market: 'vn' });
    await sender();
    const nm = await show(mr.e);
    const retrying = (nm.find((i) => i.recipient.name === NAME(U.sa2)) || { email: {} }).email;
    check('an email waiting for its next attempt shows as retrying, with the reason and next attempt time', retrying.status === 'retrying' && retrying.reason === 'rejected' && !!retrying.nextAttemptAt && retrying.attempts === 1, JSON.stringify(retrying));
    smtp.rules.clear();
    outboxFor(mr.e.id).forEach((m) => makeDue(m.id));
    await sender();
    const ai = (await req(PORTS.main, 'GET', '/api/notifications', { headers: H(S.agent2) })).json()?.data?.items || [];
    const toRead = ai.find((n) => n.type === 'enquiry.assigned' && String(n.message).startsWith(`${num(E.e2.id)} `)); // not the later "linked" one (same lead)
    const rd = toRead ? await req(PORTS.main, 'POST', `/api/notifications/${toRead.id}/read`, { headers: H(S.agent2, true) }) : { status: 'none' };
    const ne = await show(E.e2);
    const agentRow = ne.find((i) => i.event === 'assigned') || { inApp: {}, email: {}, recipient: {} };
    check('read status: once the agent opens the notification, the enquiry shows it read, with the time', rd.status === 200 && agentRow.recipient.role === 'Sales agent' && agentRow.inApp.status === 'read' && !!agentRow.inApp.readAt && agentRow.email.status === 'sent', `${rd.status} ${JSON.stringify(agentRow.inApp)}`);

    // ================================================================ N. existing templates
    begin('N. Existing email templates unchanged');
    const cmp = JSON.parse(phpCode(`${BOOT}
      $src = file_get_contents(${JSON.stringify(TEMPLATES_BEFORE.replace(/\\/g, '/'))});
      $src = str_replace(['<?php', 'declare(strict_types=1);', 'final class MailTemplates'], ['', '', 'final class MailTemplatesBefore1311'], $src);
      eval($src);
      App\\Services\\PlatformSettingsService::apply();
      $cases = [
        ['password_reset', ['firstName' => 'Ann', 'link' => 'https://portal.example.invalid/reset?t=x', 'minutes' => 30]],
        ['welcome', ['firstName' => 'Ann']],
        ['invitation', ['firstName' => 'Ann <b>', 'role' => 'Support', 'loginPath' => '/login']],
        ['support_confirmation', ['firstName' => 'Ann', 'number' => 'SR-00001', 'subject' => 'Help & "quotes"', 'path' => '/student/help']],
        ['notification_digest', ['firstName' => 'Ann', 'items' => [['title' => 'A', 'body' => 'B', 'preference' => ['portal' => 'super_admin']]]]],
        ['notification', ['firstName' => 'Ann', 'title' => 'Payout approved', 'body' => 'PO-1', 'path' => '/payouts', 'category' => 'notification']],
        ['notification', ['firstName' => 'Ann', 'title' => 'Password changed', 'body' => 'x', 'path' => null, 'category' => 'security']],
        ['test', ['firstName' => 'Ann']],
      ];
      $out = [];
      foreach ($cases as [$t, $p]) $out[] = ['template' => $t, 'same' => App\\Services\\Mail\\MailTemplates::render($t, $p) === App\\Services\\Mail\\MailTemplatesBefore1311::render($t, $p)];
      echo json_encode($out);`, BASE_ENV));
    check(`all ${cmp.length} existing email renderings are byte-identical to the pre-stage version`, cmp.length === 8 && cmp.every((c) => c.same), JSON.stringify(cmp.filter((c) => !c.same)));
  } catch (e) {
    check('suite ran to completion', false, e.stack || e.message);
  } finally {
    // ================================================================ cleanup
    begin('Cleanup');
    try { rootSql(`DROP TRIGGER IF EXISTS ${TRIGGER}`); } catch { /* none */ }
    smtp.rules.clear();
    try {
      const mine = q('SELECT * FROM website_enquiries WHERE email LIKE ?', ['%' + DOMAIN]);
      const mineIds = mine.map((r) => Number(r.id));
      const keyed = (rows, col, prefix) => rows.filter((r) => mineIds.some((id) => String(r[col]).includes(`enquiry:${id}:`)));
      fs.mkdirSync(BACKUP, { recursive: true });
      fs.writeFileSync(EXPORT, JSON.stringify({
        stage: '1.3.11', run: RUN, exportedAt: new Date().toISOString(), note: 'Synthetic test data from scripts/test-enquiry-notifications-phase1311.cjs (test database only).',
        enquiries: mine,
        notifications: keyed(q("SELECT * FROM notifications WHERE event_key LIKE 'enquiry:%'"), 'event_key'),
        mailOutbox: keyed(q("SELECT id, uuid, event_key, template, category, recipient_user_id, recipient_email, subject, status, attempts, max_attempts, last_error_category, sent_at, created_at FROM mail_outbox WHERE event_key LIKE 'n:%:enquiry:%'"), 'event_key'),
        heldEmails: keyed(q("SELECT id, event_key, user_id, template, status, reason, next_attempt_at, created_at FROM notification_email_events WHERE event_key LIKE 'n:%:enquiry:%'"), 'event_key'),
        smtpMessages: smtp.sessions.map((s) => (s.data ? (({ to, subject, messageId, result }) => ({ to, subject, messageId, result }))(parseMail(s)) : { to: s.rcpt[0], result: s.result })),
      }, null, 2));
      check('test data exported to the stage backup folder', fs.existsSync(EXPORT));
      exec("DELETE FROM notifications WHERE event_key LIKE 'enquiry:%' AND created_at >= ?", [suiteStart]);
      exec("DELETE FROM mail_outbox WHERE created_at >= ?", [suiteStart]);
      exec("DELETE FROM notification_email_events WHERE created_at >= ?", [suiteStart]);
      exec('UPDATE sales_leads SET deleted_at = UTC_TIMESTAMP() WHERE email LIKE ? AND deleted_at IS NULL', ['%' + DOMAIN]);
      exec('DELETE FROM website_enquiries WHERE email LIKE ?', ['%' + DOMAIN]);
      exec('DELETE FROM enquiry_rate_events');
      if (mailBefore) {
        exec(`UPDATE mail_settings SET enabled = ?, transport = ?, host = ?, port = ?, encryption = ?, auth = ?, username = ?, password_encrypted = ?, from_email = ?, from_name = ?,
              reply_to = ?, notification_mode = ?, last_success_at = ?, last_error = ? WHERE id = 1`,
        [mailBefore.enabled, mailBefore.transport, mailBefore.host, mailBefore.port, mailBefore.encryption, mailBefore.auth, mailBefore.username, mailBefore.password_encrypted,
          mailBefore.from_email, mailBefore.from_name, mailBefore.reply_to, mailBefore.notification_mode, mailBefore.last_success_at, mailBefore.last_error]);
      } else exec('DELETE FROM mail_settings WHERE id = 1');
      if (fx) execFileSync(PHP, [FIXTURES, 'teardown'], { encoding: 'utf8', env: process.env });
      check('test enquiries, queued emails and temporary accounts removed; mail settings restored',
        count('website_enquiries', 'email LIKE ?', ['%' + DOMAIN]) === 0 && count('users', "email LIKE '%@sec-test.invalid' AND deleted_at IS NULL") === 0
          && JSON.stringify(one('SELECT * FROM mail_settings WHERE id = 1')?.host ?? null) === JSON.stringify(mailBefore?.host ?? null));
    } catch (e) {
      check('cleanup', false, e.message);
    }
    for (const pr of procs) { try { pr.kill(); } catch { /* gone */ } }
    if (mockServer) mockServer.close();
    if (smtpServer) smtpServer.close();
    check('the only mail server configured during the run was on 127.0.0.1 (the fake SMTP server; a closed local port for the outage test)', smtp.connections > 0 && hostsSeen.every((h) => h === '127.0.0.1'), JSON.stringify(hostsSeen));
    fs.writeFileSync(OUT, JSON.stringify({ stage: '1.3.11', suite: 'enquiry notifications', run: RUN, at: new Date().toISOString(), pass, fail, observations, results }, null, 2));
    console.log(`\n${pass} passed, ${fail} failed.${observations.length ? ` ${observations.length} observation(s).` : ''} Results: ${path.relative(ROOT, OUT)}`);
    setTimeout(() => process.exit(fail ? 1 : 0), 300);
  }
})();
