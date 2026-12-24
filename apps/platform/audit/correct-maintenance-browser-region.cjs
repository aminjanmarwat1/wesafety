const fs = require("node:fs");
const p = "audit/suites/stmaintenance-db.mjs";
let s = fs.readFileSync(p, "utf8");
s = s.replaceAll(
  '.locator("#ps-maintenance-card")',
  '.getByRole("region", { name: "System Maintenance", exact: true })',
);
fs.writeFileSync(p, s);
