PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_table_events` (
	`id` integer PRIMARY KEY NOT NULL,
	`venue_id` integer NOT NULL,
	`table_id` integer NOT NULL,
	`kind` text NOT NULL,
	`state` text,
	`people_count` integer,
	`source` text NOT NULL,
	`occurred_at` integer NOT NULL,
	FOREIGN KEY (`venue_id`) REFERENCES `venues`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`table_id`) REFERENCES `dining_tables`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "table_events_kind_check" CHECK("__new_table_events"."kind" in ('state', 'visit')),
	CONSTRAINT "table_events_state_value_check" CHECK("__new_table_events"."state" in ('free', 'seated', 'waiting', 'needs_clearing', 'offline')),
	CONSTRAINT "table_events_source_check" CHECK("__new_table_events"."source" in ('box', 'tap', 'clock')),
	CONSTRAINT "table_events_state_check" CHECK(("__new_table_events"."kind" = 'state') = ("__new_table_events"."state" is not null)),
	CONSTRAINT "table_events_people_check" CHECK("__new_table_events"."people_count" is null or "__new_table_events"."people_count" >= 0)
);
--> statement-breakpoint
INSERT INTO `__new_table_events`("id", "venue_id", "table_id", "kind", "state", "people_count", "source", "occurred_at") SELECT "id", "venue_id", "table_id", "kind", "state", "people_count", "source", "occurred_at" FROM `table_events`;--> statement-breakpoint
DROP TABLE `table_events`;--> statement-breakpoint
ALTER TABLE `__new_table_events` RENAME TO `table_events`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
CREATE INDEX `table_events_venue_time_idx` ON `table_events` (`venue_id`,`occurred_at`);--> statement-breakpoint
CREATE INDEX `table_events_table_time_idx` ON `table_events` (`table_id`,`occurred_at`);