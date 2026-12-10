CREATE UNIQUE INDEX IF NOT EXISTS `bmkg_warning_log_first_seen_list` ON `bmkg_warning_log` (`kind`, `cap_id`) WHERE `kind` = 'first_seen_list';
