import { eq } from "drizzle-orm";
import { db } from "@/server/db/client";
import { swapSetting } from "@/server/db/schema";

export const swapSettingRepo = {
  /** Can students of this hostel send a NEW swap request? A hostel that never saved the switch is on. */
  async isEnabled(hostelId: string): Promise<boolean> {
    const [row] = await db.select().from(swapSetting).where(eq(swapSetting.hostelId, hostelId)).limit(1);
    return row ? row.enabled : true;
  },

  async set(hostelId: string, enabled: boolean): Promise<void> {
    const updatedAt = new Date().toISOString();
    await db.insert(swapSetting).values({ hostelId, enabled, updatedAt }).onConflictDoUpdate({
      target: swapSetting.hostelId,
      set: { enabled, updatedAt },
    });
  },
};
