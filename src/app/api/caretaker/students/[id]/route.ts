import { studentEditSchema } from "@/lib/validators/students-sheet.schema";
import { requireUser, respond } from "@/server/api-helpers";
import { studentsSheetService } from "@/server/services/students-sheet.service";

// PATCH  /api/caretaker/students/:id   { mobileNo?, wing?, roomNo? }   the caretaker changes a student's mobile number, wing and/or room
// DELETE /api/caretaker/students/:id   the caretaker removes the student: profile, complaints, swap requests and cleaning bookings are all deleted
export function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  return respond(async () => {
    const user = await requireUser(["Caretaker"]);
    const { id } = await params;
    const input = studentEditSchema.parse(await req.json());
    return { student: await studentsSheetService.updateDetails(user, decodeURIComponent(id), input) };
  });
}

export function DELETE(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  return respond(async () => {
    const user = await requireUser(["Caretaker"]);
    const { id } = await params;
    return { result: await studentsSheetService.remove(user, decodeURIComponent(id)) };
  });
}
