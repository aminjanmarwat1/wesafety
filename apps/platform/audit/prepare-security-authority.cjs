const fs = require("node:fs");
const path = require("node:path");
const source =
  "C:/Users/AMINJA~1/AppData/Local/Temp/claude/c--xampp-htdocs-nexus-tst-loyalty-main/d404e7c7-a4fe-49ce-835c-788e25169f83/scratchpad/drive/apisecurity.mjs";
const target = path.join(__dirname, "suites/apisecurity.mjs");
if (fs.existsSync(target)) throw new Error("Existing override must be preserved");
const original = fs.readFileSync(source, "utf8");
const expected = "r.status === 200 && !body.includes(mAliOrder) && !body.includes(mAliEnr)";
if (!original.includes(expected)) throw new Error("Expected stale assertion missing");
fs.writeFileSync(
  target,
  original.replace(
    expected,
    '(p === "certificates" ? r.status === 503 && r.json?.code === "lms_certificates_unavailable" && r.data === undefined : r.status === 200) && !body.includes(mAliOrder) && !body.includes(mAliEnr)',
  ),
);
