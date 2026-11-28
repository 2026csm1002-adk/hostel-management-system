-- The wing the caretaker assigns in a room swap now has its own column (it was stored together with the room as "SE-294").
ALTER TABLE `swap_request` ADD `assigned_wing` text;--> statement-breakpoint
-- Split the old combined values: "SE-294" -> assigned_wing "SE", assigned_room "294". Rows holding only a room ("214") are left as they are.
UPDATE `swap_request` SET `assigned_wing` = upper(trim(substr(`assigned_room`, 1, instr(`assigned_room`, '-') - 1))), `assigned_room` = trim(substr(`assigned_room`, instr(`assigned_room`, '-') + 1)) WHERE `assigned_room` LIKE '%-%';
