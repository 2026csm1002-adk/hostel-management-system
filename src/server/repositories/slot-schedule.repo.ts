import { and, eq, gte, lte } from "drizzle-orm";
import { parseSlots, serializeSlots } from "@/lib/slot-schedule";
import { db } from "@/server/db/client";
import { slotScheduleDay, slotScheduleDefault } from "@/server/db/schema";

export const slotScheduleRepo = {
  /** The hostel's saved default, or null when the supervisor never saved one. */
  async getDefault(hostelId: string): Promise<string[] | null> {
    const [row] = await db.select().from(slotScheduleDefault).where(eq(slotScheduleDefault.hostelId, hostelId)).limit(1);
    return row ? parseSlots(row.slots) : null;
  },

  async setDefault(hostelId: string, slots: readonly string[]): Promise<void> {
    const values = { hostelId, slots: serializeSlots(slots), updatedAt: new Date().toISOString() };
    await db.insert(slotScheduleDefault).values(values).onConflictDoUpdate({ target: slotScheduleDefault.hostelId, set: values });
  },

  /** The changed days of a hostel between two dates (inclusive): date -> slots. */
  async listDays(hostelId: string, from: string, to: string): Promise<Map<string, string[]>> {
    const rows = await db
      .select()
      .from(slotScheduleDay)
      .where(and(eq(slotScheduleDay.hostelId, hostelId), gte(slotScheduleDay.slotDate, from), lte(slotScheduleDay.slotDate, to)));
    return new Map(rows.map((r) => [r.slotDate, parseSlots(r.slots) ?? []]));
  },

  async setDay(hostelId: string, date: string, slots: readonly string[]): Promise<void> {
    const values = { hostelId, slotDate: date, slots: serializeSlots(slots), updatedAt: new Date().toISOString() };
    await db.insert(slotScheduleDay).values(values).onConflictDoUpdate({ target: [slotScheduleDay.hostelId, slotScheduleDay.slotDate], set: values });
  },

  /** Back to "follow the default" for this date. */
  async clearDay(hostelId: string, date: string): Promise<void> {
    await db.delete(slotScheduleDay).where(and(eq(slotScheduleDay.hostelId, hostelId), eq(slotScheduleDay.slotDate, date)));
  },
};
