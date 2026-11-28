import { studentEditSchema } from "@/lib/validators/students-sheet.schema";
import { requireUser, respond } from "@/server/api-helpers";
import { studentsSheetService } from "@/server/services/students-sheet.service";

// PATCH /api/caretaker/students/:id   { mobileNo?, wing?, roomNo? }   the caretaker changes a student's mobile number, wing and/or room
export function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  return respond(async () => {
    const user = await requireUser(["Caretaker"]);
    const { id } = await params;
    const input = studentEditSchema.parse(await req.json());
    return { student: await studentsSheetService.updateDetails(user, decodeURIComponent(id), input) };
  });
}
