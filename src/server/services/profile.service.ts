import type { Catalog } from "@/lib/hostel-catalog";
import { getHostel, wingError } from "@/lib/hostels";
import { studentRoomError } from "@/lib/hostel-detail";
import { MOBILE_ERROR, normalizeMobile } from "@/lib/mobile";
import { canEditProfile } from "@/lib/profile-edit";
import { floorFromRoom, floorLabel, roomError } from "@/lib/room";
import { parseStudentEmail } from "@/lib/student-identity";
import type { ProfileInput } from "@/lib/validators/profile.schema";
import type { StudentRow } from "@/server/db/memory-store";
import { ConflictError, ForbiddenError, ValidationError } from "@/server/errors";
import { hostelDetailRepo } from "@/server/repositories/hostel-detail.repo";
import { cleaningBookingRepo } from "@/server/repositories/cleaning-booking.repo";
import { mobileRepo } from "@/server/repositories/mobile.repo";
import { profileEditRepo } from "@/server/repositories/profile-edit.repo";
import { swapRequestRepo } from "@/server/repositories/swap-request.repo";
import { MOBILE_TAKEN, roomFullMessage, studentRepo } from "@/server/repositories/student.repo";
import { loadCatalog } from "@/server/services/hostel-catalog.service";
import { todayISO } from "@/lib/dates";
import type { StudentProfile } from "@/types";

// A swap request in any of these statuses is still going on (a room given is still waiting for the student's answer).
const OPEN_SWAP_STATUSES = ["Pending", "Forwarded", "Accepted", "AwaitingRoom", "Waiting", "RoomAssigned"];

/** Database row -> what the browser receives (adds hostel name and the floor). */
export function toProfile(row: StudentRow, mobileNo: string | null, catalog: Catalog, canEditDetails = false): StudentProfile {
  const floor = floorFromRoom(catalog, row.roomNo, row.hostelId) ?? 0;
  return {
    studentId: row.studentId,
    fullName: row.fullName,
    email: row.googleEmail,
    hostelId: row.hostelId,
    hostelName: getHostel(catalog, row.hostelId)?.name ?? row.hostelId,
    wing: row.wing,
    roomNo: row.roomNo,
    floor,
    floorLabel: floorLabel(floor),
    course: row.course as StudentProfile["course"],
    batch: row.batch,
    mobileNo: mobileNo ?? "",
    canEditDetails,
  };
}

/** Whether the caretaker of this student's hostel has opened profile editing for the student's batch. */
async function editingOpenFor(row: StudentRow): Promise<boolean> {
  return canEditProfile(await profileEditRepo.get(row.hostelId), row.batch);
}

export const profileService = {
  /** null while the student has not saved a profile yet. */
  async getProfile(email: string): Promise<StudentProfile | null> {
    const row = await studentRepo.findByEmail(email.trim().toLowerCase());
    return row
      ? toProfile(row, await mobileRepo.get(row.studentId), await loadCatalog(), await editingOpenFor(row))
      : null;
  },

  /** Every request feature (cleaning, complaint, swap) needs a saved profile. */
  async requireProfile(email: string): Promise<StudentRow> {
    const row = await studentRepo.findByEmail(email.trim().toLowerCase());
    // A profile without a mobile number is an old, incomplete one: it must be completed first.
    if (!row || !(await mobileRepo.get(row.studentId))) {
      throw new ValidationError("Please complete your profile first.");
    }
    return row;
  },

  /**
   * Keeps the saved name the same as the name on the student's Google account. Does nothing when Google
   * gave no name (the saved one stays; no placeholder is ever made up).
   */
  async syncNameFromGoogle(email: string, googleName: string | null | undefined): Promise<void> {
    const name = googleName?.replace(/\s+/g, " ").trim();
    if (!name) return;
    try {
      const row = await studentRepo.findByEmail(email.trim().toLowerCase());
      if (row && row.fullName !== name) await studentRepo.upsert({ ...row, fullName: name });
    } catch (e) {
      console.error("[profile] could not update the name from Google:", e);
    }
  },

  /** `googleName` is the name on the signed-in Google account; when there is one it is used, not what the browser sent. */
  async upsertProfile(email: string, data: ProfileInput, googleName?: string | null): Promise<StudentProfile> {
    // Nothing is saved until every detail is filled (the form checks this too, this service is also called without it).
    const fullName = googleName?.replace(/\s+/g, " ").trim() || data.fullName?.replace(/\s+/g, " ").trim();
    if (!fullName) throw new ValidationError("Enter your full name.");
    if (!data.course) throw new ValidationError("Choose your course.");
    if (!data.mobileNo?.trim()) throw new ValidationError("Enter your mobile number.");
    const mobileNo = normalizeMobile(data.mobileNo);
    if (!mobileNo) throw new ValidationError(`${MOBILE_ERROR}.`);

    const identity = parseStudentEmail(email);
    const existing = await studentRepo.findByEmail(identity.email);

    // Roll no and batch are read-only once the profile exists.
    const studentId = existing?.studentId ?? identity.rollNo ?? data.rollNo?.toUpperCase();
    const batch = existing?.batch ?? identity.batch ?? data.batch;
    if (!studentId) throw new ValidationError("Enter your roll number.");
    if (!batch) throw new ValidationError("Enter your batch.");

    if (!existing && (await studentRepo.findById(studentId))) {
      throw new ConflictError("This roll number already belongs to another profile.");
    }

    // After the first save the student cannot change the room here: a new room comes only from a room swap request
    // (the room is updated when the student accepts the room the caretaker assigns).
    if (existing && data.roomNo.trim().toUpperCase() !== existing.roomNo.trim().toUpperCase()) {
      throw new ValidationError("Your room number can be changed only through a room swap request.");
    }

    // The mobile number, wing, hostel and course can be changed only while the caretaker has opened editing for the
    // student's batch. Otherwise the student has to meet the caretaker (who can change the mobile number).
    if (existing) {
      const wants =
        data.hostelId !== existing.hostelId ||
        data.wing.trim().toUpperCase() !== existing.wing.trim().toUpperCase() ||
        data.course !== existing.course ||
        // an old profile that never had a number is only being completed, which is always allowed
        (existing.mobileNo !== null && mobileNo !== existing.mobileNo);
      if (wants) {
        if (!(await editingOpenFor(existing))) {
          throw new ForbiddenError("Profile editing is closed right now. Please meet your caretaker to change your details.");
        }
        // A new hostel or wing while a swap request or a cleaning booking is open would leave it pointing at the old place.
        if (data.hostelId !== existing.hostelId || data.wing.trim().toUpperCase() !== existing.wing.trim().toUpperCase()) {
          const openSwap = (await swapRequestRepo.listByStudent(existing.studentId)).some((s) => OPEN_SWAP_STATUSES.includes(s.status));
          const today = todayISO();
          const upcoming = (await cleaningBookingRepo.listByStudent(existing.studentId)).some(
            (b) => b.status === "Confirmed" && b.bookingDate >= today,
          );
          if (openSwap || upcoming) {
            throw new ConflictError(
              "You cannot change your hostel or wing while you have an open room swap request or an upcoming cleaning booking. Finish or cancel it first.",
            );
          }
        }
      }
    }

    // One number, one student. (The unique index in the database is the final guard if two students save at the same moment.)
    const owner = await studentRepo.findByMobile(mobileNo);
    if (owner && owner.studentId !== studentId) throw new ConflictError(MOBILE_TAKEN);
    // The same checks as the form validation, because this service is also called without it.
    const catalog = await loadCatalog();
    const problem = wingError(catalog, data.hostelId, data.wing) ?? roomError(catalog, data.hostelId, data.roomNo, data.wing);
    if (problem) throw new ValidationError(problem);
    // The caretaker's Hostel detail: the room must be inside the range of its wing and floor, and not one of the
    // rooms kept back from students.
    const detailProblem = studentRoomError(await hostelDetailRepo.list(data.hostelId), catalog, data.hostelId, data.wing, data.roomNo);
    if (detailProblem) throw new ValidationError(detailProblem);
    // At most 2 students per room of a wing. (An existing profile keeps its room, so only a new profile can run into this.)
    if (!existing && (await studentRepo.roomIsFull(data.hostelId, data.wing, data.roomNo))) {
      throw new ConflictError(roomFullMessage(data.wing, data.roomNo));
    }

    const saved = await studentRepo.upsert({
      studentId,
      fullName,
      googleEmail: identity.email,
      hostelId: data.hostelId,
      wing: data.wing.toUpperCase(),
      roomNo: data.roomNo,
      course: data.course,
      batch,
      mobileNo,
    });
    return toProfile(saved, mobileNo, catalog, await editingOpenFor(saved));
  },
};
