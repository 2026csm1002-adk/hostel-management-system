-- Supervisor slot schedule: which one-hour cleaning slots are open (default for every day + one-day overrides).
-- (drizzle-kit also wanted ALTER TABLE swap_request ADD closed_at; 0002 already adds that column, so it was removed.)
CREATE TABLE `slot_schedule_day` (
	`hostel_id` text NOT NULL,
	`slot_date` text NOT NULL,
	`slots` text NOT NULL,
	`updated_at` text NOT NULL,
	PRIMARY KEY(`hostel_id`, `slot_date`),
	FOREIGN KEY (`hostel_id`) REFERENCES `hostel`(`hostel_id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `slot_schedule_default` (
	`hostel_id` text PRIMARY KEY NOT NULL,
	`slots` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`hostel_id`) REFERENCES `hostel`(`hostel_id`) ON UPDATE no action ON DELETE no action
);
