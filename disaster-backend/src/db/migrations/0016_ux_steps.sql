CREATE TABLE IF NOT EXISTS `ux_steps` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`device_id` text NOT NULL,
	`fisherman_id` text,
	`session` text NOT NULL,
	`step` text NOT NULL,
	`screen` text DEFAULT '' NOT NULL,
	`detail` text DEFAULT '' NOT NULL,
	`at_ms` integer NOT NULL,
	`created_at` text DEFAULT (datetime('now')) NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `ux_steps_device_time` ON `ux_steps` (`device_id`,`at_ms`);
