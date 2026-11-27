import { db } from "@/server/db/client";
import { CANCELLED_COMPLAINT_KEEP_DAYS } from "@/lib/constants";
import { complaint } from "@/server/db/schema";
import { and, desc, eq, lt, ne, sql } from "drizzle-orm";

export type ComplaintRow = typeof complaint.$inferSelect;
export type NewComplaintRow = typeof complaint.$inferInsert;

export const complaintRepo = {
  async insert(row: NewComplaintRow): Promise<ComplaintRow> {
    const [inserted] = await db.insert(complaint).values(row).returning();
    return inserted;
  },

  async findById(complaintId: string): Promise<ComplaintRow | undefined> {
    const [row] = await db
      .select()
      .from(complaint)
      .where(eq(complaint.complaintId, complaintId))
      .limit(1);
    return row;
  },

  /** Newest first. */
  async listByStudent(studentId: string): Promise<ComplaintRow[]> {
    return db
      .select()
      .from(complaint)
      .where(eq(complaint.studentId, studentId))
      .orderBy(desc(complaint.createdAt));
  },

  async hasBeenReregistered(complaintId: string): Promise<boolean> {
    const [row] = await db
      .select({ id: complaint.complaintId })
      .from(complaint)
      .where(eq(complaint.reregisteredFrom, complaintId))
      .limit(1);
    return !!row;
  },

  /**
   * Sets the status to Cancelled, but only while it is still Open (the caretaker has not started on it).
   * Returns undefined when it was not Open any more, so a cancel can never overwrite "In progress".
   */
  async markCancelled(complaintId: string, cancelledAt: string): Promise<ComplaintRow | undefined> {
    const [updated] = await db
      .update(complaint)
      .set({ status: "Cancelled", cancelledAt })
      .where(and(eq(complaint.complaintId, complaintId), eq(complaint.status, "Open")))
      .returning();
    return updated;
  },

  /**
   * Deletes cancelled complaints that were cancelled more than CANCELLED_COMPLAINT_KEEP_DAYS days ago.
   * A re-registered ticket points at the older one it replaced (foreign key), so a ticket that another row
   * still points at is kept for one more pass: the newer ticket goes first, then the older one.
   */
  async purgeExpiredCancelled(now: Date = new Date()): Promise<void> {
    const cutoff = new Date(now.getTime() - CANCELLED_COMPLAINT_KEEP_DAYS * 86_400_000).toISOString();
    for (let pass = 0; pass < 2; pass++) {
      await db.delete(complaint).where(
        and(
          eq(complaint.status, "Cancelled"),
          lt(complaint.cancelledAt, cutoff),
          sql`${complaint.complaintId} NOT IN (SELECT reregistered_from FROM complaint WHERE reregistered_from IS NOT NULL)`,
        ),
      );
    }
  },

  /**
   * Sets the status to Resolved (only when it is not resolved yet) and returns the updated row.
   */
  async markResolved(complaintId: string, resolvedAt: string): Promise<ComplaintRow | undefined> {
    const [updated] = await db
      .update(complaint)
      .set({ status: "Resolved", resolvedAt })
      .where(and(eq(complaint.complaintId, complaintId), ne(complaint.status, "Resolved")))
      .returning();
    return updated;
  },
};