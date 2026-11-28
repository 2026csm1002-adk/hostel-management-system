// The hostels as the app uses them: name, type, wings with their floors, room numbering, and whether the wings
// share cleaning slots. ALL of it comes from the `hostel` table (edited on the Admin page). The server loads it
// with loadCatalog() (src/server/services/hostel-catalog.service.ts); the browser gets it from GET /api/hostels
// (useHostels()). The helpers in hostels.ts, room.ts and supervisor-groups.ts take this catalog as their first argument.

export type CatalogWing = { code: string; floors: number }; // floors: ground floor included
export type CatalogHostel = {
  id: string;
  name: string;
  type: "Boys" | "Girls";
  wings: CatalogWing[];
  roomsStartAt: 1 | 100; // 100 -> rooms start at 101 (101-199 ground floor), 1 -> rooms start at 001
  sharedSlots: boolean;  // all wings share one cleaning slot list (T6)
};
export type Catalog = readonly CatalogHostel[];

/** The JSON text saved in hostel.wings -> wings, or null when it is empty or unreadable. */
export function parseWings(json: string | null | undefined): CatalogWing[] | null {
  if (!json) return null;
  try {
    const parsed: unknown = JSON.parse(json);
    if (!Array.isArray(parsed)) return null;
    const wings = parsed
      .filter((w): w is CatalogWing => typeof w?.code === "string" && Number.isInteger(w?.floors))
      .map((w) => ({ code: w.code, floors: w.floors }));
    return wings.length ? wings : null;
  } catch {
    return null;
  }
}
