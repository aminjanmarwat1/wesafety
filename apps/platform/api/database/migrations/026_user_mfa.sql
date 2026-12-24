-- Opt-in authenticator enrollment. No default secrets, recovery codes or enabled accounts.
CREATE TABLE user_mfa (
 user_id BIGINT UNSIGNED NOT NULL PRIMARY KEY,
 secret_cipher TEXT NULL,
 pending_cipher TEXT NULL,
 pending_expires_at DATETIME NULL,
 enabled_at DATETIME NULL,
 last_time_slice BIGINT UNSIGNED NULL,
 recovery_hashes JSON NOT NULL,
 updated_at DATETIME NOT NULL,
 CONSTRAINT fk_user_mfa_owner FOREIGN KEY (user_id) REFERENCES users(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
