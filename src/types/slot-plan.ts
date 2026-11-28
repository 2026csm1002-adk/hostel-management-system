// Data shapes of the supervisor's "Slot schedule" section.

export type SlotOption = { slotStart: string; label: string }; // "07:00", "7:00–8:00 AM"

export type SlotPlanDay = {
  date: string;     // YYYY-MM-DD
  label: string;    // "Mon, 30 Nov"
  slots: string[];  // the slots open on this date (after the default and any change of this day), sorted
  custom: boolean;  // true: this day was changed; false: it follows the default
};

/** Closing these slots would delete bookings: the supervisor must confirm first. */
export type SlotBookingsAffected = {
  needsConfirmation: true;
  total: number; // bookings that would be deleted
  affected: { hostelName: string; date: string; dateLabel: string; slotLabel: string; count: number }[];
};

export type SlotPlanDTO = {
  hostelId: string;
  hostelName: string;
  options: SlotOption[];     // every slot that can be switched on
  defaultSlots: string[];    // open every day unless a day is changed
  defaultIsBuiltIn: boolean; // true until the supervisor saves a default for this hostel
  days: SlotPlanDay[];       // tomorrow .. SLOT_PLAN_DAYS days ahead
};
