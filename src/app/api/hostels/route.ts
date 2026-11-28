import { ROLES } from "@/lib/constants";
import { requireUser, respond } from "@/server/api-helpers";
import { loadCatalog } from "@/server/services/hostel-catalog.service";

// GET /api/hostels   every hostel with its wings and floors (any signed-in user: forms and boards need the list)
export function GET() {
  return respond(async () => {
    await requireUser([...ROLES]);
    return { hostels: await loadCatalog() };
  });
}
