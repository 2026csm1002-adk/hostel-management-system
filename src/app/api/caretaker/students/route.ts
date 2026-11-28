import { requireUser, respond } from "@/server/api-helpers";
import { studentsSheetService } from "@/server/services/students-sheet.service";

// GET /api/caretaker/students   every student of the caretaker's hostel (the sheet) and the "allow profile editing" switch
export function GET() {
  return respond(async () => {
    const user = await requireUser(["Caretaker"]);
    return { sheet: await studentsSheetService.get(user) };
  });
}
