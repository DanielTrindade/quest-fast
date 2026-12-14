CREATE TABLE `group_items` (
	`id` text PRIMARY KEY,
	`campaign_id` text NOT NULL,
	`character_id` text,
	`name` text NOT NULL,
	`quantity` integer NOT NULL,
	`note` text DEFAULT '' NOT NULL,
	`created_at` integer DEFAULT (unixepoch()) NOT NULL,
	`updated_at` integer DEFAULT (unixepoch()) NOT NULL,
	CONSTRAINT `fk_group_items_campaign_id_campaigns_id_fk` FOREIGN KEY (`campaign_id`) REFERENCES `campaigns`(`id`) ON DELETE CASCADE,
	CONSTRAINT `fk_group_items_character_id_characters_id_fk` FOREIGN KEY (`character_id`) REFERENCES `characters`(`id`) ON DELETE SET NULL
);
--> statement-breakpoint
ALTER TABLE `campaigns` ADD `coins` text DEFAULT '{"cp":0,"sp":0,"ep":0,"gp":0,"pp":0}' NOT NULL;--> statement-breakpoint
CREATE INDEX `group_items_campaign_id_idx` ON `group_items` (`campaign_id`);--> statement-breakpoint
CREATE INDEX `group_items_character_id_idx` ON `group_items` (`character_id`);