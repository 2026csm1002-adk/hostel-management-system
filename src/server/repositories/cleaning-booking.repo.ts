import { randomUUID } from "node:crypto";
import { CLEANING_KEEP_DAYS, MAX_ROOMS_PER_SLOT } from "@/lib/constants";
import { addDays, todayISO } from "@/lib/dates";
import { db } from "@/server/db/client";
import { cleaningBooking } from "@/server/db/schema";
import { and, desc, eq, isNotNull, lt, sql } from "drizzle-orm";

export type CleaningBookingRow = typeof cleaningBooking.$inferSelect;
export type NewBooking = {
  studentId: string;
  hostelId: string;
  slotGroup?: string;
  wing?: string;
  floor: number;
  roomNo: string;
  bookingDate: string;
  slotStart: string;
};

export type InsertResult =
  | { ok: true; row: CleaningBookingRow }
  | { ok: false; reason: "slot-full" | "student-has-booking" };

export const cleaningBookingRepo = {
  /**
   * All bookings of one floor on one date (wing filtered via student wing for group isolation).
   */
  async listForDay(
    hostelId: string,
    slotGroup: string,
    floor: number,
    date: string,
  ): Promise<CleaningBookingRow[]> {
    // Same key as the seat count: hostel + wing group ("ALL" for T6) + floor + date.
    return db
      .select()
      .from(cleaningBooking)
      .where(
        and(
          eq(cleaningBooking.hostelId, hostelId),
          eq(cleaningBooking.slotGroup, slotGroup),
          eq(cleaningBooking.floor, floor),
          eq(cleaningBooking.bookingDate, date),
        ),
      );
  },

  async findByRoomAndSlot(
    hostelId: string,
    roomNo: string,
    date: string,
    slotStart: string,
  ): Promise<CleaningBookingRow | undefined> {
    const [row] = await db
      .select()
      .from(cleaningBooking)
      .where(
        and(
          eq(cleaningBooking.hostelId, hostelId),
          eq(cleaningBooking.roomNo, roomNo),
          eq(cleaningBooking.bookingDate, date),
          eq(cleaningBooking.slotStart, slotStart),
        ),
      )
      .limit(1);
    return row;
  },

  async findById(bookingId: string): Promise<CleaningBookingRow | undefined> {
    const [row] = await db
      .select()
      .from(cleaningBooking)
      .where(eq(cleaningBooking.bookingId, bookingId))
      .limit(1);
    return row;
  },

  /** Deletes one still-Confirmed booking of this student. Returns false when nothing was deleted. */
  async deleteConfirmed(bookingId: string, studentId: string): Promise<boolean> {
    const deleted = await db
      .delete(cleaningBooking)
      .where(
        and(
          eq(cleaningBooking.bookingId, bookingId),
          eq(cleaningBooking.studentId, studentId),
          eq(cleaningBooking.status, "Confirmed"),
        ),
      )
      .returning({ id: cleaningBooking.bookingId });
    return deleted.length > 0;
  },

  async findByStudentAndDate(studentId: string, date: string): Promise<CleaningBookingRow | undefined> {
    const [row] = await db
      .select()
      .from(cleaningBooking)
      .where(
        and(
          eq(cleaningBooking.studentId, studentId),
          eq(cleaningBooking.bookingDate, date),
        ),
      )
      .limit(1);
    return row;
  },

  async insertWithLowestFreeSeat(input: NewBooking): Promise<InsertResult> {
    // Check if student already booked for this date
    const existing = await this.findByStudentAndDate(input.studentId, input.bookingDate);
    if (existing) {
      return { ok: false, reason: "student-has-booking" };
    }

    const takenSeats = await db
      .select({ seat: cleaningBooking.seat })
      .from(cleaningBooking)
      .where(
        and(
          eq(cleaningBooking.hostelId, input.hostelId),
          eq(cleaningBooking.slotGroup, input.slotGroup ?? ""),
          eq(cleaningBooking.floor, input.floor),
          eq(cleaningBooking.bookingDate, input.bookingDate),
          eq(cleaningBooking.slotStart, input.slotStart),
        ),
      );

    const taken = new Set(takenSeats.map((b) => b.seat));
    let seat = 0;
    for (let s = 1; s <= MAX_ROOMS_PER_SLOT; s++) {
      if (!taken.has(s)) {
        seat = s;
        break;
      }
    }
    if (seat === 0) return { ok: false, reason: "slot-full" };

    try {
      const [row] = await db
        .insert(cleaningBooking)
        .values({
          bookingId: randomUUID(),
          studentId: input.studentId,
          hostelId: input.hostelId,
          slotGroup: input.slotGroup ?? "",
          wing: input.wing ?? "",
          floor: input.floor,
          roomNo: input.roomNo,
          bookingDate: input.bookingDate,
          slotStart: input.slotStart,
          seat,
          status: "Confirmed",
        })
        .returning();

      return { ok: true, row };
    } catch {
      return { ok: false, reason: "slot-full" };
    }
  },

  /** Saves the student's feedback on one of their bookings, only if there is none yet. Returns false when nothing was saved. */
  async setFeedback(bookingId: string, studentId: string, message: string, at: string): Promise<boolean> {
    const saved = await db
      .update(cleaningBooking)
      .set({ feedback: message, feedbackAt: at })
      .where(
        and(
          eq(cleaningBooking.bookingId, bookingId),
          eq(cleaningBooking.studentId, studentId),
          sql`${cleaningBooking.feedback} IS NULL`,
        ),
      )
      .returning({ id: cleaningBooking.bookingId });
    return saved.length > 0;
  },

  /** The feedback of one hostel, newest first. */
  async listFeedback(hostelId: string): Promise<CleaningBookingRow[]> {
    return db
      .select()
      .from(cleaningBooking)
      .where(and(eq(cleaningBooking.hostelId, hostelId), isNotNull(cleaningBooking.feedback)))
      .orderBy(desc(cleaningBooking.feedbackAt));
  },

  /** Deletes the bookings (with their feedback) whose cleaning day is older than `beforeDate` (YYYY-MM-DD). */
  async purgeBefore(beforeDate: string): Promise<void> {
    await db.delete(cleaningBooking).where(lt(cleaningBooking.bookingDate, beforeDate));
  },

  /** Bookings (and their feedback) whose cleaning day is more than CLEANING_KEEP_DAYS (about 6 months) ago are deleted. */
  async purgeExpired(today: string = todayISO()): Promise<void> {
    await this.purgeBefore(addDays(today, -CLEANING_KEEP_DAYS));
  },

  async listByStudent(studentId: string): Promise<CleaningBookingRow[]> {
    return db
      .select()
      .from(cleaningBooking)
      .where(eq(cleaningBooking.studentId, studentId));
  },
};