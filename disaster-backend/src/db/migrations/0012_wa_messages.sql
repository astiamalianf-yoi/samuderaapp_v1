CREATE TABLE IF NOT EXISTS `wa_messages` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`direction` text NOT NULL,
	`kind` text NOT NULL,
	`channel` text NOT NULL,
	`beach` text,
	`level` text,
	`who` text,
	`created_at` text DEFAULT (datetime('now')) NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `wa_messages_time` ON `wa_messages` (`created_at`);
