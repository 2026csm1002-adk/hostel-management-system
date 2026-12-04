import { and, eq, sql } from "drizzle-orm";
import { parseRoomList, type RoomRangeRow } from "@/lib/hostel-detail";
import { db } from "@/server/db/client";
import { hostelRoomRange } from "@/server/db/schema";

export const hostelDetailRepo = {
  /** Every wing / floor row the caretaker saved for this hostel. */
  async list(hostelId: string): Promise<RoomRangeRow[]> {
    const rows = await db.select().from(hostelRoomRange).where(eq(hostelRoomRange.hostelId, hostelId));
    return rows.map((r) => ({
      wing: r.wing,
      floor: r.floor,
      roomStart: r.roomStart,
      roomEnd: r.roomEnd,
      notForStudents: parseRoomList(r.notForStudents).rooms,
    }));
  },

  /** Replaces all rows of the hostel in one transaction: either everything is saved or nothing. */
  async replaceAll(hostelId: string, rows: RoomRangeRow[]): Promise<void> {
    await db.transaction(async (tx) => {
      await tx.delete(hostelRoomRange).where(eq(hostelRoomRange.hostelId, hostelId));
      for (const r of rows) {
        await tx.insert(hostelRoomRange).values({
          hostelId,
          wing: r.wing,
          floor: r.floor,
          roomStart: r.roomStart,
          roomEnd: r.roomEnd,
          notForStudents: r.notForStudents.join(","),
        });
      }
    });
  },

  /** Replaces only the rows of one wing (a caretaker of one wing must not touch the other wings), in one transaction. */
  async replaceWing(hostelId: string, wing: string, rows: RoomRangeRow[]): Promise<void> {
    await db.transaction(async (tx) => {
      await tx
        .delete(hostelRoomRange)
        .where(and(eq(hostelRoomRange.hostelId, hostelId), sql`upper(${hostelRoomRange.wing}) = ${wing.toUpperCase()}`));
      for (const r of rows) {
        await tx.insert(hostelRoomRange).values({
          hostelId,
          wing: r.wing,
          floor: r.floor,
          roomStart: r.roomStart,
          roomEnd: r.roomEnd,
          notForStudents: r.notForStudents.join(","),
        });
      }
    });
  },
};
