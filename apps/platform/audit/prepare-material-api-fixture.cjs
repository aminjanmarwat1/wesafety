const fs = require("node:fs");
let s = fs.readFileSync("audit/suites/apiannouncements.mjs", "utf8");
s = s.slice(0, s.indexOf("const sa = await login"));
s = s.replace(
  "const json = await response.json();\n      return { status: response.status, ...json };",
  'if (!(response.headers.get("content-type") ?? "").includes("application/json")) return { status: response.status, bytes: Buffer.from(await response.arrayBuffer()), headers: Object.fromEntries(response.headers) };\n      const json = await response.json();\n      return { status: response.status, ...json };',
);
fs.writeFileSync("audit/suites/apimaterials.mjs", s);
