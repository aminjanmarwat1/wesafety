-- Forward-only optional notification scheduling; no historical email is generated.
CREATE TABLE notification_email_events (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
    uuid CHAR(36) NOT NULL,
    event_key VARCHAR(191) NOT NULL,
    user_id BIGINT UNSIGNED NOT NULL,
    template VARCHAR(60) NOT NULL,
    params JSON NULL,
    status ENUM('pending','queued','suppressed') NOT NULL DEFAULT 'pending',
    reason VARCHAR(60) NULL,
    next_attempt_at DATETIME NOT NULL,
    created_at DATETIME NOT NULL,
    processed_at DATETIME NULL,
    UNIQUE KEY uq_notification_email_event (event_key),
    KEY idx_notification_email_due (status,next_attempt_at,user_id),
    CONSTRAINT fk_notification_email_user FOREIGN KEY (user_id) REFERENCES users(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
