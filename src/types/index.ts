import type {
  CLEANING_STATUSES,
  COMPLAINT_CATEGORIES,
  COMPLAINT_STATUSES,
  COURSES,
  ROLES,
  SWAP_STATUSES,
} from "@/lib/constants";

export type Role = (typeof ROLES)[number];
export type Course = (typeof COURSES)[number];
export type ComplaintCategory = (typeof COMPLAINT_CATEGORIES)[number];
export type ComplaintStatus = (typeof COMPLAINT_STATUSES)[number];
export type SwapStatus = (typeof SWAP_STATUSES)[number];
export type CleaningStatus = (typeof CLEANING_STATUSES)[number];

export type SessionUser = {
  email: string;
  role: Role;
  userId: string | null;   // null = student who has not created a profile yet
  hostelId: string | null; // null for the Supervisor and for such a student
  wing?: string | null;    // a caretaker of one wing: that wing (they see only its students); null / missing = every wing
};

// ---------------------------------------------------------------------------
// Data shapes the API sends to the browser (DTOs). Services build these from
// database rows, so the UI never depends on table column names.
// ---------------------------------------------------------------------------

export type StudentProfile = {
  studentId: string; // roll no
  fullName: string;
  email: string;
  hostelId: string;
  hostelName: string;
  wing: string;
  roomNo: string;
  floor: number;      // worked out from roomNo: 0 = ground floor
  floorLabel: string; // "Ground floor", "1st floor", ...
  course: Course;
  batch: string;
  mobileNo: string;
  canEditDetails: boolean; // the caretaker has opened profile editing for this student
};

export type SlotAvailability = {
  slotStart: string; // "09:00"
  label: string;     // "9:00–10:00 AM"
  filled: number;
  capacity: number;
  status: "Available" | "Full";
  bookedByMe: boolean; // my room already holds a seat in this slot
  dayBooked: boolean;
};

export type CleaningBookingDTO = {
  id: string;
  date: string; // YYYY-MM-DD
  slotStart: string;
  label: string;
  floor: number;
  floorLabel: string;
  wing: string;
  roomNo: string;
  seat: number;
  status: CleaningStatus;
  canCancel: boolean; // true until 11:59 PM of the day before the booking date
  feedback: string | null; // what the student wrote about this cleaning
  canGiveFeedback: boolean; // from the cleaning day on, once
};

/** One feedback message, for the supervisor. */
export type CleaningFeedbackDTO = {
  id: string;
  date: string; // the cleaning day
  slotStart: string;
  label: string;
  floorLabel: string;
  wing: string;
  roomNo: string;
  studentName: string;
  message: string;
  writtenAt: string; // ISO time
};

export type ComplaintDTO = {
  id: string;
  category: ComplaintCategory;
  description: string;
  status: ComplaintStatus;
  createdAt: string; // ISO timestamp
  daysOld: number;
  canReregister: boolean;
  reregisteredFrom: string | null;
  reregistered: boolean; // a newer complaint already replaced this one
  canCancel: boolean; // only while the complaint is still Open (not yet marked in progress)
  cancelledAt: string | null; // ISO timestamp, set when status is Cancelled
};

export type SwapDTO = {
  id: string;
  reason: string;
  status: SwapStatus;
  createdAt: string;
  attachmentName: string | null;
  attachmentUrl: string | null;
  assignedWing: string | null; // wing the caretaker assigned ("SE"); null while no room is assigned
  assignedRoom: string | null; // room number the caretaker assigned ("294")
  wardenComment: string | null;
  canCancel: boolean; // true until the request is Rejected, the room is accepted / declined, or it is already Cancelled
  cancelNeedsReason: boolean; // true once the request has been forwarded to the warden
  cancelledAt: string | null; // ISO timestamp, set when status is Cancelled
  cancelReason: string | null; // the justification the student gave
  canRespondToRoom: boolean; // true while the status is RoomAssigned: the student can accept or reject the new room
  closedAt: string | null; // when the request was rejected / cancelled / its room accepted or rejected
  reapplyOn: string | null; // ISO date: a closed request blocks a new one until then (null: nothing blocks)
  roomRespondedAt: string | null; // ISO timestamp of the accept / reject
  roomResponseReason: string | null; // why the student rejected the assigned room (staff can read it)
};

// ---- Supervisor board -------------------------------------------------------

export type BoardCell = { floor: number; rooms: string[] }; // rooms in seat order (max 3)
export type BoardSlot = { slotStart: string; label: string; cells: BoardCell[] };
export type BoardDay = { date: string; slots: BoardSlot[] };

/** One slot list: a wing (SE, SW, ...) or, for T6, "All wings" (every T6 wing shares the same slots). */
export type BoardGroup = {
  key: string;      // "SE", "SW", ... or "ALL"
  label: string;    // "Wing SE" / "All wings"
  shared: boolean;  // true for T6: rooms are shown with their wing, e.g. "C-105"
  floors: number[]; // columns of this wing's board (its own number of floors)
  days: BoardDay[];
  booked: number;
};

export type BoardDTO = {
  hostelId: string;
  hostelName: string;
  today: string;    // YYYY-MM-DD; dates[0] is today
  dates: string[];  // today .. today + 3
  groups: BoardGroup[]; // every wing of the hostel
  stats: { booked: number; fullSlots: number; totalSlots: number };
};

// ---- Staff views of swap requests (caretaker and warden) --------------------

export type StaffSwapDTO = Omit<SwapDTO, "canCancel" | "cancelNeedsReason" | "canRespondToRoom" | "closedAt" | "reapplyOn"> & {
  studentName: string;
  wing: string;
  roomNo: string;
  batch: string;
  course: Course;
  email: string; // so staff can contact the student
  mobileNo: string; // "" when not saved
  caretakerComment: string | null; // the note the caretaker wrote when forwarding the request to the warden
};

// ---- Warden -----------------------------------------------------------------

export type CountRow = { label: string; count: number };

/** Anonymous numbers only: how many swap requests per batch and per course. No names, no ids. */
export type SwapStatsDTO = {
  total: number;
  byBatch: CountRow[];
  byCourse: CountRow[];
};