import { personSchema } from "@/lib/validators/admin.schema";
import { requireUser, respond } from "@/server/api-helpers";
import { adminService } from "@/server/services/admin.service";

// GET  /api/admin/supervisors   the supervisors (common for all hostels)
// POST /api/admin/supervisors   add one
export function GET() {
  return respond(async () => {
    const user = await requireUser(["Admin"]);
    return { supervisors: await adminService.listSupervisors(user) };
  });
}

export function POST(req: Request) {
  return respond(async () => {
    const user = await requireUser(["Admin"]);
    const data = personSchema.parse(await req.json());
    return { supervisor: await adminService.addSupervisor(user, data) };
  }, 201);
}
