CREATE TABLE `reward_distributions` (
	`id` text PRIMARY KEY,
	`campaign_id` text NOT NULL,
	`request_id` text NOT NULL,
	`request_hash` text NOT NULL,
	`created_by` text NOT NULL,
	`result` text NOT NULL,
	`created_at` integer DEFAULT (unixepoch()) NOT NULL,
	CONSTRAINT `fk_reward_distributions_campaign_id_campaigns_id_fk` FOREIGN KEY (`campaign_id`) REFERENCES `campaigns`(`id`) ON DELETE CASCADE,
	CONSTRAINT `fk_reward_distributions_created_by_users_id_fk` FOREIGN KEY (`created_by`) REFERENCES `users`(`id`)
);
--> statement-breakpoint
ALTER TABLE `characters` ADD `pending_milestones` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX `reward_distributions_campaign_request_idx` ON `reward_distributions` (`campaign_id`,`request_id`);--> statement-breakpoint
CREATE INDEX `reward_distributions_campaign_id_idx` ON `reward_distributions` (`campaign_id`);