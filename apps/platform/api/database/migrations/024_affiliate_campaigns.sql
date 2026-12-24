-- Extend existing campaigns and affiliate_links.campaign_id from migration 002.
-- Existing rows, schedules, budgets, platform campaigns and link assignments are preserved.
ALTER TABLE campaigns ADD COLUMN description TEXT NULL AFTER name;
