CREATE TABLE `culture_audit` (
	`id` text PRIMARY KEY NOT NULL,
	`owner` text NOT NULL,
	`project` text DEFAULT '' NOT NULL,
	`action` text NOT NULL,
	`actor` text NOT NULL,
	`at` text NOT NULL,
	`detail` text DEFAULT '' NOT NULL
);
--> statement-breakpoint
CREATE TABLE `culture_evidence` (
	`id` text PRIMARY KEY NOT NULL,
	`owner` text NOT NULL,
	`project` text NOT NULL,
	`filename` text NOT NULL,
	`bucket_key` text NOT NULL,
	`size` integer NOT NULL,
	`created_at` text NOT NULL,
	`archived` integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE `culture_instruments` (
	`key` text PRIMARY KEY NOT NULL,
	`hash` text NOT NULL,
	`data` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `culture_responses` (
	`owner` text NOT NULL,
	`project` text NOT NULL,
	`id` text NOT NULL,
	`kind` text NOT NULL,
	`role` text NOT NULL,
	`month` text DEFAULT '' NOT NULL,
	`data` text NOT NULL,
	`created_at` text NOT NULL,
	PRIMARY KEY(`owner`, `project`, `id`)
);
--> statement-breakpoint
CREATE TABLE `culture_tickets` (
	`hash` text PRIMARY KEY NOT NULL,
	`owner` text NOT NULL,
	`project` text NOT NULL,
	`kind` text NOT NULL,
	`role` text NOT NULL,
	`month` text DEFAULT '' NOT NULL,
	`expires` text NOT NULL,
	`used_at` text,
	`bank_version` text NOT NULL,
	`instrument_hash` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `culture_workspace` (
	`owner` text PRIMARY KEY NOT NULL,
	`revision` integer DEFAULT 0 NOT NULL,
	`bucket_key` text DEFAULT '' NOT NULL,
	`updated_at` text DEFAULT '' NOT NULL
);
