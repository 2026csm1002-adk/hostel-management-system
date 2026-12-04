"use client";

import { useState } from "react";
import { apiFetch, errorMessage } from "@/lib/api-client";
import { useApi } from "@/components/shared/useApi";
import type { AdminHostelDTO, AdminPerson } from "@/types/admin";
import {
  dangerButton,
  Field,
  inputClass,
  Notice,
  personPayload,
  PersonFields,
  primaryButton,
  secondaryButton,
  type PersonDraft,
} from "./fields";

type WingDraft = { code: string; floors: string };

const emptyPerson: PersonDraft = { fullName: "", email: "" };
const draftOf = (p: AdminPerson | null): PersonDraft => (p ? { fullName: p.fullName, email: p.email } : emptyPerson);

function HostelForm({
  hostel,
  onSaved,
  onCancel,
}: {
  hostel: AdminHostelDTO | null; // null = add a new hostel
  onSaved: () => void;
  onCancel: () => void;
}) {
  const [name, setName] = useState(hostel?.name ?? "");
  const [type, setType] = useState<string>(hostel?.type ?? "");
  const [sharedSlots, setSharedSlots] = useState(hostel?.sharedSlots ?? false);
  const [wings, setWings] = useState<WingDraft[]>(
    hostel?.wings.length ? hostel.wings.map((w) => ({ code: w.code, floors: String(w.floors) })) : [{ code: "", floors: "4" }],
  );
  const [warden, setWarden] = useState<PersonDraft>(draftOf(hostel?.warden ?? null));
  const [caretaker, setCaretaker] = useState<PersonDraft>(draftOf(hostel?.caretaker ?? null));
  // Optional: a separate caretaker for each wing (wing code -> person).
  const [wingCaretakers, setWingCaretakers] = useState<Record<string, PersonDraft>>(
    Object.fromEntries((hostel?.wingCaretakers ?? []).map((c) => [c.wing, draftOf(c)])),
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const setWing = (i: number, patch: Partial<WingDraft>) =>
    setWings((list) => list.map((w, n) => (n === i ? { ...w, ...patch } : w)));

  async function save() {
    setBusy(true);
    setError(null);
    try {
      const body = {
        name,
        type,
        sharedSlots,
        wings: wings.map((w) => ({ code: w.code, floors: w.floors.trim() === "" ? NaN : Number(w.floors) })),
        warden: personPayload(warden),
        caretaker: personPayload(caretaker),
        // The full set of wing caretakers; a wing left empty has none (an existing one is removed).
        wingCaretakers: wings
          .map((w) => ({ wing: w.code.trim().toUpperCase(), person: personPayload(wingCaretakers[w.code.trim().toUpperCase()] ?? emptyPerson) }))
          .filter((c) => c.wing && c.person)
          .map((c) => ({ wing: c.wing, ...c.person! })),
      };
      // NaN cannot travel as JSON; send null so the server says "Enter the number of floors".
      const json = JSON.stringify(body, (_k, v) => (typeof v === "number" && Number.isNaN(v) ? null : v));
      await apiFetch(hostel ? `/api/admin/hostels/${hostel.id}` : "/api/admin/hostels", {
        method: hostel ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: json,
      });
      onSaved();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mb-6 rounded-[3px] border border-line-strong bg-white p-[18px]">
      <h3 className="mb-3.5 text-base font-semibold">{hostel ? `Edit ${hostel.name}` : "Add a hostel"}</h3>

      <div className="grid gap-x-4 gap-y-3.5 sm:grid-cols-2">
        <Field label="Hostel name">
          <input className={inputClass} value={name} placeholder="e.g. Satluj" onChange={(e) => setName(e.target.value)} />
        </Field>
        <Field label="Type">
          <select className={inputClass} value={type} onChange={(e) => setType(e.target.value)}>
            <option value="">Select type</option>
            <option value="Boys">Boys</option>
            <option value="Girls">Girls</option>
          </select>
        </Field>
        <div className="flex items-end pb-2">
          <label className="flex items-center gap-2 text-[13px]">
            <input type="checkbox" checked={sharedSlots} onChange={(e) => setSharedSlots(e.target.checked)} />
            All wings share one cleaning slot list
          </label>
        </div>
      </div>

      <fieldset className="mt-5">
        <legend className="mb-1 text-[13px] font-semibold">Wings and floors</legend>
        <p className="mb-2.5 text-xs text-ink-soft">Floors include the ground floor: 4 means ground, 1st, 2nd and 3rd.</p>
        <div className="space-y-2">
          {wings.map((w, i) => (
            <div key={i} className="flex flex-wrap items-center gap-2">
              <input
                aria-label={`Wing ${i + 1} name`}
                className={`${inputClass} !w-28 uppercase`}
                value={w.code}
                placeholder="Wing, e.g. SE"
                onChange={(e) => setWing(i, { code: e.target.value })}
              />
              <input
                aria-label={`Wing ${i + 1} floors`}
                className={`${inputClass} !w-24`}
                type="number"
                min={1}
                max={30}
                value={w.floors}
                placeholder="Floors"
                onChange={(e) => setWing(i, { floors: e.target.value })}
              />
              <span className="text-xs text-ink-soft">floors</span>
              <button
                type="button"
                className={secondaryButton}
                disabled={wings.length === 1}
                onClick={() => setWings((list) => list.filter((_, n) => n !== i))}
              >
                Remove
              </button>
            </div>
          ))}
        </div>
        <button type="button" className={`${secondaryButton} mt-2.5`} onClick={() => setWings((l) => [...l, { code: "", floors: "4" }])}>
          + Add wing
        </button>
      </fieldset>

      <fieldset className="mt-5">
        <legend className="mb-2 text-[13px] font-semibold">Warden</legend>
        <PersonFields value={warden} onChange={setWarden} />
      </fieldset>
      <fieldset className="mt-5">
        <legend className="mb-2 text-[13px] font-semibold">Caretaker</legend>
        <PersonFields value={caretaker} onChange={setCaretaker} />
      </fieldset>
      <fieldset className="mt-5">
        <legend className="mb-1 text-[13px] font-semibold">Caretaker of one wing (optional)</legend>
        <p className="mb-2.5 text-xs text-ink-soft">
          Use this when each wing has its own caretaker. That caretaker sees only the students and requests of their wing. The same
          person can also be warden or caretaker of another hostel: they then choose which post to continue as after login.
        </p>
        {wings
          .map((w) => w.code.trim().toUpperCase())
          .filter((code, i, all) => code && all.indexOf(code) === i)
          .map((code) => (
            <div key={code} className="mb-3">
              <div className="mb-1 font-mono text-xs text-ink-soft">Wing {code}</div>
              <PersonFields value={wingCaretakers[code] ?? emptyPerson} onChange={(v) => setWingCaretakers((m) => ({ ...m, [code]: v }))} />
            </div>
          ))}
      </fieldset>
      <p className="mt-2 text-xs text-ink-soft">
        Leave a person empty to add them later. Changing the name or email of an existing warden or caretaker updates that same
        person (use it to hand the post to someone new).
      </p>

      <div className="mt-5 flex flex-wrap items-center gap-3">
        <button type="button" className={primaryButton} disabled={busy} onClick={save}>
          {busy ? "Saving…" : hostel ? "Save changes" : "Add hostel"}
        </button>
        <button type="button" className={secondaryButton} disabled={busy} onClick={onCancel}>
          Cancel
        </button>
        {error && <Notice ok={false}>{error}</Notice>}
      </div>
    </div>
  );
}

function PostRow({ label, person, onRemoved, onError }: { label: string; person: AdminPerson | null; onRemoved: () => void; onError: (m: string) => void }) {
  const [busy, setBusy] = useState(false);

  async function remove() {
    if (!person || !window.confirm(`Remove ${person.fullName} as ${label.toLowerCase()}? They will lose access.`)) return;
    setBusy(true);
    try {
      await apiFetch(`/api/admin/staff/${person.id}`, { method: "DELETE" });
      onRemoved();
    } catch (e) {
      onError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line py-2.5 text-[13px]">
      <div>
        <span className="mr-2 font-semibold">{label}</span>
        {person ? (
          <>
            {person.fullName} <span className="text-ink-soft">· {person.email}</span>
          </>
        ) : (
          <span className="text-amber">Not assigned yet</span>
        )}
      </div>
      {person && (
        <button type="button" className={dangerButton} disabled={busy} onClick={remove}>
          Remove
        </button>
      )}
    </div>
  );
}

export function HostelManager() {
  const { data, error, loading, reload } = useApi<{ hostels: AdminHostelDTO[] }>("/api/admin/hostels");
  const [editing, setEditing] = useState<AdminHostelDTO | "new" | null>(null);
  const [rowError, setRowError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  async function removeHostel(h: AdminHostelDTO) {
    const students =
      h.studentCount > 0
        ? `${h.studentCount} student profile${h.studentCount === 1 ? "" : "s"} of this hostel will be deleted (hostel details, cleaning bookings, complaints and swap requests), and each student will have to choose a hostel again. `
        : "";
    if (!window.confirm(`Remove ${h.name}? ${students}Its warden and caretaker accounts will also be deleted. This cannot be undone.`)) return;
    setRowError(null);
    setNotice(null);
    try {
      const r = await apiFetch<{ students: number }>(`/api/admin/hostels/${h.id}`, { method: "DELETE" });
      if (editing !== null && editing !== "new" && editing.id === h.id) setEditing(null);
      setNotice(`${h.name} removed. ${r.students} student profile${r.students === 1 ? "" : "s"} cleared.`);
      reload();
    } catch (e) {
      setRowError(errorMessage(e));
    }
  }

  function done() {
    setEditing(null);
    setRowError(null);
    reload();
  }

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <h3 className="text-lg font-semibold">Hostels</h3>
        {editing === null && (
          <button type="button" className={primaryButton} onClick={() => setEditing("new")}>
            + Add hostel
          </button>
        )}
      </div>

      {editing !== null && (
        <HostelForm key={editing === "new" ? "new" : editing.id} hostel={editing === "new" ? null : editing} onSaved={done} onCancel={() => setEditing(null)} />
      )}
      {rowError && <div className="mb-3"><Notice ok={false}>{rowError}</Notice></div>}
      {notice && <div className="mb-3"><Notice ok>{notice}</Notice></div>}

      {loading && !data && <p className="text-sm text-ink-soft">Loading hostels…</p>}
      {error && <Notice ok={false}>{error}</Notice>}

      <div className="grid gap-4 lg:grid-cols-2">
        {data?.hostels.map((h) => (
          <section key={h.id} className="rounded-[3px] border border-line bg-white p-[18px]">
            <div className="mb-2 flex items-start justify-between gap-3">
              <div>
                <h4 className="text-base font-semibold">{h.name}</h4>
                <span className="font-mono text-xs text-ink-soft">{h.type} hostel</span>
              </div>
              <div className="flex gap-2">
                <button type="button" className={secondaryButton} onClick={() => { setRowError(null); setNotice(null); setEditing(h); window.scrollTo({ top: 0, behavior: "smooth" }); }}>
                  Edit
                </button>
                <button type="button" className={dangerButton} onClick={() => removeHostel(h)}>
                  Remove hostel
                </button>
              </div>
            </div>
            <p className="mb-3 text-[13px] text-ink-soft">
              {h.wings.map((w) => `${w.code} · ${w.floors} floor${w.floors === 1 ? "" : "s"}`).join("   |   ")}
              {h.sharedSlots && " — shared cleaning slots"}
              {` — ${h.studentCount} student${h.studentCount === 1 ? "" : "s"}`}
            </p>
            <PostRow label="Warden" person={h.warden} onRemoved={done} onError={setRowError} />
            <PostRow label="Caretaker" person={h.caretaker} onRemoved={done} onError={setRowError} />
            {h.wingCaretakers.map((c) => (
              <PostRow key={c.id} label={`Caretaker · wing ${c.wing}`} person={c} onRemoved={done} onError={setRowError} />
            ))}
          </section>
        ))}
      </div>
    </div>
  );
}
