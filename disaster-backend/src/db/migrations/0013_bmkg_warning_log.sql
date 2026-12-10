CREATE TABLE IF NOT EXISTS `bmkg_warning_log` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`kind` text NOT NULL,
	`cap_id` text,
	`event` text,
	`sent_at` text,
	`effective_at` text,
	`expires_at` text,
	`areas` text,
	`beaches` text,
	`url` text,
	`created_at` text DEFAULT (datetime('now')) NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `bmkg_warning_log_first_seen` ON `bmkg_warning_log` (`kind`, `cap_id`) WHERE `kind` = 'first_seen';
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `bmkg_warning_log_time` ON `bmkg_warning_log` (`created_at`);
