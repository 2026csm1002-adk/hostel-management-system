import { randomUUID } from "node:crypto";
import { db } from "@/server/db/client";
import { swapRequest } from "@/server/db/schema";

/** Test helper: a swap request that is still open for this student. */
export const swapRepoForTests = {
  async openSwap(studentId: string) {
    await db.insert(swapRequest).values({
      swapId: randomUUID(),
      studentId,
      reason: "Test reason for a room swap",
      status: "Pending",
      createdAt: new Date().toISOString(),
    });
  },
};
