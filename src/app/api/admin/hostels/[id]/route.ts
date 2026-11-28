import { hostelSchema } from "@/lib/validators/admin.schema";
import { requireUser, respond } from "@/server/api-helpers";
import { adminService } from "@/server/services/admin.service";

// PATCH  /api/admin/hostels/:id   edit a hostel, its wings, and add / edit its warden and caretaker
// DELETE /api/admin/hostels/:id   remove the hostel; its students' profiles (with their requests) and its staff are deleted too
export function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  return respond(async () => {
    const user = await requireUser(["Admin"]);
    const { id } = await params;
    const data = hostelSchema.parse(await req.json());
    return { hostel: await adminService.updateHostel(user, id, data) };
  });
}

export function DELETE(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  return respond(async () => {
    const user = await requireUser(["Admin"]);
    const { id } = await params;
    const { students } = await adminService.removeHostel(user, id);
    return { deleted: true, id, students };
  });
}
