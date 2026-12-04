// THE one place for every business number and fixed list.
// Change a rule here once and the whole app follows.

export const MAX_ROOMS_PER_SLOT = 3;
export const BOOKING_MIN_DAYS_AHEAD = 1; // tomorrow
export const BOOKING_MAX_DAYS_AHEAD = 3; // the 3rd day from today
export const REREGISTER_AFTER_DAYS = 7;

// Cancellation rules
export const CLEANING_CANCEL_MIN_DAYS_AHEAD = 1; // cancel until 11:59 PM of the day before the booking date
export const CLEANING_KEEP_DAYS = 180; // every cleaning booking (and its feedback) is kept about 6 months after its date, then deleted. A cancelled booking is deleted at once.
export const CLEANING_FEEDBACK_MIN_CHARS = 5;
export const CLEANING_FEEDBACK_MAX_CHARS = 500;
export const MAX_STUDENTS_PER_ROOM = 2; // at most 2 students can live in one room of a wing
export const CANCELLED_COMPLAINT_KEEP_DAYS = 180; // a cancelled complaint is kept (shown as "Cancelled" and in the caretaker's "Cancelled" Excel/PDF sheet) about 6 months, then it is deleted
export const RESOLVED_COMPLAINT_KEEP_DAYS = 180; // a resolved complaint stays in the caretaker's list and in the "Resolved" Excel/PDF sheet about 6 months, then it is hidden
export const CANCELLED_SWAP_KEEP_DAYS = 60; // a cancelled swap request (and its message) is deleted from the database after 60 days
export const SWAP_REAPPLY_AFTER_DAYS = 60; // after a rejection, a cancellation or an answered room the student can apply again only after this many days
export const SWAP_CANCEL_REASON_MIN_CHARS = 10; // justification needed once the request was forwarded to the warden
export const SWAP_CANCEL_REASON_MAX_CHARS = 500;
export const ROOM_DECLINE_REASON_MIN_CHARS = 10; // the student must say why the assigned room is not acceptable
export const ROOM_DECLINE_REASON_MAX_CHARS = 500;

// Calendar-day maths (bookings, "7 days old") is done in this time zone.
export const DEFAULT_TIMEZONE = "Asia/Kolkata";

// Swap request rules
export const SWAP_REASON_MIN_CHARS = 10;
export const SWAP_REASON_MAX_CHARS = 1000;
export const COMPLAINT_MAX_CHARS = 2000;
export const MAX_ATTACHMENT_BYTES = 5 * 1024 * 1024; // 5 MB
export const ALLOWED_ATTACHMENT_TYPES = ["application/pdf", "image/jpeg", "image/png"] as const;

// One-hour cleaning slots. ALL_SLOT_STARTS is every slot the supervisor can switch on (7-8 ... 5-6 PM, no 1-2 lunch hour and no 4-5).
// DEFAULT_SLOT_STARTS is what is open on a day until the supervisor chooses otherwise (9-1 and 2-4, the slots the project started with).
export const ALL_SLOT_STARTS = ["07:00", "08:00", "09:00", "10:00", "11:00", "12:00", "14:00", "15:00", "17:00"] as const;
export const DEFAULT_SLOT_STARTS = ["09:00", "10:00", "11:00", "12:00", "14:00", "15:00"] as const;
export const SLOT_PLAN_DAYS = 7; // the supervisor can plan tomorrow .. 7 days ahead

// "Admin" is not a staff_user row: admins are the emails listed in ADMIN_EMAILS (see src/lib/admin-emails.ts).
export const ROLES = ["Student", "Caretaker", "Supervisor", "Warden", "Admin"] as const;
export const STAFF_ROLES = ["Caretaker", "Supervisor", "Warden"] as const;
export const COURSES = ["BTech", "MTech", "PhD", "Other"] as const;

export const COMPLAINT_CATEGORIES = [
  "Carpenter",
  "Plumbing",
  "Pest Control",
  "Drinking Water",
  "Horticulture",
  "Network & Wifi",
  "Electrical",
  "Others",
] as const;
export const CLEANING_STATUSES = ["Confirmed", "Done"] as const;
export const COMPLAINT_STATUSES = ["Open", "InProgress", "Resolved", "Cancelled"] as const;
export const SWAP_STATUSES = [
  "Pending",
  "Forwarded",
  "Accepted",
  "AwaitingRoom",
  "RoomAssigned",
  "Rejected",
  "Waiting",
  "Cancelled",
  "RoomAccepted", // the student accepted the room the caretaker assigned
  "RoomDeclined", // the student rejected the assigned room (with a reason the warden and caretaker can read)
] as const;

// Hostels, their wings, floors and room numbering are NOT listed here: they are rows of the `hostel` table,
// edited on the Admin page and read through src/server/services/hostel-catalog.service.ts.

// Where each role lands after login. Used by src/app/page.tsx and src/proxy.ts
export const ROLE_HOME = {
  Student: "/student",
  Caretaker: "/caretaker/complaints",
  Supervisor: "/supervisor/board",
  Warden: "/warden/swaps",
  Admin: "/admin/hostels",
} as const;

// Floors assumed for a wing that has no floor count saved. A floor above this appears on the supervisor board
// automatically once a booking exists on it.
export const DEFAULT_FLOOR_COUNT = 4;
