-- Cancel feature + room accept/reject.
-- SQLite cannot change a CHECK constraint in place, so complaint and swap_request are rebuilt.
--   complaint:    status may now be 'Cancelled'; new column cancelled_at
--   swap_request: new statuses 'Cancelled', 'RoomAccepted', 'RoomDeclined'; new columns cancelled_at, cancel_reason,
--                 room_responded_at, room_response_reason; caretaker_comment (in schema.ts but never in a migration)
--   student:      mobile_no (in schema.ts but never in a migration)
-- The INSERT ... SELECT lists ONLY columns the old tables have (the file drizzle-kit generated selected the new
-- columns out of the old table, which fails with "no such column: cancelled_at").
-- Hand-written on purpose. To update a database that already exists (made by db:push, or half updated), run
-- `npm run db:update` instead: it only does what is missing.
PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_complaint` (
	`complaint_id` text PRIMARY KEY NOT NULL,
	`student_id` text NOT NULL,
	`category` text NOT NULL,
	`description` text NOT NULL,
	`status` text NOT NULL,
	`created_at` text NOT NULL,
	`resolved_at` text,
	`reregistered_from` text,
	`cancelled_at` text,
	FOREIGN KEY (`student_id`) REFERENCES `student`(`student_id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`reregistered_from`) REFERENCES `complaint`(`complaint_id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "complaint_status_check" CHECK("status" IN ('Open', 'InProgress', 'Resolved', 'Cancelled'))
);--> statement-breakpoint
INSERT INTO `__new_complaint` (`complaint_id`, `student_id`, `category`, `description`, `status`, `created_at`, `resolved_at`, `reregistered_from`) SELECT `complaint_id`, `student_id`, `category`, `description`, `status`, `created_at`, `resolved_at`, `reregistered_from` FROM `complaint`;--> statement-breakpoint
DROP TABLE `complaint`;--> statement-breakpoint
ALTER TABLE `__new_complaint` RENAME TO `complaint`;--> statement-breakpoint
CREATE TABLE `__new_swap_request` (
	`swap_id` text PRIMARY KEY NOT NULL,
	`student_id` text NOT NULL,
	`reason` text NOT NULL,
	`attachment_id` text,
	`status` text NOT NULL,
	`assigned_room` text,
	`caretaker_id` text,
	`warden_id` text,
	`warden_comment` text,
	`caretaker_comment` text,
	`created_at` text NOT NULL,
	`cancelled_at` text,
	`cancel_reason` text,
	`closed_at` text,
	`room_responded_at` text,
	`room_response_reason` text,
	FOREIGN KEY (`student_id`) REFERENCES `student`(`student_id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`attachment_id`) REFERENCES `attachment`(`attachment_id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`caretaker_id`) REFERENCES `staff_user`(`staff_id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`warden_id`) REFERENCES `staff_user`(`staff_id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "swap_status_check" CHECK("status" IN ('Pending', 'Forwarded', 'Accepted', 'AwaitingRoom', 'RoomAssigned', 'Rejected', 'Waiting', 'Cancelled', 'RoomAccepted', 'RoomDeclined'))
);--> statement-breakpoint
INSERT INTO `__new_swap_request` (`swap_id`, `student_id`, `reason`, `attachment_id`, `status`, `assigned_room`, `caretaker_id`, `warden_id`, `warden_comment`, `created_at`) SELECT `swap_id`, `student_id`, `reason`, `attachment_id`, `status`, `assigned_room`, `caretaker_id`, `warden_id`, `warden_comment`, `created_at` FROM `swap_request`;--> statement-breakpoint
DROP TABLE `swap_request`;--> statement-breakpoint
ALTER TABLE `__new_swap_request` RENAME TO `swap_request`;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
ALTER TABLE `student` ADD `mobile_no` text;
