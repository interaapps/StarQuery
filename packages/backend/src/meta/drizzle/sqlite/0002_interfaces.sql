CREATE TABLE `interfaces` (
	`id` text PRIMARY KEY NOT NULL,
	`project_id` text NOT NULL,
	`owner_id` text,
	`revision` text NOT NULL,
	`name` text NOT NULL,
	`published_name` text,
	`access_json` text NOT NULL,
	`draft_json` text NOT NULL,
	`history_json` text NOT NULL,
	FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`owner_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
