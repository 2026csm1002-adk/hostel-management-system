# `drizzle/`

> Auto-generated database migration files.

| Layer | Owner |
|---|---|
| Database | Aditya |

## What this folder is for

When the table definitions in `src/server/db/schema.ts` change, Drizzle Kit writes the matching SQL here. Each migration is a small step that moves the database from one version of the tables to the next.

## Rules for this folder

- Never edit these files by hand.
- Always commit them to Git so everyone (and the production database) gets the same tables.
- Workflow: change `schema.ts` -> `npm run db:generate` -> read the generated SQL -> `npm run db:push` (or apply the migration).

## Files that go in this folder

### `0000_xxxx.sql, 0001_xxxx.sql, ...`

**What it does:** One SQL file per schema change, numbered in order. Created by `npm run db:generate`.

**Called by:** Drizzle Kit when updating a database.


### `meta/ (folder)`

**What it does:** Drizzle's own bookkeeping: `_journal.json` (list of migrations) and snapshots of the schema. Created automatically.

**Called by:** Drizzle Kit only.

## Updating a database that already exists

Run `npm run db:update`. It looks at the real database and only does what is missing (new columns, the wider status checks), and keeps every row. It works for a database made by `db:push`, by the migrations, or one that was half updated, and it is safe to run twice.

Do not use `db:push` for this change: SQLite has to rebuild `complaint` and `swap_request` to widen their status checks, and the SQL that drizzle-kit writes for that copies the new columns out of the old table (`no such column: cancelled_at`).

`0002_cancellations.sql` was corrected by hand for the same reason (its `INSERT ... SELECT` lists only columns the old tables have). It covers the cancel feature and the accept / reject room step, plus `student.mobile_no` and `swap_request.caretaker_comment`, which were in `schema.ts` but in no migration.
