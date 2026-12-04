import { db } from "@/server/db/client";
import { staffUser, swapRequest } from "@/server/db/schema";
import { and, count, eq, or } from "drizzle-orm";

export type StaffRow = typeof staffUser.$inferSelect;
export type NewStaffRow = typeof staffUser.$inferInsert;

export const staffUserRepo = {
  async findById(staffId: string): Promise<StaffRow | undefined> {
    const [row] = await db
      .select()
      .from(staffUser)
      .where(eq(staffUser.staffId, staffId))
      .limit(1);
    return row;
  },

  async findByEmail(email: string): Promise<StaffRow | undefined> {
    const [row] = await db
      .select()
      .from(staffUser)
      .where(eq(staffUser.googleEmail, email.toLowerCase().trim()))
      .limit(1);
    return row;
  },

  /** Every post of one person (the same email can hold several), in a steady order. */
  async listByEmail(email: string): Promise<StaffRow[]> {
    return db
      .select()
      .from(staffUser)
      .where(eq(staffUser.googleEmail, email.toLowerCase().trim()))
      .orderBy(staffUser.role, staffUser.hostelId, staffUser.wing);
  },

  async findWardenOfHostel(hostelId: string): Promise<StaffRow | undefined> {
    const [row] = await db
      .select()
      .from(staffUser)
      .where(and(eq(staffUser.role, "Warden"), eq(staffUser.hostelId, hostelId)))
      .limit(1);
    return row;
  },

  async listByRole(role: "Warden" | "Caretaker" | "Supervisor"): Promise<StaffRow[]> {
    return db.select().from(staffUser).where(eq(staffUser.role, role)).orderBy(staffUser.fullName);
  },

  async insert(row: NewStaffRow): Promise<StaffRow> {
    const [created] = await db.insert(staffUser).values(row).returning();
    return created;
  },

  async update(staffId: string, fields: { fullName: string; googleEmail: string }): Promise<void> {
    await db.update(staffUser).set(fields).where(eq(staffUser.staffId, staffId));
  },

  /**
   * Edits several people in one transaction. The email column is unique, so two people who swap emails (the warden
   * takes the caretaker's email and the caretaker takes the warden's) would collide on the first write: every email is
   * therefore parked on a unused placeholder first, and the real values are written second.
   */
  async updateMany(changes: { staffId: string; fullName: string; googleEmail: string }[]): Promise<void> {
    if (changes.length === 0) return;
    await db.transaction(async (tx) => {
      if (changes.length > 1) {
        for (const c of changes) {
          await tx.update(staffUser).set({ googleEmail: `moving-${c.staffId}@invalid.local` }).where(eq(staffUser.staffId, c.staffId));
        }
      }
      for (const c of changes) {
        await tx.update(staffUser).set({ fullName: c.fullName, googleEmail: c.googleEmail }).where(eq(staffUser.staffId, c.staffId));
      }
    });
  },

  async remove(staffId: string): Promise<void> {
    await db.delete(staffUser).where(eq(staffUser.staffId, staffId));
  },

  /** How many swap requests name this person as caretaker or warden (they block deleting the person). */
  async countSwapReferences(staffId: string): Promise<number> {
    const [row] = await db
      .select({ n: count() })
      .from(swapRequest)
      .where(or(eq(swapRequest.caretakerId, staffId), eq(swapRequest.wardenId, staffId)));
    return row?.n ?? 0;
  },
};