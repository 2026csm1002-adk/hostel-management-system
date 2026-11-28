import { beforeEach, describe, expect, it } from "vitest";
import { ForbiddenError } from "@/server/errors";
import { hostelDetailService } from "@/server/services/hostel-detail.service";
import { profileService } from "@/server/services/profile.service";
import type { SessionUser } from "@/types";
import { resetDb } from "../helpers";

// Satluj: rooms start at 101, wings SE and SW with 4 floors each. 201-299 is the 1st floor.
const caretaker: SessionUser = { email: "care@iitrpr.ac.in", role: "Caretaker", userId: null, hostelId: "satluj" };
const row = (wing: string, floor: number, roomStart = "", roomEnd = "", notForStudents = "") => ({ wing, floor, roomStart, roomEnd, notForStudents });
const live = (wing: string, roomNo: string, n = 1) =>
  profileService.upsertProfile(`2026csm10${String(n).padStart(2, "0")}@iitrpr.ac.in`, {
    fullName: `S${n}`,
    hostelId: "satluj",
    wing,
    roomNo,
    course: "MTech",
    mobileNo: `9876542${String(n).padStart(3, "0")}`,
  });

beforeEach(() => resetDb([{ name: "C", email: caretaker.email, role: "Caretaker", hostel: "satluj" }]));

describe("Caretaker: Hostel detail", () => {
  it("lists every wing and floor of the caretaker's own hostel, empty at first", async () => {
    const d = await hostelDetailService.get(caretaker);
    expect(d.hostelName).toBe("Satluj");
    expect(d.wings.map((w) => w.wing)).toEqual(["SE", "SW"]);
    expect(d.wings[0].floors).toHaveLength(4);
    expect(d.wings[0].floors[1]).toMatchObject({ label: "1st floor", roomStart: "", roomEnd: "", notForStudents: "" });
  });

  it("saves the range and the rooms not for students, and shows them back", async () => {
    const d = await hostelDetailService.save(caretaker, { floors: [row("SE", 1, "201", "230", "205, 211,205")] });
    expect(d.wings[0].floors[1]).toMatchObject({ roomStart: "201", roomEnd: "230", notForStudents: "205, 211" });
    expect(d.wings[1].floors[1].roomStart).toBe(""); // SW is untouched
  });

  it("a student outside the range gets an error; inside it is saved", async () => {
    await hostelDetailService.save(caretaker, { floors: [row("SE", 1, "201", "230")] });
    await expect(live("SE", "250")).rejects.toThrow(/not a room of wing SE.*201 to 230/);
    await expect(live("SE", "199")).resolves.toBeTruthy(); // ground floor: no range set there
    await expect(live("SE", "215", 2)).resolves.toMatchObject({ roomNo: "215" });
  });

  it("a room not for students cannot be chosen, only in its own wing", async () => {
    await hostelDetailService.save(caretaker, { floors: [row("SE", 1, "", "", "205, 211")] });
    await expect(live("SE", "205")).rejects.toThrow(/not available for students/);
    await expect(live("SE", "A-211", 2)).rejects.toThrow(/not available for students/);
    await expect(live("SE", "206", 3)).resolves.toBeTruthy();
    await expect(live("SW", "205", 4)).resolves.toBeTruthy(); // the same number in the other wing is fine
  });

  it("saving again replaces everything: an emptied floor has no limit any more", async () => {
    await hostelDetailService.save(caretaker, { floors: [row("SE", 1, "201", "230", "205")] });
    await hostelDetailService.save(caretaker, { floors: [row("SE", 1)] });
    await expect(live("SE", "250")).resolves.toBeTruthy();
    expect((await hostelDetailService.get(caretaker)).wings[0].floors[1].roomStart).toBe("");
  });

  it("refuses rows that make no sense, and saves nothing", async () => {
    await expect(hostelDetailService.save(caretaker, { floors: [row("SE", 1, "201", "")] })).rejects.toThrow(/both the first and the last/);
    await expect(hostelDetailService.save(caretaker, { floors: [row("SE", 1, "230", "201")] })).rejects.toThrow(/after the last room/);
    await expect(hostelDetailService.save(caretaker, { floors: [row("SE", 1, "150", "230")] })).rejects.toThrow(/not on this floor/);
    await expect(hostelDetailService.save(caretaker, { floors: [row("SE", 1, "201", "230", "305")] })).rejects.toThrow(/not on this floor/);
    await expect(hostelDetailService.save(caretaker, { floors: [row("SE", 1, "201", "230", "250")] })).rejects.toThrow(/outside the rooms 201 to 230/);
    await expect(hostelDetailService.save(caretaker, { floors: [row("SE", 1, "", "", "abc")] })).rejects.toThrow(/"abc" is not a room number/);
    await expect(hostelDetailService.save(caretaker, { floors: [row("XX", 1, "201", "230")] })).rejects.toThrow(/no wing XX/);
    await expect(hostelDetailService.save(caretaker, { floors: [row("SE", 9, "201", "230")] })).rejects.toThrow(/no wing SE/);
    await expect(hostelDetailService.save(caretaker, { floors: [row("SE", 1, "201", "230"), row("se", 1, "201", "230")] })).rejects.toThrow(/listed twice/);
    expect((await hostelDetailService.get(caretaker)).wings[0].floors[1].roomStart).toBe("");
  });

  it("hostels that number rooms from 001 use their own floors", async () => {
    const chintpurni: SessionUser = { ...caretaker, hostelId: "chintpurni" }; // wing CH, 3 floors, 001-099 is the ground floor
    await hostelDetailService.save(chintpurni, { floors: [row("CH", 0, "001", "040", "007")] });
    const d = await hostelDetailService.get(chintpurni);
    expect(d.wings[0].floors[0]).toMatchObject({ roomStart: "001", roomEnd: "040", notForStudents: "007" });
    await expect(
      profileService.upsertProfile("2026csm1090@iitrpr.ac.in", { fullName: "G", hostelId: "chintpurni", wing: "CH", roomNo: "007", course: "MTech", mobileNo: "9876543210" }),
    ).rejects.toThrow(/not available for students/);
    await expect(
      profileService.upsertProfile("2026csm1090@iitrpr.ac.in", { fullName: "G", hostelId: "chintpurni", wing: "CH", roomNo: "050", course: "MTech", mobileNo: "9876543210" }),
    ).rejects.toThrow(/001 to 040/);
  });

  it("only a caretaker with a hostel may use it", async () => {
    await expect(hostelDetailService.get({ ...caretaker, role: "Warden" })).rejects.toThrow(ForbiddenError);
    await expect(hostelDetailService.get({ ...caretaker, hostelId: null })).rejects.toThrow(ForbiddenError);
  });
});
