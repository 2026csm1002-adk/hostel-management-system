import { assignRoomSchema, type AssignRoomInput } from "@/lib/validators/caretaker-swap.schema";
import { requireUser, respond } from "@/server/api-helpers";
import { caretakerSwapService } from "@/server/services/caretaker-swap.service";

// POST /api/swaps/:id/assign-room  { wing, room }   (Caretaker: Accepted / AwaitingRoom / Waiting -> RoomAssigned)
export function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  return respond(async () => {
    const user = await requireUser(["Caretaker"]);
    const { id } = await params;
    const body = await req.json();
    const parsed = assignRoomSchema.parse(body);
    // The wing is read from the request itself as well, so it is never lost even if the schema file in the project is an
    // older one without the wing line (the room would then be saved in the student's OLD wing). The service checks it
    // against the wings of the hostel.
    const typedWing = typeof body?.wing === "string" && body.wing.trim() ? body.wing.trim().toUpperCase() : undefined;
    const input = { ...parsed, wing: parsed.wing ?? typedWing } as AssignRoomInput;
    return { swap: await caretakerSwapService.assignRoom(user, id, input) };
  });
}
