// Pure helpers for the cleaning-slot schedule (no database), shared by the server and the tests.

import { ALL_SLOT_STARTS, BOOKING_MIN_DAYS_AHEAD, SLOT_PLAN_DAYS } from "@/lib/constants";
import { addDays } from "@/lib/dates";

/** Keeps only real slots, without duplicates, in clock order. */
export function normalizeSlots(slots: readonly string[]): string[] {
  const wanted = new Set(slots);
  return ALL_SLOT_STARTS.filter((s) => wanted.has(s));
}

/** The JSON text saved in slot_schedule_*.slots -> slots, or null when it is empty or unreadable. */
export function parseSlots(json: string | null | undefined): string[] | null {
  if (!json) return null;
  try {
    const parsed: unknown = JSON.parse(json);
    return Array.isArray(parsed) ? normalizeSlots(parsed.filter((v): v is string => typeof v === "string")) : null;
  } catch {
    return null;
  }
}

export const serializeSlots = (slots: readonly string[]): string => JSON.stringify(normalizeSlots(slots));

/** The days the supervisor can plan: tomorrow .. SLOT_PLAN_DAYS days ahead. */
export function planDates(today: string): string[] {
  return Array.from({ length: SLOT_PLAN_DAYS }, (_, i) => addDays(today, BOOKING_MIN_DAYS_AHEAD + i));
}

export const sameSlots = (a: readonly string[], b: readonly string[]): boolean =>
  a.length === b.length && a.every((s, i) => s === b[i]);
