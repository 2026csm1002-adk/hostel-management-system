import { swapSettingRepo } from "@/server/repositories/swap-setting.repo";
import { requireHostel, requireRole } from "@/server/services/auth.service";
import type { SessionUser } from "@/types";
import type { SwapSettingDTO } from "@/types/caretaker";

/** The caretaker's "New swap requests" switch for their own hostel. */
export const swapSettingService = {
  async get(user: SessionUser): Promise<SwapSettingDTO> {
    requireRole(user, ["Caretaker"]);
    return { enabled: await swapSettingRepo.isEnabled(requireHostel(user)) };
  },

  /** Takes effect at once: the student's next submit is checked against it. Requests already in progress are not touched. */
  async set(user: SessionUser, enabled: boolean): Promise<SwapSettingDTO> {
    requireRole(user, ["Caretaker"]);
    const hostelId = requireHostel(user);
    await swapSettingRepo.set(hostelId, enabled);
    return { enabled: await swapSettingRepo.isEnabled(hostelId) };
  },
};
