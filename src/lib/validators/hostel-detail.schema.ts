import { z } from "zod";

// Shape checks only. Whether the rooms are on the floor, inside the range and so on is checked in
// hostel-detail.service.ts with floorRowError() (src/lib/hostel-detail.ts).
export const hostelDetailSchema = z.object({
  floors: z
    .array(
      z.object({
        wing: z.string().trim().min(1).max(10),
        floor: z.number().int().min(0).max(40),
        roomStart: z.string().trim().max(10),
        roomEnd: z.string().trim().max(10),
        notForStudents: z.string().trim().max(300, "The list of rooms not for students is too long"),
      }),
    )
    .max(500),
});

export type HostelDetailInput = z.infer<typeof hostelDetailSchema>;
