// Caretaker > Swap requests > Assign room: the caretaker types the new WING and the new ROOM NUMBER.
import { beforeEach, describe, expect, it } from "vitest";
import { assignRoomSchema } from "@/lib/validators/caretaker-swap.schema";
import { resolveRole } from "@/server/services/auth.service";
import { caretakerSwapService } from "@/server/services/caretaker-swap.service";
import { hostelDetailService } from "@/server/services/hostel-detail.service";
import { profileService } from "@/server/services/profile.service";
import { studentRepo } from "@/server/repositories/student.repo";
import { swapRequestRepo } from "@/server/repositories/swap-request.repo";
import { studentsSheetService } from "@/server/services/students-sheet.service";
import { swapService } from "@/server/services/swap.service";
import type { SessionUser } from "@/types";
import { resetDb } from "../helpers";

const STAFF = [
  { name: "C1", email: "c1@iitrpr.ac.in", role: "Caretaker" as const, hostel: "satluj" },
  { name: "W1", email: "w1@iitrpr.ac.in", role: "Warden" as const, hostel: "satluj" },
];
const email = "2026csm1001@iitrpr.ac.in";
const asUser = async (e: string): Promise<SessionUser> => ({ email: e, ...(await resolveRole(e)) });
const row = (wing: string, floor: number, roomStart = "", roomEnd = "", notForStudents = "") => ({ wing, floor, roomStart, roomEnd, notForStudents });

/** A student of Satluj / SE / room 207 whose request the warden has accepted: the caretaker is about to assign a room. */
async function accepted() {
  await profileService.upsertProfile(email, { fullName: "S", hostelId: "satluj", wing: "se", roomNo: "207", course: "MTech", mobileNo: "9876540001" });
  const s = await swapService.submit(email, { reason: "Need a quieter room" });
  const caretaker = await asUser("c1@iitrpr.ac.in");
  await caretakerSwapService.forward(caretaker, s.id, {});
  await swapService.decide(await asUser("w1@iitrpr.ac.in"), s.id, { decision: "Accept" });
  return { id: s.id, caretaker };
}
const statusOf = async (caretaker: SessionUser, id: string) => (await caretakerSwapService.list(caretaker)).find((x) => x.id === id)!;

beforeEach(() => resetDb(STAFF));

describe("Assign room: the wing", () => {
  it("the wing can be typed in any case, with spaces; it is stored in upper case", async () => {
    expect(assignRoomSchema.parse({ wing: " sw ", room: "214" }).wing).toBe("SW");
    const { id, caretaker } = await accepted();
    const done = await caretakerSwapService.assignRoom(caretaker, id, { wing: " sw ", room: "214" });
    expect(done).toMatchObject({ status: "RoomAssigned", assignedWing: "SW", assignedRoom: "214" });
  });

  it("the wing is saved in the assigned_wing column and the room number in assigned_room", async () => {
    const { id, caretaker } = await accepted();
    await caretakerSwapService.assignRoom(caretaker, id, { wing: "SW", room: "214" });
    expect(await swapRequestRepo.findById(id)).toMatchObject({ assignedWing: "SW", assignedRoom: "214" });
  });

  it("a wing that is not in the hostel is refused and names the wings; nothing is saved", async () => {
    const { id, caretaker } = await accepted();
    await expect(caretakerSwapService.assignRoom(caretaker, id, { wing: "zz", room: "214" })).rejects.toThrow(/Satluj: SE, SW/);
    expect(await statusOf(caretaker, id)).toMatchObject({ status: "Accepted", assignedWing: null, assignedRoom: null });
    expect((await statusOf(caretaker, id)).hostelWings).toEqual(["SE", "SW"]); // what the screen shows as the allowed values
  });

  it("without a wing the student's current wing is kept (old callers)", async () => {
    const { id, caretaker } = await accepted();
    expect(await caretakerSwapService.assignRoom(caretaker, id, { room: "214" })).toMatchObject({ assignedWing: "SE", assignedRoom: "214" });
  });
});

describe("Assign room: the room number is checked against Hostel detail", () => {
  it("outside the wing's range is refused, inside is accepted", async () => {
    const caretaker = await asUser("c1@iitrpr.ac.in");
    await hostelDetailService.save(caretaker, { floors: [row("SW", 1, "201", "230")] });
    const { id } = await accepted();
    await expect(caretakerSwapService.assignRoom(caretaker, id, { wing: "sw", room: "250" })).rejects.toThrow(/201 to 230/);
    await expect(caretakerSwapService.assignRoom(caretaker, id, { wing: "sw", room: "215" })).resolves.toMatchObject({ assignedWing: "SW", assignedRoom: "215" });
  });

  it("a room marked 'not for students' is refused, but not in the other wing", async () => {
    const caretaker = await asUser("c1@iitrpr.ac.in");
    await hostelDetailService.save(caretaker, { floors: [row("SW", 1, "", "", "205, 211")] });
    const { id } = await accepted();
    await expect(caretakerSwapService.assignRoom(caretaker, id, { wing: "SW", room: "211" })).rejects.toThrow(/not available for students/);
    await expect(caretakerSwapService.assignRoom(caretaker, id, { wing: "SE", room: "211" })).resolves.toMatchObject({ assignedWing: "SE", assignedRoom: "211" });
  });
});

describe("Assign room: the student's profile follows when the student accepts", () => {
  it("accepting updates wing and room; the profile is unchanged before that", async () => {
    const { id, caretaker } = await accepted();
    await caretakerSwapService.assignRoom(caretaker, id, { wing: "sw", room: "214" });
    expect(await profileService.getProfile(email)).toMatchObject({ wing: "SE", roomNo: "207" }); // still the old room

    await swapService.respondToRoom(email, id, { decision: "Accept" });
    expect(await profileService.getProfile(email)).toMatchObject({ wing: "SW", roomNo: "214", floor: 1 });
  });

  it("rejecting the room leaves the profile as it was", async () => {
    const { id, caretaker } = await accepted();
    await caretakerSwapService.assignRoom(caretaker, id, { wing: "sw", room: "214" });
    await swapService.respondToRoom(email, id, { decision: "Reject", reason: "It is next to the generator" });
    expect(await profileService.getProfile(email)).toMatchObject({ wing: "SE", roomNo: "207" });
  });
});

// At most 2 students can live in one room of a wing.
let seeded = 0;
/** Puts one more student (a different person with their own mobile number) straight into a room. */
async function moveIn(hostelId: string, wing: string, roomNo: string) {
  const n = ++seeded;
  const studentId = `2026CSM${5000 + n}`;
  await studentRepo.upsert({
    studentId, fullName: `Roommate ${n}`, googleEmail: `${studentId.toLowerCase()}@iitrpr.ac.in`,
    hostelId, wing, roomNo, course: "MTech", batch: "2026", mobileNo: `9876550${String(n).padStart(3, "0")}`,
  } as never);
}
const mine = (n: number, wing: string, roomNo: string) => ({
  fullName: `S${n}`, hostelId: "satluj", wing, roomNo, course: "MTech" as const, mobileNo: `98765600${String(n).padStart(2, "0")}`,
});

describe("Room capacity: at most 2 students in one room of a wing", () => {
  it("two students can register for the same room, a third cannot", async () => {
    await profileService.upsertProfile("2026csm1001@iitrpr.ac.in", mine(1, "SW", "214"));
    await profileService.upsertProfile("2026csm1002@iitrpr.ac.in", mine(2, "SW", "214"));
    await expect(profileService.upsertProfile("2026csm1003@iitrpr.ac.in", mine(3, "SW", "214"))).rejects.toThrow(/at most 2 students/);
    expect(await studentRepo.findByEmail("2026csm1003@iitrpr.ac.in")).toBeUndefined(); // nothing was saved
  });

  it("the limit is per wing: the same room number in the other wing is a different room", async () => {
    await profileService.upsertProfile("2026csm1001@iitrpr.ac.in", mine(1, "SW", "214"));
    await profileService.upsertProfile("2026csm1002@iitrpr.ac.in", mine(2, "SW", "214"));
    await expect(profileService.upsertProfile("2026csm1003@iitrpr.ac.in", mine(3, "SE", "214"))).resolves.toBeTruthy();
  });

  it("a student who already has a profile can save it again (they are not counted twice)", async () => {
    await profileService.upsertProfile("2026csm1001@iitrpr.ac.in", mine(1, "SW", "214"));
    await profileService.upsertProfile("2026csm1002@iitrpr.ac.in", mine(2, "SW", "214"));
    await expect(profileService.upsertProfile("2026csm1002@iitrpr.ac.in", mine(2, "SW", "214"))).resolves.toBeTruthy();
  });

  it("the caretaker cannot assign a room that already has 2 students, and nothing is saved", async () => {
    const { id, caretaker } = await accepted();
    await moveIn("satluj", "SW", "214");
    await moveIn("satluj", "SW", "214");
    await expect(caretakerSwapService.assignRoom(caretaker, id, { wing: "SW", room: "214" })).rejects.toThrow(/at most 2 students/);
    expect(await statusOf(caretaker, id)).toMatchObject({ status: "Accepted", assignedWing: null, assignedRoom: null });
    await moveIn("satluj", "SW", "215"); // a room with one student is fine
    await expect(caretakerSwapService.assignRoom(caretaker, id, { wing: "SW", room: "215" })).resolves.toMatchObject({ assignedRoom: "215" });
  });

  it("the caretaker's student sheet cannot move a third student into a full room", async () => {
    await moveIn("satluj", "SW", "214");
    await moveIn("satluj", "SW", "214");
    await profileService.upsertProfile(email, mine(1, "SE", "207"));
    const caretaker = await asUser("c1@iitrpr.ac.in");
    await expect(studentsSheetService.updateDetails(caretaker, "2026CSM1001", { wing: "SW", roomNo: "214" })).rejects.toThrow(/at most 2 students/);
  });

  it("accepting is refused when the room filled up after it was assigned; the request stays open to reject", async () => {
    const { id, caretaker } = await accepted();
    await caretakerSwapService.assignRoom(caretaker, id, { wing: "SW", room: "214" });
    await moveIn("satluj", "SW", "214");
    await moveIn("satluj", "SW", "214");
    await expect(swapService.respondToRoom(email, id, { decision: "Accept" })).rejects.toThrow(/now has 2 students/);
    expect(await statusOf(caretaker, id)).toMatchObject({ status: "RoomAssigned" });
    expect((await studentRepo.findByEmail(email))?.roomNo).toBe("207"); // still in the old room
  });
});
