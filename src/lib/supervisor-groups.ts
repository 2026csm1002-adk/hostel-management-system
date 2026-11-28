// Which separate slot lists a hostel has, for the supervisor board and export.
// Works from the hostel catalog (the hostel table): each wing with its floors, and whether the wings share one list.

import type { Catalog } from "@/lib/hostel-catalog";
import { getHostel, SHARED_SLOT_GROUP } from "@/lib/hostels";

export { SHARED_SLOT_GROUP };

export type SlotGroup = {
  slotGroup: string; // the wing (SE, SW, ...) or "ALL" for a hostel whose wings share slots (T6)
  label: string;     // "Wing SE" or "All wings (C, D, E, F, G)"
  wings: readonly string[];
  floorCount: number; // floors of this group, ground included
};

/** One group per wing; a hostel whose wings share slots (T6) gives a single group. */
export function slotGroupsOf(catalog: Catalog, hostelId: string): SlotGroup[] {
  const hostel = getHostel(catalog, hostelId);
  if (!hostel) return [];
  const codes = hostel.wings.map((w) => w.code);
  if (hostel.sharedSlots) {
    return [
      {
        slotGroup: SHARED_SLOT_GROUP,
        label: `All wings (${codes.join(", ")})`,
        wings: codes,
        floorCount: Math.max(1, ...hostel.wings.map((w) => w.floors)),
      },
    ];
  }
  return hostel.wings.map((w) => ({
    slotGroup: w.code.trim().toUpperCase(),
    label: `Wing ${w.code}`,
    wings: [w.code],
    floorCount: w.floors,
  }));
}

/**
 * The group a booking belongs to. New bookings store it (slotGroup); older bookings do not, so then
 * it is worked out from the booking student's wing (shared-slot hostels: always "ALL").
 */
export function groupOfBooking(catalog: Catalog, hostelId: string, storedGroup: string | undefined, studentWing: string | undefined): string {
  if (getHostel(catalog, hostelId)?.sharedSlots) return SHARED_SLOT_GROUP;
  const stored = (storedGroup ?? "").trim();
  if (stored) return stored.toUpperCase();
  return (studentWing ?? "").trim().toUpperCase();
}
