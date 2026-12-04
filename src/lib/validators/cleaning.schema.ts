import { z } from "zod";
import { ALL_SLOT_STARTS, CLEANING_FEEDBACK_MAX_CHARS, CLEANING_FEEDBACK_MIN_CHARS } from "@/lib/constants";
import { isValidISODate } from "@/lib/dates";

const date = z.string().refine(isValidISODate, "Choose a valid date");

// The floor is not sent: a student always books their own floor (from their profile).
// The 2-4 day window and the 3-seat limit are checked in the service.
export const bookingSchema = z.object({
  date,
  slotStart: z.enum(ALL_SLOT_STARTS, { error: "Choose a time slot" }),
});

// The student's feedback on a cleaning (one message per booking).
export const feedbackSchema = z.object({
  message: z
    .string({ error: "Write your feedback" })
    .trim()
    .min(CLEANING_FEEDBACK_MIN_CHARS, `Write at least ${CLEANING_FEEDBACK_MIN_CHARS} characters`)
    .max(CLEANING_FEEDBACK_MAX_CHARS, `Keep it within ${CLEANING_FEEDBACK_MAX_CHARS} characters`),
});
export type FeedbackInput = z.infer<typeof feedbackSchema>;

export const availabilityQuerySchema = z.object({ date });

export type BookingInput = z.infer<typeof bookingSchema>;

// Whether the hostel exists is checked in the supervisor service (the hostels are in the database).
const hostelId = z.string().min(1, "Choose a valid hostel");

// Supervisor: ?hostelId=satluj
export const scheduleQuerySchema = z.object({ hostelId });

// Supervisor: ?format=csv|pdf&hostelId=satluj   (leave hostelId out for all hostels)
export const exportQuerySchema = z.object({
  format: z.enum(["csv", "pdf"], { error: "Choose CSV or PDF" }),
  hostelId: hostelId.optional(),
});

// Supervisor "Slot schedule": ?hostelId=satluj
export const slotPlanQuerySchema = z.object({ hostelId });

const slotList = z.array(z.enum(ALL_SLOT_STARTS, { error: "Unknown slot" })).max(ALL_SLOT_STARTS.length);

// Save the default (every day) or one day. applyToAll copies the change to every hostel.
// confirmDeleteBookings: the supervisor accepted that closing a slot deletes the bookings made in it.
// For a day, slots = null means "follow the default again"; an empty list means no cleaning that day.
export const slotPlanSaveSchema = z.discriminatedUnion("scope", [
  z.object({
    scope: z.literal("default"),
    hostelId,
    applyToAll: z.boolean().default(false),
    confirmDeleteBookings: z.boolean().default(false),
    slots: slotList.min(1, "Keep at least one slot open every day"),
  }),
  z.object({
    scope: z.literal("day"),
    hostelId,
    applyToAll: z.boolean().default(false),
    confirmDeleteBookings: z.boolean().default(false),
    date,
    slots: slotList.nullable(),
  }),
]);
export type SlotPlanSaveInput = z.infer<typeof slotPlanSaveSchema>;
