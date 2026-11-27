// Brings an EXISTING database up to the current schema without losing data.
//
// Why this exists: `npm run db:push` and the generated migration both rebuild a table (SQLite cannot change a CHECK
// constraint in place) and copy the new columns out of the OLD table, which does not have them yet ->
// "SQLITE_ERROR: no such column: cancelled_at". This file looks at what the database really has and only does what
// is missing, so it works on a database made by db:push, by the migrations, or one that was half updated.
// It can be run again and again: when everything is already there it changes nothing.
//
// Run it with `npm run db:update` (scripts/db-update.ts). Tests call upgradeDatabase() directly.
//
// Relative imports on purpose: scripts run with tsx outside Next.js.
import type { Client } from "@libsql/client";
import { COMPLAINT_STATUSES, SWAP_STATUSES } from "../../lib/constants";

type Info = { name: string };

const quoted = (values: readonly string[]) => values.map((v) => `'${v}'`).join(", ");

// The two tables that need a rebuild. Keep in sync with schema.ts (tests/integration/db-upgrade.test.ts compares them).
const COMPLAINT_COLUMNS = [
  "complaint_id", "student_id", "category", "description", "status", "created_at", "resolved_at", "reregistered_from", "cancelled_at",
];
const SWAP_COLUMNS = [
  "swap_id", "student_id", "reason", "attachment_id", "status", "assigned_room", "caretaker_id", "warden_id", "warden_comment",
  "caretaker_comment", "created_at", "cancelled_at", "cancel_reason", "closed_at", "room_responded_at", "room_response_reason",
];

const complaintDdl = (name: string) => `CREATE TABLE \`${name}\` (
  \`complaint_id\` text PRIMARY KEY NOT NULL,
  \`student_id\` text NOT NULL,
  \`category\` text NOT NULL,
  \`description\` text NOT NULL,
  \`status\` text NOT NULL,
  \`created_at\` text NOT NULL,
  \`resolved_at\` text,
  \`reregistered_from\` text,
  \`cancelled_at\` text,
  FOREIGN KEY (\`student_id\`) REFERENCES \`student\`(\`student_id\`) ON UPDATE no action ON DELETE no action,
  FOREIGN KEY (\`reregistered_from\`) REFERENCES \`complaint\`(\`complaint_id\`) ON UPDATE no action ON DELETE no action,
  CONSTRAINT "complaint_status_check" CHECK("status" IN (${quoted(COMPLAINT_STATUSES)}))
)`;

const swapDdl = (name: string) => `CREATE TABLE \`${name}\` (
  \`swap_id\` text PRIMARY KEY NOT NULL,
  \`student_id\` text NOT NULL,
  \`reason\` text NOT NULL,
  \`attachment_id\` text,
  \`status\` text NOT NULL,
  \`assigned_room\` text,
  \`caretaker_id\` text,
  \`warden_id\` text,
  \`warden_comment\` text,
  \`caretaker_comment\` text,
  \`created_at\` text NOT NULL,
  \`cancelled_at\` text,
  \`cancel_reason\` text,
  \`closed_at\` text,
  \`room_responded_at\` text,
  \`room_response_reason\` text,
  FOREIGN KEY (\`student_id\`) REFERENCES \`student\`(\`student_id\`) ON UPDATE no action ON DELETE no action,
  FOREIGN KEY (\`attachment_id\`) REFERENCES \`attachment\`(\`attachment_id\`) ON UPDATE no action ON DELETE no action,
  FOREIGN KEY (\`caretaker_id\`) REFERENCES \`staff_user\`(\`staff_id\`) ON UPDATE no action ON DELETE no action,
  FOREIGN KEY (\`warden_id\`) REFERENCES \`staff_user\`(\`staff_id\`) ON UPDATE no action ON DELETE no action,
  CONSTRAINT "swap_status_check" CHECK("status" IN (${quoted(SWAP_STATUSES)}))
)`;

async function columnsOf(client: Client, table: string): Promise<string[]> {
  const res = await client.execute(`PRAGMA table_info(\`${table}\`)`);
  return (res.rows as unknown as Info[]).map((r) => String(r.name));
}

async function tableSql(client: Client, table: string): Promise<string | null> {
  const res = await client.execute({ sql: "SELECT sql FROM sqlite_master WHERE type = 'table' AND name = ?", args: [table] });
  return res.rows.length ? String(res.rows[0].sql) : null;
}

/** True when the table lacks a column, or its CHECK does not list every status the app uses. */
async function needsRebuild(client: Client, table: string, wanted: string[], statuses: readonly string[]): Promise<boolean> {
  const have = await columnsOf(client, table);
  if (wanted.some((c) => !have.includes(c))) return true;
  const ddl = (await tableSql(client, table)) ?? "";
  return statuses.some((s) => !ddl.includes(`'${s}'`));
}

/**
 * Rebuilds one table with the new definition and copies every column the old table has (nothing is lost).
 * `selfFk` is a column that points at the same table (complaint.reregistered_from). It is copied back AFTER the swap,
 * so the rebuild also works where foreign keys cannot be switched off (Turso over HTTP).
 */
async function rebuild(client: Client, table: string, ddl: (name: string) => string, wanted: string[], selfFk?: string): Promise<void> {
  const temp = `__new_${table}`;
  const save = `__save_${table}`;
  const have = await columnsOf(client, table);
  const cols = wanted.filter((c) => have.includes(c));
  const select = cols.map((c) => (c === selfFk ? "NULL" : `\`${c}\``)).join(", ");
  const insert = cols.map((c) => `\`${c}\``).join(", ");
  const keepLinks = selfFk !== undefined && have.includes(selfFk);
  const idColumn = wanted[0];
  await client.batch(
    [
      "PRAGMA defer_foreign_keys = ON",
      `DROP TABLE IF EXISTS \`${temp}\``,
      `DROP TABLE IF EXISTS \`${save}\``,
      ...(keepLinks ? [`CREATE TABLE \`${save}\` AS SELECT \`${idColumn}\` AS id, \`${selfFk}\` AS link FROM \`${table}\``] : []),
      ddl(temp),
      `INSERT INTO \`${temp}\` (${insert}) SELECT ${select} FROM \`${table}\``,
      `DROP TABLE \`${table}\``,
      `ALTER TABLE \`${temp}\` RENAME TO \`${table}\``,
      ...(keepLinks
        ? [
            `UPDATE \`${table}\` SET \`${selfFk}\` = (SELECT link FROM \`${save}\` WHERE id = \`${table}\`.\`${idColumn}\`)`,
            `DROP TABLE \`${save}\``,
          ]
        : []),
    ],
    "write",
  );
}

export type UpgradeReport = { changed: string[] };

/**
 * Makes the tables match schema.ts. Returns what it changed (an empty list when the database was already current).
 * Needs the student, staff_user and attachment tables to exist, i.e. a database that was created before.
 */
export async function upgradeDatabase(client: Client): Promise<UpgradeReport> {
  const changed: string[] = [];

  // Foreign keys off while tables are swapped (SQLite's documented way), back on at the end.
  await client.execute("PRAGMA foreign_keys = OFF");
  try {
    // student.mobile_no was added to schema.ts but never to a migration.
    if (!(await columnsOf(client, "student")).includes("mobile_no")) {
      await client.execute("ALTER TABLE `student` ADD `mobile_no` text");
      changed.push("student.mobile_no");
    }

    if (await needsRebuild(client, "complaint", COMPLAINT_COLUMNS, COMPLAINT_STATUSES)) {
      await rebuild(client, "complaint", complaintDdl, COMPLAINT_COLUMNS, "reregistered_from");
      changed.push("complaint");
    }

    if (await needsRebuild(client, "swap_request", SWAP_COLUMNS, SWAP_STATUSES)) {
      await rebuild(client, "swap_request", swapDdl, SWAP_COLUMNS);
      changed.push("swap_request");
    }

    const broken = await client.execute("PRAGMA foreign_key_check");
    if (broken.rows.length > 0) {
      throw new Error(`The update finished but ${broken.rows.length} row(s) point at rows that do not exist (PRAGMA foreign_key_check).`);
    }
  } finally {
    await client.execute("PRAGMA foreign_keys = ON");
  }

  return { changed };
}

/** True when the database already has the app's tables (made by db:push or by the migrations). */
export async function hasAppTables(client: Client): Promise<boolean> {
  return (await tableSql(client, "hostel")) !== null;
}
