import { db } from "@/server/db/client";
import { attachment, cleaningBooking, complaint, student, swapRequest } from "@/server/db/schema";
import { and, asc, count, eq, inArray, sql } from "drizzle-orm";
import { isUniqueViolation } from "@/server/db/errors";
import { ConflictError } from "@/server/errors";
import { MAX_STUDENTS_PER_ROOM } from "@/lib/constants";

export const MOBILE_TAKEN = "This mobile number is already used by another student.";

/** The message when a room already has MAX_STUDENTS_PER_ROOM students. */
export const roomFullMessage = (wing: string, roomNo: string) =>
  `Room ${wing.trim().toUpperCase()}-${roomNo.trim()} already has ${MAX_STUDENTS_PER_ROOM} students. A room can have at most ${MAX_STUDENTS_PER_ROOM} students.`;

export type StudentRow = typeof student.$inferSelect;
export type NewStudentRow = typeof student.$inferInsert;

export const studentRepo = {
  async findById(studentId: string): Promise<StudentRow | undefined> {
    const [row] = await db
      .select()
      .from(student)
      .where(eq(student.studentId, studentId))
      .limit(1);

    return row;
  },

  async findByEmail(email: string): Promise<StudentRow | undefined> {
    const [row] = await db
      .select()
      .from(student)
      .where(eq(student.googleEmail, email))
      .limit(1);

    return row;
  },

  /** Every student of one hostel, for the caretaker's sheet: by batch, then wing, room and name. */
  async listByHostel(hostelId: string): Promise<StudentRow[]> {
    return db
      .select()
      .from(student)
      .where(eq(student.hostelId, hostelId))
      .orderBy(asc(student.batch), asc(student.wing), asc(student.roomNo), asc(student.fullName));
  },

  /** The student who has this 10-digit number, if any. */
  async findByMobile(mobileNo: string): Promise<StudentRow | undefined> {
    const [row] = await db.select().from(student).where(eq(student.mobileNo, mobileNo)).limit(1);
    return row;
  },

  /** hostel id -> number of students with a profile in it. */
  async countsByHostel(): Promise<Map<string, number>> {
    const rows = await db.select({ hostelId: student.hostelId, n: count() }).from(student).groupBy(student.hostelId);
    return new Map(rows.map((r) => [r.hostelId, r.n]));
  },

  /** The wing and room of every student of this hostel (used to check that a change of floors still fits everybody). */
  async listRooms(hostelId: string): Promise<{ wing: string; roomNo: string }[]> {
    return db.select({ wing: student.wing, roomNo: student.roomNo }).from(student).where(eq(student.hostelId, hostelId));
  },

  /** Students living in this wing of this hostel (wing compared without regard to case). */
  async countInWing(hostelId: string, wing: string): Promise<number> {
    const [row] = await db
      .select({ n: count() })
      .from(student)
      .where(and(eq(student.hostelId, hostelId), sql`upper(${student.wing}) = ${wing.trim().toUpperCase()}`));
    return row?.n ?? 0;
  },

  /** How many students live in this room of this wing of this hostel (not counting `exceptStudentId`). */
  async countInRoom(hostelId: string, wing: string, roomNo: string, exceptStudentId?: string): Promise<number> {
    const conditions = [
      eq(student.hostelId, hostelId),
      sql`upper(${student.wing}) = ${wing.trim().toUpperCase()}`,
      sql`trim(${student.roomNo}) = ${roomNo.trim()}`,
    ];
    if (exceptStudentId) conditions.push(sql`${student.studentId} <> ${exceptStudentId}`);
    const [row] = await db.select({ n: count() }).from(student).where(and(...conditions));
    return row?.n ?? 0;
  },

  /** True when this room of this wing already has the most students allowed (not counting `exceptStudentId`). */
  async roomIsFull(hostelId: string, wing: string, roomNo: string, exceptStudentId?: string): Promise<boolean> {
    return (await this.countInRoom(hostelId, wing, roomNo, exceptStudentId)) >= MAX_STUDENTS_PER_ROOM;
  },

  /** The caretaker moves a student to another wing / room. */
  async updateRoom(studentId: string, wing: string, roomNo: string): Promise<void> {
    await db.update(student).set({ wing, roomNo }).where(eq(student.studentId, studentId));
  },

  /**
   * Removes a student completely, in ONE transaction (all of it happens or none of it):
   * their swap requests (and the swap attachments), complaints, cleaning bookings and finally the profile itself
   * (hostel, wing, room, course, batch, mobile number). Nothing about them is left behind. The next time the student
   * opens the app they have no profile, so they fill in the hostel details again.
   * Returns how many requests of each kind were deleted.
   */
  async removeWithDependents(studentId: string): Promise<{ swapRequests: number; complaints: number; cleaningBookings: number }> {
    return db.transaction(async (tx) => {
      const swaps = await tx
        .delete(swapRequest)
        .where(eq(swapRequest.studentId, studentId))
        .returning({ attachmentId: swapRequest.attachmentId });
      const files = swaps.map((s) => s.attachmentId).filter((a): a is string => !!a);
      if (files.length > 0) await tx.delete(attachment).where(inArray(attachment.attachmentId, files));

      // a complaint can point at an older complaint of the same student (re-registered): cut those links first
      await tx.update(complaint).set({ reregisteredFrom: null }).where(eq(complaint.studentId, studentId));
      const complaints = await tx.delete(complaint).where(eq(complaint.studentId, studentId)).returning({ id: complaint.complaintId });
      const bookings = await tx.delete(cleaningBooking).where(eq(cleaningBooking.studentId, studentId)).returning({ id: cleaningBooking.bookingId });

      await tx.delete(student).where(eq(student.studentId, studentId));
      return { swapRequests: swaps.length, complaints: complaints.length, cleaningBookings: bookings.length };
    });
  },

  async upsert(row: NewStudentRow): Promise<StudentRow> {
    const { studentId, ...updateFields } = row;

    try {
      const [upserted] = await db
        .insert(student)
        .values(row)
        .onConflictDoUpdate({
          target: student.studentId,
          set: updateFields,
        })
        .returning();

      return upserted;
    } catch (e) {
      // Two students saving the same number at the same moment: the database rule stops the second one.
      if (isUniqueViolation(e)) throw new ConflictError(MOBILE_TAKEN);
      throw e;
    }
  },
};