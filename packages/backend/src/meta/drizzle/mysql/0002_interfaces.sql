CREATE TABLE `interfaces` (
	`id` varchar(36) NOT NULL,
	`project_id` varchar(36) NOT NULL,
	`owner_id` varchar(36),
	`revision` varchar(36) NOT NULL,
	`name` varchar(120) NOT NULL,
	`published_name` varchar(120),
	`access_json` mediumtext NOT NULL,
	`draft_json` mediumtext NOT NULL,
	`history_json` mediumtext NOT NULL,
	CONSTRAINT `interfaces_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
ALTER TABLE `interfaces` ADD CONSTRAINT `interfaces_project_id_projects_id_fk` FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `interfaces` ADD CONSTRAINT `interfaces_owner_id_users_id_fk` FOREIGN KEY (`owner_id`) REFERENCES `users`(`id`) ON DELETE cascade ON UPDATE no action;