-- Accounts that an admin makes sign in with a username (#85).
ALTER TABLE `user` ADD `username` text;
--> statement-breakpoint
ALTER TABLE `user` ADD `display_username` text;
--> statement-breakpoint
CREATE UNIQUE INDEX `user_username_unique` ON `user` (`username`);
