// tests/helpers.ts: small helpers shared by the integration tests.
import { randomUUID } from "node:crypto";
import { originalHostelRows } from "@/server/db/original-hostels";
import { eq } from "drizzle-orm";
import { db } from "@/server/db/client";
import { attachment, cleaningBooking, complaint, hostel, hostelRoomRange, profileEditWindow, slotScheduleDay, slotScheduleDefault, staffUser, student, swapRequest } from "@/server/db/schema";

export type StaffSeed = {
  name: string;
  email: string;
  role: "Caretaker" | "Supervisor" | "Warden";
  hostel?: string; // hostel id such as "satluj"
  wing?: string; // a caretaker who looks after one wing only
};

/** Moves every swap request's dates back by `days`, as if that much time had passed (for the 60-day rules). */
export async function ageSwaps(days: number) {
  const back = (iso: string | null) => (iso ? new Date(new Date(iso).getTime() - days * 86_400_000).toISOString() : null);
  for (const r of await db.select().from(swapRequest)) {
    await db
      .update(swapRequest)
      .set({
        createdAt: back(r.createdAt)!,
        cancelledAt: back(r.cancelledAt),
        closedAt: back(r.closedAt),
        roomRespondedAt: back(r.roomRespondedAt),
      })
      .where(eq(swapRequest.swapId, r.swapId));
  }
}

/**
 * Empties every table (children first), puts the seven hostels back and adds the given staff.
 * Call it in beforeEach so every test starts from the same empty database.
 */
export async function resetDb(staff: StaffSeed[] = []) {
  await db.delete(swapRequest);
  await db.delete(attachment);
  await db.delete(cleaningBooking);
  await db.delete(complaint);
  await db.delete(student);
  await db.delete(hostelRoomRange);
  await db.delete(profileEditWindow);
  await db.delete(slotScheduleDay);
  await db.delete(slotScheduleDefault);
  await db.delete(staffUser);

  await db
    .insert(hostel)
    .values(originalHostelRows())
    .onConflictDoNothing();

  for (const s of staff) {
    await db.insert(staffUser).values({
      staffId: randomUUID(),
      fullName: s.name,
      googleEmail: s.email.trim().toLowerCase(),
      role: s.role,
      hostelId: s.role === "Supervisor" ? null : (s.hostel ?? null),
      wing: s.wing ?? null,
    });
  }
}
