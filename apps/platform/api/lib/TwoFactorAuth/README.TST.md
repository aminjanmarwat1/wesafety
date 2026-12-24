# Pinned TOTP dependency

RobThree/TwoFactorAuth v3.0.3, MIT license retained in LICENSE. Unmodified upstream files and official raw URLs/SHA-256 hashes are in provenance.json. Review vectors: audit/totp-vector-review.php and its retained log. This is source review and local validation, not a security certification.

PHP 8.2 or newer is required for MFA. No Composer production dependency, remote QR provider or time provider is installed. Only the TOTP implementation, algorithm enum, exception, secure random/local clock providers and QR interface are included. TST provides a QR-disabled adapter and manual enrollment. Do not call the library's external time-check helper or assume an omitted provider is available.

Use a separately generated server-side MFA_ENCRYPTION_KEY (base64 of 32 random bytes), HTTPS and synchronized system time. Preserve the key securely with encrypted database backups; losing or rotating it without a reviewed recovery plan prevents authenticator secret decryption. Recovery codes remain independently hashed. Never use the disposable test key in deployment.
