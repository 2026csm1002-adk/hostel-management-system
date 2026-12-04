import { NextResponse } from "next/server";
import { ZodError } from "zod";
import { auth } from "@/auth";
import { isAdminEmail } from "@/lib/admin-emails";
import { AppError, ForbiddenError, UnauthorizedError } from "@/server/errors";
import { staffUserRepo } from "@/server/repositories/staff-user.repo";
import { requireRole } from "@/server/services/auth.service";
import type { Role, SessionUser } from "@/types";

/** The signed-in user if their role is allowed; throws 401 (not signed in) or 403 (wrong role). */
export async function requireUser(allowed: Role[]): Promise<SessionUser> {
  const session = await auth();
  const u = session?.user;
  if (!u?.email) throw new UnauthorizedError();
  if (u.rolePending) throw new ForbiddenError("Choose how you want to continue first.");
  const email = u.email.trim().toLowerCase();
  const user: SessionUser = { email, role: u.role, userId: u.userId ?? null, hostelId: u.hostelId ?? null, wing: u.wing ?? null };
  // The login cookie can be older than the staff table (staff ids change when the staff list moves to the database),
  // and an old id breaks foreign keys such as swap_request.caretaker_id. So for staff, take the id and hostel
  // from the staff table on every request instead of trusting the cookie.
  // The cookie can outlive the ADMIN_EMAILS list, so admin rights are re-checked on every request.
  if (user.role === "Admin" && !isAdminEmail(email)) throw new ForbiddenError();
  if (user.role !== "Student" && user.role !== "Admin") {
    // One person can hold several posts (the warden of two hostels). The post is the one chosen at login; an older
    // cookie without a usable post is accepted only when the email holds exactly one post of this role.
    const posts = (await staffUserRepo.listByEmail(email)).filter((p) => p.role === user.role);
    const staff = posts.find((p) => p.staffId === user.userId) ?? (posts.length === 1 ? posts[0] : undefined);
    // Removed by the Admin (for example together with their hostel): the old cookie must not keep working.
    if (!staff) throw new ForbiddenError(posts.length > 1 ? "Choose which post to continue as first." : "Your staff account no longer exists.");
    user.userId = staff.staffId;
    user.hostelId = staff.hostelId ?? null;
    user.wing = staff.wing?.trim().toUpperCase() || null;
  }
  requireRole(user, allowed);
  return user;
}

export async function requireStudentEmail(): Promise<string> {
  return (await requireUser(["Student"])).email;
}

function errorResponse(e: unknown): NextResponse {
  if (e instanceof ZodError) {
    return NextResponse.json({ error: e.issues[0]?.message ?? "Invalid input" }, { status: 400 });
  }
  if (e instanceof AppError) {
    return NextResponse.json({ error: e.message }, { status: e.status });
  }
  console.error(e);
  return NextResponse.json({ error: "Something went wrong. Please try again." }, { status: 500 });
}

/** Runs a route's work and turns thrown errors into { error } JSON with the right status. */
export async function respond<T>(work: () => Promise<T>, status = 200): Promise<NextResponse> {
  try {
    return NextResponse.json(await work(), { status });
  } catch (e) {
    return errorResponse(e);
  }
}

export type DownloadFile = { filename: string; contentType: string; body: string | Uint8Array };

/** Same as respond(), but the answer is a file download (CSV / PDF). */
export async function respondFile(work: () => Promise<DownloadFile>): Promise<Response> {
  try {
    const f = await work();
    return new Response(f.body as BodyInit, {
      headers: {
        "Content-Type": f.contentType,
        "Content-Disposition": `attachment; filename="${f.filename}"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (e) {
    return errorResponse(e);
  }
}
