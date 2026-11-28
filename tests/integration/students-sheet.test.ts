import { beforeEach, describe, expect, it } from "vitest";
import { splitAssignedRoom } from "@/lib/assigned-room";
import { canEditProfile, parseBatches } from "@/lib/profile-edit";
import { editWindowSchema, studentMobileSchema } from "@/lib/validators/students-sheet.schema";
import { assignRoomSchema } from "@/lib/validators/caretaker-swap.schema";
import { ConflictError, ForbiddenError, NotFoundError } from "@/server/errors";
import { studentRepo } from "@/server/repositories/student.repo";
import { swapRequestRepo } from "@/server/repositories/swap-request.repo";
import { caretakerSwapService } from "@/server/services/caretaker-swap.service";
import { profileService } from "@/server/services/profile.service";
import { studentsSheetService } from "@/server/services/students-sheet.service";
import { swapService } from "@/server/services/swap.service";
import type { SessionUser } from "@/types";
import { resetDb } from "../helpers";

// Satluj: wings SE and SW, rooms start at 101 (201-299 is the 1st floor). Beas is another hostel.
const caretaker: SessionUser = { email: "care@iitrpr.ac.in", role: "Caretaker", userId: "c1", hostelId: "satluj" };
const beasCaretaker: SessionUser = { ...caretaker, email: "care2@iitrpr.ac.in", userId: "c2", hostelId: "beas" };
const email = (n: number, batch = 2026) => `${batch}csm10${String(n).padStart(2, "0")}@iitrpr.ac.in`;
const mobile = (n: number) => `9876540${String(n).padStart(3, "0")}`;
const profile = (n: number, extra = {}) => ({
  fullName: `Student ${n}`, hostelId: "satluj", wing: "SE", roomNo: "207", course: "MTech" as const, mobileNo: mobile(n), ...extra,
});

beforeEach(() => resetDb());

describe("pure rules", () => {
  it("who may edit: closed, all, or only the ticked batches", () => {
    expect(canEditProfile({ mode: "closed", batches: [] }, "2026")).toBe(false);
    expect(canEditProfile({ mode: "all", batches: [] }, "2026")).toBe(true);
    expect(canEditProfile({ mode: "batches", batches: ["2025"] }, "2026")).toBe(false);
    expect(canEditProfile({ mode: "batches", batches: ["2025", "2026"] }, "2026")).toBe(true);
    expect(parseBatches("2026, 2025,2026 abc 12")).toEqual(["2025", "2026"]);
  });

  it("an assigned room is stored as WING-room and read back (older rooms had no wing)", () => {
    expect(splitAssignedRoom("SE-294")).toEqual({ wing: "SE", roomNo: "294" });
    expect(splitAssignedRoom("sw - 105")).toEqual({ wing: "SW", roomNo: "105" });
    expect(splitAssignedRoom("214")).toEqual({ wing: null, roomNo: "214" });
    expect(splitAssignedRoom("")).toBeNull();
    expect(splitAssignedRoom("nonsense")).toBeNull();
  });

  it("the forms are checked", () => {
    expect(editWindowSchema.safeParse({ mode: "batches", batches: [] }).success).toBe(false);
    expect(editWindowSchema.safeParse({ mode: "batches", batches: ["2026"] }).success).toBe(true);
    expect(editWindowSchema.safeParse({ mode: "all" }).success).toBe(true);
    expect(studentMobileSchema.parse({ mobileNo: "+91 98765-43211" }).mobileNo).toBe("9876543211");
    expect(studentMobileSchema.safeParse({ mobileNo: "123" }).success).toBe(false);
    expect(assignRoomSchema.parse({ wing: "SW", room: " 204 " })).toEqual({ wing: "SW", room: "204" });
  });
});

describe("one mobile number, one student", () => {
  it("a second student cannot save a number another student has", async () => {
    await profileService.upsertProfile(email(1), profile(1));
    await expect(profileService.upsertProfile(email(2), profile(2, { mobileNo: mobile(1) }))).rejects.toThrow(ConflictError);
    await expect(profileService.upsertProfile(email(2), profile(2, { mobileNo: "+91 " + mobile(1) }))).rejects.toThrow(/already used/);
    expect(await studentRepo.findByEmail(email(2))).toBeUndefined(); // nothing was saved
  });

  it("the database itself refuses a duplicate (two students saving at the same moment)", async () => {
    await profileService.upsertProfile(email(1), profile(1));
    await expect(
      studentRepo.upsert({ studentId: "2026CSM1002", fullName: "B", googleEmail: email(2), hostelId: "satluj", wing: "SE", roomNo: "207", course: "MTech", batch: "2026", mobileNo: mobile(1) }),
    ).rejects.toThrow(/already used/);
  });

  it("a student can save their own number again", async () => {
    await profileService.upsertProfile(email(1), profile(1));
    await expect(profileService.upsertProfile(email(1), profile(1))).resolves.toBeTruthy();
  });
});

describe("caretaker: student sheet", () => {
  it("lists only the students of the caretaker's own hostel, with every column", async () => {
    await profileService.upsertProfile(email(1), profile(1));
    await profileService.upsertProfile(email(2), profile(2, { hostelId: "beas", wing: "BE", roomNo: "207" }));
    const sheet = await studentsSheetService.get(caretaker);
    expect(sheet.hostelName).toBe("Satluj");
    expect(sheet.rows).toHaveLength(1);
    expect(sheet.rows[0]).toMatchObject({
      name: "Student 1", rollNo: "2026CSM1001", email: email(1), batch: "2026", wing: "SE", roomNo: "207", course: "MTech", mobileNo: mobile(1),
    });
    expect(sheet.batches).toEqual(["2026"]);
    expect(sheet.editWindow).toEqual({ mode: "closed", batches: [] });
  });

  it("only a caretaker with a hostel can use it", async () => {
    await expect(studentsSheetService.get({ ...caretaker, role: "Warden" })).rejects.toThrow(ForbiddenError);
    await expect(studentsSheetService.get({ ...caretaker, hostelId: null })).rejects.toThrow(ForbiddenError);
  });

  it("the caretaker changes a mobile number: unique, own hostel only", async () => {
    await profileService.upsertProfile(email(1), profile(1));
    await profileService.upsertProfile(email(2), profile(2));
    await profileService.upsertProfile(email(3), profile(3, { hostelId: "beas", wing: "BE", roomNo: "207" }));

    const done = await studentsSheetService.updateMobile(caretaker, "2026CSM1001", { mobileNo: "9123456780" });
    expect(done.mobileNo).toBe("9123456780");
    expect((await profileService.getProfile(email(1)))?.mobileNo).toBe("9123456780");

    await expect(studentsSheetService.updateMobile(caretaker, "2026CSM1001", { mobileNo: mobile(2) })).rejects.toThrow(/already used/);
    await expect(studentsSheetService.updateMobile(caretaker, "2026CSM1003", { mobileNo: "9123456781" })).rejects.toThrow(NotFoundError); // another hostel
    await expect(studentsSheetService.updateMobile(caretaker, "NOSUCH", { mobileNo: "9123456781" })).rejects.toThrow(NotFoundError);
    await expect(studentsSheetService.updateMobile(beasCaretaker, "2026CSM1001", { mobileNo: "9123456781" })).rejects.toThrow(NotFoundError);
  });
});

describe("allow profile editing", () => {
  it("closed: the student cannot change mobile, wing, hostel or course, and sees canEditDetails = false", async () => {
    await profileService.upsertProfile(email(1), profile(1));
    expect((await profileService.getProfile(email(1)))?.canEditDetails).toBe(false);
    await expect(profileService.upsertProfile(email(1), profile(1, { mobileNo: "9123456780" }))).rejects.toThrow(ForbiddenError);
    await expect(profileService.upsertProfile(email(1), profile(1, { wing: "SW" }))).rejects.toThrow(/meet your caretaker/);
    await expect(profileService.upsertProfile(email(1), profile(1, { course: "BTech" }))).rejects.toThrow(ForbiddenError);
    await expect(profileService.upsertProfile(email(1), profile(1, { hostelId: "beas", wing: "BE" }))).rejects.toThrow(ForbiddenError);
    expect((await profileService.getProfile(email(1)))?.mobileNo).toBe(mobile(1)); // unchanged
  });

  it("all students: they can change mobile, wing, hostel and course, but never the room", async () => {
    await profileService.upsertProfile(email(1), profile(1));
    await studentsSheetService.setEditWindow(caretaker, { mode: "all", batches: [] });
    expect((await profileService.getProfile(email(1)))?.canEditDetails).toBe(true);

    const changed = await profileService.upsertProfile(email(1), profile(1, { mobileNo: "9123456780", wing: "SW", course: "PhD" }));
    expect(changed).toMatchObject({ mobileNo: "9123456780", wing: "SW", course: "PhD", roomNo: "207" });

    await expect(profileService.upsertProfile(email(1), profile(1, { wing: "SW", roomNo: "305" }))).rejects.toThrow(/room swap/i);
    // and a new number must still be unique
    await profileService.upsertProfile(email(2), profile(2));
    await expect(profileService.upsertProfile(email(1), profile(1, { wing: "SW", mobileNo: mobile(2) }))).rejects.toThrow(/already used/);
  });

  it("selected batches: only those batches are allowed", async () => {
    await profileService.upsertProfile(email(1, 2025), profile(1)); // batch 2025
    await profileService.upsertProfile(email(2, 2026), profile(2)); // batch 2026
    await studentsSheetService.setEditWindow(caretaker, { mode: "batches", batches: ["2025"] });
    expect((await studentsSheetService.get(caretaker)).editWindow).toEqual({ mode: "batches", batches: ["2025"] });

    await expect(profileService.upsertProfile(email(1, 2025), profile(1, { mobileNo: "9123456780" }))).resolves.toBeTruthy();
    await expect(profileService.upsertProfile(email(2, 2026), profile(2, { mobileNo: "9123456781" }))).rejects.toThrow(ForbiddenError);

    await studentsSheetService.setEditWindow(caretaker, { mode: "closed", batches: [] });
    await expect(profileService.upsertProfile(email(1, 2025), profile(1, { mobileNo: "9123456782" }))).rejects.toThrow(ForbiddenError);
  });

  it("another hostel's switch does not open this hostel", async () => {
    await profileService.upsertProfile(email(1), profile(1));
    await studentsSheetService.setEditWindow(beasCaretaker, { mode: "all", batches: [] });
    await expect(profileService.upsertProfile(email(1), profile(1, { mobileNo: "9123456780" }))).rejects.toThrow(ForbiddenError);
  });

  it("hostel or wing cannot change while a room swap request is open (the mobile number still can)", async () => {
    await profileService.upsertProfile(email(1), profile(1));
    await studentsSheetService.setEditWindow(caretaker, { mode: "all", batches: [] });
    await swapService.submit(email(1), { reason: "Need a quieter room please" });
    await expect(profileService.upsertProfile(email(1), profile(1, { wing: "SW" }))).rejects.toThrow(/open room swap request/);
    await expect(profileService.upsertProfile(email(1), profile(1, { mobileNo: "9123456780" }))).resolves.toBeTruthy();
  });

  it("a hostel that never saved the switch is closed", async () => {
    expect((await studentsSheetService.get(caretaker)).editWindow.mode).toBe("closed");
  });
});

describe("room swap: the caretaker picks the wing, the student's room changes on accept", () => {
  async function accepted(n = 1) {
    await profileService.upsertProfile(email(n), profile(n));
    const swap = await swapService.submit(email(n), { reason: "Need a quieter room please" });
    await swapRequestRepo.update(swap.id, { status: "Accepted" }); // the warden said yes
    return swap.id;
  }

  it("stores WING-room, checks the wing and the room, and does not touch the student yet", async () => {
    const id = await accepted();
    await expect(caretakerSwapService.assignRoom(caretaker, id, { wing: "ZZ", room: "204" })).rejects.toThrow(/wing/i);
    await expect(caretakerSwapService.assignRoom(caretaker, id, { wing: "SW", room: "045" })).rejects.toThrow(/room/i);
    const done = await caretakerSwapService.assignRoom(caretaker, id, { wing: "sw", room: " 204 " });
    expect(done).toMatchObject({ status: "RoomAssigned", assignedWing: "SW", assignedRoom: "204" });
    expect(done.hostelWings).toEqual(expect.arrayContaining(["SE", "SW"]));
    expect(await studentRepo.findById("2026CSM1001")).toMatchObject({ wing: "SE", roomNo: "207" }); // not until the student accepts
  });

  it("the room ranges of Hostel detail still apply", async () => {
    const id = await accepted();
    const { hostelDetailService } = await import("@/server/services/hostel-detail.service");
    await hostelDetailService.save(caretaker, { floors: [{ wing: "SW", floor: 1, roomStart: "201", roomEnd: "230", notForStudents: "205" }] });
    await expect(caretakerSwapService.assignRoom(caretaker, id, { wing: "SW", room: "250" })).rejects.toThrow(/201 to 230/);
    await expect(caretakerSwapService.assignRoom(caretaker, id, { wing: "SW", room: "205" })).rejects.toThrow(/not available/);
    await expect(caretakerSwapService.assignRoom(caretaker, id, { wing: "SW", room: "206" })).resolves.toMatchObject({ assignedWing: "SW", assignedRoom: "206" });
  });

  it("when the student accepts, wing and room number are updated; declining changes nothing", async () => {
    const id = await accepted(1);
    await caretakerSwapService.assignRoom(caretaker, id, { wing: "SW", room: "204" });
    const now = new Date().toISOString();
    const ok = await swapRequestRepo.respondToRoom(id, "2026CSM1001", { status: "RoomAccepted", roomRespondedAt: now, closedAt: now, roomResponseReason: null });
    expect(ok?.status).toBe("RoomAccepted");
    expect(await studentRepo.findById("2026CSM1001")).toMatchObject({ wing: "SW", roomNo: "204" });
    expect(await profileService.getProfile(email(1))).toMatchObject({ wing: "SW", roomNo: "204", floor: 1 });

    const id2 = await accepted(2);
    await caretakerSwapService.assignRoom(caretaker, id2, { wing: "SW", room: "210" });
    await swapRequestRepo.respondToRoom(id2, "2026CSM1002", { status: "RoomDeclined", roomRespondedAt: now, closedAt: now, roomResponseReason: "too far" });
    expect(await studentRepo.findById("2026CSM1002")).toMatchObject({ wing: "SE", roomNo: "207" });
  });

  it("an answer after the request was cancelled changes nothing", async () => {
    const id = await accepted();
    await caretakerSwapService.assignRoom(caretaker, id, { wing: "SW", room: "204" });
    await swapRequestRepo.update(id, { status: "Cancelled" });
    const now = new Date().toISOString();
    expect(await swapRequestRepo.respondToRoom(id, "2026CSM1001", { status: "RoomAccepted", roomRespondedAt: now, closedAt: now, roomResponseReason: null })).toBeUndefined();
    expect(await studentRepo.findById("2026CSM1001")).toMatchObject({ wing: "SE", roomNo: "207" });
  });

  it("an older request that stored only the room keeps the student's wing", async () => {
    const id = await accepted();
    await swapRequestRepo.update(id, { status: "RoomAssigned", assignedRoom: "214" });
    const now = new Date().toISOString();
    await swapRequestRepo.respondToRoom(id, "2026CSM1001", { status: "RoomAccepted", roomRespondedAt: now, closedAt: now, roomResponseReason: null });
    expect(await studentRepo.findById("2026CSM1001")).toMatchObject({ wing: "SE", roomNo: "214" });
  });
});
