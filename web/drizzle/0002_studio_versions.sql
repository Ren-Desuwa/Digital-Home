CREATE TABLE `studio_versions` (
	`id` text PRIMARY KEY NOT NULL,
	`household_id` text NOT NULL,
	`saved_at` integer NOT NULL,
	`data` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX `studio_versions_household_saved` ON `studio_versions` (`household_id`,`saved_at`);
