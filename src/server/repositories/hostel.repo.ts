import { db } from "@/server/db/client";
import { attachment, cleaningBooking, complaint, hostel, hostelRoomRange, profileEditWindow, slotScheduleDay, slotScheduleDefault, staffUser, student, swapRequest, swapSetting } from "@/server/db/schema";
import { eq, inArray, sql } from "drizzle-orm";

export type HostelRow = typeof hostel.$inferSelect;
export type NewHostelRow = typeof hostel.$inferInsert;

export const hostelRepo = {
  async list(): Promise<HostelRow[]> {
    return db.select().from(hostel).orderBy(hostel.type, hostel.name);
  },

  async findById(hostelId: string): Promise<HostelRow | undefined> {
    const [row] = await db.select().from(hostel).where(eq(hostel.hostelId, hostelId)).limit(1);
    return row;
  },

  /** Names are compared without regard to case ("beas" = "Beas"). */
  async findByName(name: string): Promise<HostelRow | undefined> {
    const [row] = await db
      .select()
      .from(hostel)
      .where(sql`lower(${hostel.name}) = ${name.trim().toLowerCase()}`)
      .limit(1);
    return row;
  },

  async insert(row: NewHostelRow): Promise<void> {
    await db.insert(hostel).values(row);
  },

  /**
   * Deletes the hostel in one transaction, together with everything that belongs to it:
   * the profiles of its students (so each student must choose a hostel again) with their cleaning bookings,
   * complaints and swap requests (and the swap attachments), and the warden and caretaker accounts of the hostel.
   * Returns how many student profiles were deleted.
   */
  async removeWithDependents(hostelId: string): Promise<{ students: number }> {
    return db.transaction(async (tx) => {
      const ids = (await tx.select({ id: student.studentId }).from(student).where(eq(student.hostelId, hostelId))).map((s) => s.id);
      if (ids.length > 0) {
        const swaps = await tx.select({ attachmentId: swapRequest.attachmentId }).from(swapRequest).where(inArray(swapRequest.studentId, ids));
        await tx.delete(swapRequest).where(inArray(swapRequest.studentId, ids));
        const files = swaps.map((s) => s.attachmentId).filter((a): a is string => !!a);
        if (files.length > 0) await tx.delete(attachment).where(inArray(attachment.attachmentId, files));
        await tx.update(complaint).set({ reregisteredFrom: null }).where(inArray(complaint.studentId, ids)); // links between a student's own complaints
        await tx.delete(complaint).where(inArray(complaint.studentId, ids));
        await tx.delete(cleaningBooking).where(inArray(cleaningBooking.studentId, ids));
        await tx.delete(student).where(inArray(student.studentId, ids));
      }
      await tx.delete(cleaningBooking).where(eq(cleaningBooking.hostelId, hostelId));
      const staff = (await tx.select({ id: staffUser.staffId }).from(staffUser).where(eq(staffUser.hostelId, hostelId))).map((s) => s.id);
      if (staff.length > 0) {
        await tx.update(swapRequest).set({ caretakerId: null }).where(inArray(swapRequest.caretakerId, staff));
        await tx.update(swapRequest).set({ wardenId: null }).where(inArray(swapRequest.wardenId, staff));
        await tx.delete(staffUser).where(inArray(staffUser.staffId, staff));
      }
      // Every other table that points at the hostel, otherwise the foreign key stops the delete.
      await tx.delete(hostelRoomRange).where(eq(hostelRoomRange.hostelId, hostelId));
      await tx.delete(profileEditWindow).where(eq(profileEditWindow.hostelId, hostelId));
      await tx.delete(swapSetting).where(eq(swapSetting.hostelId, hostelId));
      await tx.delete(slotScheduleDefault).where(eq(slotScheduleDefault.hostelId, hostelId));
      await tx.delete(slotScheduleDay).where(eq(slotScheduleDay.hostelId, hostelId));
      await tx.delete(hostel).where(eq(hostel.hostelId, hostelId));
      return { students: ids.length };
    });
  },

  async update(hostelId: string, fields: Partial<Omit<NewHostelRow, "hostelId">>): Promise<void> {
    await db.update(hostel).set(fields).where(eq(hostel.hostelId, hostelId));
  },
};
