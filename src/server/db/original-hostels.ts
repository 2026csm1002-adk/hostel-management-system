// Starting data for the `hostel` table: the 7 hostels the project began with.
// It is only WRITTEN into the database (npm run db:seed, npm run db:update, the tests). The app never reads it:
// every screen reads the hostel table. Plain data and relative imports only, so scripts can use it.

type Original = {
  id: string;
  name: string;
  type: "Boys" | "Girls";
  roomsStartAt: 1 | 100; // 100 -> rooms start at 101 (101-199 ground floor), 1 -> rooms start at 001
  sharedSlots: boolean;  // all wings share one cleaning slot list
  wings: { code: string; floors: number }[]; // floors include the ground floor
};

const wing = (code: string, floors = 4) => ({ code, floors });

export const ORIGINAL_HOSTELS: Original[] = [
  { id: "satluj", name: "Satluj", type: "Boys", roomsStartAt: 100, sharedSlots: false, wings: [wing("SE"), wing("SW")] },
  { id: "beas", name: "Beas", type: "Boys", roomsStartAt: 100, sharedSlots: false, wings: [wing("BE"), wing("BW")] },
  { id: "chenab", name: "Chenab", type: "Boys", roomsStartAt: 100, sharedSlots: false, wings: [wing("CE"), wing("CW")] },
  { id: "brahmaputra", name: "Brahmaputra", type: "Boys", roomsStartAt: 1, sharedSlots: false, wings: [wing("BHN", 6), wing("BHS", 5)] },
  { id: "raavi", name: "Raavi", type: "Girls", roomsStartAt: 1, sharedSlots: false, wings: [wing("RE"), wing("RC"), wing("RW")] },
  { id: "chintpurni", name: "Chintpurni", type: "Girls", roomsStartAt: 1, sharedSlots: false, wings: [wing("CH", 3)] },
  { id: "t6", name: "T6", type: "Girls", roomsStartAt: 100, sharedSlots: true, wings: ["C", "D", "E", "F", "G"].map((c) => wing(c, 2)) },
];

/** The original hostels as rows of the hostel table. */
export function originalHostelRows() {
  return ORIGINAL_HOSTELS.map((h) => ({
    hostelId: h.id,
    name: h.name,
    type: h.type,
    wings: JSON.stringify(h.wings),
    roomsStartAt: h.roomsStartAt,
    sharedSlots: h.sharedSlots,
  }));
}
