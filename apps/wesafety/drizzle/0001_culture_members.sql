CREATE TABLE `culture_members` (
 `owner` text NOT NULL,
 `project` text NOT NULL,
 `email` text NOT NULL,
 `role` text NOT NULL,
 `active` integer DEFAULT 1 NOT NULL,
 PRIMARY KEY (`owner`,`project`,`email`)
);
--> statement-breakpoint
CREATE TABLE `culture_participants` (
 `owner` text NOT NULL,
 `project` text NOT NULL,
 `wave` text NOT NULL,
 `participant_hash` text NOT NULL,
 `response_id` text NOT NULL,
 PRIMARY KEY (`owner`,`project`,`wave`,`participant_hash`)
);
