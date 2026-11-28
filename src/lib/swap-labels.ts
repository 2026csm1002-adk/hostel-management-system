// What the STUDENT reads for each stage of a room-swap request (the caretaker and warden screens keep
// their own wording). The stored status values stay as they are.
const LABELS: Record<string, string> = {
  Pending: "Under review by caretaker",
  Forwarded: "Forwarded · under review by warden",
  Accepted: "Accepted by warden",
  AwaitingRoom: "Accepted · waiting for a room",
  RoomAssigned: "Room assigned · please accept or reject",
  RoomAccepted: "Room accepted by you",
  RoomDeclined: "Room rejected by you",
  Rejected: "Rejected",
  Waiting: "Accepted · on the waiting list for a room",
  Cancelled: "Cancelled by you",
};

import { SWAP_REAPPLY_AFTER_DAYS } from "./constants";

const DAY_MS = 86_400_000;
const fmt = (d: Date) => d.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" });

const WHAT_HAPPENED: Record<string, string> = {
  Rejected: "was rejected",
  Cancelled: "was cancelled",
  RoomAccepted: "ended when you accepted the new room",
  RoomDeclined: "ended when you rejected the new room",
};

/** The date a student may send a new swap request again, for a request that was closed on `closedAt`. */
export function reapplyDate(closedAt: string): Date {
  return new Date(new Date(closedAt).getTime() + SWAP_REAPPLY_AFTER_DAYS * DAY_MS);
}

/** Whole days left until `reapplyAt` (rounded up), 0 once it has passed. */
export function daysUntil(reapplyAt: Date, now: Date = new Date()): number {
  return Math.max(0, Math.ceil((reapplyAt.getTime() - now.getTime()) / DAY_MS));
}

/** The pop-up / error a student gets when the caretaker has switched new swap requests off. */
export const SWAP_DISABLED_MESSAGE =
  "Room swap request is disabled by the caretaker. In case of emergency, please contact the caretaker.";

/** The text of the pop-up / error shown when the student tries to apply too early. */
export function reapplyMessage(status: string, closedAt: string, now: Date = new Date()): string {
  const on = reapplyDate(closedAt);
  const left = daysUntil(on, now);
  return (
    `Your last room swap request ${WHAT_HAPPENED[status] ?? "was closed"} on ${fmt(new Date(closedAt))}. ` +
    `A new request can be sent only ${SWAP_REAPPLY_AFTER_DAYS} days after that. ` +
    `You can apply again on ${fmt(on)} (${left} day${left === 1 ? "" : "s"} from now).`
  );
}

export function swapStatusLabel(status: string): string {
  return LABELS[status] ?? status;
}
