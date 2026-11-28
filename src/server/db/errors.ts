/** True when a database error is a UNIQUE constraint failure (Drizzle wraps the driver's error, so the cause is checked too). */
export function isUniqueViolation(e: unknown): boolean {
  for (let err: unknown = e, i = 0; err && i < 4; i++) {
    const message = err instanceof Error ? err.message : String(err);
    if (/UNIQUE constraint failed|SQLITE_CONSTRAINT_UNIQUE/i.test(message)) return true;
    err = (err as { cause?: unknown }).cause;
  }
  return false;
}
