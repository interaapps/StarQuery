CREATE TABLE `saved_sql` (
	`id` varchar(36) NOT NULL,
	`source_id` varchar(36) NOT NULL,
	`user_id` varchar(36),
	`kind` varchar(10) NOT NULL,
	`name` varchar(120) NOT NULL,
	`name_key` varchar(300) NOT NULL,
	`query` mediumtext NOT NULL,
	`revision` varchar(36) NOT NULL,
	CONSTRAINT `saved_sql_id` PRIMARY KEY(`id`),
	CONSTRAINT `saved_sql_source_kind_name_unique` UNIQUE(`source_id`,`kind`,`name_key`)
);
--> statement-breakpoint
ALTER TABLE `saved_sql` ADD CONSTRAINT `saved_sql_source_id_data_sources_id_fk` FOREIGN KEY (`source_id`) REFERENCES `data_sources`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `saved_sql` ADD CONSTRAINT `saved_sql_user_id_users_id_fk` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE cascade ON UPDATE no action;