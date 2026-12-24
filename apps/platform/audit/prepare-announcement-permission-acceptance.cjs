const fs = require("node:fs");
const source =
  "C:/Users/Amin Jan Marwat/AppData/Local/Temp/claude/c--xampp-htdocs-nexus-tst-loyalty-main/d404e7c7-a4fe-49ce-835c-788e25169f83/scratchpad/drive/apitest.mjs";
const target = "audit/suites/apitest.mjs";
if (fs.existsSync(target)) throw new Error("Preserve existing override");
let body = fs.readFileSync(source, "utf8");
body = body.replace(
  "r.json.data.length === 112",
  'r.json.data.length === 115 && ["announcements.view", "announcements.create", "announcements.edit"].every(name => r.json.data.some(permission => permission.name === name))',
);
body = body.replace(
  "r.json.data.permissions.length === 112",
  'r.json.data.permissions.length === 115 && ["announcements.view", "announcements.create", "announcements.edit"].every(name => r.json.data.permissions.includes(name))',
);
if (body.includes("=== 112")) throw new Error("Stale assertion remains");
fs.writeFileSync(target, body);
