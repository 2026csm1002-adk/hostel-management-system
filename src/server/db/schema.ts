import {
  sqliteTable,
  text,
  integer,
  unique,
  check,
  foreignKey,
  primaryKey,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";
import { sql } from "drizzle-orm";

// 1. HOSTEL
export const hostel = sqliteTable(
  "hostel",
  {
    hostelId: text("hostel_id").primaryKey(),
    name: text("name").notNull().unique(),
    type: text("type").notNull(), // CHECK(Boys, Girls)
    // Set from the Admin page (or by db:seed / db:update for the original hostels).
    wings: text("wings"), // JSON: [{"code":"SE","floors":4}, ...]  (floors = ground floor included)
    roomsStartAt: integer("rooms_start_at"), // 100 -> rooms start at 101, 1 -> rooms start at 001 (empty = 101)
    sharedSlots: integer("shared_slots", { mode: "boolean" }), // true -> all wings share one cleaning slot list (like T6)
  },
  (table) => [
    check("hostel_type_check", sql`${table.type} IN ('Boys', 'Girls')`),
  ]
);

// 1b. HOSTEL ROOM RANGE (the caretaker's "Hostel detail" section)
// One row per wing and floor of a hostel. Only floors the caretaker filled in have a row.
export const hostelRoomRange = sqliteTable(
  "hostel_room_range",
  {
    hostelId: text("hostel_id")
      .notNull()
      .references(() => hostel.hostelId),
    wing: text("wing").notNull(), // upper case: "SE"
    floor: integer("floor").notNull(), // 0 = ground floor
    roomStart: integer("room_start"), // first room number of this wing on this floor (empty = no limit)
    roomEnd: integer("room_end"), // last room number
    // Rooms students cannot choose, comma separated numbers: "205,211". Empty string = none.
    notForStudents: text("not_for_students").notNull().default(""),
  },
  (table) => [primaryKey({ columns: [table.hostelId, table.wing, table.floor] })]
);

// 1b2. PROFILE EDIT WINDOW (the caretaker's "Allow profile editing" switch on the Students page)
// One row per hostel. mode: "closed" (nobody can edit), "all" (every student of the hostel) or "batches"
// (only the batches listed, comma separated: "2022,2023"). A hostel with no row is closed.
export const profileEditWindow = sqliteTable(
  "profile_edit_window",
  {
    hostelId: text("hostel_id")
      .primaryKey()
      .references(() => hostel.hostelId),
    mode: text("mode").notNull().default("closed"),
    batches: text("batches").notNull().default(""),
    updatedAt: text("updated_at").notNull(),
  },
  (table) => [check("profile_edit_window_mode_check", sql`${table.mode} IN ('closed', 'all', 'batches')`)]
);

// 1b3. SWAP SETTING (the caretaker's "New swap requests" on/off switch on the Swap requests page)
// One row per hostel. enabled = false: students of the hostel cannot send a NEW room swap request (requests already in
// progress carry on). A hostel with no row is enabled.
export const swapSetting = sqliteTable("swap_setting", {
  hostelId: text("hostel_id")
    .primaryKey()
    .references(() => hostel.hostelId),
  enabled: integer("enabled", { mode: "boolean" }).notNull().default(true),
  updatedAt: text("updated_at").notNull(),
});

// 1c. SLOT SCHEDULE (the supervisor's "Slot schedule" section)
// Which one-hour cleaning slots are open. A hostel with no row uses DEFAULT_SLOT_STARTS (src/lib/constants.ts).
// The default applies to every day; a day row overrides it for that one date (an empty list = no cleaning that day).
export const slotScheduleDefault = sqliteTable("slot_schedule_default", {
  hostelId: text("hostel_id")
    .primaryKey()
    .references(() => hostel.hostelId),
  slots: text("slots").notNull(), // JSON: ["09:00","10:00", ...]
  updatedAt: text("updated_at").notNull(),
});

export const slotScheduleDay = sqliteTable(
  "slot_schedule_day",
  {
    hostelId: text("hostel_id")
      .notNull()
      .references(() => hostel.hostelId),
    slotDate: text("slot_date").notNull(), // YYYY-MM-DD
    slots: text("slots").notNull(), // JSON, same format
    updatedAt: text("updated_at").notNull(),
  },
  (table) => [primaryKey({ columns: [table.hostelId, table.slotDate] })]
);

// 2. STAFF USER
export const staffUser = sqliteTable(
  "staff_user",
  {
    staffId: text("staff_id").primaryKey(),
    fullName: text("full_name").notNull(),
    // One row is one POST (a warden of a hostel, the caretaker of a wing ...). The same person (email) can hold several
    // posts, for example the warden of two hostels, and then switches between them after login.
    googleEmail: text("google_email").notNull(),
    role: text("role").notNull(), // Caretaker, Supervisor, Warden
    hostelId: text("hostel_id").references(() => hostel.hostelId),
    // Caretaker only: the wing this caretaker looks after ("SE"). null = every wing of the hostel.
    wing: text("wing"),
  },
  (table) => [
    check(
      "staff_role_check",
      sql`${table.role} IN ('Caretaker', 'Supervisor', 'Warden')`
    ),
  ]
);

// 3. STUDENT
export const student = sqliteTable(
  "student",
  {
    studentId: text("student_id").primaryKey(), // Institute roll no.
    fullName: text("full_name").notNull(),
    googleEmail: text("google_email").notNull().unique(),
    hostelId: text("hostel_id")
      .notNull()
      .references(() => hostel.hostelId),
    wing: text("wing").notNull(),
    roomNo: text("room_no").notNull(),
    course: text("course").notNull(), // BTech, MTech, PhD, Other
    batch: text("batch").notNull(),
    mobileNo: text("mobile_no"), // 10 digits. UNIQUE: no two students can have the same number (empty = not saved yet)
  },
  (table) => [
    // SQLite allows many NULLs in a unique index, so old profiles without a number do not clash.
    uniqueIndex("student_mobile_no_unique").on(table.mobileNo),
    check(
      "student_course_check",
      sql`${table.course} IN ('BTech', 'MTech', 'PhD', 'Other')`
    ),
  ]
);

// 4. CLEANING BOOKING
export const cleaningBooking = sqliteTable(
  "cleaning_booking",
  {
    bookingId: text("booking_id").primaryKey(),
    studentId: text("student_id")
      .notNull()
      .references(() => student.studentId),
    hostelId: text("hostel_id")
      .notNull()
      .references(() => hostel.hostelId),
    floor: integer("floor").notNull(),
    roomNo: text("room_no").notNull(),
    bookingDate: text("booking_date").notNull(), // YYYY-MM-DD
    slotStart: text("slot_start").notNull(), // HH:MM
    // The student's own wing ("SE", "BHN", "C" ...). "" on bookings made before this column existed.
    wing: text("wing").notNull().default(""),
    // The wing whose slot list this booking uses ("SE", "BHN", ...), or "ALL" for T6. "" on bookings made before this column existed.
    slotGroup: text("slot_group").notNull().default(""),
    seat: integer("seat").notNull(), // CHECK(1 to 3)
    status: text("status").notNull(), // Confirmed, Done
    // The student's feedback on this cleaning (written once, from the cleaning day on) and when it was written.
    feedback: text("feedback"),
    feedbackAt: text("feedback_at"),
  },
  (table) => [
    check("cleaning_seat_check", sql`${table.seat} BETWEEN 1 AND 3`),
    check(
      "cleaning_status_check",
      sql`${table.status} IN ('Confirmed', 'Done')`
    ),
    unique("cleaning_slot_unique").on(
      table.hostelId,
      table.slotGroup,
      table.floor,
      table.bookingDate,
      table.slotStart,
      table.seat
    ),
  ]
);

// 5. COMPLAINT (Self-referencing FK)
export const complaint = sqliteTable(
  "complaint",
  {
    complaintId: text("complaint_id").primaryKey(),
    studentId: text("student_id")
      .notNull()
      .references(() => student.studentId),
    category: text("category").notNull(),
    description: text("description").notNull(),
    status: text("status").notNull(), // Open, InProgress, Resolved
    createdAt: text("created_at").notNull(),
    resolvedAt: text("resolved_at"),
    reregisteredFrom: text("reregistered_from"),
    // Set when the student cancels (only possible while status is Open). The row is deleted CANCELLED_COMPLAINT_KEEP_DAYS later.
    cancelledAt: text("cancelled_at"),
  },
  (table) => [
    check(
      "complaint_status_check",
      sql`${table.status} IN ('Open', 'InProgress', 'Resolved', 'Cancelled')`
    ),
    foreignKey({
      columns: [table.reregisteredFrom],
      foreignColumns: [table.complaintId],
      name: "fk_complaint_reregistered",
    }),
  ]
);

// 6. ATTACHMENT
export const attachment = sqliteTable("attachment", {
  attachmentId: text("attachment_id").primaryKey(),
  storageFileId: text("storage_file_id").notNull(),
  fileName: text("file_name").notNull(),
  uploadedAt: text("uploaded_at").notNull(),
});

// 7. SWAP REQUEST
export const swapRequest = sqliteTable(
  "swap_request",
  {
    swapId: text("swap_id").primaryKey(),
    studentId: text("student_id")
      .notNull()
      .references(() => student.studentId),
    reason: text("reason").notNull(),
    attachmentId: text("attachment_id").references(
      () => attachment.attachmentId
    ),
    status: text("status").notNull(),
    assignedWing: text("assigned_wing"), // wing the caretaker picked, e.g. "SE"
    assignedRoom: text("assigned_room"), // room number only, e.g. "294"
    caretakerId: text("caretaker_id").references(() => staffUser.staffId),
    wardenId: text("warden_id").references(() => staffUser.staffId),
    wardenComment: text("warden_comment"),
    caretakerComment: text("caretaker_comment"), // [NEW from ER Diagram]
    createdAt: text("created_at").notNull(),
    // Set when the student cancels. cancelReason is the justification (required once the request was forwarded to the warden).
    // The row is deleted CANCELLED_SWAP_KEEP_DAYS later.
    cancelledAt: text("cancelled_at"),
    cancelReason: text("cancel_reason"),
    // Set when the student answers the room the caretaker assigned (status RoomAccepted / RoomDeclined).
    // roomResponseReason is the reason for declining; the warden and the caretaker can read it.
    // When the request was closed (Rejected by the warden, Cancelled, RoomAccepted or RoomDeclined). The student can apply
    // for a new swap SWAP_REAPPLY_AFTER_DAYS days after this date.
    closedAt: text("closed_at"),
    roomRespondedAt: text("room_responded_at"),
    roomResponseReason: text("room_response_reason"),
  },
  (table) => [
    check(
      "swap_status_check",
      sql`${table.status} IN ('Pending', 'Forwarded', 'Accepted', 'AwaitingRoom', 'RoomAssigned', 'Rejected', 'Waiting', 'Cancelled', 'RoomAccepted', 'RoomDeclined')`
    ),
  ]
);