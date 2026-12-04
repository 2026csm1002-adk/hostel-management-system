import { isAdminEmail } from "@/lib/admin-emails";
import { hostelRepo } from "@/server/repositories/hostel.repo";
import { staffUserRepo, type StaffRow } from "@/server/repositories/staff-user.repo";
import { studentRepo } from "@/server/repositories/student.repo";
import { ForbiddenError } from "@/server/errors";
import type { Role, SessionUser } from "@/types";

export type ResolvedUser = {
  role: Role;
  userId: string | null; // staff_id or student_id; null = student with no profile yet
  hostelId: string | null;
  wing?: string | null; // a caretaker of one wing: that wing (staff posts only)
};

/** One way this email can sign in: a role, and for staff the post (hostel and wing) that goes with it. */
export type Choice = ResolvedUser & { label: string };

const postLabel = (s: { role: string; hostelId: string | null; wing: string | null }, hostelName?: string) =>
  [s.role, hostelName ?? s.hostelId, s.wing ? `wing ${s.wing}` : null].filter(Boolean).join(" · ");

function toResolved(staff: StaffRow): ResolvedUser {
  return { role: staff.role as Role, userId: staff.staffId, hostelId: staff.hostelId ?? null, wing: staff.wing?.trim().toUpperCase() || null };
}

/**
 * Every way this email can sign in. Usually one. An Admin whose email is also in the staff list, or a person who holds
 * several posts (the warden of two hostels, a caretaker of two wings), has more: the login then asks which one to enter
 * as (see /choose-role), and "Switch" in the top bar asks again.
 */
export async function resolveChoices(email: string): Promise<Choice[]> {
  const e = email.trim().toLowerCase();
  const out: Choice[] = [];
  if (isAdminEmail(e)) out.push({ role: "Admin", userId: null, hostelId: null, label: "Admin" });
  const posts = await staffUserRepo.listByEmail(e);
  const hostelNames = new Map((await hostelRepo.list()).map((h) => [h.hostelId, h.name]));
  for (const post of posts) {
    out.push({ ...toResolved(post), label: postLabel({ role: post.role, hostelId: post.hostelId, wing: post.wing }, post.hostelId ? hostelNames.get(post.hostelId) : undefined) });
  }
  return out;
}

/** Staff email -> that role. Any other institute email -> Student (userId null until the profile exists). */
export async function resolveRole(email: string): Promise<ResolvedUser> {
  const e = email.trim().toLowerCase();

  // Admins come from ADMIN_EMAILS, not from the staff table.
  if (isAdminEmail(e)) return { role: "Admin", userId: null, hostelId: null };

  const [staff] = await staffUserRepo.listByEmail(e);
  if (staff) return toResolved(staff);

  const student = await studentRepo.findByEmail(e);
  return {
    role: "Student",
    userId: student?.studentId ?? null,
    hostelId: student?.hostelId ?? null,
  };
}

/** Every role this email can sign in as, one entry per post (so a warden of two hostels is listed twice). */
export async function resolveRoles(email: string): Promise<Role[]> {
  const roles = (await resolveChoices(email)).map((c) => c.role);
  return roles.length ? roles : ["Student"];
}

/**
 * The id, hostel and wing for one of the ways of resolveChoices(), or null when this email does not have that role.
 * `userId` picks the post when the email holds several of the same role (two hostels); with only one post it is optional.
 */
export async function resolveRoleAs(email: string, role: Role, userId?: string | null): Promise<ResolvedUser | null> {
  const e = email.trim().toLowerCase();
  if (role === "Admin") return (await resolveRoles(e)).includes("Admin") ? { role, userId: null, hostelId: null } : null;
  if (role === "Student") return (await resolveRoles(e)).includes("Student") ? resolveRole(e) : null;
  const mine = (await staffUserRepo.listByEmail(e)).filter((s) => s.role === role);
  const post = userId ? mine.find((s) => s.staffId === userId) : mine.length === 1 ? mine[0] : undefined;
  return post ? toResolved(post) : null;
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

/** The wing a caretaker looks after (upper case), or null when they look after every wing of the hostel. */
export function callerWing(user: Pick<SessionUser, "wing">): string | null {
  return user.wing?.trim().toUpperCase() || null;
}

/** True when this staff member may work with a student of `studentWing`: a caretaker of one wing only with that wing. */
export function wingAllowed(user: Pick<SessionUser, "wing">, studentWing: string): boolean {
  const mine = callerWing(user);
  return mine === null || mine === studentWing.trim().toUpperCase();
}
