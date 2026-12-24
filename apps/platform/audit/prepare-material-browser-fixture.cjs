const fs = require("node:fs");
let s = fs.readFileSync("audit/suites/stannouncements-db.mjs", "utf8");
s = s.slice(0, s.indexOf("try {\n  const admin ="));
fs.writeFileSync("audit/suites/stmaterials-db.mjs", s);
