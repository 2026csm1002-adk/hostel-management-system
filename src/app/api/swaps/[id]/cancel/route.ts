import { cancelSwapSchema } from "@/lib/validators/swap.schema";
import { requireStudentEmail, respond } from "@/server/api-helpers";
import { swapService } from "@/server/services/swap.service";

// POST /api/swaps/:id/cancel  { reason? }   (the student cancels their own request)
// The reason is needed once the request has been forwarded to the warden (the service checks that).
export function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  return respond(async () => {
    const email = await requireStudentEmail();
    const { id } = await params;
    const body = await req.json().catch(() => ({}));
    const input = cancelSwapSchema.parse(body ?? {});
    return { swap: await swapService.cancel(email, id, input) };
  });
}
