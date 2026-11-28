import { randomUUID } from "node:crypto";
import { SWAP_DISABLED_MESSAGE, reapplyDate, reapplyMessage } from "@/lib/swap-labels";
import {
  ALLOWED_ATTACHMENT_TYPES,
  MAX_ATTACHMENT_BYTES,
  ROOM_DECLINE_REASON_MIN_CHARS,
  SWAP_CANCEL_REASON_MIN_CHARS,
} from "@/lib/constants";
import type {
  CancelSwapInput,
  DecisionInput,
  MessageInput,
  RoomResponseInput,
  SubmitSwapInput,
} from "@/lib/validators/swap.schema";
import type { SwapRequestRow } from "@/server/db/memory-store";
import { ConflictError, NotFoundError, ValidationError } from "@/server/errors";
import { addNote, notesFor } from "@/server/swap-notes";
import { mobileRepo } from "@/server/repositories/mobile.repo";
import { attachmentRepo } from "@/server/repositories/attachment.repo";
import { requireHostel, requireRole } from "@/server/services/auth.service";
import { swapSettingRepo } from "@/server/repositories/swap-setting.repo";
import { studentRepo } from "@/server/repositories/student.repo";
import {
  swapRequestRepo,
  type SwapWithStudent,
} from "@/server/repositories/swap-request.repo";
import { profileService } from "@/server/services/profile.service";
import { fileStorage } from "@/server/storage/file-storage.client";
import type {
  SessionUser,
  StaffSwapDTO,
  SwapDTO,
  SwapStatsDTO,
  SwapStatus,
} from "@/types";

/**
 * A request is finished once it is rejected, the student accepted or rejected the assigned room, or the student
 * cancelled it. RoomAssigned is NOT finished: the student still has to accept or reject the new room.
 */
const FINISHED: SwapStatus[] = ["Rejected", "RoomAccepted", "RoomDeclined", "Cancelled"];

/** The student can cancel until the request is rejected or they accept (or reject) the assigned room. */
const CANCELLABLE: SwapStatus[] = ["Pending", "Forwarded", "Accepted", "AwaitingRoom", "Waiting", "RoomAssigned"];

/** When a finished request was closed. Older rows have no closed_at: fall back to the date they were answered or created. */
function closedAtOf(row: SwapRequestRow): string | null {
  if (!FINISHED.includes(row.status as SwapStatus)) return null;
  return row.closedAt ?? row.cancelledAt ?? row.roomRespondedAt ?? row.createdAt;
}

/** True while a finished request still blocks a new one (SWAP_REAPPLY_AFTER_DAYS days after it was closed). */
function stillBlocked(row: SwapRequestRow, now: Date = new Date()): boolean {
  const closed = closedAtOf(row);
  return closed !== null && reapplyDate(closed).getTime() > now.getTime();
}

function checkFile(file: File) {
  if (file.size > MAX_ATTACHMENT_BYTES) {
    throw new ValidationError(
      `The file is too large (maximum ${MAX_ATTACHMENT_BYTES / 1024 / 1024} MB).`,
    );
  }

  if (!(ALLOWED_ATTACHMENT_TYPES as readonly string[]).includes(file.type)) {
    throw new ValidationError("Attach a PDF, JPG or PNG file.");
  }
}

async function toDTO(row: SwapRequestRow): Promise<SwapDTO> {
  const attachment = row.attachmentId
    ? await attachmentRepo.findById(row.attachmentId)
    : undefined;

  return {
    id: row.swapId,
    reason: row.reason,
    status: row.status as SwapStatus,
    createdAt: row.createdAt,
    attachmentName: attachment?.fileName ?? null,
    attachmentUrl: attachment
      ? fileStorage.viewUrl(attachment.storageFileId)
      : null,
    assignedWing: row.assignedWing,
    assignedRoom: row.assignedRoom,
    wardenComment: row.wardenComment,
    canCancel: CANCELLABLE.includes(row.status as SwapStatus),
    // Pending = still with the caretaker, so it can be cancelled with one click. Every later status means the
    // request was already forwarded to the warden, so a justification is needed.
    cancelNeedsReason: row.status !== "Pending",
    cancelledAt: row.cancelledAt,
    cancelReason: row.cancelReason,
    closedAt: closedAtOf(row),
    reapplyOn: stillBlocked(row) ? reapplyDate(closedAtOf(row)!).toISOString() : null,
    canRespondToRoom: row.status === "RoomAssigned",
    roomRespondedAt: row.roomRespondedAt,
    roomResponseReason: row.roomResponseReason,
  };
}

// Student side (submit, listMine) and warden side (listForWarden, message, decide, stats).
// forward / assignRoom / markAwaitingRoom live in caretaker-swap.service.ts.

async function toStaffDTO({
  swap,
  student,
}: SwapWithStudent): Promise<StaffSwapDTO> {
  return {
    ...(await toDTO(swap)),
    wardenComment: notesFor(swap.wardenComment, "Warden"),
    caretakerComment: swap.caretakerComment ?? null,
    studentName: student.fullName,
    wing: student.wing,
    roomNo: student.roomNo,
    batch: student.batch,
    course: student.course as StaffSwapDTO["course"],
    email: student.googleEmail,
    mobileNo: (await mobileRepo.get(student.studentId)) ?? "",
  };
}

/** Finds a request that was forwarded to this warden. Anyone else's looks like it does not exist. */
async function loadForWarden(user: SessionUser, swapId: string) {
  requireRole(user, ["Warden"]);

  const swap = await swapRequestRepo.findById(swapId);
  const student = swap && (await studentRepo.findById(swap.studentId));

  if (!swap || !student || swap.wardenId !== user.userId) {
    throw new NotFoundError("Swap request not found.");
  }

  return { swap, student };
}

function mustBe(status: string, allowed: SwapStatus[], action: string) {
  if (!allowed.includes(status as SwapStatus)) {
    throw new ConflictError(
      `This request is "${status}", so it cannot be ${action}.`,
    );
  }
}

export const swapService = {
  async submit(
    email: string,
    input: SubmitSwapInput,
    file?: File | null,
    driveAccessToken?: string | null,
  ): Promise<SwapDTO> {
    const student = await profileService.requireProfile(email);

    // The caretaker can switch new requests off for the hostel (requests already in progress are not affected).
    if (!(await swapSettingRepo.isEnabled(student.hostelId))) {
      throw new ConflictError(SWAP_DISABLED_MESSAGE);
    }

    // One request at a time: a new one is allowed only when the previous one was rejected or got its room.
    const mine = await swapRequestRepo.listByStudent(student.studentId);

    if (mine.some((s) => !FINISHED.includes(s.status as SwapStatus))) {
      throw new ConflictError(
        "You already have a room swap request in progress. You can send a new one after it is rejected or a room is assigned.",
      );
    }

    // After a rejection, a cancellation or an answered room the student must wait before applying again.
    const blocking = mine
      .filter((s) => stillBlocked(s))
      .sort((a, b) => reapplyDate(closedAtOf(b)!).getTime() - reapplyDate(closedAtOf(a)!).getTime())[0];

    if (blocking) {
      throw new ConflictError(reapplyMessage(blocking.status, closedAtOf(blocking)!));
    }

    let attachmentId: string | null = null;

    if (file && file.size > 0) {
      checkFile(file);

      const { storageFileId } = await fileStorage.upload(
        file,
        driveAccessToken ?? null,
      );

      const saved = await attachmentRepo.insert({
        attachmentId: randomUUID(),
        storageFileId,
        fileName: file.name.split(/[\\/]/).pop()!.slice(0, 120),
        uploadedAt: new Date().toISOString(),
      });

      attachmentId = saved.attachmentId;
    }

    const row = await swapRequestRepo.insert({
      swapId: randomUUID(),
      studentId: student.studentId,
      reason: input.reason,
      attachmentId,
      status: "Pending",
      assignedWing: null,
      assignedRoom: null,
      caretakerId: null,
      wardenId: null,
      wardenComment: null,
      createdAt: new Date().toISOString(),
      cancelledAt: null,
      cancelReason: null,
      closedAt: null,
      roomRespondedAt: null,
      roomResponseReason: null,
    });

    return toDTO(row);
  },

  /**
   * The student cancels their own request, any time until it is rejected or a room is assigned.
   *  - Still Pending (the caretaker has not forwarded it to the warden): cancelled straight away.
   *  - Already forwarded (Forwarded, Accepted, Waiting, ...): a justification is required.
   * The request is kept as "Cancelled" and deleted from the database CANCELLED_SWAP_KEEP_DAYS (60) days later.
   * The caretaker (and the warden, if it had been forwarded) see it as Cancelled with the reason.
   */
  async cancel(email: string, swapId: string, input: CancelSwapInput = {}): Promise<SwapDTO> {
    const student = await profileService.requireProfile(email);
    const swap = await swapRequestRepo.findById(swapId);

    // Someone else's request looks the same as one that does not exist.
    if (!swap || swap.studentId !== student.studentId) {
      throw new NotFoundError("Swap request not found.");
    }

    if (swap.status === "Cancelled") {
      throw new ConflictError("This request is already cancelled.");
    }

    if (!CANCELLABLE.includes(swap.status as SwapStatus)) {
      throw new ConflictError(
        swap.status === "Rejected"
          ? "This request was rejected, so there is nothing to cancel."
          : "You already answered the assigned room, so this request can no longer be cancelled.",
      );
    }

    const forwarded = swap.status !== "Pending";
    const reason = input.reason?.trim() ?? "";

    if (forwarded && reason.length < SWAP_CANCEL_REASON_MIN_CHARS) {
      throw new ValidationError(
        `This request was already sent to the warden. Please tell us why you want to cancel it (at least ${SWAP_CANCEL_REASON_MIN_CHARS} characters).`,
      );
    }

    const nowIso = new Date().toISOString();
    const updated = await swapRequestRepo.cancel(swap.swapId, student.studentId, swap.status, {
      cancelledAt: nowIso,
      closedAt: nowIso,
      cancelReason: forwarded ? reason : null,
    });

    // Its status changed a moment ago (for example the caretaker forwarded it), so the rules above may differ now.
    if (!updated) {
      throw new ConflictError("This request was just updated. Please refresh and try again.");
    }

    return toDTO(updated);
  },

  /**
   * The student answers the room the caretaker assigned (status RoomAssigned):
   *  - Accept -> RoomAccepted. The request is finished.
   *  - Reject -> RoomDeclined. A reason is required; the warden and the caretaker can read it. The request is finished
   *    and the student may send a new one.
   */
  async respondToRoom(email: string, swapId: string, input: RoomResponseInput): Promise<SwapDTO> {
    const student = await profileService.requireProfile(email);
    const swap = await swapRequestRepo.findById(swapId);

    if (!swap || swap.studentId !== student.studentId) {
      throw new NotFoundError("Swap request not found.");
    }

    if (swap.status !== "RoomAssigned") {
      throw new ConflictError(
        swap.status === "RoomAccepted" || swap.status === "RoomDeclined"
          ? "You already answered this room."
          : swap.status === "Cancelled"
            ? "This request was cancelled."
            : "No room has been assigned to this request yet.",
      );
    }

    const reason = input.reason?.trim() ?? "";

    if (input.decision === "Reject" && reason.length < ROOM_DECLINE_REASON_MIN_CHARS) {
      throw new ValidationError(
        `Please tell us why you are rejecting this room (at least ${ROOM_DECLINE_REASON_MIN_CHARS} characters). Your warden and caretaker will read it.`,
      );
    }

    const answeredAt = new Date().toISOString();
    const updated = await swapRequestRepo.respondToRoom(swap.swapId, student.studentId, {
      status: input.decision === "Accept" ? "RoomAccepted" : "RoomDeclined",
      roomRespondedAt: answeredAt,
      closedAt: answeredAt,
      roomResponseReason: input.decision === "Reject" ? reason : null,
    });

    // The student cancelled in another tab a moment ago.
    if (!updated) {
      throw new ConflictError("This request was just updated. Please refresh and try again.");
    }

    return toDTO(updated);
  },

  /** My swap requests, newest first. Empty (not an error) while there is no profile. */
  async listMine(email: string): Promise<SwapDTO[]> {
    await swapRequestRepo.clearMessagesOfClosed();
    await swapRequestRepo.purgeExpiredCancelled(); // cancelled requests are deleted after 60 days

    const profile = await profileService.getProfile(email);
    if (!profile) return [];

    const rows = await swapRequestRepo.listByStudent(profile.studentId);
    return Promise.all(rows.map(toDTO));
  },

  /** Warden: the requests the caretakers forwarded to me, newest first. */
  async listForWarden(user: SessionUser): Promise<StaffSwapDTO[]> {
    requireRole(user, ["Warden"]);

    if (!user.userId) return [];

    await swapRequestRepo.clearMessagesOfClosed();
    await swapRequestRepo.purgeExpiredCancelled();

    const rows = await swapRequestRepo.listByWarden(user.userId);
    return Promise.all(rows.map(toStaffDTO));
  },

  /**
   * Warden: send a message to the student while the request is Forwarded.
   * The message is saved without changing the request status.
   */
  async message(
    user: SessionUser,
    swapId: string,
    input: MessageInput,
  ): Promise<StaffSwapDTO> {
    const { swap, student } = await loadForWarden(user, swapId);

    mustBe(swap.status, ["Forwarded"], "messaged now");

    const wardenComment = addNote(
      swap.wardenComment,
      "Warden",
      input.message,
    );

    const updated = await swapRequestRepo.update(swapId, {
      wardenComment,
    });

    if (!updated) {
      throw new NotFoundError("Swap request not found.");
    }

    return toStaffDTO({ swap: updated, student });
  },

  /** Warden: Forwarded -> Accepted or Rejected. A Reject needs a comment (checked by the schema). */
  async decide(
    user: SessionUser,
    swapId: string,
    input: DecisionInput,
  ): Promise<StaffSwapDTO> {
    const { swap, student } = await loadForWarden(user, swapId);

    mustBe(swap.status, ["Forwarded"], "decided now");

    // The warden's comment is saved for both decisions, so the student can read why (or what to do next).
    // A rejection also drops the caretaker's note to the warden: it has done its job.
    const wardenComment = input.comment
      ? addNote(swap.wardenComment, "Warden", input.comment)
      : swap.wardenComment;

    const updated = await swapRequestRepo.update(
      swapId,
      input.decision === "Reject"
        ? {
            status: "Rejected",
            closedAt: new Date().toISOString(),
            wardenComment,
            caretakerComment: null,
          }
        : {
            status: "Accepted",
            wardenComment,
          },
    );

    if (!updated) {
      throw new NotFoundError("Swap request not found.");
    }

    return toStaffDTO({ swap: updated, student });
  },

  /** Warden: anonymous numbers for my hostel (per batch and per course). */
  async stats(user: SessionUser): Promise<SwapStatsDTO> {
    requireRole(user, ["Warden"]);

    const { byBatch, byCourse } =
      await swapRequestRepo.countsByBatchAndCourse(requireHostel(user));

    const rows = (m: Map<string, number>) =>
      [...m.entries()]
        .map(([label, count]) => ({ label, count }))
        .sort(
          (a, b) =>
            b.count - a.count || a.label.localeCompare(b.label),
        );

    return {
      total: [...byCourse.values()].reduce((a, b) => a + b, 0),
      byBatch: rows(byBatch),
      byCourse: rows(byCourse),
    };
  },
};