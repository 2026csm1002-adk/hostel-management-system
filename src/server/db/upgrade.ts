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
import { originalHostelRows } from "./original-hostels";

type Info = { name: string };

const quoted = (values: readonly string[]) => values.map((v) => `'${v}'`).join(", ");

// The two tables that need a rebuild. Keep in sync with schema.ts (tests/integration/db-upgrade.test.ts compares them).
const COMPLAINT_COLUMNS = [
  "complaint_id", "student_id", "category", "description", "status", "created_at", "resolved_at", "reregistered_from", "cancelled_at",
];
const SWAP_COLUMNS = [
  "swap_id", "student_id", "reason", "attachment_id", "status", "assigned_wing", "assigned_room", "caretaker_id", "warden_id", "warden_comment",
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
  \`assigned_wing\` text,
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

const HOSTEL_ROOM_RANGE_DDL = `CREATE TABLE \`hostel_room_range\` (
  \`hostel_id\` text NOT NULL,
  \`wing\` text NOT NULL,
  \`floor\` integer NOT NULL,
  \`room_start\` integer,
  \`room_end\` integer,
  \`not_for_students\` text DEFAULT '' NOT NULL,
  PRIMARY KEY(\`hostel_id\`, \`wing\`, \`floor\`),
  FOREIGN KEY (\`hostel_id\`) REFERENCES \`hostel\`(\`hostel_id\`) ON UPDATE no action ON DELETE no action
)`;

const SLOT_SCHEDULE_DEFAULT_DDL = `CREATE TABLE \`slot_schedule_default\` (
  \`hostel_id\` text PRIMARY KEY NOT NULL,
  \`slots\` text NOT NULL,
  \`updated_at\` text NOT NULL,
  FOREIGN KEY (\`hostel_id\`) REFERENCES \`hostel\`(\`hostel_id\`) ON UPDATE no action ON DELETE no action
)`;

const SLOT_SCHEDULE_DAY_DDL = `CREATE TABLE \`slot_schedule_day\` (
  \`hostel_id\` text NOT NULL,
  \`slot_date\` text NOT NULL,
  \`slots\` text NOT NULL,
  \`updated_at\` text NOT NULL,
  PRIMARY KEY(\`hostel_id\`, \`slot_date\`),
  FOREIGN KEY (\`hostel_id\`) REFERENCES \`hostel\`(\`hostel_id\`) ON UPDATE no action ON DELETE no action
)`;

const PROFILE_EDIT_WINDOW_DDL = `CREATE TABLE \`profile_edit_window\` (
  \`hostel_id\` text PRIMARY KEY NOT NULL,
  \`mode\` text DEFAULT 'closed' NOT NULL,
  \`batches\` text DEFAULT '' NOT NULL,
  \`updated_at\` text NOT NULL,
  FOREIGN KEY (\`hostel_id\`) REFERENCES \`hostel\`(\`hostel_id\`) ON UPDATE no action ON DELETE no action,
  CONSTRAINT "profile_edit_window_mode_check" CHECK("mode" IN ('closed', 'all', 'batches'))
)`;

const SWAP_SETTING_DDL = `CREATE TABLE \`swap_setting\` (
  \`hostel_id\` text PRIMARY KEY NOT NULL,
  \`enabled\` integer DEFAULT 1 NOT NULL,
  \`updated_at\` text NOT NULL,
  FOREIGN KEY (\`hostel_id\`) REFERENCES \`hostel\`(\`hostel_id\`) ON UPDATE no action ON DELETE no action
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

    // hostel.wings / rooms_start_at / shared_slots: added for the Admin page (all nullable, no data to copy).
    const hostelColumns = await columnsOf(client, "hostel");
    for (const [column, type] of [["wings", "text"], ["rooms_start_at", "integer"], ["shared_slots", "integer"]] as const) {
      if (!hostelColumns.includes(column)) {
        await client.execute(`ALTER TABLE \`hostel\` ADD \`${column}\` ${type}`);
        changed.push(`hostel.${column}`);
      }
    }

    // swap_request.assigned_wing: the wing is stored apart from the room number. Older rows kept "SE-294" in assigned_room.
    if (!(await columnsOf(client, "swap_request")).includes("assigned_wing")) {
      await client.execute("ALTER TABLE `swap_request` ADD `assigned_wing` text");
      changed.push("swap_request.assigned_wing");
    }
    await client.execute(
      "UPDATE `swap_request` SET `assigned_wing` = substr(`assigned_room`, 1, instr(`assigned_room`, '-') - 1), " +
        "`assigned_room` = substr(`assigned_room`, instr(`assigned_room`, '-') + 1) " +
        "WHERE `assigned_wing` IS NULL AND `assigned_room` LIKE '%-%'",
    );

    // staff_user: one row per POST. The same email can now hold several posts (a warden of two hostels, a caretaker per
    // wing), so the unique index on google_email goes, and caretakers get the wing they look after.
    if ((await client.execute("SELECT 1 FROM sqlite_master WHERE type = 'index' AND name = 'staff_user_google_email_unique'")).rows.length > 0) {
      await client.execute("DROP INDEX `staff_user_google_email_unique`");
      changed.push("staff_user.google_email unique removed");
    }
    if ((await tableSql(client, "staff_user")) !== null && !(await columnsOf(client, "staff_user")).includes("wing")) {
      await client.execute("ALTER TABLE `staff_user` ADD `wing` text");
      changed.push("staff_user.wing");
    }

    // cleaning_booking.feedback / feedback_at: the student's feedback on a cleaning. (Skipped when the table is not there yet.)
    if ((await tableSql(client, "cleaning_booking")) !== null) {
      const bookingColumns = await columnsOf(client, "cleaning_booking");
      for (const column of ["feedback", "feedback_at"]) {
        if (!bookingColumns.includes(column)) {
          await client.execute(`ALTER TABLE \`cleaning_booking\` ADD \`${column}\` text`);
          changed.push(`cleaning_booking.${column}`);
        }
      }
    }

    // The caretaker's room ranges (migration 0004). A new table, so there is nothing to copy.
    if ((await tableSql(client, "hostel_room_range")) === null) {
      await client.execute(HOSTEL_ROOM_RANGE_DDL);
      changed.push("hostel_room_range");
    }

    // The supervisor's slot schedule (migration 0005). New tables, so there is nothing to copy.
    for (const [table, ddl] of [["slot_schedule_default", SLOT_SCHEDULE_DEFAULT_DDL], ["slot_schedule_day", SLOT_SCHEDULE_DAY_DDL]] as const) {
      if ((await tableSql(client, table)) === null) {
        await client.execute(ddl);
        changed.push(table);
      }
    }

    // The caretaker's "Allow profile editing" switch (migration 0006). A new table, so there is nothing to copy.
    if ((await tableSql(client, "profile_edit_window")) === null) {
      await client.execute(PROFILE_EDIT_WINDOW_DDL);
      changed.push("profile_edit_window");
    }

    // The caretaker's "New swap requests" on/off switch (migration 0007). A new table, so there is nothing to copy.
    if ((await tableSql(client, "swap_setting")) === null) {
      await client.execute(SWAP_SETTING_DDL);
      changed.push("swap_setting");
    }

    // Mobile numbers must be unique (migration 0006). Nothing is deleted: when two students share a number the
    // update stops here and says which, so the numbers can be corrected first.
    const hasUnique = (await client.execute("SELECT 1 FROM sqlite_master WHERE type = 'index' AND name = 'student_mobile_no_unique'")).rows.length > 0;
    if (!hasUnique) {
      const dupes = await client.execute(
        "SELECT mobile_no, group_concat(student_id) AS students FROM student WHERE mobile_no IS NOT NULL GROUP BY mobile_no HAVING count(*) > 1",
      );
      if (dupes.rows.length > 0) {
        const list = dupes.rows.map((r) => `${String(r.mobile_no)} (${String(r.students)})`).join("; ");
        throw new Error(`These mobile numbers are used by more than one student: ${list}. Correct them, then run the update again.`);
      }
      await client.execute("CREATE UNIQUE INDEX `student_mobile_no_unique` ON `student` (`mobile_no`)");
      changed.push("student.mobile_no unique");
    }

    // The original hostels: write their wings, floors and numbering into the database (only the values still empty).
    for (const h of originalHostelRows()) {
      const res = await client.execute({
        sql:
          "UPDATE `hostel` SET `wings` = COALESCE(`wings`, ?), `rooms_start_at` = COALESCE(`rooms_start_at`, ?), `shared_slots` = COALESCE(`shared_slots`, ?) " +
          "WHERE `hostel_id` = ? AND (`wings` IS NULL OR `rooms_start_at` IS NULL OR `shared_slots` IS NULL)",
        args: [h.wings, h.roomsStartAt, h.sharedSlots ? 1 : 0, h.hostelId],
      });
      if (res.rowsAffected > 0 && !changed.includes("hostel.wings")) changed.push("hostel.wings");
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
