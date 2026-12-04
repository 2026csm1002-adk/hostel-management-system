import { getHostel } from "@/lib/hostels";
import { floorRowError, parseRoomBox, parseRoomList, showRoom, type RoomRangeRow } from "@/lib/hostel-detail";
import { floorLabel, roomHint } from "@/lib/room";
import type { HostelDetailInput } from "@/lib/validators/hostel-detail.schema";
import { ValidationError } from "@/server/errors";
import { hostelDetailRepo } from "@/server/repositories/hostel-detail.repo";
import { callerWing, requireHostel, requireRole } from "@/server/services/auth.service";
import { loadCatalog } from "@/server/services/hostel-catalog.service";
import type { SessionUser } from "@/types";
import type { HostelDetailDTO } from "@/types/hostel-detail";

/** The caretaker's "Hostel detail": room range and rooms-not-for-students of every wing and floor of THEIR hostel. */
export const hostelDetailService = {
  async get(user: SessionUser): Promise<HostelDetailDTO> {
    requireRole(user, ["Caretaker"]);
    return build(requireHostel(user), callerWing(user));
  },

  /** Saves the whole screen. Rows with nothing filled in are not stored (that wing and floor has no limit). */
  async save(user: SessionUser, input: HostelDetailInput): Promise<HostelDetailDTO> {
    requireRole(user, ["Caretaker"]);
    const hostelId = requireHostel(user);
    const mine = callerWing(user); // set when this hostel has a caretaker per wing
    const catalog = await loadCatalog();
    const hostel = getHostel(catalog, hostelId);
    if (!hostel) throw new ValidationError("Your hostel was not found.");

    const rows: RoomRangeRow[] = [];
    const seen = new Set<string>();
    for (const f of input.floors) {
      const wing = f.wing.toUpperCase();
      if (mine && wing !== mine) throw new ValidationError(`You look after wing ${mine} only, so you cannot change wing ${wing}.`);
      const known = hostel.wings.find((w) => w.code.toUpperCase() === wing);
      if (!known || f.floor >= known.floors) throw new ValidationError(`${hostel.name} has no wing ${wing} with a ${floorLabel(f.floor).toLowerCase()}.`);
      if (seen.has(`${wing}|${f.floor}`)) throw new ValidationError(`Wing ${wing}, ${floorLabel(f.floor).toLowerCase()} is listed twice.`);
      seen.add(`${wing}|${f.floor}`);

      const where = `Wing ${wing}, ${floorLabel(f.floor).toLowerCase()}`;
      const roomStart = parseRoomBox(f.roomStart);
      const roomEnd = parseRoomBox(f.roomEnd);
      if (Number.isNaN(roomStart) || Number.isNaN(roomEnd)) throw new ValidationError(`${where}: the first and last room must be numbers, for example 201.`);
      const list = parseRoomList(f.notForStudents);
      if (list.bad.length > 0) {
        throw new ValidationError(`${where}: "${list.bad[0]}" is not a room number. Write the rooms not for students as numbers separated by commas, for example 205, 211.`);
      }

      const row: RoomRangeRow = { wing, floor: f.floor, roomStart, roomEnd, notForStudents: list.rooms };
      if (roomStart === null && roomEnd === null && list.rooms.length === 0) continue; // nothing filled in
      const problem = floorRowError(catalog, hostelId, row);
      if (problem) throw new ValidationError(problem);
      rows.push(row);
    }

    if (mine) await hostelDetailRepo.replaceWing(hostelId, mine, rows);
    else await hostelDetailRepo.replaceAll(hostelId, rows);
    return build(hostelId, mine);
  },
};

async function build(hostelId: string, onlyWing: string | null = null): Promise<HostelDetailDTO> {
  const catalog = await loadCatalog();
  const hostel = getHostel(catalog, hostelId);
  if (!hostel) throw new ValidationError("Your hostel was not found.");
  const saved = await hostelDetailRepo.list(hostelId);
  return {
    hostelId,
    hostelName: hostel.name,
    roomHint: roomHint(catalog, hostelId),
    // Every wing and floor of the hostel as it is now; rows of a wing or floor that no longer exists are not shown.
    wings: hostel.wings.filter((w) => !onlyWing || w.code.toUpperCase() === onlyWing).map((w) => ({
      wing: w.code.toUpperCase(),
      floors: Array.from({ length: w.floors }, (_, floor) => {
        const row = saved.find((r) => r.wing.toUpperCase() === w.code.toUpperCase() && r.floor === floor);
        return {
          floor,
          label: floorLabel(floor),
          roomStart: row?.roomStart != null ? showRoom(row.roomStart) : "",
          roomEnd: row?.roomEnd != null ? showRoom(row.roomEnd) : "",
          notForStudents: (row?.notForStudents ?? []).map(showRoom).join(", "),
        };
      }),
    })),
  };
}
