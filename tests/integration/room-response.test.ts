import { beforeEach, describe, expect, it } from "vitest";
import { db } from "@/server/db/client";
import { swapRequest } from "@/server/db/schema";
import { resolveRole } from "@/server/services/auth.service";
import { caretakerSwapService } from "@/server/services/caretaker-swap.service";
import { profileService } from "@/server/services/profile.service";
import { swapService } from "@/server/services/swap.service";
import type { SessionUser } from "@/types";
import { ageSwaps, resetDb } from "../helpers";

const STAFF = [
  { name: "C1", email: "c1@iitrpr.ac.in", role: "Caretaker" as const, hostel: "satluj" },
  { name: "W1", email: "w1@iitrpr.ac.in", role: "Warden" as const, hostel: "satluj" },
];
const email = (n: number) => `2026csm10${String(n).padStart(2, "0")}@iitrpr.ac.in`;
const profile = (n: number) => ({
  fullName: `Student ${n}`, hostelId: "satluj", wing: "se", roomNo: "207", course: "MTech" as const, mobileNo: `98765${String(n).padStart(5, "0")}`,
});
const asUser = async (e: string): Promise<SessionUser> => ({ email: e, ...(await resolveRole(e)) });

/** Walks a request all the way to RoomAssigned through the real services. */
async function toRoomAssigned(n = 1) {
  await profileService.upsertProfile(email(n), profile(n));
  const s = await swapService.submit(email(n), { reason: "Need a quieter room" });
  const caretaker = await asUser("c1@iitrpr.ac.in");
  const warden = await asUser("w1@iitrpr.ac.in");
  await caretakerSwapService.forward(caretaker, s.id, {});
  await swapService.decide(warden, s.id, { decision: "Accept" });
  await caretakerSwapService.assignRoom(caretaker, s.id, { room: "305" });
  return { id: s.id, caretaker, warden };
}

describe("Integration: student answers the assigned room", () => {
  beforeEach(() => resetDb(STAFF));

  it("RoomAssigned: the student can accept or reject, and can still cancel", async () => {
    const { id } = await toRoomAssigned();
    const [mine] = await swapService.listMine(email(1));
    expect(mine).toMatchObject({ status: "RoomAssigned", assignedWing: "SE", assignedRoom: "305", canRespondToRoom: true, canCancel: true, cancelNeedsReason: true });
    // still counts as open: no second request yet
    await expect(swapService.submit(email(1), { reason: "Another request" })).rejects.toThrow(/already have a room swap request/);
    expect(id).toBe(mine.id);
  });

  it("Accept: RoomAccepted, finished, a new request is allowed, cancel is gone", async () => {
    const { id } = await toRoomAssigned();
    const done = await swapService.respondToRoom(email(1), id, { decision: "Accept" });
    expect(done).toMatchObject({ status: "RoomAccepted", canRespondToRoom: false, canCancel: false, roomResponseReason: null });
    expect(done.roomRespondedAt).toBeTruthy();

    await expect(swapService.cancel(email(1), id, { reason: "Changed my mind now" })).rejects.toThrow(/already answered/);
    await expect(swapService.respondToRoom(email(1), id, { decision: "Reject", reason: "Changed my mind now" })).rejects.toThrow(/already answered/);
    // accepting the room starts the 60-day wait
    await expect(swapService.submit(email(1), { reason: "A brand new request" })).rejects.toThrow(/accepted the new room on .* You can apply again on/);
    await ageSwaps(61);
    await expect(swapService.submit(email(1), { reason: "A brand new request" })).resolves.toMatchObject({ status: "Pending" });
  });

  it("Reject needs a reason; with one it becomes RoomDeclined and the warden and caretaker can read it", async () => {
    const { id, caretaker, warden } = await toRoomAssigned();

    await expect(swapService.respondToRoom(email(1), id, { decision: "Reject" })).rejects.toThrow(/why you are rejecting/);
    await expect(swapService.respondToRoom(email(1), id, { decision: "Reject", reason: "short" })).rejects.toThrow(/why you are rejecting/);
    expect((await db.select().from(swapRequest))[0].status).toBe("RoomAssigned");

    const reason = "The room is next to the generator";
    const done = await swapService.respondToRoom(email(1), id, { decision: "Reject", reason });
    expect(done).toMatchObject({ status: "RoomDeclined", roomResponseReason: reason, canCancel: false, canRespondToRoom: false });

    const [seenByCaretaker] = await caretakerSwapService.list(caretaker);
    expect(seenByCaretaker).toMatchObject({ status: "RoomDeclined", roomResponseReason: reason, assignedWing: "SE", assignedRoom: "305" });
    const [seenByWarden] = await swapService.listForWarden(warden);
    expect(seenByWarden).toMatchObject({ status: "RoomDeclined", roomResponseReason: reason });

    // finished, but a new request has to wait 60 days
    await expect(swapService.submit(email(1), { reason: "Trying for another room" })).rejects.toThrow(/rejected the new room on .* You can apply again on/);
    await ageSwaps(61);
    await expect(swapService.submit(email(1), { reason: "Trying for another room" })).resolves.toMatchObject({ status: "Pending" });
  });

  it("cancel in RoomAssigned works with a reason and is blocked after the answer", async () => {
    const { id } = await toRoomAssigned();
    await expect(swapService.cancel(email(1), id)).rejects.toThrow(/why you want to cancel/);
    const done = await swapService.cancel(email(1), id, { reason: "I found my own room" });
    expect(done).toMatchObject({ status: "Cancelled", cancelReason: "I found my own room" });
    await expect(swapService.respondToRoom(email(1), id, { decision: "Accept" })).rejects.toThrow(/cancelled/);
  });

  it("cannot answer before a room is assigned, or someone else's request", async () => {
    await profileService.upsertProfile(email(1), profile(1));
    await profileService.upsertProfile(email(2), { ...profile(2), roomNo: "208" });
    const s = await swapService.submit(email(1), { reason: "Need a quieter room" });
    await expect(swapService.respondToRoom(email(1), s.id, { decision: "Accept" })).rejects.toThrow(/No room has been assigned/);

    const { id } = await toRoomAssigned(3);
    await expect(swapService.respondToRoom(email(2), id, { decision: "Accept" })).rejects.toThrow(/not found/i);
  });
});
