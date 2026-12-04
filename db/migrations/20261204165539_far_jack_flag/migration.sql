CREATE TABLE `world_entries` (
	`id` text PRIMARY KEY,
	`campaign_id` text NOT NULL,
	`type` text NOT NULL,
	`title` text NOT NULL,
	`body` text DEFAULT '' NOT NULL,
	`gm_notes` text DEFAULT '' NOT NULL,
	`visibility` text DEFAULT 'private' NOT NULL,
	`quest_status` text,
	`session_date` text,
	`image_asset_id` text,
	`created_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	`updated_at` integer DEFAULT (unixepoch() * 1000) NOT NULL,
	CONSTRAINT `fk_world_entries_campaign_id_campaigns_id_fk` FOREIGN KEY (`campaign_id`) REFERENCES `campaigns`(`id`) ON DELETE CASCADE,
	CONSTRAINT `fk_world_entries_image_asset_id_assets_id_fk` FOREIGN KEY (`image_asset_id`) REFERENCES `assets`(`id`) ON DELETE SET NULL
);
--> statement-breakpoint
CREATE TABLE `world_entry_viewers` (
	`entry_id` text NOT NULL,
	`user_id` text NOT NULL,
	CONSTRAINT `fk_world_entry_viewers_entry_id_world_entries_id_fk` FOREIGN KEY (`entry_id`) REFERENCES `world_entries`(`id`) ON DELETE CASCADE,
	CONSTRAINT `fk_world_entry_viewers_user_id_users_id_fk` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE INDEX `world_entries_campaign_id_idx` ON `world_entries` (`campaign_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `world_entry_viewers_entry_user_idx` ON `world_entry_viewers` (`entry_id`,`user_id`);--> statement-breakpoint
CREATE INDEX `world_entry_viewers_user_idx` ON `world_entry_viewers` (`user_id`);