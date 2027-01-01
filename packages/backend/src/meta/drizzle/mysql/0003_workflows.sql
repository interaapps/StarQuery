CREATE TABLE `workflows` (
	`id` varchar(36) NOT NULL,
	`project_id` varchar(36) NOT NULL,
	`revision` varchar(36) NOT NULL,
	`definition_json` mediumtext NOT NULL,
	CONSTRAINT `workflows_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
ALTER TABLE `workflows` ADD CONSTRAINT `workflows_project_id_projects_id_fk` FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON DELETE cascade ON UPDATE no action;