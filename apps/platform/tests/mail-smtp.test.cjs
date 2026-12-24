const test = require("node:test");
const assert = require("node:assert/strict");
const net = require("node:net");
const { execFile } = require("node:child_process");
const path = require("node:path");

test("isolated mail, authentication, notification, and business transaction regressions", async () => {
  const output = await new Promise((resolve, reject) =>
    execFile(
      process.env.TEST_PHP || "C:\\xampp\\php\\php.exe",
      [path.join(__dirname, "mail-hardening.test.php")],
      { timeout: 15000 },
      (error, stdout) => (error ? reject(error) : resolve(stdout)),
    ),
  );
  assert.match(output, /21 isolated mail\/auth\/notification\/transaction scenarios passed/);
});

async function smtp(mode) {
  const sockets = new Set();
  let accepted = 0;
  const server = net.createServer((socket) => {
    sockets.add(socket);
    socket.on("error", () => {});
    socket.on("close", () => sockets.delete(socket));
    if (mode === "timeout") return; // No greeting: definitively before DATA.
    socket.write("220 fixture ESMTP\r\n");
    let buffer = "",
      data = false,
      auth = 0;
    socket.on("data", (chunk) => {
      buffer += chunk;
      while (buffer.includes("\r\n")) {
        const end = buffer.indexOf("\r\n");
        const line = buffer.slice(0, end);
        buffer = buffer.slice(end + 2);
        if (data) {
          if (line === ".") {
            data = false;
            accepted++;
            if (mode === "lost-reply") socket.destroy();
            else socket.write("250 queued\r\n");
          }
        } else if (auth) {
          socket.write(
            auth++ === 1
              ? "334 UGFzc3dvcmQ6\r\n"
              : "535 fixture rejects isolated-fixture-secret\r\n",
          );
          if (auth === 3) auth = 0;
        } else if (/^EHLO|^HELO/.test(line)) socket.write("250-fixture\r\n250 AUTH LOGIN\r\n");
        else if (/^AUTH LOGIN/.test(line)) {
          auth = 1;
          socket.write("334 VXNlcm5hbWU6\r\n");
        } else if (line === "DATA") {
          data = true;
          socket.write("354 end with dot\r\n");
        } else if (line === "QUIT") socket.end("221 bye\r\n");
        else socket.write("250 OK\r\n");
      }
    });
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    const stdout = await new Promise((resolve, reject) =>
      execFile(
        process.env.TEST_PHP || "C:\\xampp\\php\\php.exe",
        [
          path.join(__dirname, "smtp-fixture.php"),
          String(server.address().port),
          mode === "auth" ? "auth" : "no-auth",
        ],
        { timeout: 15000 },
        (error, output) => (error ? reject(error) : resolve(output)),
      ),
    );
    assert.ok(!stdout.includes("isolated-fixture-secret"));
    assert.ok(!stdout.includes("isolated-fixture-user"));
    return { result: JSON.parse(stdout), accepted };
  } finally {
    for (const socket of sockets) socket.destroy();
    await new Promise((resolve) => server.close(resolve));
  }
}

test("local fake SMTP accepts a message with a stable Message-ID", async () => {
  const { result, accepted } = await smtp("success");
  assert.equal(result.ok, true);
  assert.equal(result.messageId, "<fixture-id@portal.invalid>");
  assert.equal(accepted, 1);
});
test("SMTP authentication failure returns redacted safe diagnostics", async () => {
  const { result, accepted } = await smtp("auth");
  assert.equal(result.category, "auth");
  assert.equal(accepted, 0);
});
test("SMTP timeout before DATA remains retryable", async () => {
  const { result, accepted } = await smtp("timeout");
  assert.equal(result.ok, false);
  assert.equal(result.permanent, false);
  assert.equal(accepted, 0);
});
test("server acceptance followed by lost reply requires review, no automatic resend", async () => {
  const { result, accepted } = await smtp("lost-reply");
  assert.equal(accepted, 1);
  assert.equal(result.category, "delivery_unknown");
  assert.equal(result.permanent, true);
});
