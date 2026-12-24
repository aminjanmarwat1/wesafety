const fs = require("node:fs");
const path = "audit/IMPLEMENTATION_ACCEPTANCE_MATRIX.md";
const routes = JSON.parse(fs.readFileSync("audit/application-routes.json", "utf8"));
let text = fs.readFileSync(path, "utf8");
text = text
  .split(/\r?\n/)
  .map((line) => {
    const m = line.match(/^\| ROUTE-(\d+) \|/);
    if (!m) return line;
    const cells = line.split(" | ");
    cells[4] = routes[Number(m[1]) - 1].endpoints
      .map((e) => `${e.method} ${e.endpoint}`)
      .join(", ")
      .replaceAll("|", "\\|");
    cells[5] = "Source dependency inventory only; role/owner API gate required";
    return cells.join(" | ");
  })
  .join("\n");
fs.writeFileSync(path, text);
