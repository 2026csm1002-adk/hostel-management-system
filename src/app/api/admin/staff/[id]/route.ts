import { personSchema } from "@/lib/validators/admin.schema";
import { requireUser, respond } from "@/server/api-helpers";
import { adminService } from "@/server/services/admin.service";

// PATCH  /api/admin/staff/:id   change the name / email of a warden, caretaker or supervisor
// DELETE /api/admin/staff/:id   delete the account (refused while room-swap requests point at it)
export function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  return respond(async () => {
    const user = await requireUser(["Admin"]);
    const { id } = await params;
    const data = personSchema.parse(await req.json());
    return { person: await adminService.updateStaff(user, id, data) };
  });
}

export function DELETE(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  return respond(async () => {
    const user = await requireUser(["Admin"]);
    const { id } = await params;
    await adminService.removeStaff(user, id);
    return { deleted: true, id };
  });
}
