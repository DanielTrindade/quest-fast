ALTER TABLE `users` ADD `onboarding` text DEFAULT '{"role":null,"tourCompletedAt":null,"hintsSeen":[],"inviteSharedAt":null}' NOT NULL;--> statement-breakpoint
-- Contas criadas antes do onboarding já conhecem a plataforma: sem boas-vindas, tarefas nem primeiros passos. A dica do Mundo, que é novo, continua valendo para elas.
UPDATE `users` SET `onboarding` = json_object('role', NULL, 'tourCompletedAt', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), 'hintsSeen', json_array('table', 'prep', 'roll', 'first-steps'), 'inviteSharedAt', NULL);
