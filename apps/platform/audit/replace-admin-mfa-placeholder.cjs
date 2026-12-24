const fs = require("node:fs");
const p = "src/components/admin/profile/SecuritySection.tsx";
let s = fs.readFileSync(p, "utf8");
const begin = s.indexOf(
  '        <div className="rounded-lg border border-dashed border-border-strong p-4">',
);
const end = s.indexOf('\n        <div>\n          <div className="mb-3', begin);
if (begin < 0 || end < 0) throw new Error("Expected MFA placeholder missing");
s = s.slice(0, begin) + "        <MfaSettings />\n" + s.slice(end);
s = s.replace("  ShieldOff,\n", "");
s = s.replace(
  'import { useState } from "react";',
  'import { useState } from "react";\nimport { MfaSettings } from "@/components/account/MfaSettings";',
);
fs.writeFileSync(p, s);
