import { studentRoomError } from "@/lib/hostel-detail";
import { todayISO } from "@/lib/dates";
import { roomError } from "@/lib/room";
import type { EditWindowInput, StudentEditInput, StudentMobileInput } from "@/lib/validators/students-sheet.schema";
import { getHostel, wingError, wingsOf } from "@/lib/hostels";
import { ConflictError, NotFoundError, ValidationError } from "@/server/errors";
import { cleaningBookingRepo } from "@/server/repositories/cleaning-booking.repo";
import { hostelDetailRepo } from "@/server/repositories/hostel-detail.repo";
import { swapRequestRepo } from "@/server/repositories/swap-request.repo";
import { mobileRepo } from "@/server/repositories/mobile.repo";
import { profileEditRepo } from "@/server/repositories/profile-edit.repo";
import { MOBILE_TAKEN, roomFullMessage, studentRepo } from "@/server/repositories/student.repo";
import { callerWing, requireHostel, requireRole, wingAllowed } from "@/server/services/auth.service";
import { loadCatalog } from "@/server/services/hostel-catalog.service";
import type { Course, SessionUser } from "@/types";
import type { StudentSheetDTO, StudentSheetRow } from "@/types/students-sheet";

// A swap request in any of these statuses is still going on (same list as the student profile).
const OPEN_SWAP_STATUSES = ["Pending", "Forwarded", "Accepted", "AwaitingRoom", "Waiting", "RoomAssigned"];

function toRow(s: Awaited<ReturnType<typeof studentRepo.listByHostel>>[number]): StudentSheetRow {
  return {
    studentId: s.studentId,
    name: s.fullName,
    rollNo: s.studentId,
    email: s.googleEmail,
    batch: s.batch,
    wing: s.wing,
    roomNo: s.roomNo,
    course: s.course as Course,
    mobileNo: s.mobileNo ?? "",
  };
}

/** The caretaker's "Students" sheet: every student of THEIR hostel (all wings), the edit switch, and the mobile number fix. */
export const studentsSheetService = {
  async get(user: SessionUser): Promise<StudentSheetDTO> {
    requireRole(user, ["Caretaker"]);
    const hostelId = requireHostel(user);
    const rows = (await studentRepo.listByHostel(hostelId)).filter((s) => wingAllowed(user, s.wing)).map(toRow);
    const catalog = await loadCatalog();
    const mine = callerWing(user); // a caretaker of one wing sees only that wing
    return {
      hostelName: getHostel(catalog, hostelId)?.name ?? hostelId,
      wings: [...wingsOf(catalog, hostelId)].filter((w) => !mine || String(w).toUpperCase() === mine),
      rows,
      batches: [...new Set(rows.map((r) => r.batch))].sort(),
      editWindow: await profileEditRepo.get(hostelId),
    };
  },

  /** Closed / every student / only these batches. Takes effect at once (students are checked on every save). */
  async setEditWindow(user: SessionUser, input: EditWindowInput): Promise<StudentSheetDTO["editWindow"]> {
    requireRole(user, ["Caretaker"]);
    const hostelId = requireHostel(user);
    await profileEditRepo.set(hostelId, { mode: input.mode, batches: input.mode === "batches" ? [...new Set(input.batches)].sort() : [] });
    return profileEditRepo.get(hostelId);
  },

  /**
   * The caretaker changes a student's mobile number, wing and/or room number (own hostel only).
   * The new wing and room go through the same checks as a room a caretaker assigns in a swap: the wing must exist,
   * the room must fit the numbering and the floors of the wing, and it must be inside the "Hostel detail" ranges.
   * Refused while the student has an open swap request or an upcoming cleaning booking, because those point at the old room.
   */
  async updateDetails(user: SessionUser, studentId: string, input: StudentEditInput): Promise<StudentSheetRow> {
    requireRole(user, ["Caretaker"]);
    const hostelId = requireHostel(user);
    const found = await studentRepo.findById(studentId);
    if (!found || found.hostelId !== hostelId || !wingAllowed(user, found.wing)) throw new NotFoundError("Student not found.");

    // ---- check everything first, then save ----
    const wing = (input.wing ?? found.wing).trim().toUpperCase();
    const roomNo = (input.roomNo ?? found.roomNo).trim();
    const roomChanged = wing !== found.wing.trim().toUpperCase() || roomNo !== found.roomNo.trim();
    if (roomChanged) {
      const catalog = await loadCatalog();
      const problem =
        wingError(catalog, hostelId, wing) ??
        roomError(catalog, hostelId, roomNo, wing) ??
        studentRoomError(await hostelDetailRepo.list(hostelId), catalog, hostelId, wing, roomNo);
      if (problem) throw new ValidationError(problem);
      if (await studentRepo.roomIsFull(hostelId, wing, roomNo, found.studentId)) {
        throw new ConflictError(roomFullMessage(wing, roomNo));
      }

      const openSwap = (await swapRequestRepo.listByStudent(found.studentId)).some((s) => OPEN_SWAP_STATUSES.includes(s.status));
      const today = todayISO();
      const upcoming = (await cleaningBookingRepo.listByStudent(found.studentId)).some(
        (b) => b.status === "Confirmed" && b.bookingDate >= today,
      );
      if (openSwap || upcoming) {
        throw new ConflictError(
          "This student has an open room swap request or an upcoming cleaning booking. Finish or cancel it before changing the wing or room.",
        );
      }
    }
    if (input.mobileNo !== undefined) {
      const owner = await studentRepo.findByMobile(input.mobileNo);
      if (owner && owner.studentId !== found.studentId) throw new ConflictError(MOBILE_TAKEN);
    }

    if (roomChanged) await studentRepo.updateRoom(found.studentId, wing, roomNo);
    if (input.mobileNo !== undefined) await mobileRepo.set(found.studentId, input.mobileNo);
    return toRow({ ...found, wing, roomNo, mobileNo: input.mobileNo ?? found.mobileNo });
  },

  /**
   * The caretaker removes a student of THEIR hostel. Everything that belongs to the student is deleted: complaints,
   * room-swap requests (with their attachments), cleaning bookings and the profile (hostel, wing, room, course, batch,
   * mobile). The student can still sign in, but has no profile, so they must fill in all their hostel details again.
   */
  async remove(user: SessionUser, studentId: string): Promise<{ removed: string; swapRequests: number; complaints: number; cleaningBookings: number }> {
    requireRole(user, ["Caretaker"]);
    const hostelId = requireHostel(user);
    const found = await studentRepo.findById(studentId);
    // A student of another hostel looks the same as one that does not exist.
    if (!found || found.hostelId !== hostelId || !wingAllowed(user, found.wing)) throw new NotFoundError("Student not found.");
    const deleted = await studentRepo.removeWithDependents(found.studentId);
    return { removed: found.studentId, ...deleted };
  },

  /** Mobile number only (kept for older callers; the sheet now uses updateDetails). */
  async updateMobile(user: SessionUser, studentId: string, input: StudentMobileInput): Promise<StudentSheetRow> {
    requireRole(user, ["Caretaker"]);
    const hostelId = requireHostel(user);
    const found = await studentRepo.findById(studentId);
    // A student of another hostel looks the same as one that does not exist.
    if (!found || found.hostelId !== hostelId || !wingAllowed(user, found.wing)) throw new NotFoundError("Student not found.");

    const owner = await studentRepo.findByMobile(input.mobileNo);
    if (owner && owner.studentId !== found.studentId) throw new ConflictError(MOBILE_TAKEN);

    await mobileRepo.set(found.studentId, input.mobileNo);
    return toRow({ ...found, mobileNo: input.mobileNo });
  },
};
