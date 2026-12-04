// scripts/db-update.ts  (run with: npm run db:update)
// Brings the database up to the current schema without losing data.
// - A database that already has the app's tables is only upgraded by upgradeDatabase() (src/server/db/upgrade.ts).
// - An empty database is first created from the ./drizzle migrations. Journal entries whose .sql file is missing
//   (for example 0003_hostel_admin_layout) are skipped, because upgradeDatabase() adds what they would have added.
import { createClient } from "@libsql/client";
import { drizzle } from "drizzle-orm/libsql";
import { migrate } from "drizzle-orm/libsql/migrator";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { hasAppTables, upgradeDatabase } from "../src/server/db/upgrade";

async function main() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is not set (check .env.local).");
  console.log(`Database: ${url}`);
  const client = createClient({ url, authToken: process.env.TURSO_AUTH_TOKEN || undefined });

  if (!(await hasAppTables(client))) {
    const source = path.resolve(process.cwd(), "drizzle");
    const tmp = mkdtempSync(path.join(tmpdir(), "hms-migrations-"));
    mkdirSync(path.join(tmp, "meta"), { recursive: true });
    const journal = JSON.parse(readFileSync(path.join(source, "meta", "_journal.json"), "utf8")) as { entries: { tag: string }[] };
    journal.entries = journal.entries.filter((e) => existsSync(path.join(source, `${e.tag}.sql`)));
    for (const e of journal.entries) copyFileSync(path.join(source, `${e.tag}.sql`), path.join(tmp, `${e.tag}.sql`));
    writeFileSync(path.join(tmp, "meta", "_journal.json"), JSON.stringify(journal));
    try {
      await migrate(drizzle(client), { migrationsFolder: tmp });
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
    console.log("Created the tables from the migrations.");
  }

  const report = await upgradeDatabase(client);
  console.log(report.changed.length ? `Updated: ${report.changed.join(", ")}` : "Already up to date. Nothing changed.");
}

main().catch((e) => {
  console.error("Database update failed:", e instanceof Error ? e.message : e);
  process.exit(1);
});
