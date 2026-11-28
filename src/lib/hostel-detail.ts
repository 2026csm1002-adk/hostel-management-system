// The caretaker's "Hostel detail": for each wing and floor the first and last room number, and the rooms that
// students cannot choose. Pure functions only (no database), so the server and the tests share them.

import type { Catalog } from "@/lib/hostel-catalog";
import { getHostel } from "@/lib/hostels";
import { floorFromRoom, floorLabel, roomHint, roomNumberOf } from "@/lib/room";

export type RoomRangeRow = {
  wing: string; // upper case
  floor: number; // 0 = ground floor
  roomStart: number | null; // null: no limit
  roomEnd: number | null;
  notForStudents: number[]; // sorted, no duplicates
};

/** 7 -> "007", 105 -> "105": room numbers are shown with at least 3 digits, as they are written on the doors. */
export const showRoom = (n: number): string => String(n).padStart(3, "0");

/** "205, 211,205" -> { rooms: [205, 211], bad: [] }. Anything that is not a room number goes to `bad`. */
export function parseRoomList(text: string): { rooms: number[]; bad: string[] } {
  const tokens = text.split(/[,;\n]+/).map((t) => t.trim()).filter(Boolean);
  const bad = tokens.filter((t) => !/^\d{1,4}$/.test(t));
  const rooms = [...new Set(tokens.filter((t) => /^\d{1,4}$/.test(t)).map((t) => parseInt(t, 10)))].sort((a, b) => a - b);
  return { rooms, bad };
}

/** One room number typed in a start / end box: null when the box is empty, NaN when it is not a number. */
export function parseRoomBox(text: string): number | null {
  const t = text.trim();
  if (t === "") return null;
  return /^\d{1,4}$/.test(t) ? parseInt(t, 10) : NaN;
}

/**
 * null when the row of one wing and floor makes sense, otherwise a message for the caretaker.
 * The first and last room must both be given (or both left empty), start <= end, both on this floor of this hostel;
 * every room not for students must be on this floor and inside the range.
 */
export function floorRowError(catalog: Catalog, hostelId: string, row: RoomRangeRow): string | null {
  const hostel = getHostel(catalog, hostelId);
  if (!hostel) return "Hostel not found.";
  const where = `Wing ${row.wing}, ${floorLabel(row.floor).toLowerCase()}`;
  const onFloor = (n: number) => floorFromRoom(catalog, String(n), hostelId) === row.floor;

  const { roomStart: start, roomEnd: end } = row;
  if ((start === null) !== (end === null)) {
    return `${where}: enter both the first and the last room number, or leave both empty.`;
  }
  if (start !== null && end !== null) {
    if (start > end) return `${where}: the first room (${showRoom(start)}) is after the last room (${showRoom(end)}).`;
    for (const n of [start, end]) {
      if (!onFloor(n)) return `${where}: room ${showRoom(n)} is not on this floor. ${roomHint(catalog, hostelId)}`;
    }
  }
  for (const n of row.notForStudents) {
    if (!onFloor(n)) return `${where}: room ${showRoom(n)} (not for students) is not on this floor. ${roomHint(catalog, hostelId)}`;
    if (start !== null && end !== null && (n < start || n > end)) {
      return `${where}: room ${showRoom(n)} (not for students) is outside the rooms ${showRoom(start)} to ${showRoom(end)} of this floor.`;
    }
  }
  return null;
}

/**
 * null when the student may live in this room, otherwise the message shown to the student.
 * Works on top of roomError() (room.ts), which has already checked the numbering and the floors of the wing.
 * A wing and floor the caretaker has not filled in has no extra limit.
 */
export function studentRoomError(
  rows: readonly RoomRangeRow[],
  catalog: Catalog,
  hostelId: string,
  wing: string,
  roomNo: string,
): string | null {
  const n = roomNumberOf(roomNo);
  const floor = floorFromRoom(catalog, roomNo, hostelId);
  if (n === null || floor === null) return null;
  const w = wing.trim().toUpperCase();
  const row = rows.find((r) => r.wing.toUpperCase() === w && r.floor === floor);
  if (!row) return null;

  const shown = roomNo.trim();
  if (row.roomStart !== null && row.roomEnd !== null && (n < row.roomStart || n > row.roomEnd)) {
    return `Room ${shown} is not a room of wing ${w} on the ${floorLabel(floor).toLowerCase()}. The rooms there are ${showRoom(row.roomStart)} to ${showRoom(row.roomEnd)}.`;
  }
  if (row.notForStudents.includes(n)) {
    return `Room ${shown} is not available for students. Please choose another room.`;
  }
  return null;
}
