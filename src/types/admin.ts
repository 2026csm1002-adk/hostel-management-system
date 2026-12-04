// Data shapes of the Admin page (what /api/admin/* sends to the browser).

export type AdminPerson = {
  id: string; // staff_id
  fullName: string;
  email: string;
};

/** A caretaker who looks after one wing only (used when each wing of a hostel has its own caretaker). */
export type AdminWingCaretaker = AdminPerson & { wing: string };

export type AdminWing = {
  code: string;   // "SE", "BHN", ...
  floors: number; // ground floor included (4 = ground, 1st, 2nd, 3rd)
};

export type AdminHostelDTO = {
  id: string;
  name: string;
  type: "Boys" | "Girls";
  wings: AdminWing[];
  sharedSlots: boolean;
  studentCount: number;   // students with a profile in this hostel   // all wings share one cleaning slot list (T6)
  warden: AdminPerson | null;
  caretaker: AdminPerson | null;          // looks after every wing of the hostel
  wingCaretakers: AdminWingCaretaker[];   // one caretaker per wing (optional)
};
