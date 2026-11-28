import { slotPlanQuerySchema, slotPlanSaveSchema } from "@/lib/validators/cleaning.schema";
import { requireUser, respond } from "@/server/api-helpers";
import { slotScheduleService } from "@/server/services/slot-schedule.service";

// GET /api/cleaning/slot-plan?hostelId=satluj  (supervisor) the default slots and the next 7 days
export function GET(req: Request) {
  return respond(async () => {
    const user = await requireUser(["Supervisor"]);
    const q = slotPlanQuerySchema.parse(Object.fromEntries(new URL(req.url).searchParams));
    return { plan: await slotScheduleService.getPlan(user, q.hostelId) };
  });
}

// PUT /api/cleaning/slot-plan  (supervisor) save the default or one day
//   { scope: "default", hostelId, slots: ["09:00", ...], applyToAll? }
//   { scope: "day", hostelId, date: "2026-12-01", slots: [...] | null, applyToAll? }   null = follow the default again
//   Closing a slot that has bookings answers { needsConfirmation: true, total, affected }; send the same body again with
//   confirmDeleteBookings: true to delete those bookings and save.
export function PUT(req: Request) {
  return respond(async () => {
    const user = await requireUser(["Supervisor"]);
    const result = await slotScheduleService.save(user, slotPlanSaveSchema.parse(await req.json()));
    // Either { plan }, or { needsConfirmation, total, affected }: closing the slot would delete bookings.
    return "needsConfirmation" in result ? result : { plan: result };
  });
}
