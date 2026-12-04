import { beforeEach, describe, expect, it } from "vitest";
import { notInArray } from "drizzle-orm";
import { db } from "@/server/db/client";
import { hostel } from "@/server/db/schema";
import { originalHostelRows } from "@/server/db/original-hostels";
import { staffUserRepo } from "@/server/repositories/staff-user.repo";
import { adminService } from "@/server/services/admin.service";
import { callerWing, resolveChoices, resolveRoleAs, resolveRoles, wingAllowed } from "@/server/services/auth.service";
import { hostelDetailService } from "@/server/services/hostel-detail.service";
import { profileService } from "@/server/services/profile.service";
import { studentsSheetService } from "@/server/services/students-sheet.service";
import { ForbiddenError, NotFoundError, ValidationError } from "@/server/errors";
import type { SessionUser } from "@/types";
import { resetDb } from "../helpers";

const admin: SessionUser = { email: "admin@iitrpr.ac.in", role: "Admin", userId: null, hostelId: null };
const person = (n: string) => ({ fullName: `Person ${n}`, email: `${n}@iitrpr.ac.in` });
const base = { name: "Probe", type: "Boys" as const, sharedSlots: false, wings: [{ code: "PA", floors: 4 }, { code: "PB", floors: 4 }], warden: person("w1"), caretaker: null };
const student = (hostelId: string, wing: string, roomNo: string, n: number) =>
  profileService.upsertProfile(`2026csm10${String(n).padStart(2, "0")}@iitrpr.ac.in`, { fullName: `S${n}`, hostelId, wing, roomNo, course: "MTech", mobileNo: `9876543${String(n).padStart(3, "0")}` });

beforeEach(async () => {
  await resetDb();
  await db.delete(hostel).where(notInArray(hostel.hostelId, originalHostelRows().map((h) => h.hostelId)));
});

describe("One person, several posts", () => {
  it("a warden of two hostels can be added, and gets a choice at login", async () => {
    const a = await adminService.createHostel(admin, { ...base, name: "Alpha" });
    const b = await adminService.createHostel(admin, { ...base, name: "Beta" });
    expect(a.warden?.email).toBe("w1@iitrpr.ac.in");
    expect(b.warden?.email).toBe("w1@iitrpr.ac.in");

    const choices = await resolveChoices("w1@iitrpr.ac.in");
    expect(choices).toHaveLength(2);
    expect(choices.map((c) => c.label)).toEqual(["Warden · Alpha", "Warden · Beta"]);
    expect(await resolveRoles("w1@iitrpr.ac.in")).toEqual(["Warden", "Warden"]);

    const second = await resolveRoleAs("w1@iitrpr.ac.in", "Warden", b.warden!.id);
    expect(second).toMatchObject({ role: "Warden", userId: b.warden!.id, hostelId: "beta" });
    expect(await resolveRoleAs("w1@iitrpr.ac.in", "Warden")).toBeNull(); // two posts: the post must be named
  });

  it("is refused for two posts in the same hostel, and for a supervisor with another post", async () => {
    await expect(adminService.createHostel(admin, { ...base, caretaker: person("w1") })).rejects.toThrow(/used twice|already used/);
    await adminService.addSupervisor(admin, person("sup"));
    await expect(adminService.createHostel(admin, { ...base, warden: person("sup") })).rejects.toThrow(/already used by Person sup \(Supervisor\)/);
  });
});

describe("A caretaker for each wing", () => {
  it("is saved with the hostel and shown back per wing", async () => {
    const h = await adminService.createHostel(admin, { ...base, wingCaretakers: [{ wing: "PA", ...person("ca") }, { wing: "PB", ...person("cb") }] });
    expect(h.wingCaretakers.map((c) => [c.wing, c.email])).toEqual([["PA", "ca@iitrpr.ac.in"], ["PB", "cb@iitrpr.ac.in"]]);
    expect(h.caretaker).toBeNull();
    expect((await resolveRoleAs("ca@iitrpr.ac.in", "Caretaker"))).toMatchObject({ role: "Caretaker", hostelId: "probe", wing: "PA" });
  });

  it("can be changed in place, removed, and one person may look after a wing in two hostels", async () => {
    const h = await adminService.createHostel(admin, { ...base, wingCaretakers: [{ wing: "PA", ...person("ca") }] });
    const ids = h.wingCaretakers.map((c) => c.id);
    const edited = await adminService.updateHostel(admin, h.id, { ...base, wingCaretakers: [{ wing: "PA", ...person("ca2") }, { wing: "PB", ...person("cb") }] });
    expect(edited.wingCaretakers.find((c) => c.wing === "PA")?.id).toBe(ids[0]); // same post, new person
    expect(edited.wingCaretakers).toHaveLength(2);
    const removed = await adminService.updateHostel(admin, h.id, { ...base, wingCaretakers: [{ wing: "PB", ...person("cb") }] });
    expect(removed.wingCaretakers.map((c) => c.wing)).toEqual(["PB"]);
    const kept = await adminService.updateHostel(admin, h.id, { ...base }); // left out = unchanged
    expect(kept.wingCaretakers).toHaveLength(1);

    const other = await adminService.createHostel(admin, { ...base, name: "Other", warden: person("w2"), wingCaretakers: [{ wing: "PA", ...person("cb") }] });
    expect(other.wingCaretakers[0].email).toBe("cb@iitrpr.ac.in");
    expect(await resolveChoices("cb@iitrpr.ac.in")).toHaveLength(2);
  });

  it("must name a wing of the hostel", async () => {
    await expect(adminService.createHostel(admin, { ...base, wingCaretakers: [{ wing: "ZZ", ...person("ca") }] })).rejects.toBeTruthy();
  });
});

describe("A wing caretaker sees only their own wing", () => {
  const seed = async () => {
    const h = await adminService.createHostel(admin, { ...base, wingCaretakers: [{ wing: "PA", ...person("ca") }, { wing: "PB", ...person("cb") }] });
    const [pa, pb] = [h.wingCaretakers[0], h.wingCaretakers[1]];
    const asPost = (p: typeof pa): SessionUser => ({ email: p.email, role: "Caretaker", userId: p.id, hostelId: h.id, wing: p.wing });
    await student(h.id, "PA", "201", 1);
    await student(h.id, "PB", "201", 2);
    return { h, ca: asPost(pa), cb: asPost(pb) };
  };

  it("helpers", () => {
    expect(callerWing({ wing: "pa" })).toBe("PA");
    expect(callerWing({ wing: null })).toBeNull();
    expect(wingAllowed({ wing: "PA" }, "pa")).toBe(true);
    expect(wingAllowed({ wing: "PA" }, "PB")).toBe(false);
    expect(wingAllowed({ wing: null }, "PB")).toBe(true);
  });

  it("student sheet", async () => {
    const { ca, cb, h } = await seed();
    const a = await studentsSheetService.get(ca);
    expect(a.rows.map((r) => r.wing)).toEqual(["PA"]);
    expect(a.wings).toEqual(["PA"]);
    expect((await studentsSheetService.get(cb)).rows.map((r) => r.wing)).toEqual(["PB"]);
    const other = a.rows[0];
    await expect(studentsSheetService.remove(cb, other.studentId)).rejects.toBeInstanceOf(NotFoundError);
    await expect(studentsSheetService.remove(ca, other.studentId)).resolves.toBeTruthy();
    expect(h.id).toBe("probe");
  });

  it("hostel detail: only own wing is shown and saved", async () => {
    const { ca } = await seed();
    expect((await hostelDetailService.get(ca)).wings.map((w) => w.wing)).toEqual(["PA"]);
    const row = (wing: string) => ({ wing, floor: 1, roomStart: "201", roomEnd: "230", notForStudents: "" });
    await expect(hostelDetailService.save(ca, { floors: [row("PB")] })).rejects.toBeInstanceOf(ValidationError);
    const d = await hostelDetailService.save(ca, { floors: [row("PA")] });
    expect(d.wings[0].floors[1].roomEnd).toBe("230");
  });

  it("a hostel-wide caretaker still sees every wing", async () => {
    const h = await adminService.createHostel(admin, { ...base, caretaker: person("c1") });
    await student(h.id, "PA", "201", 1);
    await student(h.id, "PB", "201", 2);
    const all: SessionUser = { email: "c1@iitrpr.ac.in", role: "Caretaker", userId: h.caretaker!.id, hostelId: h.id };
    expect((await studentsSheetService.get(all)).rows).toHaveLength(2);
    await expect(studentsSheetService.get({ ...all, role: "Student" })).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("staffUserRepo lists every post of one email", async () => {
    await seed();
    expect(await staffUserRepo.listByEmail("ca@iitrpr.ac.in")).toHaveLength(1);
  });
});
