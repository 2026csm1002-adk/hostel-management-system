// The caretaker's "Allow profile editing" switch. Pure functions only (no database), so the server and the tests share them.

export type EditMode = "closed" | "all" | "batches";
export type EditWindow = { mode: EditMode; batches: string[] };

/** What a hostel without a saved switch gets: nobody can edit. */
export const CLOSED_WINDOW: EditWindow = { mode: "closed", batches: [] };

/** True when a student of this batch may change their own mobile number, wing, hostel and course right now. */
export function canEditProfile(window: EditWindow, batch: string): boolean {
  if (window.mode === "all") return true;
  if (window.mode === "batches") return window.batches.includes(batch.trim());
  return false;
}

/** "2022, 2023,2022" -> ["2022", "2023"] (sorted, no duplicates, only 4-digit years). */
export function parseBatches(text: string): string[] {
  return [...new Set(text.split(/[,;\s]+/).map((t) => t.trim()).filter((t) => /^\d{4}$/.test(t)))].sort();
}
