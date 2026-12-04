import type { Catalog } from "@/lib/hostel-catalog";
import { studentRoomError } from "@/lib/hostel-detail";
import { wingError, wingsOf } from "@/lib/hostels";
import { roomError } from "@/lib/room";
import { loadCatalog } from "@/server/services/hostel-catalog.service";
import { hostelDetailRepo } from "@/server/repositories/hostel-detail.repo";
import type {
  AssignRoomInput,
  ForwardInput,
} from "@/lib/validators/caretaker-swap.schema";
import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  ValidationError,
} from "@/server/errors";
import { attachmentRepo } from "@/server/repositories/attachment.repo";
import { caretakerSwapRepo } from "@/server/repositories/caretaker-swap.repo";
import { mobileRepo } from "@/server/repositories/mobile.repo";
import { fileStorage } from "@/server/storage/file-storage.client";
import { staffUserRepo } from "@/server/repositories/staff-user.repo";
import { roomFullMessage, studentRepo } from "@/server/repositories/student.repo";
import {
  swapRequestRepo,
  type SwapWithStudent,
} from "@/server/repositories/swap-request.repo";
import { addNote, notesFor } from "@/server/swap-notes";
import { callerWing, requireHostel, requireRole, wingAllowed } from "@/server/services/auth.service";
import type { MessageInput } from "@/lib/validators/swap.schema";
import type {
  SessionUser,
  StaffSwapDTO,
  SwapStatus,
} from "@/types";
import type { CaretakerSwapDTO } from "@/types/caretaker";

// Status flow: Pending -> Forwarded -> Accepted / Rejected / Waiting (warden, in swap.service.ts)
//              Accepted -> RoomAssigned, or Accepted -> AwaitingRoom -> RoomAssigned (caretaker, here)
//              RoomAssigned -> RoomAccepted / RoomDeclined (the student, in swap.service.ts)
//              Any open status -> Cancelled (the student, until the request is rejected or the room is accepted)
// A caretaker only ever works on the requests of their own hostel, every wing of it.

async function toDTO(
  { swap, student }: SwapWithStudent,
  knownCatalog?: Catalog,
): Promise<CaretakerSwapDTO> {
  const catalog = knownCatalog ?? (await loadCatalog());
  const attachment = swap.attachmentId
    ? await attachmentRepo.findById(swap.attachmentId)
    : undefined;

  return {
    id: swap.swapId,
    reason: swap.reason,
    status: swap.status as SwapStatus,
    createdAt: swap.createdAt,
    attachmentName: attachment?.fileName ?? null,
    attachmentUrl: attachment
      ? fileStorage.viewUrl(attachment.storageFileId)
      : null,
    caretakerComment: swap.caretakerComment,
    assignedWing: swap.assignedWing,
    assignedRoom: swap.assignedRoom,
    cancelledAt: swap.cancelledAt,
    cancelReason: swap.cancelReason,
    roomRespondedAt: swap.roomRespondedAt,
    roomResponseReason: swap.roomResponseReason,
    wardenComment: notesFor(swap.wardenComment, "Caretaker"),
    studentName: student.fullName,
    email: student.googleEmail,
    wing: student.wing,
    roomNo: student.roomNo,
    batch: student.batch,
    course: student.course as StaffSwapDTO["course"],
    mobileNo: (await mobileRepo.get(student.studentId)) ?? "",
    hostelWings: wingsOf(catalog, student.hostelId),
  };
}

/** Finds a request, but only if the student lives in the caretaker's hostel. */
async function loadOwned(user: SessionUser, swapId: string) {
  requireRole(user, ["Caretaker"]);

  const hostelId = requireHostel(user);
  const swap = await swapRequestRepo.findById(swapId);
  const student = swap && (await studentRepo.findById(swap.studentId));

  // A request from another hostel (or, for a caretaker of one wing, another wing) looks the same as one that does not exist.
  if (!swap || !student || student.hostelId !== hostelId || !wingAllowed(user, student.wing)) {
    throw new NotFoundError("Swap request not found.");
  }

  return { swap, student, hostelId };
}

function mustBe(status: string, allowed: SwapStatus[], action: string) {
  if (!allowed.includes(status as SwapStatus)) {
    throw new ConflictError(
      `This request is "${status}", so it cannot be ${action}.`,
    );
  }
}

export const caretakerSwapService = {
  /** Requests of my hostel, newest first. */
  async list(user: SessionUser): Promise<CaretakerSwapDTO[]> {
    requireRole(user, ["Caretaker"]);

    await swapRequestRepo.clearMessagesOfClosed();
    await swapRequestRepo.purgeExpiredCancelled(); // cancelled requests are deleted after 60 days

    const rows = await caretakerSwapRepo.listByHostel(
      requireHostel(user),
    );

    const catalog = await loadCatalog(); // once for the whole list, not once per request
    return Promise.all(rows.filter((r) => wingAllowed(user, r.student.wing)).map((r) => toDTO(r, catalog)));
  },

  /**
   * Caretaker: send a message to the student while the request is Pending.
   * The message is saved without changing the request status.
   */
  async message(
    user: SessionUser,
    swapId: string,
    input: MessageInput,
  ): Promise<CaretakerSwapDTO> {
    const { swap, student } = await loadOwned(user, swapId);

    mustBe(swap.status, ["Pending"], "messaged now");

    const wardenComment = addNote(
      swap.wardenComment,
      "Caretaker",
      input.message,
    );

    const updated = await swapRequestRepo.update(swapId, {
      wardenComment,
    });

    if (!updated) {
      throw new NotFoundError("Swap request not found.");
    }

    return toDTO({ swap: updated, student });
  },

  /** Pending -> Forwarded, to the warden of this hostel, with an optional comment. */
  async forward(
    user: SessionUser,
    swapId: string,
    input: ForwardInput = {},
  ): Promise<CaretakerSwapDTO> {
    const { swap, student, hostelId } = await loadOwned(user, swapId);

    mustBe(swap.status, ["Pending"], "forwarded");

    if (!user.userId) {
      throw new ForbiddenError("Your account has no staff id.");
    }

    const warden = await staffUserRepo.findWardenOfHostel(hostelId);

    if (!warden) {
      throw new ValidationError(
        "No warden is assigned to your hostel yet.",
      );
    }

    const updated = await swapRequestRepo.update(swapId, {
      status: "Forwarded",
      caretakerId: user.userId,
      wardenId: warden.staffId,
      caretakerComment: input.comment ? input.comment : null,
    });

    if (!updated) {
      throw new NotFoundError("Swap request not found.");
    }

    return toDTO({ swap: updated, student });
  },

  /** Accepted -> Waiting: the warden said yes, but no room is free. A message for the student is required. */
  async markWaiting(
    user: SessionUser,
    swapId: string,
    input: MessageInput,
  ): Promise<CaretakerSwapDTO> {
    const { swap, student } = await loadOwned(user, swapId);

    mustBe(swap.status, ["Accepted", "AwaitingRoom"], "put on the waiting list");

    const updated = await swapRequestRepo.update(swapId, {
      status: "Waiting",
      wardenComment: addNote(
        swap.wardenComment,
        "Caretaker",
        input.message,
      ),
    });

    if (!updated) {
      throw new NotFoundError("Swap request not found.");
    }

    return toDTO({ swap: updated, student });
  },

  /** Accepted -> AwaitingRoom: kept for older requests; the screen now uses markWaiting. */
  async markAwaitingRoom(
    user: SessionUser,
    swapId: string,
  ): Promise<CaretakerSwapDTO> {
    const { swap, student } = await loadOwned(user, swapId);

    mustBe(swap.status, ["Accepted"], "marked as awaiting a room");

    const updated = await swapRequestRepo.update(swapId, {
      status: "AwaitingRoom",
    });

    if (!updated) {
      throw new NotFoundError("Swap request not found.");
    }

    return toDTO({ swap: updated, student });
  },

  /** Accepted, AwaitingRoom or Waiting -> RoomAssigned. */
  async assignRoom(
    user: SessionUser,
    swapId: string,
    input: AssignRoomInput,
  ): Promise<CaretakerSwapDTO> {
    const { swap, student } = await loadOwned(user, swapId);

    mustBe(swap.status, ["Accepted", "AwaitingRoom", "Waiting"], "given a room");

    // The caretaker picks the wing and types the room number. The student's hostel is always the hostel of the
    // request: a swap moves the student inside their own hostel.
    const catalog = await loadCatalog();
    const wing = (input.wing ?? student.wing).trim().toUpperCase();
    const room = input.room.trim();

    // The wing must exist in this hostel, the room must fit the hostel's numbering and the wing's floors,
    // and it must be inside the room range the caretaker set under "Hostel detail" (and not be kept back from students).
    const problem =
      wingError(catalog, student.hostelId, wing) ??
      roomError(catalog, student.hostelId, room, wing) ??
      studentRoomError(await hostelDetailRepo.list(student.hostelId), catalog, student.hostelId, wing, room);

    if (problem) {
      throw new ValidationError(problem);
    }

    // A room that already has 2 students cannot be given to a third one.
    if (await studentRepo.roomIsFull(student.hostelId, wing, room, student.studentId)) {
      throw new ConflictError(roomFullMessage(wing, room));
    }

    // The request is closed now: every message on it is wiped (the room and status stay).
    const updated = await swapRequestRepo.update(swapId, {
      // wing and room number go into their own columns. When the student accepts, their wing and room number are updated from them.
      assignedWing: wing,
      assignedRoom: room,
      status: "RoomAssigned",
      wardenComment: null,
      caretakerComment: null,
    });

    if (!updated) {
      throw new NotFoundError("Swap request not found.");
    }

    return toDTO({ swap: updated, student });
  },
};