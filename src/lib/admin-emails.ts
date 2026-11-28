// Who is an Admin? The emails listed in ADMIN_EMAILS (comma, space or semicolon separated).
// Admins are NOT rows of the staff_user table: that table only allows Caretaker, Supervisor and Warden.
// Server-side only (reads process.env on every call, so a changed list works after a restart).

export function adminEmails(): string[] {
  return (process.env.ADMIN_EMAILS ?? "")
    .split(/[,;\s]+/)
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
}

export function isAdminEmail(email: string | null | undefined): boolean {
  const e = email?.trim().toLowerCase();
  return !!e && adminEmails().includes(e);
}
