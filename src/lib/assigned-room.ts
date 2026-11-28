// The room a caretaker assigns in a room swap is stored in two columns of swap_request:
//   assigned_wing = "SE"   assigned_room = "294"
// Older requests stored one text in assigned_room ("SE-294", or only "214"), so reading still understands that and
// a missing wing means "keep the student's wing".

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

type AssignedRoomColumns = { assignedWing?: string | null; assignedRoom?: string | null };

/** Reads the assigned room of a swap_request row: the assigned_wing column first, the old "SE-294" text as fallback. */
export function readAssignedRoom(row: AssignedRoomColumns | null | undefined): AssignedRoom | null {
  const room = splitAssignedRoom(row?.assignedRoom);
  if (!room) return null;
  const wing = row?.assignedWing?.trim().toUpperCase() || room.wing;
  return { wing: wing || null, roomNo: room.roomNo };
}

/** The text shown on screen: "SE-294" (or "214" when there is no wing). */
export function formatAssignedRoom(row: AssignedRoomColumns | null | undefined): string | null {
  const room = readAssignedRoom(row);
  if (!room) return row?.assignedRoom ?? null;
  return room.wing ? `${room.wing}-${room.roomNo}` : room.roomNo;
}
