const fs = require("node:fs");
let body = fs.readFileSync("audit/mfa-crypto-review.php", "utf8");
body = body.replace(
  "require __DIR__.'/drafts/MfaCrypto.php.txt';",
  "require dirname(__DIR__).'/api/app/Services/MfaCrypto.php';",
);
body = body.replace(
  "offline MFA encryption review checks passed",
  "MFA encryption regression checks passed",
);
fs.writeFileSync("tests/mfa-encryption.test.php", body);
