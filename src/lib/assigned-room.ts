// The room a caretaker assigns in a room swap is stored as one text: "SE-294" (wing, a dash, the room number).
// Older requests were stored with only the room ("214"), so a missing wing means "keep the student's wing".

export type AssignedRoom = { wing: string | null; roomNo: string };

/** "SE-294" -> { wing: "SE", roomNo: "294" }, "214" -> { wing: null, roomNo: "214" }, "" / null / nonsense -> null. */
export function splitAssignedRoom(text: string | null | undefined): AssignedRoom | null {
  const t = text?.trim();
  if (!t) return null;
  const withWing = /^([A-Za-z][A-Za-z0-9]*)\s*-\s*(\d{1,4})$/.exec(t);
  if (withWing) return { wing: withWing[1].toUpperCase(), roomNo: withWing[2] };
  if (/^\d{1,4}$/.test(t)) return { wing: null, roomNo: t };
  return null;
}
