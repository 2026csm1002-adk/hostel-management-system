import { CANCELLED_SWAP_KEEP_DAYS, MAX_STUDENTS_PER_ROOM } from "@/lib/constants";
import { ConflictError } from "@/server/errors";
import { db } from "@/server/db/client";
import { attachment, student, swapRequest } from "@/server/db/schema";
import { readAssignedRoom } from "@/lib/assigned-room";
import { and, count, desc, eq, inArray, isNotNull, lt, ne, or, sql } from "drizzle-orm";

export type SwapRequestRow = typeof swapRequest.$inferSelect;
export type StudentRow = typeof student.$inferSelect;
export type SwapWithStudent = { swap: SwapRequestRow; student: StudentRow };

export const swapRequestRepo = {
  async insert(row: typeof swapRequest.$inferInsert): Promise<SwapRequestRow> {
    const [inserted] = await db.insert(swapRequest).values(row).returning();
    return inserted;
  },

  async findById(swapId: string): Promise<SwapRequestRow | undefined> {
    const [row] = await db
      .select()
      .from(swapRequest)
      .where(eq(swapRequest.swapId, swapId))
      .limit(1);
    return row;
  },

  async listByStudent(studentId: string): Promise<SwapRequestRow[]> {
    return db
      .select()
      .from(swapRequest)
      .where(eq(swapRequest.studentId, studentId))
      .orderBy(desc(swapRequest.createdAt));
  },

  async update(
    swapId: string,
    patch: Partial<Omit<SwapRequestRow, "swapId" | "studentId">>,
  ): Promise<SwapRequestRow | undefined> {
    const [updated] = await db
      .update(swapRequest)
      .set(patch)
      // a request the student cancelled a moment ago must not be revived by a caretaker or warden action
      .where(and(eq(swapRequest.swapId, swapId), ne(swapRequest.status, "Cancelled")))
      .returning();
    return updated;
  },

  /**
   * Student cancels: Cancelled is written only if the request is still in `fromStatus` (the status the service
   * just read), so a caretaker / warden action in between cannot slip past the "justification needed" rule.
   */
  async cancel(
    swapId: string,
    studentId: string,
    fromStatus: string,
    patch: { cancelledAt: string; closedAt: string; cancelReason: string | null },
  ): Promise<SwapRequestRow | undefined> {
    const [updated] = await db
      .update(swapRequest)
      .set({ status: "Cancelled", ...patch })
      .where(
        and(
          eq(swapRequest.swapId, swapId),
          eq(swapRequest.studentId, studentId),
          eq(swapRequest.status, fromStatus),
        ),
      )
      .returning();
    return updated;
  },

  /**
   * Student answers the assigned room. Written only while the request is still RoomAssigned, so an answer can
   * never overwrite a cancel (or the other way round) that happened a moment earlier.
   * When the student ACCEPTS, the student's wing and room number are updated to the assigned room in the SAME
   * transaction: either both happen or neither does, so a request is never "accepted" with the old room left behind.
   */
  async respondToRoom(
    swapId: string,
    studentId: string,
    patch: { status: "RoomAccepted" | "RoomDeclined"; roomRespondedAt: string; closedAt: string; roomResponseReason: string | null },
  ): Promise<SwapRequestRow | undefined> {
    return db.transaction(async (tx) => {
      const [updated] = await tx
        .update(swapRequest)
        .set(patch)
        .where(
          and(
            eq(swapRequest.swapId, swapId),
            eq(swapRequest.studentId, studentId),
            eq(swapRequest.status, "RoomAssigned"),
          ),
        )
        .returning();

      if (updated && patch.status === "RoomAccepted") {
        const room = readAssignedRoom(updated);
        if (room) {
          // The room may have filled up since the caretaker assigned it: at most 2 students per room. Throwing here
          // undoes the update above, so the request stays "RoomAssigned" and the student can still reject it.
          const [me] = await tx.select().from(student).where(eq(student.studentId, studentId)).limit(1);
          const wing = (room.wing ?? me?.wing ?? "").trim().toUpperCase();
          const [others] = await tx
            .select({ n: count() })
            .from(student)
            .where(
              and(
                eq(student.hostelId, me?.hostelId ?? ""),
                sql`upper(${student.wing}) = ${wing}`,
                sql`trim(${student.roomNo}) = ${room.roomNo.trim()}`,
                sql`${student.studentId} <> ${studentId}`,
              ),
            );
          if ((others?.n ?? 0) >= MAX_STUDENTS_PER_ROOM) {
            throw new ConflictError(
              `Room ${wing}-${room.roomNo} now has ${MAX_STUDENTS_PER_ROOM} students, so you cannot move in. Please reject this room and ask for another one.`,
            );
          }
          await tx
            .update(student)
            .set(room.wing ? { wing: room.wing, roomNo: room.roomNo } : { roomNo: room.roomNo })
            .where(eq(student.studentId, studentId));
        }
      }
      return updated;
    });
  },

  /** Deletes swap requests cancelled more than CANCELLED_SWAP_KEEP_DAYS days ago, together with their attachment rows. */
  async purgeExpiredCancelled(now: Date = new Date()): Promise<void> {
    const cutoff = new Date(now.getTime() - CANCELLED_SWAP_KEEP_DAYS * 86_400_000).toISOString();
    const expired = await db
      .delete(swapRequest)
      .where(and(eq(swapRequest.status, "Cancelled"), lt(swapRequest.cancelledAt, cutoff)))
      .returning({ attachmentId: swapRequest.attachmentId });
    const attachmentIds = expired.map((r) => r.attachmentId).filter((id): id is string => !!id);
    if (attachmentIds.length > 0) {
      await db.delete(attachment).where(inArray(attachment.attachmentId, attachmentIds));
    }
  },

  async clearMessagesOfClosed(): Promise<void> {
    await db
      .update(swapRequest)
      .set({ wardenComment: null, caretakerComment: null })
      .where(
        and(
          inArray(swapRequest.status, ["RoomAssigned", "RoomAccepted", "RoomDeclined"]),
          or(isNotNull(swapRequest.wardenComment), isNotNull(swapRequest.caretakerComment)),
        ),
      );

    await db
      .update(swapRequest)
      .set({ caretakerComment: null })
      .where(
        and(
          eq(swapRequest.status, "Rejected"),
          isNotNull(swapRequest.caretakerComment),
        ),
      );
  },

  async listByWarden(wardenId: string): Promise<SwapWithStudent[]> {
    return db
      .select({
        swap: swapRequest,
        student,
      })
      .from(swapRequest)
      .innerJoin(student, eq(swapRequest.studentId, student.studentId))
      .where(eq(swapRequest.wardenId, wardenId))
      .orderBy(desc(swapRequest.createdAt));
  },

  async countsByBatchAndCourse(
    hostelId: string,
  ): Promise<{ byBatch: Map<string, number>; byCourse: Map<string, number> }> {
    const rows = await db
      .select({
        batch: student.batch,
        course: student.course,
      })
      .from(swapRequest)
      .innerJoin(student, eq(swapRequest.studentId, student.studentId))
      // cancelled requests are not counted
      .where(and(eq(student.hostelId, hostelId), ne(swapRequest.status, "Cancelled")));

    const byBatch = new Map<string, number>();
    const byCourse = new Map<string, number>();
    for (const r of rows) {
      byBatch.set(r.batch, (byBatch.get(r.batch) ?? 0) + 1);
      byCourse.set(r.course, (byCourse.get(r.course) ?? 0) + 1);
    }
    return { byBatch, byCourse };
  },
};