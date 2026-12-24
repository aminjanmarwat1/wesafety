-- Forward-only announcement publishing. Plain text; no email fan-out or test data.
CREATE TABLE IF NOT EXISTS announcements (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  title VARCHAR(160) NOT NULL,
  body TEXT NOT NULL,
  audience ENUM('all','admin','sales_agent','affiliate','student') NOT NULL DEFAULT 'all',
  status ENUM('draft','published','archived') NOT NULL DEFAULT 'draft',
  created_by BIGINT UNSIGNED NOT NULL,
  updated_by BIGINT UNSIGNED NOT NULL,
  published_at DATETIME NULL,
  created_at DATETIME NOT NULL,
  updated_at DATETIME NOT NULL,
  PRIMARY KEY (id),
  KEY idx_announcements_feed (status, audience, published_at, id),
  CONSTRAINT fk_announcements_creator FOREIGN KEY (created_by) REFERENCES users(id),
  CONSTRAINT fk_announcements_editor FOREIGN KEY (updated_by) REFERENCES users(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT IGNORE INTO permissions (module, action, name, description) VALUES
 ('announcements','view','announcements.view','View announcement drafts and publication history'),
 ('announcements','create','announcements.create','Create and publish announcements'),
 ('announcements','edit','announcements.edit','Edit and archive announcements');
-- Existing grants are preserved. Only the existing Admin role receives default publishing grants.
INSERT IGNORE INTO role_permissions (role_id, permission_id)
 SELECT r.id,p.id FROM roles r JOIN permissions p ON p.module='announcements' WHERE r.slug='admin';
