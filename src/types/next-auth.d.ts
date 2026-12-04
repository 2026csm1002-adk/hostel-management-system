import type { DefaultSession } from "next-auth";
import type { Role } from "@/types";

// The role, user id and hostel are looked up once at sign-in (see src/auth.ts) and kept in the token.
declare module "next-auth" {
  interface Session {
    user: {
      role: Role;
      roles: Role[];           // every role this email can sign in as (more than one: Admin + Warden)
      rolePending: boolean;    // true while a person with several roles has not chosen yet
      userId: string | null;   // staff_id or student_id; null = student with no profile yet
      hostelId: string | null; // null for the Supervisor and for a student with no profile yet
      wing: string | null;     // a caretaker of one wing: that wing
    } & DefaultSession["user"];
  }
}

declare module "next-auth/jwt" {
  interface JWT {
    role?: Role;
    roles?: Role[];
    userId?: string | null;
    hostelId?: string | null;
    wing?: string | null;
  }
}
