import { db } from "@/server/db/client";
import { student } from "@/server/db/schema";
import { and, asc, count, eq, sql } from "drizzle-orm";
import { isUniqueViolation } from "@/server/db/errors";
import { ConflictError } from "@/server/errors";

export const MOBILE_TAKEN = "This mobile number is already used by another student.";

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

  /** The caretaker moves a student to another wing / room. */
  async updateRoom(studentId: string, wing: string, roomNo: string): Promise<void> {
    await db.update(student).set({ wing, roomNo }).where(eq(student.studentId, studentId));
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