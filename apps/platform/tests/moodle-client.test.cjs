const test = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");
const net = require("node:net");
const path = require("node:path");
const { execFile } = require("node:child_process");

// Stage L1 — MoodleClient against a loopback FAKE Moodle REST server (mocks only; no real Moodle, no database).
// The fake answers like Moodle: errors are HTTP 200 + JSON {exception, errorcode, message[, debuginfo]}.
const TOKEN = "fixtureMoodleToken0123456789abcdef";
const BAD = "wrongMoodleToken0123456789abcdef00";
const requests = [];
const sockets = new Set();
const SITE_INFO = {
  sitename: "Fake TST LMS",
  username: "integration.account",
  userid: 42,
  release: "5.0.2 (Build: 20250811)",
  version: "2025041402",
  functions: [
    { name: "core_webservice_get_site_info", version: "2025041400" },
    { name: "core_user_get_users_by_field", version: "2025041400" },
  ],
};
const server = http.createServer((req, res) => {
  const chunks = [];
  req.on("data", (c) => chunks.push(c));
  req.on("end", () => {
    const raw = Buffer.concat(chunks).toString("utf8");
    const form = new URLSearchParams(raw);
    const prefix = "/" + (req.url.split("/")[1] || "");
    requests.push({ method: req.method, url: req.url, type: req.headers["content-type"], raw, form });
    const json = (body, status = 200) => {
      res.writeHead(status, { "Content-Type": "application/json" });
      res.end(typeof body === "string" ? body : JSON.stringify(body));
    };
    if (form.get("wstoken") !== TOKEN && prefix === "/ok") {
      return json({ exception: "moodle_exception", errorcode: "invalidtoken", message: "Invalid token - token not found" });
    }
    switch (prefix) {
      case "/ok":
        return form.get("wsfunction") === "core_webservice_get_site_info" ? json(SITE_INFO) : json([{ id: 7 }]);
      case "/nopermission":
        return json({ exception: "required_capability_exception", errorcode: "nopermissions", message: "Sorry, but you do not currently have permissions to do that (View user details)." });
      case "/debug":
        return json({
          exception: "invalid_parameter_exception",
          errorcode: "invalidparameter",
          message: `Invalid parameter value detected for learner.one@example.test (token ${form.get("wstoken")})`,
          debuginfo: `SECRET-DEBUG stack trace with ${form.get("wstoken")}`,
        });
      case "/hang":
        return; // never answers: the client times out after sending
      case "/html":
        res.writeHead(200, { "Content-Type": "text/html" });
        return res.end("<html><body>Log in to the site</body></html>");
      case "/500":
        return json({ message: "Upstream failure" }, 503);
      case "/404":
        return json({ message: "Not found" }, 404);
      case "/null":
        return json("null");
      case "/big":
        res.writeHead(200, { "Content-Type": "application/json" });
        return res.end('{"pad":"' + "x".repeat(2_100_000) + '"}');
      default:
        return json({}, 500);
    }
  });
});
server.on("connection", (s) => {
  sockets.add(s);
  s.on("close", () => sockets.delete(s));
});

let port;
let closedPort;
test.before(async () => {
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  port = server.address().port;
  const probe = net.createServer();
  await new Promise((r) => probe.listen(0, "127.0.0.1", r));
  closedPort = probe.address().port;
  await new Promise((r) => probe.close(r));
});
test.after(async () => {
  for (const s of sockets) s.destroy();
  await new Promise((r) => server.close(r));
});

function call(prefix, fn, { token = TOKEN, params = {}, allowed, usePort } = {}) {
  const args = [path.join(__dirname, "moodle-client-fixture.php"), String(usePort ?? port), prefix, token, fn, JSON.stringify(params)];
  if (allowed) args.push(JSON.stringify(allowed));
  return new Promise((resolve, reject) =>
    execFile(process.env.TEST_PHP || "C:\\xampp\\php\\php.exe", args, { timeout: 20000 }, (error, stdout) =>
      error ? reject(new Error(stdout || error.message)) : resolve(JSON.parse(stdout)),
    ),
  );
}

test("Moodle: form-encoded POST with the token only in the body, nested parameters in PHP form notation", async () => {
  const before = requests.length;
  const r = await call("/ok", "core_enrol_get_enrolled_users", {
    params: { courseid: 12, options: [{ name: "userfields", value: "id" }, { name: "limitnumber", value: 50 }] },
  });
  assert.equal(r.ok, true);
  const q = requests[before];
  assert.equal(q.method, "POST");
  assert.equal(q.url, "/ok/webservice/rest/server.php", "no query string: the token never goes in a URL");
  assert.match(q.type, /^application\/x-www-form-urlencoded/);
  assert.equal(q.form.get("wstoken"), TOKEN);
  assert.equal(q.form.get("wsfunction"), "core_enrol_get_enrolled_users");
  assert.equal(q.form.get("moodlewsrestformat"), "json");
  assert.equal(q.form.get("courseid"), "12");
  assert.equal(q.form.get("options[0][name]"), "userfields");
  assert.equal(q.form.get("options[1][value]"), "50");
  assert.ok(!q.raw.trim().startsWith("{"), "not a JSON body");
});

test("Moodle: site info is normalised (release, version, function names; the account name and id are not kept)", async () => {
  const r = await call("/ok", "siteinfo");
  assert.equal(r.ok, true);
  assert.equal(r.result.release, "5.0.2 (Build: 20250811)");
  assert.equal(r.result.version, "2025041402");
  assert.deepEqual(r.result.functions, ["core_webservice_get_site_info", "core_user_get_users_by_field"]);
  assert.equal(r.result.username, undefined);
  assert.equal(r.result.userid, undefined);
  assert.equal(r.meta.httpStatus, 200);
});

test("Moodle: an error returned with HTTP 200 is a failure, classified by errorcode (invalid token = auth)", async () => {
  const r = await call("/ok", "siteinfo", { token: BAD });
  assert.equal(r.ok, false);
  assert.equal(r.kind, "auth");
  assert.equal(r.errorcode, "invalidtoken");
  assert.equal(r.httpStatus, 200);
  assert.equal(r.ambiguous, false);
  assert.equal(r.retryable, false, "an auth failure is never retried automatically");
  assert.ok(!r.message.includes(BAD));
  const p = await call("/nopermission", "siteinfo");
  assert.equal(p.kind, "config");
  assert.equal(p.errorcode, "nopermissions");
});

test("Moodle: debuginfo, the token (any encoding) and email addresses never reach the message", async () => {
  const r = await call("/debug", "core_user_get_users_by_field", { params: { field: "email", values: ["x"] } });
  assert.equal(r.ok, false);
  assert.equal(r.kind, "invalid");
  assert.ok(!r.message.includes("SECRET-DEBUG"), r.message);
  assert.ok(!r.message.includes(TOKEN), r.message);
  assert.ok(!r.message.includes("learner.one@example.test"), r.message);
  assert.match(r.message, /\[redacted\]/);
  assert.match(r.message, /\[email\]/);
});

test("Moodle: timeouts — a read is definite and retryable, a write is ambiguous", async () => {
  const read = await call("/hang", "siteinfo");
  assert.equal(read.ok, false);
  assert.equal(read.kind, "transport");
  assert.equal(read.ambiguous, false);
  assert.equal(read.retryable, true);
  const write = await call("/hang", "local_test_write", { allowed: ["local_test_write"] });
  assert.equal(write.ambiguous, true);
  assert.equal(write.retryable, false);
});

test("Moodle: connection refused before sending is definite and retryable", async () => {
  const r = await call("/ok", "siteinfo", { usePort: closedPort });
  assert.equal(r.kind, "transport");
  assert.equal(r.ambiguous, false);
  assert.equal(r.retryable, true);
});

test("Moodle: non-JSON, 5xx, 404, null and oversized answers are handled", async () => {
  const html = await call("/html", "siteinfo");
  assert.equal(html.kind, "response");
  assert.equal(html.ambiguous, false);
  assert.equal((await call("/html", "local_test_write", { allowed: ["local_test_write"] })).ambiguous, true);
  const s5 = await call("/500", "siteinfo");
  assert.equal(s5.kind, "remote");
  assert.equal(s5.ambiguous, false);
  assert.equal((await call("/500", "local_test_write", { allowed: ["local_test_write"] })).ambiguous, true);
  assert.equal((await call("/404", "siteinfo")).kind, "config");
  assert.equal((await call("/null", "core_course_get_courses")).kind, "response", "null is only a success for void functions");
  const big = await call("/big", "siteinfo");
  assert.equal(big.ok, false);
  assert.equal(big.kind, "transport");
});

test("Moodle: account-changing and enrolment functions are refused without sending anything", async () => {
  const before = requests.length;
  for (const fn of ["core_user_create_users", "core_user_update_users", "core_user_delete_users", "enrol_manual_enrol_users", "enrol_manual_unenrol_users"]) {
    const r = await call("/ok", fn, { allowed: [fn] });
    assert.equal(r.ok, false, fn);
    assert.equal(r.kind, "refused", fn);
  }
  const notAllowed = await call("/ok", "core_user_get_users_by_field", { allowed: ["core_webservice_get_site_info"] });
  assert.equal(notAllowed.kind, "refused");
  assert.equal(requests.length, before, "no request reached the fake Moodle");
});
