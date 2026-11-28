import { db } from "@/server/db/client";
import { cleaningBooking } from "@/server/db/schema";
import { and, gte, lte, eq } from "drizzle-orm";

export type CleaningBookingRow = typeof cleaningBooking.$inferSelect;

export const supervisorBoardRepo = {
  /** Deletes every booking of one hostel in one slot on one date. Returns how many rows were removed. */
  async deleteForSlot(hostelId: string, date: string, slotStart: string): Promise<number> {
    const res = await db
      .delete(cleaningBooking)
      .where(and(eq(cleaningBooking.hostelId, hostelId), eq(cleaningBooking.bookingDate, date), eq(cleaningBooking.slotStart, slotStart)));
    return res.rowsAffected;
  },

  async listForRange(fromDate: string, toDate: string, hostelId?: string): Promise<CleaningBookingRow[]> {
    const conditions = [
      gte(cleaningBooking.bookingDate, fromDate),
      lte(cleaningBooking.bookingDate, toDate),
    ];
    if (hostelId !== undefined) {
      conditions.push(eq(cleaningBooking.hostelId, hostelId));
    }

    return db
      .select()
      .from(cleaningBooking)
      .where(and(...conditions));
  },
};