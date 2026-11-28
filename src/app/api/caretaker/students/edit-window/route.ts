import { editWindowSchema } from "@/lib/validators/students-sheet.schema";
import { requireUser, respond } from "@/server/api-helpers";
import { studentsSheetService } from "@/server/services/students-sheet.service";

// PUT /api/caretaker/students/edit-window   { mode: "closed" | "all" | "batches", batches: ["2023", ...] }
export function PUT(req: Request) {
  return respond(async () => {
    const user = await requireUser(["Caretaker"]);
    const input = editWindowSchema.parse(await req.json());
    return { editWindow: await studentsSheetService.setEditWindow(user, input) };
  });
}
