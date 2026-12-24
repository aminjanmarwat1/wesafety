// Observe only the known isolated frontend; do not sign in or write records.
const { chromium } = require(process.env.AUDIT_PLAYWRIGHT);
(async () => {
  const browser = await chromium.launch({ channel: "msedge", headless: true });
  try {
    const page = await browser.newPage();
    page.on("console", (m) => {
      if (m.type() === "error") console.log("console:", m.text());
    });
    page.on("pageerror", (e) => console.log("pageerror:", e.message));
    page.on("requestfailed", (r) => console.log("requestfailed:", r.url(), r.failure()));
    page.on("response", (r) => {
      if (new URL(r.url()).pathname.startsWith("/api/"))
        console.log("api:", r.status(), new URL(r.url()).pathname);
    });
    try {
      await page.goto("http://localhost:2027/login", { waitUntil: "networkidle", timeout: 30000 });
    } catch (e) {
      console.log("navigation:", e.message);
    }
    console.log("url:", page.url());
    console.log("body:", (await page.locator("body").innerText()).slice(0, 900));
    console.log(
      "scripts:",
      await page.locator("script[src]").evaluateAll((items) => items.map((i) => i.src)),
    );
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e.message);
  process.exitCode = 1;
});
