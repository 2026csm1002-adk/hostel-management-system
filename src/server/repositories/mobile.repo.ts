import { db } from "@/server/db/client";
import { student } from "@/server/db/schema";
import { eq } from "drizzle-orm";
import { isUniqueViolation } from "@/server/db/errors";
import { ConflictError } from "@/server/errors";

export const mobileRepo = {
  /** The saved 10-digit number of a student, or null when there is none. */
  async get(studentId: string): Promise<string | null> {
    const [row] = await db
      .select({ mobileNo: student.mobileNo })
      .from(student)
      .where(eq(student.studentId, studentId))
      .limit(1);
    return row?.mobileNo ?? null;
  },

  /** Saves the number. A number another student already has is refused by the database (unique index). */
  async set(studentId: string, mobileNo: string): Promise<void> {
    try {
      await db
        .update(student)
        .set({ mobileNo })
        .where(eq(student.studentId, studentId));
    } catch (e) {
      if (isUniqueViolation(e)) throw new ConflictError("This mobile number is already used by another student.");
      throw e;
    }
  },
};