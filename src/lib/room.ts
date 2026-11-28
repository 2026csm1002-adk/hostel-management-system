// Floor is worked out from the room number, never typed in by the student.
// How it is worked out depends on how the hostel numbers its rooms (hostel.rooms_start_at in the database):
//
//   rooms start at 101 (Satluj, Beas, Chenab, T6):          floor = floor(room / 100) - 1
//       105 -> 0 (Ground)    207 -> 1 (1st)     309 -> 2 (2nd)
//
//   rooms start at 001 (Brahmaputra, Raavi, Chintpurni):    floor = floor(room / 100)
//       001 -> 0 (Ground)    099 -> 0           101 -> 1 (1st)     207 -> 2 (2nd)
//
// Room numbers such as "A-112" are allowed: the LAST run of digits is used (112).

import type { Catalog } from "@/lib/hostel-catalog";
import { floorCountOf, getHostel } from "@/lib/hostels";

/** The number of a room as typed: the LAST run of digits ("A-112" -> 112, "007" -> 7), or null when there is none. */
export function roomNumberOf(roomNo: string | null | undefined): number | null {
  const runs = roomNo?.match(/\d+/g);
  return runs ? parseInt(runs[runs.length - 1], 10) : null;
}

/** Returns the floor number (0 = ground floor), or null when it cannot be worked out. */
export function floorFromRoom(catalog: Catalog, roomNo: string | null | undefined, hostelId: string | null | undefined): number | null {
  const hostel = getHostel(catalog, hostelId);
  if (!hostel || !roomNo) return null;
  const n = roomNumberOf(roomNo);
  if (n === null) return null;
  if (n < hostel.roomsStartAt) return null; // below the first room of this hostel
  return Math.floor(n / 100) - (hostel.roomsStartAt === 100 ? 1 : 0);
}

/** One sentence telling the student how rooms are numbered in their hostel. */
export function roomHint(catalog: Catalog, hostelId: string | null | undefined): string {
  const hostel = getHostel(catalog, hostelId);
  if (!hostel) return "Choose your hostel first.";
  return hostel.roomsStartAt === 1
    ? `Rooms in ${hostel.name} start at 001: 001\u2013099 is the ground floor, 101\u2013199 the 1st floor.`
    : `Rooms in ${hostel.name} start at 101: 101\u2013199 is the ground floor, 201\u2013299 the 1st floor.`;
}

/**
 * null when the room number is usable for this hostel (and wing, when given), otherwise a message
 * for the student. With a wing, the room must also be on a floor that the wing has.
 */
export function roomError(catalog: Catalog, hostelId: string, roomNo: string, wing?: string): string | null {
  const floor = floorFromRoom(catalog, roomNo, hostelId);
  if (floor === null) {
    const hostel = getHostel(catalog, hostelId);
    if (!hostel) return "Choose your hostel.";
    return `Enter a valid room number for ${hostel.name}. ${roomHint(catalog, hostelId)}`;
  }
  if (wing) {
    const count = floorCountOf(catalog, hostelId, wing);
    if (floor >= count) {
      const w = wing.trim().toUpperCase();
      return `Room ${roomNo.trim()} is on the ${floorLabel(floor).toLowerCase()}, but wing ${w} has only ${count} floors (ground floor to ${floorLabel(count - 1).toLowerCase()}).`;
    }
  }
  return null;
}

/** 0 -> "Ground floor", 1 -> "1st floor", 2 -> "2nd floor", 11 -> "11th floor", null -> "\u2014" */
export function floorLabel(floor: number | null | undefined): string {
  if (floor === null || floor === undefined) return "\u2014";
  if (floor === 0) return "Ground floor";
  const lastTwo = floor % 100;
  const suffix =
    lastTwo >= 11 && lastTwo <= 13
      ? "th"
      : ({ 1: "st", 2: "nd", 3: "rd" } as Record<number, string>)[floor % 10] ?? "th";
  return `${floor}${suffix} floor`;
}
