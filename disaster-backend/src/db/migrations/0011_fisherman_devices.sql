CREATE TABLE IF NOT EXISTS `fisherman_devices` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`fisherman_id` text NOT NULL,
	`token_hash` text NOT NULL,
	`created_at` text DEFAULT (datetime('now')) NOT NULL,
	FOREIGN KEY (`fisherman_id`) REFERENCES `fishermen`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `fisherman_devices_token` ON `fisherman_devices` (`token_hash`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `fisherman_devices_fisherman` ON `fisherman_devices` (`fisherman_id`);
