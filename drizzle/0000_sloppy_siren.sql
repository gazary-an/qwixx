CREATE TABLE `friends` (
	`owner` text NOT NULL,
	`friend` text NOT NULL,
	`created` integer NOT NULL,
	PRIMARY KEY(`owner`, `friend`)
);
--> statement-breakpoint
CREATE TABLE `invites` (
	`room` text NOT NULL,
	`sender` text NOT NULL,
	`recipient` text NOT NULL,
	`created` integer NOT NULL,
	PRIMARY KEY(`room`, `recipient`)
);
--> statement-breakpoint
CREATE TABLE `rooms` (
	`code` text PRIMARY KEY NOT NULL,
	`host` text NOT NULL,
	`state` text NOT NULL,
	`revision` integer DEFAULT 0 NOT NULL,
	`updated` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `players` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`handle` text NOT NULL,
	`created` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `players_handle` ON `players` (`handle`);