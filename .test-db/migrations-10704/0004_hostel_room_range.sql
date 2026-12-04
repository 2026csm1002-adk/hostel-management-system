-- Caretaker "Hostel detail": the first and last room number of every wing and floor, and the rooms students cannot choose.
CREATE TABLE `hostel_room_range` (
	`hostel_id` text NOT NULL,
	`wing` text NOT NULL,
	`floor` integer NOT NULL,
	`room_start` integer,
	`room_end` integer,
	`not_for_students` text DEFAULT '' NOT NULL,
	PRIMARY KEY(`hostel_id`, `wing`, `floor`),
	FOREIGN KEY (`hostel_id`) REFERENCES `hostel`(`hostel_id`) ON UPDATE no action ON DELETE no action
);
