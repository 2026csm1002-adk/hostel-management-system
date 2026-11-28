import { ALL_SLOT_STARTS, DEFAULT_SLOT_STARTS } from "@/lib/constants";
import { formatDateLabel, slotLabel, todayISO } from "@/lib/dates";
import { getHostel } from "@/lib/hostels";
import { normalizeSlots, planDates, sameSlots } from "@/lib/slot-schedule";
import type { SlotPlanSaveInput } from "@/lib/validators/cleaning.schema";
import { ValidationError } from "@/server/errors";
import { slotScheduleRepo } from "@/server/repositories/slot-schedule.repo";
import { supervisorBoardRepo } from "@/server/repositories/supervisor-board.repo";
import { requireRole } from "@/server/services/auth.service";
import { loadCatalog } from "@/server/services/hostel-catalog.service";
import type { SessionUser } from "@/types";
import type { SlotBookingsAffected, SlotPlanDTO } from "@/types/slot-plan";

// The supervisor decides which one-hour slots are open.
//   default  : open every day (until the supervisor saves one: DEFAULT_SLOT_STARTS)
//   one day  : any of the next SLOT_PLAN_DAYS days can have its own list (or none: no cleaning that day)
// Students and the supervisor board both ask slotsFor() / slotsForDates(), so they always agree.

const builtIn = (): string[] => [...DEFAULT_SLOT_STARTS];

async function defaultOf(hostelId: string): Promise<string[]> {
  return (await slotScheduleRepo.getDefault(hostelId)) ?? builtIn();
}

export const slotScheduleService = {
  /** The slots open for this hostel on this date. */
  async slotsFor(hostelId: string, date: string): Promise<string[]> {
    return (await this.slotsForDates(hostelId, [date])).get(date) ?? builtIn();
  },

  /** date -> open slots, for several dates (two queries, whatever the number of dates). */
  async slotsForDates(hostelId: string, dates: string[]): Promise<Map<string, string[]>> {
    const sorted = [...dates].sort();
    const [fallback, days] = await Promise.all([
      defaultOf(hostelId),
      sorted.length ? slotScheduleRepo.listDays(hostelId, sorted[0], sorted[sorted.length - 1]) : Promise.resolve(new Map<string, string[]>()),
    ]);
    return new Map(dates.map((d) => [d, days.get(d) ?? fallback]));
  },

  /** The default and the next 7 days of one hostel, for the supervisor's screen. */
  async getPlan(user: SessionUser, hostelId: string): Promise<SlotPlanDTO> {
    requireRole(user, ["Supervisor"]);
    const hostel = getHostel(await loadCatalog(), hostelId);
    if (!hostel) throw new ValidationError("Choose a valid hostel.");

    const dates = planDates(todayISO());
    const [saved, days] = await Promise.all([slotScheduleRepo.getDefault(hostelId), slotScheduleRepo.listDays(hostelId, dates[0], dates[dates.length - 1])]);
    const defaultSlots = saved ?? builtIn();

    return {
      hostelId,
      hostelName: hostel.name,
      options: ALL_SLOT_STARTS.map((slotStart) => ({ slotStart, label: slotLabel(slotStart) })),
      defaultSlots,
      defaultIsBuiltIn: saved === null,
      days: dates.map((date) => ({ date, label: formatDateLabel(date), slots: days.get(date) ?? defaultSlots, custom: days.has(date) })),
    };
  },

  /**
   * Saves the default or one day, for one hostel or (applyToAll) every hostel.
   * Closing a slot that students already booked deletes those bookings. So the first call only reports them
   * ({ needsConfirmation, affected }); the screen shows a pop-up, and only when the supervisor accepts it is the
   * same request sent again with confirmDeleteBookings: true, which deletes the bookings and saves.
   * Everything is checked before anything is changed.
   */
  async save(user: SessionUser, input: SlotPlanSaveInput): Promise<SlotPlanDTO | SlotBookingsAffected> {
    requireRole(user, ["Supervisor"]);
    const catalog = await loadCatalog();
    if (!getHostel(catalog, input.hostelId)) throw new ValidationError("Choose a valid hostel.");
    const targets = input.applyToAll ? catalog.map((h) => h.id) : [input.hostelId];

    const dates = planDates(todayISO());
    if (input.scope === "day" && !dates.includes(input.date)) throw new ValidationError("Choose one of the next 7 days.");

    // 1. What changes: for each hostel, the dates whose open slots are different afterwards.
    type Change = { hostelId: string; date: string; before: string[]; after: string[] };
    const changes: Change[] = [];
    for (const hostelId of targets) {
      const [fallback, custom] = await Promise.all([defaultOf(hostelId), slotScheduleRepo.listDays(hostelId, dates[0], dates[dates.length - 1])]);
      if (input.scope === "default") {
        const after = normalizeSlots(input.slots);
        for (const date of dates) if (!custom.has(date)) changes.push({ hostelId, date, before: custom.get(date) ?? fallback, after });
      } else {
        const after = input.slots === null ? fallback : normalizeSlots(input.slots);
        changes.push({ hostelId, date: input.date, before: custom.get(input.date) ?? fallback, after });
      }
    }

    // 2. Bookings in a slot that is being closed.
    const doomed: { hostelId: string; date: string; slot: string; count: number }[] = [];
    for (const hostelId of targets) {
      const mine = changes.filter((c) => c.hostelId === hostelId);
      const bookings = await supervisorBoardRepo.listForRange(dates[0], dates[dates.length - 1], hostelId);
      for (const c of mine) {
        for (const slot of c.before.filter((s) => !c.after.includes(s))) {
          const n = bookings.filter((b) => b.bookingDate === c.date && b.slotStart === slot).length;
          if (n > 0) doomed.push({ hostelId, date: c.date, slot, count: n });
        }
      }
    }

    if (doomed.length > 0 && !input.confirmDeleteBookings) {
      return {
        needsConfirmation: true,
        total: doomed.reduce((n, d) => n + d.count, 0),
        affected: doomed.map((d) => ({
          hostelName: getHostel(catalog, d.hostelId)!.name,
          date: d.date,
          dateLabel: formatDateLabel(d.date),
          slotLabel: slotLabel(d.slot),
          count: d.count,
        })),
      };
    }

    // 3. Delete the bookings the supervisor accepted to lose, then write the schedule.
    for (const d of doomed) await supervisorBoardRepo.deleteForSlot(d.hostelId, d.date, d.slot);
    for (const hostelId of targets) {
      if (input.scope === "default") {
        await slotScheduleRepo.setDefault(hostelId, input.slots);
      } else if (input.slots === null) {
        await slotScheduleRepo.clearDay(hostelId, input.date);
      } else {
        const fallback = await defaultOf(hostelId);
        const slots = normalizeSlots(input.slots);
        // Same as the default: no need to keep a separate row.
        if (sameSlots(slots, fallback)) await slotScheduleRepo.clearDay(hostelId, input.date);
        else await slotScheduleRepo.setDay(hostelId, input.date, slots);
      }
    }

    return this.getPlan(user, input.hostelId);
  },
};
