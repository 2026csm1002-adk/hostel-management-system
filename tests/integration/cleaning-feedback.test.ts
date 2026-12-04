// Cleaning feedback (the student writes it once, from the cleaning day on) and the 6-month rule:
// a cancelled booking is deleted at once, every other booking (with its feedback) is kept about 6 months.
import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { ALL_SLOT_STARTS, CLEANING_FEEDBACK_MAX_CHARS, CLEANING_KEEP_DAYS } from "@/lib/constants";
import { addDays, todayISO } from "@/lib/dates";
import { feedbackSchema } from "@/lib/validators/cleaning.schema";
import { db } from "@/server/db/client";
import { cleaningBooking } from "@/server/db/schema";
import { cleaningService } from "@/server/services/cleaning.service";
import { profileService } from "@/server/services/profile.service";
import { supervisorService } from "@/server/services/supervisor.service";
import { resetDb } from "../helpers";

const supervisor = { email: "sup@iitrpr.ac.in", role: "Supervisor" as const, userId: "s1", hostelId: null };
const caretaker = { email: "c@iitrpr.ac.in", role: "Caretaker" as const, userId: "c1", hostelId: "satluj" };
const email = (n: number) => `2026csm100${n}@iitrpr.ac.in`;
const profile = (n: number, roomNo = "207") => ({
  fullName: `Student ${n}`, hostelId: "satluj", wing: "SE", roomNo, course: "MTech" as const, mobileNo: `98765700${String(n).padStart(2, "0")}`,
});

let seat = 0;
/** A booking put straight into the database, so it can be on any day. Every booking gets its own slot (the slot key is unique). */
async function bookingOn(n: number, date: string, status: "Confirmed" | "Done" = "Confirmed") {
  seat++;
  const bookingId = `fb-${seat}`;
  await db.insert(cleaningBooking).values({
    bookingId, studentId: `2026CSM100${n}`, hostelId: "satluj", wing: "SE", slotGroup: "SE", floor: 1, roomNo: "207",
    bookingDate: date, slotStart: ALL_SLOT_STARTS[seat - 1], seat: 1, status,
  });
  return bookingId;
}

beforeEach(async () => {
  seat = 0;
  await resetDb();
  await profileService.upsertProfile(email(1), profile(1));
  await profileService.upsertProfile(email(2), profile(2));
});

describe("Cleaning feedback", () => {
  it("the message needs a few characters and has a maximum", () => {
    expect(() => feedbackSchema.parse({ message: "ok" })).toThrow();
    expect(() => feedbackSchema.parse({ message: "x".repeat(CLEANING_FEEDBACK_MAX_CHARS + 1) })).toThrow();
    expect(feedbackSchema.parse({ message: "  Room was cleaned well  " }).message).toBe("Room was cleaned well");
  });

  it("is not possible before the cleaning day", async () => {
    const id = await bookingOn(1, addDays(todayISO(), 1));
    const [b] = await cleaningService.listMine(email(1));
    expect(b).toMatchObject({ id, canGiveFeedback: false, feedback: null });
    await expect(cleaningService.giveFeedback(email(1), id, { message: "Good job" })).rejects.toThrow(/from the day of the cleaning/);
  });

  it("is saved from the cleaning day on, once, and the student sees it", async () => {
    const id = await bookingOn(1, todayISO());
    expect((await cleaningService.listMine(email(1)))[0]).toMatchObject({ canGiveFeedback: true, canCancel: false });

    const done = await cleaningService.giveFeedback(email(1), id, { message: "  The floor was cleaned well  " });
    expect(done).toMatchObject({ feedback: "The floor was cleaned well", canGiveFeedback: false });
    expect((await cleaningService.listMine(email(1)))[0].feedback).toBe("The floor was cleaned well");

    await expect(cleaningService.giveFeedback(email(1), id, { message: "Changed my mind" })).rejects.toThrow(/already given feedback/);
    expect((await cleaningService.listMine(email(1)))[0].feedback).toBe("The floor was cleaned well"); // the first one stays
  });

  it("works for an older cleaning too, but only for the student's own booking", async () => {
    const id = await bookingOn(1, addDays(todayISO(), -3), "Done");
    await expect(cleaningService.giveFeedback(email(2), id, { message: "Not mine" })).rejects.toThrow(/not found/i);
    await expect(cleaningService.giveFeedback(email(1), id, { message: "Window was left dirty" })).resolves.toMatchObject({ status: "Done" });
  });

  it("the supervisor reads the feedback of a hostel; other roles and other hostels do not", async () => {
    const id = await bookingOn(1, todayISO());
    await cleaningService.giveFeedback(email(1), id, { message: "Cleaner came late" });

    const list = await supervisorService.listFeedback(supervisor, "satluj");
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ id, studentName: "Student 1", wing: "SE", roomNo: "207", message: "Cleaner came late" });
    expect(await supervisorService.listFeedback(supervisor, "beas")).toEqual([]);
    await expect(supervisorService.listFeedback(caretaker, "satluj")).rejects.toThrow(/access/i);
    await expect(supervisorService.listFeedback(supervisor, "nowhere")).rejects.toThrow(/valid hostel/i);
  });
});

describe("Cleaning records are kept 6 months", () => {
  it("a booking and its feedback stay until CLEANING_KEEP_DAYS after the cleaning day, then they are deleted", async () => {
    const keep = await bookingOn(1, addDays(todayISO(), -(CLEANING_KEEP_DAYS - 2)), "Done");
    const drop = await bookingOn(1, addDays(todayISO(), -(CLEANING_KEEP_DAYS + 2)), "Done");
    await cleaningService.giveFeedback(email(1), keep, { message: "Still kept" });

    const mine = await cleaningService.listMine(email(1));
    expect(mine.map((b) => b.id)).toEqual([keep]);
    expect(mine[0].feedback).toBe("Still kept");
    expect((await db.select().from(cleaningBooking)).map((r) => r.bookingId)).toEqual([keep]);
    expect(drop).not.toBe(keep);
  });

  it("the supervisor's feedback list drops the expired ones too", async () => {
    const old = await bookingOn(2, addDays(todayISO(), -(CLEANING_KEEP_DAYS + 5)), "Done");
    await db.update(cleaningBooking).set({ feedback: "Very old", feedbackAt: new Date().toISOString() }).where(
      eq(cleaningBooking.bookingId, old),
    );
    expect(await supervisorService.listFeedback(supervisor, "satluj")).toEqual([]);
    expect(await db.select().from(cleaningBooking)).toHaveLength(0);
  });

  it("a cancelled booking is still deleted at once (it is the only one that is not kept)", async () => {
    const date = addDays(todayISO(), 2);
    const b = await cleaningService.bookSlot(email(1), { date, slotStart: "09:00" });
    await cleaningService.cancel(email(1), b.id);
    expect(await db.select().from(cleaningBooking)).toHaveLength(0);
  });
});
