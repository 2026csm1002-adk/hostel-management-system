import { z } from "zod";

// The caretaker gives the new wing and room after the warden accepts. The wing may be typed in any case (it is made
// upper case). Whether the wing exists and the room fits the hostel's numbering, the Hostel detail ranges and the
// "not for students" list is checked in the service, because that depends on the student's hostel.
// wing is optional only so that old callers keep working: without it the student's current wing is used.
export const assignRoomSchema = z.object({
  wing: z.string().trim().toUpperCase().min(1, "Enter the wing").max(10, "Wing is too long").optional(),
  room: z.string().trim().min(1, "Enter the new room number").max(10, "Room number is too long"),
});

export type AssignRoomInput = z.infer<typeof assignRoomSchema>;

// Caretaker forwards a request to the warden. The comment is optional.
export const forwardSchema = z.object({
  comment: z.string().trim().max(500, "Keep the comment under 500 characters").optional(),
});

export type ForwardInput = z.infer<typeof forwardSchema>;

// The caretaker switches new swap requests on or off for the hostel.
export const swapSettingSchema = z.object({
  enabled: z.boolean({ error: "Choose on or off" }),
});

export type SwapSettingInput = z.infer<typeof swapSettingSchema>;
