# PHPMailer (vendored)

The platform sends email over SMTP with [PHPMailer](https://github.com/PHPMailer/PHPMailer),
copied here unmodified so the API keeps deploying without Composer.

| | |
| --- | --- |
| Version | 7.1.1 |
| Source | https://github.com/PHPMailer/PHPMailer, tag `v7.1.1` (commit `1bc1716a507a65e039d4ac9d9adebbbd0d346e15`) |
| Files | `src/PHPMailer.php`, `src/SMTP.php`, `src/Exception.php` (only these three are needed) |
| Licence | LGPL 2.1 — see `LICENSE` |
| SHA-256 | PHPMailer.php `d2c9d0a0b06d00d472a6d238b4dcdd2d5fc9fac66ec73405db5a7a12d5e551c2` · SMTP.php `7b9d165c897518947bfcfb6436544c0b28cbf6b59ce4e32e1799b8e3b89bd421` · Exception.php `eeee4055f266e8370208f8cb6102f5fbf9085a1655ac2b89762ba6123289d580` |

Loaded by the autoloader in `api/bootstrap.php` (namespace `PHPMailer\PHPMailer`). The app only uses
the SMTP transport (`App\Services\Mail\SmtpTransport`), with certificate verification on.

**Updating:** download a newer release tag from the official repository, replace the three files and
`LICENSE`, update the table above (version, commit, hashes), then run the mail test suite
(`apimail.mjs`). Check the release notes for security fixes regularly.
