import { z } from "zod";

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** A warden, caretaker or supervisor: name and institute email. (The institute domain is checked in the service.) */
export const personSchema = z.object({
  fullName: z.string().trim().min(2, "Enter the full name").max(80, "Name is too long"),
  email: z
    .string()
    .trim()
    .toLowerCase()
    .max(120, "Email is too long")
    .refine((v) => EMAIL.test(v), "Enter a valid email address"),
});

const wingSchema = z.object({
  code: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9]{1,6}$/, "Wing names use 1 to 6 letters or digits (for example SE)"),
  floors: z
    .number({ error: "Enter the number of floors" })
    .int("Floors must be a whole number")
    .min(1, "A wing has at least 1 floor")
    .max(30, "That is too many floors"),
});

/**
 * Add or edit a hostel together with its warden and caretaker.
 * warden / caretaker = null means "leave as it is" (on a new hostel: none yet).
 */
export const hostelSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(2, "Enter the hostel name")
      .max(40, "Hostel name is too long")
      .refine((v) => /[a-z0-9]/i.test(v), "The hostel name needs letters or digits"),
    type: z.enum(["Boys", "Girls"], { error: "Choose Boys or Girls" }),
    sharedSlots: z.boolean(),
    wings: z.array(wingSchema).min(1, "Add at least one wing").max(12, "A hostel can have at most 12 wings"),
    warden: personSchema.nullable(),
    caretaker: personSchema.nullable(),
  })
  .superRefine((d, ctx) => {
    const codes = d.wings.map((w) => w.code);
    const dup = codes.find((c, i) => codes.indexOf(c) !== i);
    if (dup) ctx.addIssue({ code: "custom", message: `Wing ${dup} is listed twice`, path: ["wings"] });
    if (d.warden && d.caretaker && d.warden.email === d.caretaker.email) {
      ctx.addIssue({ code: "custom", message: "The warden and the caretaker need different emails", path: ["caretaker"] });
    }
  });

export type HostelInput = z.infer<typeof hostelSchema>;
export type PersonInput = z.infer<typeof personSchema>;
