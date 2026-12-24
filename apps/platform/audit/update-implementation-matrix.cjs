const fs = require("node:fs");
const path = "audit/IMPLEMENTATION_ACCEPTANCE_MATRIX.md";
let text = fs.readFileSync(path, "utf8");
const routes = JSON.parse(fs.readFileSync("audit/application-routes.json", "utf8"));
text = text
  .split(/\r?\n/)
  .map((line) => {
    const match = line.match(/^\| ROUTE-(\d+) \|/);
    if (!match) return line;
    const cells = line.split(" | ");
    cells[4] = routes[Number(match[1]) - 1].endpoints
      .map((e) => `${e.method} ${e.endpoint}`)
      .join(", ")
      .replaceAll("|", "\\|");
    cells[5] = "Source dependency inventory only; role/owner API gate required";
    return cells.join(" | ");
  })
  .join("\n");
text = text.replace(
  "| CAMPAIGNS | Affiliate required campaign workflows | Complete owner-scoped vertical slice required | User confirmed required on 11 October; no current implementation claim | NOT_IMPLEMENTED |",
  "| CAMPAIGNS | Affiliate /affiliate/campaigns; group own links, edit status, search/date range | GET/POST/PUT /api/campaigns; existing campaigns and affiliate_links.campaign_id; session owner + CSRF | 22 API assertions PASS, including foreign owner/link rejection, genuine zeros, persisted membership and history; browser pending | IMPLEMENTED_UNVERIFIED for full browser acceptance |",
);
text = text.replace(
  "| MAINTENANCE | Super Admin enable/disable; recovery remains available | Persistent setting plus enforced server gate required | User confirmed required; no current implementation claim | NOT_IMPLEMENTED |",
  "| MAINTENANCE | Super Admin enable/disable; private recovery remains available | Persistent platform_settings; AuthMiddleware business gate; public registration gate | 24 API assertions PASS; 57 isolated policy cases PASS; real browser recovery pending | IMPLEMENTED_UNVERIFIED for complete browser acceptance |",
);
fs.writeFileSync(path, text);
