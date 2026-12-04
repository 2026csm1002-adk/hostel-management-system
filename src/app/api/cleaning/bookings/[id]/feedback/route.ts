import { feedbackSchema } from "@/lib/validators/cleaning.schema";
import { requireStudentEmail, respond } from "@/server/api-helpers";
import { cleaningService } from "@/server/services/cleaning.service";

// POST /api/cleaning/bookings/:id/feedback  { message }  (the student, from the cleaning day on, once per booking)
export function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  return respond(async () => {
    const email = await requireStudentEmail();
    const { id } = await params;
    const input = feedbackSchema.parse(await req.json());
    return { booking: await cleaningService.giveFeedback(email, id, input) };
  });
}
