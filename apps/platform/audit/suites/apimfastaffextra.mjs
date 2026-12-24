import { saRecovery } from "./apimfastaff.mjs";
import { execFileSync } from "node:child_process";
process.stdout.write(
  execFileSync(
    "C:/xampp/php/php.exe",
    ["C:/xampp/htdocs/nexus-tst-loyalty-main/audit/staff-mfa-recovery-checks.php"],
    { input: JSON.stringify({ codes: saRecovery }) + "\n", encoding: "utf8", timeout: 30000 },
  ),
);
