import { isAdminEmail } from "@/lib/admin-emails";
import { staffUserRepo } from "@/server/repositories/staff-user.repo";
import { studentRepo } from "@/server/repositories/student.repo";
import { ForbiddenError } from "@/server/errors";
import type { Role, SessionUser } from "@/types";

export type ResolvedUser = {
  role: Role;
  userId: string | null; // staff_id or student_id; null = student with no profile yet
  hostelId: string | null;
};

/** Staff email -> that role. Any other institute email -> Student (userId null until the profile exists). */
export async function resolveRole(email: string): Promise<ResolvedUser> {
  const e = email.trim().toLowerCase();

  // Admins come from ADMIN_EMAILS, not from the staff table.
  if (isAdminEmail(e)) return { role: "Admin", userId: null, hostelId: null };

  const staff = await staffUserRepo.findByEmail(e);
  if (staff) {
    return { role: staff.role as Role, userId: staff.staffId, hostelId: staff.hostelId ?? null };
  }

  const student = await studentRepo.findByEmail(e);
  return {
    role: "Student",
    userId: student?.studentId ?? null,
    hostelId: student?.hostelId ?? null,
  };
}

/**
 * Every role this email can sign in as. Usually one. An Admin whose email is also in the staff list (for example a
 * Warden) has two: the login then asks which one to enter as (see /choose-role).
 */
export async function resolveRoles(email: string): Promise<Role[]> {
  const e = email.trim().toLowerCase();
  const roles: Role[] = [];
  if (isAdminEmail(e)) roles.push("Admin");
  const staff = await staffUserRepo.findByEmail(e);
  if (staff) roles.push(staff.role as Role);
  return roles.length ? roles : ["Student"];
}

/** The id and hostel for one of the roles of resolveRoles(), or null when this email does not have that role. */
export async function resolveRoleAs(email: string, role: Role): Promise<ResolvedUser | null> {
  const e = email.trim().toLowerCase();
  if (!(await resolveRoles(e)).includes(role)) return null;
  if (role === "Admin") return { role, userId: null, hostelId: null };
  if (role === "Student") return resolveRole(e);
  const staff = await staffUserRepo.findByEmail(e);
  return staff ? { role, userId: staff.staffId, hostelId: staff.hostelId ?? null } : null;
}

/** Call at the top of every API route and service. Throws ForbiddenError (403). */
export function requireRole(
  user: Partial<SessionUser> | null | undefined,
  allowed: Role[],
): asserts user is SessionUser {
  if (!user?.role || !allowed.includes(user.role)) {
    throw new ForbiddenError("You do not have access to this");
  }
}

/** Staff screens are limited to one hostel. Throws if the staff account has none. */
export function requireHostel(user: Pick<SessionUser, "hostelId">): string {
  if (!user.hostelId) throw new ForbiddenError("No hostel is assigned to your account.");
  return user.hostelId;
}
