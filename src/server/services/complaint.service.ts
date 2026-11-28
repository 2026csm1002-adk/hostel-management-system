import { randomUUID } from "node:crypto";
import { REREGISTER_AFTER_DAYS } from "@/lib/constants";
import { daysBetween, isoDateInZone, todayISO } from "@/lib/dates";
import type { CreateComplaintInput } from "@/lib/validators/complaint.schema";
import type { ComplaintRow } from "@/server/db/memory-store";
import { ConflictError, NotFoundError, ValidationError } from "@/server/errors";
import { complaintRepo } from "@/server/repositories/complaint.repo";
import { profileService } from "@/server/services/profile.service";
import type { ComplaintCategory, ComplaintDTO, ComplaintStatus } from "@/types";

function daysOld(row: ComplaintRow): number {
  return daysBetween(isoDateInZone(new Date(row.createdAt)), todayISO());
}

function toDTO(row: ComplaintRow, reregistered: boolean): ComplaintDTO {
  const days = daysOld(row);
  return {
    id: row.complaintId,
    category: row.category as ComplaintCategory,
    description: row.description,
    status: row.status as ComplaintStatus,
    createdAt: row.createdAt,
    daysOld: days,
    // A ticket that is itself a re-registration keeps the old date, so it would look "7 days old" at once:
    // it cannot be re-registered again.
    canReregister: row.status !== "Resolved" && row.status !== "Cancelled" && days >= REREGISTER_AFTER_DAYS && !reregistered && !row.reregisteredFrom,
    reregisteredFrom: row.reregisteredFrom,
    reregistered,
    // The student can cancel only until the caretaker marks it "in progress". A ticket that was re-registered
    // is closed together with the newer one, so cancel the newer ticket instead.
    canCancel: row.status === "Open" && !reregistered,
    cancelledAt: row.cancelledAt,
  };
}

function newComplaint(
  studentId: string,
  input: CreateComplaintInput,
  from: string | null,
  createdAt: string = new Date().toISOString(),
): ComplaintRow {
  return {
    complaintId: randomUUID(),
    studentId,
    category: input.category,
    description: input.description,
    status: "Open",
    createdAt,
    resolvedAt: null,
    reregisteredFrom: from,
    cancelledAt: null,
  };
}

export const complaintService = {
  async create(email: string, input: CreateComplaintInput): Promise<ComplaintDTO> {
    const student = await profileService.requireProfile(email);
    const row = await complaintRepo.insert(newComplaint(student.studentId, input, null));
    return toDTO(row, false);
  },

  /** My complaints, newest first. Empty (not an error) while there is no profile. */
  async listMine(email: string): Promise<ComplaintDTO[]> {
    const profile = await profileService.getProfile(email);
    if (!profile) return [];
    await complaintRepo.purgeExpiredCancelled(); // cancelled complaints disappear 6 months after cancellation
    const rows = await complaintRepo.listByStudent(profile.studentId);
    const replaced = new Set(rows.map((r) => r.reregisteredFrom).filter(Boolean));
    return rows.map((r) => toDTO(r, replaced.has(r.complaintId)));
  },

  /**
   * The student who made the complaint marks it as resolved. A complaint that was re-registered cannot be
   * resolved itself: the newer ticket is the live one, and resolving that also closes the older tickets it replaced.
   */
  async markResolved(email: string, complaintId: string): Promise<ComplaintDTO> {
    const student = await profileService.requireProfile(email);
    const row = await complaintRepo.findById(complaintId);
    if (!row || row.studentId !== student.studentId) throw new NotFoundError("Complaint not found.");

    if (row.status === "Resolved") throw new ValidationError("This complaint is already resolved.");
    if (row.status === "Cancelled") throw new ValidationError("This complaint was cancelled.");
    if (await complaintRepo.hasBeenReregistered(row.complaintId)) {
      throw new ValidationError("This complaint was re-registered. Mark the newer ticket as resolved instead.");
    }

    const now = new Date().toISOString();
    const resolved = await complaintRepo.markResolved(row.complaintId, now);
    if (!resolved) throw new ConflictError("This complaint is already resolved."); // someone resolved it a moment ago

    // The older tickets this one replaced are done too.
    let older = resolved.reregisteredFrom;
    while (older) {
      const parent = await complaintRepo.findById(older);
      if (!parent || parent.studentId !== student.studentId) break;
      await complaintRepo.markResolved(parent.complaintId, now);
      older = parent.reregisteredFrom;
    }
    return toDTO(resolved, false);
  },

  /**
   * The student cancels their own complaint, but only while it is still Open (the caretaker has not marked it
   * "in progress"). The complaint is NOT deleted: it shows as "Cancelled" and is removed
   * CANCELLED_COMPLAINT_KEEP_DAYS days (6 months) later (see complaintRepo.purgeExpiredCancelled). The caretaker's
   * "All Complaint" Excel/PDF list it on the "Cancelled" sheet / page until then.
   */
  async cancel(email: string, complaintId: string): Promise<ComplaintDTO> {
    const student = await profileService.requireProfile(email);
    const row = await complaintRepo.findById(complaintId);
    if (!row || row.studentId !== student.studentId) throw new NotFoundError("Complaint not found.");

    if (row.status === "Cancelled") throw new ValidationError("This complaint is already cancelled.");
    if (row.status === "Resolved") throw new ValidationError("This complaint is already resolved, so it cannot be cancelled.");
    if (row.status !== "Open") {
      throw new ConflictError("The caretaker has already started working on this complaint, so it can no longer be cancelled.");
    }
    if (await complaintRepo.hasBeenReregistered(row.complaintId)) {
      throw new ValidationError("This complaint was re-registered. Cancel the newer ticket instead.");
    }

    const now = new Date().toISOString();
    const cancelled = await complaintRepo.markCancelled(row.complaintId, now);
    // The caretaker marked it "in progress" a moment ago.
    if (!cancelled) throw new ConflictError("The caretaker has just started working on this complaint, so it can no longer be cancelled.");

    // The older tickets this one replaced are cancelled too (same as when a re-registered complaint is resolved).
    let older = cancelled.reregisteredFrom;
    while (older) {
      const parent = await complaintRepo.findById(older);
      if (!parent || parent.studentId !== student.studentId) break;
      await complaintRepo.markCancelled(parent.complaintId, now);
      older = parent.reregisteredFrom;
    }
    return toDTO(cancelled, false);
  },

  /**
   * Not resolved, at least 7 days old, and not already re-registered. The new ticket is a fresh complaint
   * (status Open) but keeps the ORIGINAL date, so it still shows how long the problem has been waiting.
   */
  async reregister(email: string, complaintId: string): Promise<ComplaintDTO> {
    const student = await profileService.requireProfile(email);
    const old = await complaintRepo.findById(complaintId);
    if (!old || old.studentId !== student.studentId) throw new NotFoundError("Complaint not found.");

    if (old.status === "Resolved") throw new ValidationError("This complaint is already resolved.");
    if (old.status === "Cancelled") throw new ValidationError("This complaint was cancelled.");
    if (daysOld(old) < REREGISTER_AFTER_DAYS) {
      throw new ValidationError(`A complaint can be re-registered after ${REREGISTER_AFTER_DAYS} days.`);
    }
    if (await complaintRepo.hasBeenReregistered(old.complaintId)) {
      throw new ConflictError("This complaint was already re-registered.");
    }

    if (old.reregisteredFrom) {
      throw new ConflictError("This ticket is already a re-registered one, so it cannot be re-registered again.");
    }

    const row = await complaintRepo.insert(
      newComplaint(
        student.studentId,
        { category: old.category as ComplaintCategory, description: old.description },
        old.complaintId,
        old.createdAt, // the back date
      ),
    );
    return toDTO(row, false);
  },
};
