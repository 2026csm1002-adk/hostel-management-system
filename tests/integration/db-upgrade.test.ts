// The database update: an OLD database (made by db:push or by migrations 0000/0001, with real rows in it) is brought
// up to date without losing data, and a second run changes nothing.
import { createClient } from "@libsql/client";
import { describe, expect, it } from "vitest";
import { upgradeDatabase } from "@/server/db/upgrade";
import { createTestDatabase } from "../setup-test-db";

const OLD_SCHEMA = [
  "CREATE TABLE hostel (hostel_id text PRIMARY KEY NOT NULL, name text NOT NULL, type text NOT NULL)",
  `CREATE TABLE student (student_id text PRIMARY KEY NOT NULL, full_name text NOT NULL, google_email text NOT NULL, hostel_id text NOT NULL,
     wing text NOT NULL, room_no text NOT NULL, course text NOT NULL, batch text NOT NULL)`,
  "CREATE TABLE staff_user (staff_id text PRIMARY KEY NOT NULL, full_name text NOT NULL, google_email text NOT NULL, role text NOT NULL, hostel_id text)",
  "CREATE TABLE attachment (attachment_id text PRIMARY KEY NOT NULL, storage_file_id text NOT NULL, file_name text NOT NULL, uploaded_at text NOT NULL)",
  `CREATE TABLE complaint (complaint_id text PRIMARY KEY NOT NULL, student_id text NOT NULL, category text NOT NULL, description text NOT NULL,
     status text NOT NULL, created_at text NOT NULL, resolved_at text, reregistered_from text,
     FOREIGN KEY (student_id) REFERENCES student(student_id), FOREIGN KEY (reregistered_from) REFERENCES complaint(complaint_id),
     CONSTRAINT complaint_status_check CHECK(status IN ('Open', 'InProgress', 'Resolved')))`,
  `CREATE TABLE swap_request (swap_id text PRIMARY KEY NOT NULL, student_id text NOT NULL, reason text NOT NULL, attachment_id text,
     status text NOT NULL, assigned_room text, caretaker_id text, warden_id text, warden_comment text, created_at text NOT NULL,
     FOREIGN KEY (student_id) REFERENCES student(student_id),
     CONSTRAINT swap_status_check CHECK(status IN ('Pending', 'Forwarded', 'Accepted', 'AwaitingRoom', 'RoomAssigned', 'Rejected', 'Waiting')))`,
];

async function oldDatabase() {
  const client = createClient({ url: "file::memory:" });
  for (const sql of OLD_SCHEMA) await client.execute(sql);
  await client.execute("INSERT INTO hostel VALUES ('satluj', 'Satluj', 'Boys')");
  await client.execute("INSERT INTO student VALUES ('s1', 'A', 'a@x', 'satluj', 'SE', '207', 'MTech', '2026')");
  await client.execute("INSERT INTO complaint VALUES ('c1', 's1', 'Plumbing', 'leak', 'Open', '2026-11-01', NULL, NULL)");
  await client.execute("INSERT INTO complaint VALUES ('c2', 's1', 'Plumbing', 'leak again', 'Open', '2026-11-01', NULL, 'c1')");
  await client.execute("INSERT INTO swap_request VALUES ('w1', 's1', 'Need a quieter room', NULL, 'RoomAssigned', '305', NULL, NULL, 'a note', '2026-11-01')");
  return client;
}

const columns = async (c: ReturnType<typeof createClient>, t: string) =>
  (await c.execute(`PRAGMA table_info(${t})`)).rows.map((r) => String(r.name)).sort();

describe("Database update (npm run db:update)", () => {
  it("adds the new columns and statuses, keeps every row, and matches a database built from the migrations", async () => {
    const old = await oldDatabase();
    const report = await upgradeDatabase(old);
    expect(report.changed.sort()).toEqual([
      "complaint",
      "hostel.rooms_start_at",
      "hostel.shared_slots",
      "hostel.wings",
      "hostel_room_range",
      "profile_edit_window",
      "slot_schedule_day",
      "slot_schedule_default",
      "staff_user.wing",
      "student.mobile_no",
      "student.mobile_no unique",
      "swap_request",
      "swap_request.assigned_wing",
      "swap_setting",
    ]);

    // data kept
    expect((await old.execute("SELECT status, reregistered_from FROM complaint ORDER BY complaint_id")).rows.map((r) => [r.status, r.reregistered_from]))
      .toEqual([["Open", null], ["Open", "c1"]]);
    expect((await old.execute("SELECT status, assigned_room, warden_comment FROM swap_request")).rows[0])
      .toMatchObject({ status: "RoomAssigned", assigned_room: "305", warden_comment: "a note" });

    // the new values are now allowed
    await old.execute("UPDATE complaint SET status = 'Cancelled', cancelled_at = '2026-11-02' WHERE complaint_id = 'c2'");
    for (const status of ["Cancelled", "RoomAccepted", "RoomDeclined"]) {
      await old.execute({ sql: "UPDATE swap_request SET status = ?, room_response_reason = 'because'", args: [status] });
    }
    await expect(old.execute("UPDATE swap_request SET status = 'Nonsense'")).rejects.toThrow(/CHECK/i);

    // same columns as a database built from ./drizzle (so schema.ts, the migration and the upgrade cannot drift apart)
    const { client: fresh } = await createTestDatabase();
    for (const t of ["complaint", "swap_request", "student"]) expect(await columns(old, t)).toEqual(await columns(fresh, t));
  });

  it("adds cleaning_booking.feedback and feedback_at to an existing table and keeps the rows", async () => {
    const old = await oldDatabase();
    await old.execute(`CREATE TABLE cleaning_booking (booking_id text PRIMARY KEY NOT NULL, student_id text NOT NULL, hostel_id text NOT NULL,
      floor integer NOT NULL, room_no text NOT NULL, booking_date text NOT NULL, slot_start text NOT NULL, seat integer NOT NULL, status text NOT NULL)`);
    await old.execute("INSERT INTO cleaning_booking VALUES ('b1', 's1', 'satluj', 1, '207', '2026-11-01', '09:00', 1, 'Done')");

    const report = await upgradeDatabase(old);
    expect(report.changed).toEqual(expect.arrayContaining(["cleaning_booking.feedback", "cleaning_booking.feedback_at"]));
    expect(await columns(old, "cleaning_booking")).toEqual(expect.arrayContaining(["feedback", "feedback_at"]));
    expect((await old.execute("SELECT booking_id, feedback FROM cleaning_booking")).rows[0]).toMatchObject({ booking_id: "b1", feedback: null });
    expect((await upgradeDatabase(old)).changed).toEqual([]); // the second run changes nothing
  });

  it("stops without deleting anything when two students already share a mobile number", async () => {
    const old = await oldDatabase();
    await old.execute("ALTER TABLE student ADD mobile_no text");
    await old.execute("INSERT INTO student VALUES ('s2', 'Other', 'o@x.in', 'satluj', 'SE', '102', 'MTech', '2026', '9876543210')");
    await old.execute("UPDATE student SET mobile_no = '9876543210' WHERE student_id = 's1'");
    await expect(upgradeDatabase(old)).rejects.toThrow(/more than one student: 9876543210/);
    expect(Number((await old.execute("SELECT count(*) AS n FROM student")).rows[0].n)).toBe(2); // nothing was deleted
  });

  it("can be run again: the second run changes nothing", async () => {
    const old = await oldDatabase();
    await upgradeDatabase(old);
    expect((await upgradeDatabase(old)).changed).toEqual([]);
  });

  it("a database that is already current is left alone", async () => {
    const { client } = await createTestDatabase();
    expect((await upgradeDatabase(client)).changed).toEqual([]);
  });

  it("the foreign keys are switched back on afterwards", async () => {
    const old = await oldDatabase();
    await upgradeDatabase(old);
    expect(Number((await old.execute("PRAGMA foreign_keys")).rows[0].foreign_keys)).toBe(1);
  });
});
