ALTER TABLE `campaigns` ADD `training_user_id` text REFERENCES users(id) ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE `campaigns` ADD `last_activity_at` integer;--> statement-breakpoint
CREATE UNIQUE INDEX `campaigns_training_user_idx` ON `campaigns` (`training_user_id`) WHERE training_user_id IS NOT NULL;