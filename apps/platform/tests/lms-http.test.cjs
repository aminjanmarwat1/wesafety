const test = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");
const net = require("node:net");
const path = require("node:path");
const { execFile } = require("node:child_process");

// LmsHttp ambiguity classification against a loopback fake server (mocked integration test — no
// real LMS). Ambiguous = a state-changing request that may have been applied without confirmation.
const SECRET = "fixture-lms-key-0123456789";
const sockets = new Set();
const server = http.createServer((req, res) => {
  const reply = (status, body, type = "application/json") => {
    res.writeHead(status, { "Content-Type": type });
    res.end(typeof body === "string" ? body : JSON.stringify(body));
  };
  req.resume();
  req.on("end", () => {
    switch (req.url) {
      case "/hang":
        return; // never answers: the client times out after sending
      case "/503":
        return reply(503, { message: "Upstream unavailable" });
      case "/429":
        return reply(429, { message: "Too many requests" });
      case "/400":
        return reply(400, { message: "Course closed" });
      case "/nonjson":
        return reply(200, "<html>ok</html>", "text/html");
      case "/secret500":
        return reply(500, { message: `bad token ${SECRET}` });
      default:
        return reply(200, { enrollment: { id: "E1", status: "active" } });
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
  // A port with nothing listening: connection refused before anything is sent.
  const probe = net.createServer();
  await new Promise((r) => probe.listen(0, "127.0.0.1", r));
  closedPort = probe.address().port;
  await new Promise((r) => probe.close(r));
});
test.after(async () => {
  for (const s of sockets) s.destroy();
  await new Promise((r) => server.close(r));
});

function call(method, p, usePort = port) {
  return new Promise((resolve, reject) =>
    execFile(
      process.env.TEST_PHP || "C:\\xampp\\php\\php.exe",
      [path.join(__dirname, "lms-http-fixture.php"), String(usePort), method, p, SECRET],
      { timeout: 15000 },
      (error, stdout) => (error ? reject(error) : resolve(JSON.parse(stdout))),
    ),
  );
}

test("confirmed answer passes through", async () => {
  const r = await call("POST", "/ok");
  assert.equal(r.ok, true);
  assert.equal(r.body.enrollment.status, "active");
});
test("POST timeout after sending is ambiguous; GET timeout is not", async () => {
  assert.equal((await call("POST", "/hang")).ambiguous, true);
  assert.equal((await call("GET", "/hang")).ambiguous, false);
});
test("5xx on a POST is ambiguous; 4xx and rate limits are definite", async () => {
  assert.equal((await call("POST", "/503")).ambiguous, true);
  assert.equal((await call("POST", "/429")).ambiguous, false);
  assert.equal((await call("POST", "/400")).ambiguous, false);
  assert.equal((await call("GET", "/503")).ambiguous, false);
});
test("connection refused before sending is definite", async () => {
  const r = await call("POST", "/ok", closedPort);
  assert.equal(r.ok, false);
  assert.equal(r.ambiguous, false);
});
test("non-JSON answer to a POST is ambiguous, to a GET is not", async () => {
  assert.equal((await call("POST", "/nonjson")).ambiguous, true);
  assert.equal((await call("GET", "/nonjson")).ambiguous, false);
});
test("the API key never appears in an error message", async () => {
  const r = await call("POST", "/secret500");
  assert.equal(r.ok, false);
  assert.ok(!r.message.includes(SECRET), r.message);
  assert.match(r.message, /\[redacted\]/);
});
