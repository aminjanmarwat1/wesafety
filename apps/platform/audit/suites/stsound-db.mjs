import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
const { chromium } = await import(process.env.AUDIT_PLAYWRIGHT);
if (
  process.env.TEST_DB !== "tst_partner_platform_test" ||
  process.env.BASE !== "http://localhost:2027" ||
  process.env.API !== "http://127.0.0.1:8001"
)
  throw new Error("Guarded isolated browser runner required");
process.env.DB_DATABASE = "tst_partner_platform_test";
let passed = 0;
const check = (value, name) => {
  assert.ok(value, name);
  passed++;
  console.log("PASS " + name);
};
const fixture = (...args) =>
  execFileSync(
    "C:/xampp/php/php.exe",
    ["C:/xampp/htdocs/nexus-tst-loyalty-main/audit/sound-fixture.php", ...args],
    { encoding: "utf8", timeout: 60000 },
  );
const preferences = () =>
  JSON.parse(
    execFileSync(
      "C:/xampp/mysql/bin/mysql.exe",
      [
        "--protocol=TCP",
        "--host=127.0.0.1",
        "--port=3306",
        "--user=root",
        "--batch",
        "--skip-column-names",
        "tst_partner_platform_test",
        "-e",
        "SELECT p.preferences FROM notification_preferences p JOIN users u ON u.id=p.user_id WHERE u.email='manager@tstpartner.com'",
      ],
      { encoding: "utf8" },
    ).trim(),
  );
const browser = await chromium.launch({ channel: "msedge", headless: true });
try {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  // Records what the real audio engine asks Web Audio to do; audibility itself is not claimed.
  await context.addInitScript(() => {
    window.__audio = [];
    class RecordingContext {
      constructor() {
        this.state = "suspended";
        this.currentTime = 0;
        this.destination = {};
        window.__audio.push("create");
      }
      resume() {
        this.state = "running";
        window.__audio.push("resume");
        return Promise.resolve();
      }
      close() {
        window.__audio.push("close");
        return Promise.resolve();
      }
      createOscillator() {
        return {
          type: "",
          frequency: { setValueAtTime() {} },
          connect: (node) => node,
          start: () => window.__audio.push("start"),
          stop() {},
        };
      }
      createGain() {
        return {
          gain: { setValueAtTime() {}, exponentialRampToValueAtTime() {} },
          connect: (node) => node,
        };
      }
    }
    window.AudioContext = RecordingContext;
  });
  const page = await context.newPage();
  page.setDefaultTimeout(30000);
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const tones = () => page.evaluate(() => window.__audio.filter((c) => c === "start").length);
  // Wait for the next real summary poll: a focus event triggers TanStack Query's refetch, and the
  // one-minute interval is the fallback.
  const nextPoll = async () => {
    const response = page.waitForResponse(
      (r) => r.url().includes("/api/notifications/unread-count"),
      {
        timeout: 75000,
      },
    );
    await page.evaluate(() => {
      window.dispatchEvent(new Event("visibilitychange"));
      window.dispatchEvent(new Event("focus"));
    });
    await response;
    await page.waitForTimeout(400);
  };

  await page.goto(process.env.BASE + "/login", { waitUntil: "networkidle", timeout: 120000 });
  await page.fill("#login-email", "manager@tstpartner.com");
  await page.fill("#login-password", "Manager@123");
  await page.getByRole("button", { name: /^Sign In/i }).click();
  await page.waitForURL(/\/admin/);
  await page.goto(process.env.BASE + "/admin/settings?section=notifications", {
    waitUntil: "networkidle",
    timeout: 120000,
  });
  const toggle = page.locator("#set-notif-sound");
  await toggle.waitFor();
  check(
    (await toggle.isEnabled()) && (await toggle.getAttribute("aria-checked")) === "false",
    "sound toggle is available and off for a new staff account",
  );
  await toggle.click();
  await page.getByRole("button", { name: /Save changes/i }).click();
  await page.getByText("Notification settings saved.", { exact: true }).waitFor();
  const saved = preferences();
  check(
    saved.sound === true && saved.soundVersion === 1,
    "sound consent persists in the disposable database",
  );
  await page.reload({ waitUntil: "networkidle" });
  check(
    (await page.locator("#set-notif-sound").getAttribute("aria-checked")) === "true",
    "saved sound preference survives reload",
  );
  await nextPoll(); // fresh baseline for this tab
  check((await tones()) === 0, "existing unread notifications do not play on load");
  await page.locator("main").click({ position: { x: 5, y: 5 } });
  check(
    (await page.evaluate(() => window.__audio.join(","))).startsWith("create,resume"),
    "audio is unlocked by a user gesture",
  );
  fixture("deliver", "first");
  await nextPoll();
  check((await tones()) === 1, "a new unread delivery plays one tone");
  await nextPoll();
  check((await tones()) === 1, "repeated polling does not replay");
  fixture("remark-oldest");
  await nextPoll();
  check((await tones()) === 1, "an older row marked unread stays silent");
  await page.locator("#set-notif-sound").click();
  await page.getByRole("button", { name: /Save changes/i }).click();
  await page.getByText("Notification settings saved.", { exact: true }).waitFor();
  check(preferences().sound === false, "sound opt-out persists");
  fixture("deliver", "after-opt-out");
  await nextPoll().catch(() => undefined); // the bell's poll continues; the sound observer is off
  check((await tones()) === 1, "no tone after opting out");
  check(
    await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
    "notification settings fit a 390px viewport",
  );
  check(errors.length === 0, "no browser page exceptions during the sound workflow");
  console.log(`${passed} passed, 0 failed`);
} finally {
  await browser.close();
}
