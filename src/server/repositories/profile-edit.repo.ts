import { eq } from "drizzle-orm";
import { CLOSED_WINDOW, parseBatches, type EditWindow } from "@/lib/profile-edit";
import { db } from "@/server/db/client";
import { profileEditWindow } from "@/server/db/schema";

export const profileEditRepo = {
  /** The caretaker's switch of this hostel. A hostel that never saved one is closed. */
  async get(hostelId: string): Promise<EditWindow> {
    const [row] = await db.select().from(profileEditWindow).where(eq(profileEditWindow.hostelId, hostelId)).limit(1);
    if (!row) return CLOSED_WINDOW;
    return { mode: row.mode as EditWindow["mode"], batches: parseBatches(row.batches) };
  },

  async set(hostelId: string, window: EditWindow): Promise<void> {
    const values = {
      hostelId,
      mode: window.mode,
      batches: window.mode === "batches" ? window.batches.join(",") : "",
      updatedAt: new Date().toISOString(),
    };
    await db.insert(profileEditWindow).values(values).onConflictDoUpdate({
      target: profileEditWindow.hostelId,
      set: { mode: values.mode, batches: values.batches, updatedAt: values.updatedAt },
    });
  },
};
