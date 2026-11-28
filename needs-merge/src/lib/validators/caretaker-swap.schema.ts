import { z } from "zod";

// The caretaker gives the new room after the warden accepts. Whether it fits the hostel's
// wings, numbering and room ranges is checked in the service, because that depends on the student's hostel.
// The wing is picked from a list and only the room number is typed. It is stored as "SE-294".
// (The wing is optional so that an older screen that sends only a room still works: the student's own wing is used.)
export const assignRoomSchema = z.object({
  wing: z.string().trim().min(1, "Choose the wing").max(10, "Wing is too long").optional(),
  room: z.string().trim().min(1, "Enter the new room number").max(10, "Room number is too long"),
});

export type AssignRoomInput = z.infer<typeof assignRoomSchema>;

// Caretaker forwards a request to the warden. The comment is optional.
export const forwardSchema = z.object({
  comment: z.string().trim().max(500, "Keep the comment under 500 characters").optional(),
});

export type ForwardInput = z.infer<typeof forwardSchema>;
