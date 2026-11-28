import { z } from "zod";
import { MOBILE_ERROR, normalizeMobile } from "@/lib/mobile";

// The caretaker's "Allow profile editing" switch.
export const editWindowSchema = z
  .object({
    mode: z.enum(["closed", "all", "batches"], { error: "Choose who can edit" }),
    batches: z.array(z.string().trim().regex(/^\d{4}$/, "A batch is a 4-digit year")).max(30).default([]),
  })
  .refine((v) => v.mode !== "batches" || v.batches.length > 0, { message: "Select at least one batch", path: ["batches"] });

// The caretaker changes one student's mobile number.
export const studentMobileSchema = z.object({
  mobileNo: z
    .string()
    .trim()
    .min(1, "Enter the mobile number")
    .refine((v) => normalizeMobile(v) !== null, MOBILE_ERROR)
    .transform((v) => normalizeMobile(v) as string),
});

// The caretaker changes a student's mobile number, wing and/or room number (send only what changes).
export const studentEditSchema = z
  .object({
    mobileNo: z
      .string()
      .trim()
      .min(1, "Enter the mobile number")
      .refine((v) => normalizeMobile(v) !== null, MOBILE_ERROR)
      .transform((v) => normalizeMobile(v) as string)
      .optional(),
    wing: z.string().trim().min(1, "Choose the wing").max(10, "Wing is too long").optional(),
    roomNo: z.string().trim().min(1, "Enter the room number").max(10, "Room number is too long").optional(),
  })
  .refine((v) => v.mobileNo !== undefined || v.wing !== undefined || v.roomNo !== undefined, { message: "Nothing to change" });

export type EditWindowInput = z.infer<typeof editWindowSchema>;
export type StudentEditInput = z.infer<typeof studentEditSchema>;
export type StudentMobileInput = z.infer<typeof studentMobileSchema>;
