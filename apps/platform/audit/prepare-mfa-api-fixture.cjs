const fs = require("node:fs");
let s = fs.readFileSync("audit/suites/apiannouncements.mjs", "utf8");
s = s.slice(0, s.indexOf("const sa = await login"));
s = s.replace(
  "return { status: response.status, ...json };",
  "return { status: response.status, headers: Object.fromEntries(response.headers), cookies: response.headers.getSetCookie(), ...json };",
);
fs.writeFileSync("audit/suites/apimfa.mjs", s);
