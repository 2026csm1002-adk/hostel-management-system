import { hostelSchema } from "@/lib/validators/admin.schema";
import { requireUser, respond } from "@/server/api-helpers";
import { adminService } from "@/server/services/admin.service";

// GET  /api/admin/hostels   every hostel with its wings, warden and caretaker
// POST /api/admin/hostels   add a hostel (with optional warden and caretaker)
export function GET() {
  return respond(async () => {
    const user = await requireUser(["Admin"]);
    return { hostels: await adminService.listHostels(user) };
  });
}

export function POST(req: Request) {
  return respond(async () => {
    const user = await requireUser(["Admin"]);
    const data = hostelSchema.parse(await req.json());
    return { hostel: await adminService.createHostel(user, data) };
  }, 201);
}
