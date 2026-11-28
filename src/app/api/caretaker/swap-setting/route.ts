import { swapSettingSchema } from "@/lib/validators/caretaker-swap.schema";
import { requireUser, respond } from "@/server/api-helpers";
import { swapSettingService } from "@/server/services/swap-setting.service";

// GET /api/caretaker/swap-setting   { setting: { enabled } }  are new swap requests open for this caretaker's hostel?
// PUT /api/caretaker/swap-setting   { enabled: true | false }  switch new swap requests on or off
export function GET() {
  return respond(async () => {
    const user = await requireUser(["Caretaker"]);
    return { setting: await swapSettingService.get(user) };
  });
}

export function PUT(req: Request) {
  return respond(async () => {
    const user = await requireUser(["Caretaker"]);
    const input = swapSettingSchema.parse(await req.json());
    return { setting: await swapSettingService.set(user, input.enabled) };
  });
}
