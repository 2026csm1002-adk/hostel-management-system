import { parseWings, type Catalog, type CatalogHostel } from "@/lib/hostel-catalog";
import { hostelRepo, type HostelRow } from "@/server/repositories/hostel.repo";

/** One hostel row -> the shape the app uses. A hostel that has no wings saved simply has none. */
export function catalogHostelOfRow(row: HostelRow): CatalogHostel {
  return {
    id: row.hostelId,
    name: row.name,
    type: row.type as "Boys" | "Girls",
    wings: parseWings(row.wings) ?? [],
    roomsStartAt: Number(row.roomsStartAt) === 1 ? 1 : 100,
    sharedSlots: !!row.sharedSlots,
  };
}

/** Every hostel, read from the database (a small table: read on each use, so Admin changes show at once). */
export async function loadCatalog(): Promise<Catalog> {
  return (await hostelRepo.list()).map(catalogHostelOfRow);
}
