const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const http = require("node:http");
const https = require("node:https");
const os = require("node:os");
const path = require("node:path");
const { execFile, execFileSync } = require("node:child_process");

// Stage L2 — Moodle connection & authentication: the pure checks (moodle-connection.test.php), the REAL cURL
// transport against loopback fakes (self-signed HTTPS, redirect, HTTP 403 with no content, timeout), and a scan
// proving the browser code never calls Moodle directly. Mocks only; no real Moodle, no database.
const PHP = process.env.TEST_PHP || "C:\\xampp\\php\\php.exe";
const TOKEN = "l2TransportToken0123456789abcdefAB";
const SITE_INFO = {
  sitename: "Fake TST LMS", siteurl: "", username: "ws_lookup", userid: 77, userissiteadmin: false, siteid: 1,
  release: "4.5.3 (Build: 20250303)", version: "2024100703",
  functions: [{ name: "core_webservice_get_site_info", version: "1" }],
};
const seen = [];
function handler(req, res) {
  const chunks = [];
  req.on("data", (c) => chunks.push(c));
  req.on("end", () => {
    seen.push({ url: req.url, body: Buffer.concat(chunks).toString("utf8") });
    if (req.url.startsWith("/redirect/")) {
      res.writeHead(302, { Location: "https://elsewhere.example.test/webservice/rest/server.php", "Content-Type": "application/json" });
      return res.end(JSON.stringify(SITE_INFO));
    }
    if (req.url.startsWith("/wsoff/")) {
      res.writeHead(403);
      return res.end();
    }
    if (req.url.startsWith("/hang/")) return;
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify(SITE_INFO));
  });
}
const sockets = new Set();
const track = (s) => { sockets.add(s); s.on("close", () => sockets.delete(s)); };
let httpServer, httpsServer, httpPort, httpsPort, certDir;

function opensslBin() {
  for (const c of [process.env.OPENSSL, "openssl", "C:\\xampp\\apache\\bin\\openssl.exe"].filter(Boolean)) {
    try { execFileSync(c, ["version"], { stdio: "ignore" }); return c; } catch { /* next */ }
  }
  return null;
}

test.before(async () => {
  httpServer = http.createServer(handler);
  httpServer.on("connection", track);
  await new Promise((r) => httpServer.listen(0, "127.0.0.1", r));
  httpPort = httpServer.address().port;
  const openssl = opensslBin();
  if (openssl) {
    // A throwaway self-signed certificate (made here, deleted after): exactly what a site with a bad certificate presents.
    certDir = fs.mkdtempSync(path.join(os.tmpdir(), "moodle-l2-tls-"));
    execFileSync(openssl, ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "1", "-subj", "/CN=127.0.0.1",
      "-keyout", path.join(certDir, "k.pem"), "-out", path.join(certDir, "c.pem")], { stdio: "ignore" });
    httpsServer = https.createServer({ key: fs.readFileSync(path.join(certDir, "k.pem")), cert: fs.readFileSync(path.join(certDir, "c.pem")) }, handler);
    httpsServer.on("connection", track);
    await new Promise((r) => httpsServer.listen(0, "127.0.0.1", r));
    httpsPort = httpsServer.address().port;
  }
});
test.after(async () => {
  for (const s of sockets) s.destroy();
  await new Promise((r) => httpServer.close(r));
  if (httpsServer) await new Promise((r) => httpsServer.close(r));
  if (certDir) fs.rmSync(certDir, { recursive: true, force: true });
});

function call(url, timeout = 2) {
  return new Promise((resolve, reject) =>
    execFile(PHP, [path.join(__dirname, "moodle-connection-fixture.php"), url, TOKEN, String(timeout)], { timeout: 20000 }, (error, stdout) =>
      error ? reject(new Error(stdout || error.message)) : resolve(JSON.parse(stdout)),
    ),
  );
}

test("Moodle L2: version policy, error classification, site details, connection and permission checks (46 pure checks)", async () => {
  const output = await new Promise((resolve, reject) =>
    execFile(PHP, [path.join(__dirname, "moodle-connection.test.php")], { timeout: 15000 }, (error, stdout) =>
      error ? reject(new Error(stdout || error.message)) : resolve(stdout),
    ),
  );
  assert.match(output, /46 Moodle connection checks passed\./, output);
});

test("Moodle L2: a TLS certificate that can't be verified fails as 'tls' and the token is never sent", async (t) => {
  if (!httpsServer) return t.skip("openssl not available to make a throwaway certificate");
  const before = seen.length;
  const r = await call(`https://127.0.0.1:${httpsPort}/tls`);
  assert.equal(r.ok, false);
  assert.equal(r.reason, "tls", r.message);
  assert.equal(r.kind, "transport");
  assert.equal(r.ambiguous, false);
  assert.ok(!r.message.includes(TOKEN));
  assert.equal(seen.length, before, "the fake server never received the request (handshake refused first)");
});

test("Moodle L2: a redirect is refused and never followed", async () => {
  const r = await call(`http://127.0.0.1:${httpPort}/redirect`);
  assert.equal(r.ok, false);
  assert.equal(r.reason, "redirect");
  assert.equal(r.httpStatus, 302);
  assert.equal(seen.filter((s) => s.url.includes("elsewhere")).length, 0);
});

test("Moodle L2: HTTP 403 with no content is reported as web services / REST disabled", async () => {
  const r = await call(`http://127.0.0.1:${httpPort}/wsoff`);
  assert.equal(r.ok, false);
  assert.equal(r.reason, "webservices_disabled");
  assert.equal(r.kind, "config");
});

test("Moodle L2: a network timeout fails as 'timeout' after the configured seconds", async () => {
  const started = Date.now();
  const r = await call(`http://127.0.0.1:${httpPort}/hang`, 2);
  assert.equal(r.ok, false);
  assert.equal(r.reason, "timeout");
  assert.ok(Date.now() - started < 10000);
});

test("Moodle L2: valid answer over real cURL — form-encoded POST, token only in the body, identity read", async () => {
  const before = seen.length;
  const r = await call(`http://127.0.0.1:${httpPort}/ok`);
  assert.equal(r.ok, true);
  assert.equal(r.result.username, "ws_lookup");
  assert.equal(r.result.userId, 77);
  const q = seen[before];
  assert.equal(q.url, "/ok/webservice/rest/server.php");
  assert.match(q.body, /wstoken=/);
});

test("Moodle L2: the browser code never calls Moodle directly (no REST path, no wstoken in src/)", () => {
  const hits = [];
  const walk = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else if (/\.(tsx?|jsx?)$/.test(e.name)) {
        const src = fs.readFileSync(p, "utf8");
        if (/webservice\/rest|wstoken|wsfunction|moodlewsrestformat/i.test(src)) hits.push(path.relative(path.join(__dirname, ".."), p));
      }
    }
  };
  walk(path.join(__dirname, "..", "src"));
  assert.deepEqual(hits, []);
});
