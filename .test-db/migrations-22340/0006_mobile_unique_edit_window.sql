-- Mobile numbers are unique, and the caretaker can open profile editing for a hostel (all students or some batches).
-- If two students already share a number this CREATE UNIQUE INDEX fails: find them with
--   SELECT mobile_no, count(*) FROM student WHERE mobile_no IS NOT NULL GROUP BY mobile_no HAVING count(*) > 1;
-- fix them, and run this file again. (npm run db:update checks this first and lists them.)
CREATE UNIQUE INDEX `student_mobile_no_unique` ON `student` (`mobile_no`);
--> statement-breakpoint
CREATE TABLE `profile_edit_window` (
	`hostel_id` text PRIMARY KEY NOT NULL,
	`mode` text DEFAULT 'closed' NOT NULL,
	`batches` text DEFAULT '' NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`hostel_id`) REFERENCES `hostel`(`hostel_id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "profile_edit_window_mode_check" CHECK("mode" IN ('closed', 'all', 'batches'))
);
