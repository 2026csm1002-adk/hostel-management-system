import { beforeEach, describe, expect, it } from "vitest";
import { ALL_SLOT_STARTS, DEFAULT_SLOT_STARTS } from "@/lib/constants";
import { addDays, todayISO } from "@/lib/dates";
import { planDates } from "@/lib/slot-schedule";
import { slotPlanSaveSchema } from "@/lib/validators/cleaning.schema";
import { db } from "@/server/db/client";
import { cleaningBooking } from "@/server/db/schema";
import { cleaningService } from "@/server/services/cleaning.service";
import { profileService } from "@/server/services/profile.service";
import { slotScheduleService } from "@/server/services/slot-schedule.service";
import { supervisorService } from "@/server/services/supervisor.service";
import { resetDb } from "../helpers";

const supervisor = { email: "sup@iitrpr.ac.in", role: "Supervisor" as const, userId: "s1", hostelId: null };
const caretaker = { email: "c@iitrpr.ac.in", role: "Caretaker" as const, userId: "c1", hostelId: "satluj" };
const studentEmail = "2026csm1001@iitrpr.ac.in";
const day = (n: number) => addDays(todayISO(), n);
const open = async (hostel: string, date: string) => slotScheduleService.slotsFor(hostel, date);

async function student() {
  await profileService.upsertProfile(studentEmail, {
    fullName: "Student 1", hostelId: "satluj", wing: "se", roomNo: "207", course: "MTech" as const, mobileNo: "9876543210",
  });
}
const saveDefault = (slots: string[], extra = {}) =>
  slotScheduleService.save(supervisor, slotPlanSaveSchema.parse({ scope: "default", hostelId: "satluj", slots, ...extra }));
const saveDay = (date: string, slots: string[] | null, extra = {}) =>
  slotScheduleService.save(supervisor, slotPlanSaveSchema.parse({ scope: "day", hostelId: "satluj", date, slots, ...extra }));
/** A save that was accepted (no bookings were in the way): the new plan. */
const savedPlan = async (r: ReturnType<typeof saveDay>) => {
  const res = await r;
  if ("needsConfirmation" in res) throw new Error("expected a saved plan");
  return res;
};
const bookingCount = async () => (await db.select().from(cleaningBooking)).length;

describe("Supervisor slot schedule", () => {
  beforeEach(() => resetDb());

  it("offers the nine slots 7-8 ... 5-6 PM, and the usual six are open until the supervisor changes something", async () => {
    const plan = await slotScheduleService.getPlan(supervisor, "satluj");
    expect(plan.options.map((o) => o.label)).toEqual([
      "7:00–8:00 AM", "8:00–9:00 AM", "9:00–10:00 AM", "10:00–11:00 AM", "11:00 AM–12:00 PM",
      "12:00–1:00 PM", "2:00–3:00 PM", "3:00–4:00 PM", "5:00–6:00 PM",
    ]);
    expect(plan.defaultSlots).toEqual([...DEFAULT_SLOT_STARTS]);
    expect(plan.defaultIsBuiltIn).toBe(true);
    expect(plan.days.map((d) => d.date)).toEqual(planDates(todayISO()));
    expect(plan.days).toHaveLength(7);
    expect(plan.days.every((d) => !d.custom)).toBe(true);
  });

  it("a saved default applies to every day, and a day can be changed and put back", async () => {
    await saveDefault(["07:00", "08:00", "17:00"]);
    expect(await open("satluj", day(1))).toEqual(["07:00", "08:00", "17:00"]);
    expect(await open("satluj", day(40))).toEqual(["07:00", "08:00", "17:00"]); // far dates follow the default too

    const plan = await savedPlan(saveDay(day(3), ["08:00"]));
    expect(plan.days.find((d) => d.date === day(3))).toMatchObject({ custom: true, slots: ["08:00"] });
    expect(await open("satluj", day(3))).toEqual(["08:00"]);
    expect(await open("satluj", day(2))).toEqual(["07:00", "08:00", "17:00"]);

    await saveDay(day(3), null); // use default again
    expect(await open("satluj", day(3))).toEqual(["07:00", "08:00", "17:00"]);
  });

  it("a day can be closed completely; saving the same slots as the default keeps no extra row", async () => {
    await saveDay(day(2), []);
    expect(await open("satluj", day(2))).toEqual([]);
    expect((await slotScheduleService.getPlan(supervisor, "satluj")).days.find((d) => d.date === day(2))?.custom).toBe(true);

    await saveDay(day(2), [...DEFAULT_SLOT_STARTS]);
    expect((await slotScheduleService.getPlan(supervisor, "satluj")).days.find((d) => d.date === day(2))?.custom).toBe(false);
  });

  it("a hostel's schedule does not change another hostel, unless 'apply to all hostels' is used", async () => {
    await saveDefault(["09:00"]);
    expect(await open("beas", day(1))).toEqual([...DEFAULT_SLOT_STARTS]);
    await saveDefault(["10:00", "11:00"], { applyToAll: true });
    expect(await open("beas", day(1))).toEqual(["10:00", "11:00"]);
    expect(await open("t6", day(1))).toEqual(["10:00", "11:00"]);
  });

  it("students see only the open slots and cannot book a closed one", async () => {
    await student();
    await saveDefault(["08:00", "17:00"]);
    const slots = await cleaningService.getAvailability(studentEmail, day(2));
    expect(slots.map((s) => s.slotStart)).toEqual(["08:00", "17:00"]);
    expect(slots[0].label).toBe("8:00–9:00 AM");

    await expect(cleaningService.bookSlot(studentEmail, { date: day(2), slotStart: "09:00" })).rejects.toThrow(/not open/);
    const booked = await cleaningService.bookSlot(studentEmail, { date: day(2), slotStart: "17:00" });
    expect(booked.label).toBe("5:00–6:00 PM");

    await saveDay(day(3), []);
    expect(await cleaningService.getAvailability(studentEmail, day(3))).toEqual([]);
    await expect(cleaningService.bookSlot(studentEmail, { date: day(3), slotStart: "08:00" })).rejects.toThrow(/not open/);
  });

  it("closing a booked slot first only warns; after the supervisor confirms, that slot's bookings are deleted", async () => {
    await student();
    await cleaningService.bookSlot(studentEmail, { date: day(2), slotStart: "10:00" });

    // 1. no confirmation: a report, and nothing is changed
    const warn = await saveDay(day(2), ["09:00"]);
    expect(warn).toMatchObject({
      needsConfirmation: true,
      total: 1,
      affected: [{ hostelName: "Satluj", date: day(2), slotLabel: "10:00–11:00 AM", count: 1 }],
    });
    expect(await bookingCount()).toBe(1);
    expect(await open("satluj", day(2))).toEqual([...DEFAULT_SLOT_STARTS]);

    // 2. confirmed: the booking is deleted and the slot is closed
    const done = await savedPlan(saveDay(day(2), ["09:00"], { confirmDeleteBookings: true }));
    expect(done.days.find((d) => d.date === day(2))).toMatchObject({ custom: true, slots: ["09:00"] });
    expect(await bookingCount()).toBe(0);
    // the student's day is free again, so they can book an open slot
    await cleaningService.bookSlot(studentEmail, { date: day(2), slotStart: "09:00" });
  });

  it("only the bookings of the slots being closed are deleted (default change too)", async () => {
    await student();
    await cleaningService.bookSlot(studentEmail, { date: day(2), slotStart: "10:00" });
    // closing a slot nobody booked needs no question
    await savedPlan(saveDay(day(2), ["09:00", "10:00"]));
    expect(await bookingCount()).toBe(1);

    // the default drops 10:00, but day(2) was changed on its own, so its booking is not touched
    await savedPlan(saveDefault(["09:00", "11:00"]));
    expect(await bookingCount()).toBe(1);

    // going back to the default would close that day's 10:00, which is booked: a warning, nothing changes
    expect(await saveDay(day(2), null)).toMatchObject({ needsConfirmation: true, total: 1 });
    expect(await open("satluj", day(2))).toEqual(["09:00", "10:00"]);
    await cleaningService.cancel(studentEmail, (await db.select().from(cleaningBooking))[0].bookingId);
    await savedPlan(saveDay(day(2), null));
    expect(await open("satluj", day(2))).toEqual(["09:00", "11:00"]);

    // a day that follows the default loses its 11:00 booking only after the confirmation
    await cleaningService.bookSlot(studentEmail, { date: day(2), slotStart: "11:00" });
    expect(await saveDefault(["09:00"])).toMatchObject({ needsConfirmation: true, total: 1 });
    await saveDefault(["09:00"], { confirmDeleteBookings: true });
    expect(await bookingCount()).toBe(0);
  });

  it("the supervisor board shows each day's own slots, and never hides a booking", async () => {
    await student();
    await saveDefault(["09:00", "10:00"]);
    await cleaningService.bookSlot(studentEmail, { date: day(2), slotStart: "10:00" });
    await saveDay(day(3), ["14:00"]);

    const board = await supervisorService.getBoard(supervisor, "satluj");
    const g = board.groups.find((x) => x.slotGroup === "SE")!;
    const slotsOf = (d: string) => g.days.find((x) => x.date === d)!.slots.map((s) => s.slotStart);
    expect(slotsOf(day(1))).toEqual(["09:00", "10:00"]);
    expect(slotsOf(day(3))).toEqual(["14:00"]);

    // legacy: a booking in a slot that is no longer in the schedule still shows
    await db.update(cleaningBooking).set({ slotStart: "15:00" });
    const again = await supervisorService.getBoard(supervisor, "satluj");
    expect(again.groups.find((x) => x.slotGroup === "SE")!.days.find((x) => x.date === day(2))!.slots.map((s) => s.slotStart)).toEqual(["09:00", "10:00", "15:00"]);
  });

  it("only the supervisor may use it, and bad input is refused", async () => {
    await expect(slotScheduleService.getPlan(caretaker, "satluj")).rejects.toThrow();
    await expect(slotScheduleService.save(caretaker, slotPlanSaveSchema.parse({ scope: "default", hostelId: "satluj", slots: ["09:00"] }))).rejects.toThrow();
    await expect(slotScheduleService.getPlan(supervisor, "nowhere")).rejects.toThrow(/valid hostel/);
    await expect(saveDay(day(30), ["09:00"])).rejects.toThrow(/next 7 days/);
    await expect(saveDay(todayISO(), ["09:00"])).rejects.toThrow(/next 7 days/);
    expect(() => slotPlanSaveSchema.parse({ scope: "default", hostelId: "satluj", slots: [] })).toThrow(/at least one slot/);
    expect(() => slotPlanSaveSchema.parse({ scope: "default", hostelId: "satluj", slots: ["13:00"] })).toThrow();
    expect(ALL_SLOT_STARTS).toHaveLength(9);
  });
});
