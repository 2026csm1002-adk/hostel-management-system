// npm run db:update
//
// Brings the database in DATABASE_URL (local file or Turso) up to date with src/server/db/schema.ts. Safe to run any time, and again.
//   - empty database               -> runs all migrations in ./drizzle
//   - database that already exists -> upgradeDatabase(): adds only what is missing and keeps every row
//     (works whether it was created by db:push or by the migrations)
// Afterwards the migration journal is brought up to date, so a later `drizzle-kit migrate` does not try to repeat the work.
import { createHash } from "node:crypto";
import { createClient } from "@libsql/client";
import { drizzle } from "drizzle-orm/libsql";
import { migrate } from "drizzle-orm/libsql/migrator";
import { readMigrationFiles } from "drizzle-orm/migrator";
import path from "node:path";
import { hasAppTables, upgradeDatabase } from "../src/server/db/upgrade";

const url = process.env.DATABASE_URL || "file:local.db";
const migrationsFolder = path.resolve(process.cwd(), "drizzle");
const client = createClient({ url, authToken: process.env.TURSO_AUTH_TOKEN || undefined });

/** Records every migration of ./drizzle as applied (the work was just done by upgradeDatabase). */
async function markMigrationsApplied() {
  await client.execute(
    "CREATE TABLE IF NOT EXISTS `__drizzle_migrations` (id INTEGER PRIMARY KEY AUTOINCREMENT, hash text NOT NULL, created_at numeric)",
  );
  const done = await client.execute("SELECT created_at FROM `__drizzle_migrations`");
  const seen = new Set(done.rows.map((r) => Number(r.created_at)));
  for (const m of readMigrationFiles({ migrationsFolder })) {
    if (seen.has(m.folderMillis)) continue;
    await client.execute({
      sql: "INSERT INTO `__drizzle_migrations` (`hash`, `created_at`) VALUES (?, ?)",
      args: [m.hash || createHash("sha256").update(m.sql.join("")).digest("hex"), m.folderMillis],
    });
  }
}

async function main() {
  console.log(`Database: ${url}`);

  if (!(await hasAppTables(client))) {
    await migrate(drizzle(client), { migrationsFolder });
    console.log("New database: all migrations applied.");
    return;
  }

  const { changed } = await upgradeDatabase(client);
  await markMigrationsApplied();
  console.log(changed.length ? `Updated: ${changed.join(", ")}. Existing data was kept.` : "Already up to date. Nothing changed.");
}

main()
  .catch((e) => {
    console.error("Database update failed:", e instanceof Error ? e.message : e);
    process.exitCode = 1;
  })
  .finally(() => client.close());
