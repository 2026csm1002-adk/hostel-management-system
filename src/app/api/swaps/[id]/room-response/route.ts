import { roomResponseSchema } from "@/lib/validators/swap.schema";
import { requireStudentEmail, respond } from "@/server/api-helpers";
import { swapService } from "@/server/services/swap.service";

// POST /api/swaps/:id/room-response  { decision: "Accept" | "Reject", reason? }
// The student answers the room the caretaker assigned (RoomAssigned -> RoomAccepted / RoomDeclined).
// A reason is required to reject it (the service checks that); the warden and the caretaker can read it.
export function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  return respond(async () => {
    const email = await requireStudentEmail();
    const { id } = await params;
    const input = roomResponseSchema.parse(await req.json().catch(() => ({})));
    return { swap: await swapService.respondToRoom(email, id, input) };
  });
}
