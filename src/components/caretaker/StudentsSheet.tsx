"use client";

import { useMemo, useState } from "react";
import { useApi } from "@/components/shared/useApi";
import { apiFetch, errorMessage, sendJson } from "@/lib/api-client";
import type { EditMode } from "@/lib/profile-edit";
import type { StudentSheetDTO, StudentSheetRow } from "@/types/students-sheet";

const inputClass = "rounded-[3px] border border-line-strong bg-white px-2.5 py-1.5 text-[13px]";
const btn = "rounded-[3px] border border-line-strong bg-white px-3 py-1.5 text-xs font-semibold hover:border-ink disabled:opacity-50";
const COLUMNS = ["Name", "Roll Number", "Email", "Batch", "Wing", "Room No", "Course", "Mobile number"];

const MODES: { value: EditMode; label: string; hint: string }[] = [
  { value: "closed", label: "Closed", hint: "Students cannot change anything. They must meet you." },
  { value: "all", label: "All students", hint: "Every student of your hostel can change their details." },
  { value: "batches", label: "Selected batches", hint: "Only the batches you tick can change their details." },
];

/** "Allow profile editing" switch: who may change their own mobile number, wing, hostel and course. */
function EditSwitch({ sheet, onSaved }: { sheet: StudentSheetDTO; onSaved: () => void }) {
  const [mode, setMode] = useState<EditMode>(sheet.editWindow.mode);
  const [batches, setBatches] = useState<string[]>(sheet.editWindow.batches);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  // Batches that are ticked but have no student today are still shown, so nothing silently disappears.
  const allBatches = [...new Set([...sheet.batches, ...batches])].sort();
  const toggle = (b: string) => setBatches((cur) => (cur.includes(b) ? cur.filter((x) => x !== b) : [...cur, b]));

  async function save() {
    setBusy(true);
    setMessage(null);
    try {
      await sendJson("/api/caretaker/students/edit-window", { mode, batches: mode === "batches" ? batches : [] }, "PUT");
      setMessage({ ok: true, text: "Saved. It applies to students at once." });
      onSaved();
    } catch (e) {
      setMessage({ ok: false, text: errorMessage(e) });
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="mb-5 rounded-[3px] border border-line bg-white p-4">
      <h3 className="mb-1 text-[15px]">Allow profile editing</h3>
      <p className="mb-3 text-xs text-ink-soft">
        When editing is open, a student can change their <strong>mobile number, wing, hostel and course</strong> on their own
        profile. The room number can never be changed there: a new room comes only from a room swap request. When editing is
        closed, students have to meet you, and you can change a student's wing, room number and mobile number with Edit in the table below.
      </p>
      <div className="flex flex-wrap gap-4">
        {MODES.map((m) => (
          <label key={m.value} className="flex max-w-[260px] cursor-pointer items-start gap-2 text-[13px]">
            <input type="radio" name="edit-mode" className="mt-1" checked={mode === m.value} onChange={() => setMode(m.value)} />
            <span>
              <span className="font-semibold">{m.label}</span>
              <span className="block text-xs text-ink-soft">{m.hint}</span>
            </span>
          </label>
        ))}
      </div>
      {mode === "batches" && (
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <span className="text-xs font-semibold">Batches:</span>
          {allBatches.length === 0 && <span className="text-xs text-ink-soft">No students yet.</span>}
          {allBatches.map((b) => (
            <label key={b} className="flex cursor-pointer items-center gap-1.5 text-[13px]">
              <input type="checkbox" checked={batches.includes(b)} onChange={() => toggle(b)} />
              {b}
            </label>
          ))}
        </div>
      )}
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <button type="button" className={btn} disabled={busy || (mode === "batches" && batches.length === 0)} onClick={save}>
          {busy ? "Saving…" : "Save"}
        </button>
        {mode === "batches" && batches.length === 0 && <span className="text-xs text-ink-soft">Tick at least one batch.</span>}
        {message && (
          <span role="status" className={"text-xs " + (message.ok ? "text-green" : "text-brick")}>
            {message.text}
          </span>
        )}
      </div>
    </section>
  );
}

/** One table row. "Edit" turns the wing, room number and mobile number into boxes; Save sends only what changed. */
function SheetRow({ row, wings, onSaved }: { row: StudentSheetRow; wings: string[]; onSaved: () => void }) {
  const [editing, setEditing] = useState(false);
  const [wing, setWing] = useState(row.wing);
  const [roomNo, setRoomNo] = useState(row.roomNo);
  const [mobileNo, setMobileNo] = useState(row.mobileNo);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [removeError, setRemoveError] = useState<string | null>(null);

  const changes = {
    ...(wing !== row.wing ? { wing } : {}),
    ...(roomNo.trim() !== row.roomNo ? { roomNo: roomNo.trim() } : {}),
    ...(mobileNo.trim() !== row.mobileNo ? { mobileNo: mobileNo.trim() } : {}),
  };
  const nothingChanged = Object.keys(changes).length === 0;

  function start() {
    setWing(row.wing);
    setRoomNo(row.roomNo);
    setMobileNo(row.mobileNo);
    setError(null);
    setEditing(true);
  }

  async function save() {
    setBusy(true);
    setError(null);
    try {
      await sendJson(`/api/caretaker/students/${encodeURIComponent(row.studentId)}`, changes, "PATCH");
      setEditing(false);
      onSaved();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    const ok = window.confirm(
      `Remove ${row.name} (${row.rollNo})?\n\n` +
        "All of this student's complaints, room swap requests and cleaning bookings will be deleted, and their hostel details " +
        "(hostel, wing, room, course, mobile number) will be cleared. The student will have to fill in all their hostel details again.\n\n" +
        "This cannot be undone.",
    );
    if (!ok) return;
    setBusy(true);
    setRemoveError(null);
    try {
      await apiFetch(`/api/caretaker/students/${encodeURIComponent(row.studentId)}`, { method: "DELETE" });
      onSaved();
    } catch (e) {
      setRemoveError(errorMessage(e));
      setBusy(false);
    }
  }

  const wingChoices = [...new Set([...wings, row.wing])];

  return (
    <tr className="border-b border-line align-top last:border-b-0">
      <td className="px-3 py-2 font-medium">{row.name}</td>
      <td className="px-3 py-2 font-mono">{row.rollNo}</td>
      <td className="break-all px-3 py-2">{row.email}</td>
      <td className="px-3 py-2">{row.batch}</td>
      <td className="px-3 py-2">
        {editing ? (
          <select aria-label={`Wing of ${row.name}`} className={inputClass} value={wing} onChange={(e) => setWing(e.target.value)}>
            {wingChoices.map((w) => (
              <option key={w} value={w}>{w}</option>
            ))}
          </select>
        ) : (
          row.wing
        )}
      </td>
      <td className="px-3 py-2">
        {editing ? (
          <input
            aria-label={`Room number of ${row.name}`}
            className={inputClass + " w-20 font-mono"}
            value={roomNo}
            maxLength={10}
            onChange={(e) => setRoomNo(e.target.value)}
          />
        ) : (
          row.roomNo
        )}
      </td>
      <td className="px-3 py-2">{row.course}</td>
      <td className="px-3 py-2">
        {editing ? (
          <span className="block">
            <input
              aria-label={`Mobile number of ${row.name}`}
              className={inputClass + " w-36 font-mono"}
              value={mobileNo}
              inputMode="numeric"
              onChange={(e) => setMobileNo(e.target.value)}
            />
            <span className="mt-2 flex items-center gap-1.5">
              <button type="button" className={btn} disabled={busy || nothingChanged || roomNo.trim() === "" || mobileNo.trim() === ""} onClick={save}>
                {busy ? "Saving…" : "Save"}
              </button>
              <button type="button" className={btn} disabled={busy} onClick={() => setEditing(false)}>
                Cancel
              </button>
            </span>
            {error && <span role="alert" className="mt-1 block max-w-[260px] text-xs text-brick">{error}</span>}
          </span>
        ) : (
          <span className="block">
            <span className="flex items-center gap-2">
              <span className="font-mono">{row.mobileNo || "—"}</span>
              <button type="button" className="text-xs font-semibold text-teal underline" disabled={busy} onClick={start}>
                Edit
              </button>
              <button type="button" className="text-xs font-semibold text-brick underline disabled:opacity-50" disabled={busy} onClick={remove}>
                {busy ? "Removing…" : "Remove"}
              </button>
            </span>
            {removeError && <span role="alert" className="mt-1 block max-w-[260px] text-xs text-brick">{removeError}</span>}
          </span>
        )}
      </td>
    </tr>
  );
}

export function StudentsSheet() {
  const { data, error, loading, reload } = useApi<{ sheet: StudentSheetDTO }>("/api/caretaker/students");
  const [query, setQuery] = useState("");
  const [batch, setBatch] = useState("All");
  const [wing, setWing] = useState("All");
  const sheet = data?.sheet ?? null;

  const wings = useMemo(() => [...new Set((sheet?.rows ?? []).map((r) => r.wing))].sort(), [sheet]);
  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (sheet?.rows ?? []).filter(
      (r) =>
        (batch === "All" || r.batch === batch) &&
        (wing === "All" || r.wing === wing) &&
        (q === "" || [r.name, r.rollNo, r.email, r.roomNo, r.mobileNo].some((v) => v.toLowerCase().includes(q))),
    );
  }, [sheet, query, batch, wing]);

  if (error) return <p className="text-sm text-brick">{error}</p>;
  if (!sheet) return <p className="text-sm text-ink-soft">Loading students…</p>;

  return (
    <div>
      <EditSwitch key={JSON.stringify(sheet.editWindow)} sheet={sheet} onSaved={reload} />

      <div className="mb-3 flex flex-wrap items-center gap-2">
        <h3 className="mr-2 text-[15px]">Students of {sheet.hostelName}</h3>
        <input
          aria-label="Search students"
          className={inputClass + " w-56"}
          placeholder="Search name, roll no, email, room, mobile"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <select aria-label="Batch" className={inputClass} value={batch} onChange={(e) => setBatch(e.target.value)}>
          <option value="All">All batches</option>
          {sheet.batches.map((b) => (
            <option key={b} value={b}>{b}</option>
          ))}
        </select>
        <select aria-label="Wing" className={inputClass} value={wing} onChange={(e) => setWing(e.target.value)}>
          <option value="All">All wings</option>
          {wings.map((w) => (
            <option key={w} value={w}>{w}</option>
          ))}
        </select>
        <span className="ml-auto font-mono text-xs text-ink-soft">
          {visible.length} of {sheet.rows.length} students
        </span>
      </div>

      <div className={"overflow-x-auto rounded-[3px] border border-line bg-white " + (loading ? "opacity-70" : "")}>
        <table className="w-full min-w-[900px] border-collapse text-left text-[13px]">
          <thead>
            <tr className="bg-paper">
              {COLUMNS.map((c) => (
                <th key={c} scope="col" className="whitespace-nowrap border-b border-line px-3 py-2 text-xs font-semibold">
                  {c}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {visible.length === 0 ? (
              <tr>
                <td colSpan={COLUMNS.length} className="px-3 py-6 text-center text-ink-soft">
                  {sheet.rows.length === 0 ? "No students have saved a profile in your hostel yet." : "No student matches this search."}
                </td>
              </tr>
            ) : (
              visible.map((r) => <SheetRow key={r.studentId} row={r} wings={sheet.wings} onSaved={reload} />)
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
