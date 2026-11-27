import { requireStudentEmail, respond } from "@/server/api-helpers";
import { cleaningService } from "@/server/services/cleaning.service";

// DELETE /api/cleaning/bookings/:id  (the student cancels their own booking, until 11:59 PM the day before)
export function DELETE(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  return respond(async () => {
    const email = await requireStudentEmail();
    const { id } = await params;
    await cleaningService.cancel(email, id);
    return { cancelled: true, id };
  });
}
