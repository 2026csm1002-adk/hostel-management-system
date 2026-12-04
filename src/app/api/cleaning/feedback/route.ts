import { scheduleQuerySchema } from "@/lib/validators/cleaning.schema";
import { requireUser, respond } from "@/server/api-helpers";
import { supervisorService } from "@/server/services/supervisor.service";

// GET /api/cleaning/feedback?hostelId=satluj   (Supervisor only) -> the students' feedback on their cleanings
export function GET(req: Request) {
  return respond(async () => {
    const user = await requireUser(["Supervisor"]);
    const { searchParams } = new URL(req.url);
    const { hostelId } = scheduleQuerySchema.parse({ hostelId: searchParams.get("hostelId") });
    return { feedback: await supervisorService.listFeedback(user, hostelId) };
  });
}
