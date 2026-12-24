-- Protected, version-preserving marketing assets; no sample business content.
CREATE TABLE marketing_materials (
 id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
 title VARCHAR(160) NOT NULL,
 description TEXT NOT NULL,
 status ENUM('draft','published','archived') NOT NULL DEFAULT 'draft',
 stored_name VARCHAR(64) NOT NULL,
 mime VARCHAR(80) NOT NULL,
 size_bytes INT UNSIGNED NOT NULL,
 sha256 CHAR(64) NOT NULL,
 created_by BIGINT UNSIGNED NOT NULL,
 updated_by BIGINT UNSIGNED NOT NULL,
 created_at DATETIME NOT NULL,
 updated_at DATETIME NOT NULL,
 KEY idx_marketing_materials_feed (status,id),
 CONSTRAINT fk_marketing_materials_creator FOREIGN KEY (created_by) REFERENCES users(id),
 CONSTRAINT fk_marketing_materials_editor FOREIGN KEY (updated_by) REFERENCES users(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
INSERT IGNORE INTO permissions (module,action,name,description) VALUES
 ('materials','view','materials.view','View marketing asset drafts and history'),
 ('materials','create','materials.create','Upload and publish marketing assets'),
 ('materials','edit','materials.edit','Edit and archive marketing assets');
INSERT IGNORE INTO role_permissions (role_id,permission_id)
 SELECT r.id,p.id FROM roles r JOIN permissions p ON p.module='materials' WHERE r.slug='admin';
