-- The caretaker can switch new room swap requests on or off for the hostel. A hostel with no row is "on".
CREATE TABLE `swap_setting` (
	`hostel_id` text PRIMARY KEY NOT NULL,
	`enabled` integer DEFAULT true NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`hostel_id`) REFERENCES `hostel`(`hostel_id`) ON UPDATE no action ON DELETE no action
);
