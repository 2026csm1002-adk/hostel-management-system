import { beforeEach, describe, expect, it } from "vitest";
import { notInArray } from "drizzle-orm";
import { db } from "@/server/db/client";
import { hostel, profileEditWindow, slotScheduleDay, slotScheduleDefault, swapSetting } from "@/server/db/schema";
import { originalHostelRows } from "@/server/db/original-hostels";
import { adminService } from "@/server/services/admin.service";
import { profileService } from "@/server/services/profile.service";
import type { SessionUser } from "@/types";
import { resetDb } from "../helpers";

const admin: SessionUser = { email: "admin@iitrpr.ac.in", role: "Admin", userId: null, hostelId: null };
const person = (n: string) => ({ fullName: `Person ${n}`, email: `${n}@iitrpr.ac.in` });
const wings = (w: [string, number][]) => w.map(([code, floors]) => ({ code, floors }));
const base = { name: "Probe", type: "Boys" as const, sharedSlots: false, wings: wings([["PA", 4]]), warden: person("w1"), caretaker: person("c1") };
const student = (hostelId: string, wing: string, roomNo: string, n = 1) =>
  profileService.upsertProfile(`2026csm10${String(n).padStart(2, "0")}@iitrpr.ac.in`, { fullName: `S${n}`, hostelId, wing, roomNo, course: "MTech", mobileNo: `9876541${String(n).padStart(3, "0")}` });

beforeEach(async () => {
  await resetDb(); // students, staff, requests; the seven original hostels are put back
  await db.delete(hostel).where(notInArray(hostel.hostelId, originalHostelRows().map((h) => h.hostelId))); // hostels made by earlier tests
});

describe("Admin: floors cannot be cut below the floors students live on", () => {
  it("refuses, names the floor, and allows it once nobody lives that high", async () => {
    const h = await adminService.createHostel(admin, base);
    await student(h.id, "PA", "405"); // new hostels start rooms at 101, so 405 is the 3rd floor
    await expect(adminService.updateHostel(admin, h.id, { ...base, wings: wings([["PA", 2]]) })).rejects.toThrow(/3rd floor.*reduced to 2 floors.*at least 4/);
    await expect(adminService.updateHostel(admin, h.id, { ...base, wings: wings([["PA", 3]]) })).rejects.toThrow(/at least 4/);
    await expect(adminService.updateHostel(admin, h.id, { ...base, wings: wings([["PA", 4]]) })).resolves.toBeTruthy(); // same floors
    await expect(adminService.updateHostel(admin, h.id, { ...base, wings: wings([["PA", 6]]) })).resolves.toBeTruthy(); // more floors
  });

  it("only looks at the wing the students are in", async () => {
    const h = await adminService.createHostel(admin, { ...base, wings: wings([["PA", 4], ["PB", 4]]) });
    await student(h.id, "PA", "405");
    await expect(adminService.updateHostel(admin, h.id, { ...base, wings: wings([["PA", 4], ["PB", 1]]) })).resolves.toBeTruthy();
    await expect(adminService.updateHostel(admin, h.id, { ...base, wings: wings([["PA", 4], ["PB", 1]]), type: "Boys" })).resolves.toBeTruthy();
  });

  it("works with hostels whose rooms start at 001", async () => {
    // Chintpurni: 3 floors, rooms from 001. Room 205 is the 2nd floor, so 3 floors is the least.
    const chintpurni = { name: "Chintpurni", type: "Girls" as const, sharedSlots: false, warden: null, caretaker: null };
    await student("chintpurni", "CH", "205");
    await expect(adminService.updateHostel(admin, "chintpurni", { ...chintpurni, wings: wings([["CH", 2]]) })).rejects.toThrow(/2nd floor.*at least 3/);
    await expect(adminService.updateHostel(admin, "chintpurni", { ...chintpurni, wings: wings([["CH", 3]]) })).resolves.toBeTruthy();
  });
});

describe("Admin: Boys / Girls cannot change under students", () => {
  it("refuses while students live there, allows it for an empty hostel", async () => {
    const h = await adminService.createHostel(admin, base);
    await expect(adminService.updateHostel(admin, h.id, { ...base, type: "Girls" })).resolves.toMatchObject({ type: "Girls" }); // nobody yet
    await student(h.id, "PA", "205");
    await expect(adminService.updateHostel(admin, h.id, { ...base, type: "Boys" })).rejects.toThrow(/1 student.*cannot change from Girls to Boys/);
    expect((await adminService.listHostels(admin)).find((x) => x.id === h.id)?.type).toBe("Girls");
  });
});

describe("Admin: warden and caretaker can swap emails", () => {
  it("swaps in one edit and keeps the same accounts", async () => {
    const h = await adminService.createHostel(admin, base);
    const swapped = await adminService.updateHostel(admin, h.id, {
      ...base,
      warden: { fullName: "Person c1", email: "c1@iitrpr.ac.in" },
      caretaker: { fullName: "Person w1", email: "w1@iitrpr.ac.in" },
    });
    expect(swapped.warden).toMatchObject({ id: h.warden!.id, email: "c1@iitrpr.ac.in" });
    expect(swapped.caretaker).toMatchObject({ id: h.caretaker!.id, email: "w1@iitrpr.ac.in" });
  });

  it("a new caretaker may take the email the warden is leaving, in the same edit", async () => {
    const h = await adminService.createHostel(admin, { ...base, caretaker: null });
    const r = await adminService.updateHostel(admin, h.id, { ...base, warden: person("w2"), caretaker: person("w1") });
    expect(r.warden?.email).toBe("w2@iitrpr.ac.in");
    expect(r.caretaker?.email).toBe("w1@iitrpr.ac.in");
  });

  it("still refuses an email that belongs to somebody else", async () => {
    const h = await adminService.createHostel(admin, base);
    await adminService.addSupervisor(admin, person("sup"));
    await expect(adminService.updateHostel(admin, h.id, { ...base, warden: person("sup") })).rejects.toThrow(/already used by Person sup \(Supervisor\)/);
    const other = await adminService.createHostel(admin, { ...base, name: "Other", warden: person("w9"), caretaker: person("c9") });
    // the caretaker of this very hostel is already a post here: one person holds one post per hostel
    await expect(adminService.updateHostel(admin, h.id, { ...base, warden: person("c1") })).rejects.toThrow(/used twice|already used by Person c1/);
    expect(other.warden?.email).toBe("w9@iitrpr.ac.in"); // untouched
    expect((await adminService.listHostels(admin)).find((x) => x.id === h.id)?.warden?.email).toBe("w1@iitrpr.ac.in"); // nothing half-saved
  });
});

describe("Admin: hostel names", () => {
  it("the same name (any capitals) says it already exists", async () => {
    await adminService.createHostel(admin, { ...base, name: "Block A", warden: null, caretaker: null });
    await expect(adminService.createHostel(admin, { ...base, name: "block a", warden: null, caretaker: null })).rejects.toThrow(/A hostel called "Block A" already exists/);
  });

  it("a name that differs only in spaces or punctuation explains why it is refused", async () => {
    await adminService.createHostel(admin, { ...base, name: "Block A", warden: null, caretaker: null });
    await expect(adminService.createHostel(admin, { ...base, name: "Block-A", warden: null, caretaker: null })).rejects.toThrow(
      /"Block-A" is too close to the existing hostel "Block A".*capitals, spaces or punctuation/,
    );
  });

  it("renaming to a too-similar name is refused, renaming to a new name works", async () => {
    await adminService.createHostel(admin, { ...base, name: "Block A", warden: null, caretaker: null });
    const b = await adminService.createHostel(admin, { ...base, name: "Block B", warden: null, caretaker: null });
    await expect(adminService.updateHostel(admin, b.id, { ...base, name: "BLOCK-A", warden: null, caretaker: null })).rejects.toThrow(/too close to the existing hostel "Block A"/);
    await expect(adminService.updateHostel(admin, b.id, { ...base, name: "Block C", warden: null, caretaker: null })).resolves.toMatchObject({ name: "Block C", id: b.id });
    await expect(adminService.updateHostel(admin, b.id, { ...base, name: "Block-C", warden: null, caretaker: null })).resolves.toMatchObject({ name: "Block-C" }); // its own name
  });
});

describe("Admin: removing a hostel", () => {
  it("also removes its settings, slot schedule and edit window rows, so the foreign keys do not block it", async () => {
    const h = await adminService.createHostel(admin, base);
    const now = new Date().toISOString();
    await db.insert(swapSetting).values({ hostelId: h.id, enabled: true, updatedAt: now });
    await db.insert(slotScheduleDefault).values({ hostelId: h.id, slots: "[]", updatedAt: now });
    await db.insert(slotScheduleDay).values({ hostelId: h.id, slotDate: "2026-12-01", slots: "[]", updatedAt: now });
    await db.insert(profileEditWindow).values({ hostelId: h.id, mode: "closed", batches: "", updatedAt: now });
    await student(h.id, "PA", "205");

    await expect(adminService.removeHostel(admin, h.id)).resolves.toEqual({ students: 1 });
    expect((await adminService.listHostels(admin)).some((x) => x.id === h.id)).toBe(false);
    expect(await db.select().from(swapSetting)).toHaveLength(0);
    expect(await db.select().from(slotScheduleDefault)).toHaveLength(0);
    expect(await db.select().from(slotScheduleDay)).toHaveLength(0);
    expect(await db.select().from(profileEditWindow)).toHaveLength(0);
  });
});
