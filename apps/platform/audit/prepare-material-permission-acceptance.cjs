const fs = require("node:fs");
const p = "audit/suites/apitest.mjs";
let s = fs.readFileSync(p, "utf8");
if (!s.includes("=== 115")) throw new Error("Expected announcement fixture missing");
s = s.replaceAll("=== 115", "=== 118");
s = s.replaceAll(
  '["announcements.view", "announcements.create", "announcements.edit"]',
  '["announcements.view", "announcements.create", "announcements.edit", "materials.view", "materials.create", "materials.edit"]',
);
fs.writeFileSync(p, s);
