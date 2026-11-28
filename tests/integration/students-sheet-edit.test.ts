import { beforeEach, describe, expect, it } from "vitest";
import { ConflictError, NotFoundError, ValidationError } from "@/server/errors";
import { studentEditSchema } from "@/lib/validators/students-sheet.schema";
import { profileService } from "@/server/services/profile.service";
import { studentsSheetService } from "@/server/services/students-sheet.service";
import { studentRepo } from "@/server/repositories/student.repo";
import { swapRepoForTests } from "./swap-helper";
import type { SessionUser } from "@/types";
import { resetDb } from "../helpers";

const caretaker: SessionUser = { email: "care@iitrpr.ac.in", role: "Caretaker", userId: "c1", hostelId: "satluj" };
const beasCaretaker: SessionUser = { ...caretaker, email: "care2@iitrpr.ac.in", userId: "c2", hostelId: "beas" };
const email = (n: number) => `2026csm10${String(n).padStart(2, "0")}@iitrpr.ac.in`;
const profile = (n: number, extra = {}) => ({
  fullName: `Student ${n}`, hostelId: "satluj", wing: "SE", roomNo: "207", course: "MTech" as const, mobileNo: `9876540${String(n).padStart(3, "0")}`, ...extra,
});

beforeEach(() => resetDb());

describe("caretaker edits wing and room", () => {
  it("the form needs at least one change", () => {
    expect(studentEditSchema.safeParse({}).success).toBe(false);
    expect(studentEditSchema.safeParse({ wing: "SW" }).success).toBe(true);
  });

  it("moves a student to another wing and room; the student profile shows it", async () => {
    await profileService.upsertProfile(email(1), profile(1));
    const row = await studentsSheetService.updateDetails(caretaker, "2026CSM1001", { wing: "sw", roomNo: " 214 " });
    expect(row).toMatchObject({ wing: "SW", roomNo: "214" });
    expect(await studentRepo.findById("2026CSM1001")).toMatchObject({ wing: "SW", roomNo: "214" });
    expect((await profileService.getProfile(email(1)))?.roomNo).toBe("214");
  });

  it("refuses a wing that does not exist, a room that does not fit, and another hostel's student", async () => {
    await profileService.upsertProfile(email(1), profile(1));
    await profileService.upsertProfile(email(2), profile(2, { hostelId: "beas", wing: "BE" }));
    await expect(studentsSheetService.updateDetails(caretaker, "2026CSM1001", { wing: "ZZ" })).rejects.toThrow(ValidationError);
    await expect(studentsSheetService.updateDetails(caretaker, "2026CSM1001", { roomNo: "5" })).rejects.toThrow(ValidationError);
    await expect(studentsSheetService.updateDetails(caretaker, "2026CSM1002", { roomNo: "214" })).rejects.toThrow(NotFoundError);
    await expect(studentsSheetService.updateDetails(beasCaretaker, "2026CSM1001", { roomNo: "214" })).rejects.toThrow(NotFoundError);
    expect(await studentRepo.findById("2026CSM1001")).toMatchObject({ wing: "SE", roomNo: "207" }); // nothing saved
  });

  it("changing only the mobile number still works and does not touch the room", async () => {
    await profileService.upsertProfile(email(1), profile(1));
    const row = await studentsSheetService.updateDetails(caretaker, "2026CSM1001", { mobileNo: "9123456780" });
    expect(row).toMatchObject({ wing: "SE", roomNo: "207", mobileNo: "9123456780" });
  });

  it("is refused while the student has an open swap request", async () => {
    await profileService.upsertProfile(email(1), profile(1));
    await swapRepoForTests.openSwap("2026CSM1001");
    await expect(studentsSheetService.updateDetails(caretaker, "2026CSM1001", { roomNo: "214" })).rejects.toThrow(ConflictError);
  });
});
