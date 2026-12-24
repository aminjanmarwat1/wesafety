const fs = require("node:fs");
const path = require("node:path");
const source =
  "C:/Users/AMINJA~1/AppData/Local/Temp/claude/c--xampp-htdocs-nexus-tst-loyalty-main/d404e7c7-a4fe-49ce-835c-788e25169f83/scratchpad/drive/apilearnerportal.mjs";
const target = path.join(__dirname, "suites", "apilearnerportal.mjs");
if (fs.existsSync(target)) throw new Error("Preserve existing override; inspect before replacing.");
const text = fs.readFileSync(source, "utf8");
const old =
  'ok(r.status === 200 && r.data.length === 0, "no completed course → no certificates (none invented)", r.data);';
if (!text.includes(old)) throw new Error("Expected old authority assertion not found.");
fs.writeFileSync(
  target,
  text.replace(
    old,
    'ok(r.status === 503 && r.json?.code === "lms_certificates_unavailable" && r.data === undefined, "certificate authority unavailable; local records are not provider-confirmed credentials", r.json);',
  ),
);
console.log("Created reviewed local override; original fixture untouched.");
