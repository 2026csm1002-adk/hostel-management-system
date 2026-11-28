import { hostelDetailSchema } from "@/lib/validators/hostel-detail.schema";
import { requireUser, respond } from "@/server/api-helpers";
import { hostelDetailService } from "@/server/services/hostel-detail.service";

// GET /api/caretaker/hostel-detail   every wing and floor of the caretaker's hostel with its room range and rooms not for students
// PUT /api/caretaker/hostel-detail   save the whole screen (answers with the saved screen)
export function GET() {
  return respond(async () => {
    const user = await requireUser(["Caretaker"]);
    return { detail: await hostelDetailService.get(user) };
  });
}

export function PUT(req: Request) {
  return respond(async () => {
    const user = await requireUser(["Caretaker"]);
    const data = hostelDetailSchema.parse(await req.json());
    return { detail: await hostelDetailService.save(user, data) };
  });
}
