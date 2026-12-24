const fs = require("node:fs");
const p = "api/database/seeds/DatabaseSeeder.php";
let s = fs.readFileSync(p, "utf8");
const before = "'admin' => ['announcements' => 'vce',";
if (!s.includes(before)) throw new Error("Expected default grant missing");
s = s.replace(before, "'admin' => ['materials' => 'vce', 'announcements' => 'vce',");
fs.writeFileSync(p, s);
