import { DEFAULT_FLOOR_COUNT } from "@/lib/constants";
import type { Catalog, CatalogHostel } from "@/lib/hostel-catalog";

// Every function takes the hostel catalog (from the database) as its first argument:
// on the server `await loadCatalog()`, in the browser `useHostels()`.

export function getHostel(catalog: Catalog, id: string | null | undefined): CatalogHostel | undefined {
  return catalog.find((h) => h.id === id);
}

/** The wings a student of this hostel can choose from (empty for an unknown hostel). */
export function wingsOf(catalog: Catalog, hostelId: string | null | undefined): string[] {
  return getHostel(catalog, hostelId)?.wings.map((w) => w.code) ?? [];
}

/** null when the wing is valid for the hostel (upper or lower case), otherwise a message for the student. */
export function wingError(catalog: Catalog, hostelId: string, wing: string): string | null {
  const hostel = getHostel(catalog, hostelId);
  if (!hostel) return "Choose your hostel.";
  const codes = hostel.wings.map((w) => w.code);
  if (codes.some((c) => c.toUpperCase() === wing.trim().toUpperCase())) return null;
  return `Choose a wing of ${hostel.name}: ${codes.join(", ")}.`;
}

/** Number of floors (ground included) of this wing. A wing that is not listed has DEFAULT_FLOOR_COUNT. */
export function floorCountOf(catalog: Catalog, hostelId: string | null | undefined, wing: string | null | undefined): number {
  const w = (wing ?? "").trim().toUpperCase();
  return getHostel(catalog, hostelId)?.wings.find((x) => x.code.toUpperCase() === w)?.floors ?? DEFAULT_FLOOR_COUNT;
}

// Cleaning slots are shared by a group of rooms. Usually the group is the wing (SE and SW of Satluj have
// separate slots). A hostel with sharedSlots (T6) has one slot list for all its wings.
export const SHARED_SLOT_GROUP = "ALL";

/** The wing whose slots this student books ("ALL" where every wing shares the same slots). */
export function slotGroupOf(catalog: Catalog, hostelId: string, wing: string): string {
  return getHostel(catalog, hostelId)?.sharedSlots ? SHARED_SLOT_GROUP : wing.trim().toUpperCase();
}
