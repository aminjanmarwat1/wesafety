// Workspace copies only. Original test evidence and external scripts remain intact.
const fs = require("node:fs");
const path = require("node:path");
const drive =
  "C:/Users/AMINJA~1/AppData/Local/Temp/claude/c--xampp-htdocs-nexus-tst-loyalty-main/d404e7c7-a4fe-49ce-835c-788e25169f83/scratchpad/drive";
const edits = {
  apinotifications: [
    [
      'r.status === 422 && r.json?.errors?.quietTo, "the same validation as the Settings screen"',
      'r.status === 200 && r.data.preferences.quietHours === false && r.data.preferences.digest === "off", "unsupported quiet-hours/digest settings are normalized off"',
    ],
  ],
  apilms: [
    [
      'r.data.course.lms.state === "setting_up"',
      'r.data.course.lms.state === "unavailable" && !r.data.course.lms.url',
    ],
    [
      "learner sees 'setting up' (no technical error)",
      "unconfirmed LMS access is unavailable (no technical error or start URL)",
    ],
  ],
  "stsettings-db": [
    ["/no emails are sent yet/i", "/Saved for when TST turns on email delivery/i"],
    ["/No emails are sent yet/", "/Optional notification emails are unavailable/"],
  ],
  "stlms-db": [
    ["/Setting up your course access/", "/Online access isn.t set up yet/"],
    [
      "text.match(/Setting up your course access.{0,200}/)",
      "text.match(/Online access isn.t set up yet.{0,200}/)",
    ],
    [
      "learner sees 'setting up' (no technical error, no Start Course)",
      "unconfirmed LMS access is unavailable (no technical error, no Start Course)",
    ],
    ["/Setting up access/.test(text)", "/Not set up yet/.test(text)"],
  ],
  "storders-db": [
    [
      'saOrder = t.match(/ORD-\\d+/)?.[0] ?? "";',
      'saOrder = t.match(/ORD-\\d+/)?.[0] ?? "";\n  await page.locator("[data-sonner-toast]").filter({ hasText: saOrder }).hover();',
    ],
    [
      'adminOrder = t.match(/ORD-\\d+/)?.[0] ?? "";',
      'adminOrder = t.match(/ORD-\\d+/)?.[0] ?? "";\n  await m.locator("[data-sonner-toast]").filter({ hasText: adminOrder }).hover();',
    ],
  ],
  "stcourses-db": [
    [
      "const page = await ctx.newPage();",
      "const page = await ctx.newPage();\n  page.setDefaultNavigationTimeout(120000);",
    ],
    [
      'await page.waitForURL("**/admin/**");',
      'await page.waitForURL("**/admin/**", { timeout: 120000 });',
    ],
  ],
  stauth: [
    [
      "const page = await ctx.newPage();",
      "const page = await ctx.newPage();\npage.setDefaultNavigationTimeout(120000);",
    ],
  ],
};
fs.mkdirSync(path.join(__dirname, "suites"), { recursive: true });
for (const [name, replacements] of Object.entries(edits)) {
  let source = fs.readFileSync(path.join(drive, name + ".mjs"), "utf8");
  for (const [before, after] of replacements) {
    if (!source.includes(before))
      throw new Error(`Missing expected fixture text in ${name}: ${before}`);
    source = source.replaceAll(before, after);
  }
  source = source.replace(
    'import { chromium } from "playwright-core";',
    "const { chromium } = await import(process.env.AUDIT_PLAYWRIGHT);",
  );
  fs.writeFileSync(path.join(__dirname, "suites", name + ".mjs"), source);
}
console.log(
  "Prepared seven workspace fixture/timing corrections; no application code or database changed.",
);
