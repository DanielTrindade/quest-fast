ALTER TABLE `campaigns` ADD `training_user_id` text REFERENCES users(id) ON DELETE CASCADE;--> statement-breakpoint
ALTER TABLE `campaigns` ADD `last_activity_at` integer;--> statement-breakpoint
PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_users` (
	`id` text PRIMARY KEY,
	`discord_id` text NOT NULL,
	`name` text NOT NULL,
	`avatar_url` text,
	`onboarding` text DEFAULT '{"role":null,"tourCompletedAt":null,"hintsSeen":[],"inviteSharedAt":null,"trainingCompletedAt":null}' NOT NULL,
	`created_at` integer DEFAULT (unixepoch()) NOT NULL,
	`updated_at` integer DEFAULT (unixepoch()) NOT NULL
);
--> statement-breakpoint
INSERT INTO `__new_users`(`id`, `discord_id`, `name`, `avatar_url`, `onboarding`, `created_at`, `updated_at`) SELECT `id`, `discord_id`, `name`, `avatar_url`, `onboarding`, `created_at`, `updated_at` FROM `users`;--> statement-breakpoint
DROP TABLE `users`;--> statement-breakpoint
ALTER TABLE `__new_users` RENAME TO `users`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
CREATE UNIQUE INDEX `users_discord_id_idx` ON `users` (`discord_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `campaigns_training_user_idx` ON `campaigns` (`training_user_id`) WHERE training_user_id IS NOT NULL;