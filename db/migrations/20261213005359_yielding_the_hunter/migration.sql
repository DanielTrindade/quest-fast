ALTER TABLE `users` ADD `onboarding` text DEFAULT '{"role":null,"tourCompletedAt":null,"hintsSeen":[],"inviteSharedAt":null}' NOT NULL;--> statement-breakpoint
-- Accounts created before onboarding already know the platform: no welcome, tasks or first steps. The Mundo hint, which is new, still applies to them.
UPDATE `users` SET `onboarding` = json_object('role', NULL, 'tourCompletedAt', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), 'hintsSeen', json_array('table', 'prep', 'roll', 'first-steps'), 'inviteSharedAt', NULL);
