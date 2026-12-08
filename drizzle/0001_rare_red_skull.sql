CREATE TABLE `studio_jobs` (
	`id` text PRIMARY KEY NOT NULL,
	`draft_id` text NOT NULL,
	`request` text NOT NULL,
	`state` text NOT NULL,
	`status` text DEFAULT 'queued' NOT NULL,
	`lease_token` text,
	`lease_until` integer DEFAULT 0 NOT NULL,
	`error` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`draft_id`) REFERENCES `drafts`(`id`) ON UPDATE no action ON DELETE no action
);
