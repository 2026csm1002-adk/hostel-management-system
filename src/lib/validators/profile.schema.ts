import { z } from "zod";
import { COURSES } from "@/lib/constants";
import { MOBILE_ERROR, normalizeMobile } from "@/lib/mobile";

// Every field below is required: a profile is saved only when all of them are filled.
// Shape checks only. The rules that depend on the hostel (its wings, its floors, its room numbering) and
// "Roll no already taken" are checked in profile.service.ts, because the hostels are in the database.
export const profileSchema = z
  .object({
    fullName: z.string().trim().min(2, "Enter your full name").max(80, "Name is too long"),
    hostelId: z.string().trim().min(1, "Choose your hostel"),
    wing: z.string().trim().min(1, "Choose your wing").max(10, "Wing is too long"),
    roomNo: z.string().trim().min(1, "Enter your room number").max(10, "Room number is too long"),
    course: z.enum(COURSES, { error: "Choose your course" }),
    mobileNo: z
      .string()
      .trim()
      .min(1, "Enter your mobile number")
      .refine((v) => normalizeMobile(v) !== null, MOBILE_ERROR)
      .transform((v) => normalizeMobile(v) as string),
    // Normally read from the institute email. Only needed when the email does not contain them,
    // and only used on the very first save.
    rollNo: z
      .string()
      .trim()
      .regex(/^[A-Za-z0-9]{6,15}$/, "Enter a valid roll number")
      .optional(),
    batch: z
      .string()
      .trim()
      .regex(/^\d{4}$/, "Enter the batch as a 4-digit year")
      .optional(),
  });

export type ProfileInput = z.infer<typeof profileSchema>;
