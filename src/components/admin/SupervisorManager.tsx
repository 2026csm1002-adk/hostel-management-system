"use client";

import { useState } from "react";
import { apiFetch, errorMessage, sendJson } from "@/lib/api-client";
import { useApi } from "@/components/shared/useApi";
import type { AdminPerson } from "@/types/admin";
import { dangerButton, Notice, PersonFields, primaryButton, secondaryButton, type PersonDraft } from "./fields";

function SupervisorRow({ person, onChanged }: { person: AdminPerson; onChanged: () => void }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<PersonDraft>({ fullName: person.fullName, email: person.email });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function run(work: () => Promise<unknown>, after?: () => void) {
    setBusy(true);
    setError(null);
    try {
      await work();
      after?.();
      onChanged();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  const save = () => run(() => sendJson(`/api/admin/staff/${person.id}`, draft, "PATCH"), () => setEditing(false));
  const remove = () => {
    if (!window.confirm(`Remove ${person.fullName} as supervisor? They will lose access.`)) return;
    return run(() => apiFetch(`/api/admin/staff/${person.id}`, { method: "DELETE" }));
  };

  return (
    <li className="border-t border-line py-3 first:border-t-0">
      {editing ? (
        <div className="space-y-3">
          <PersonFields value={draft} onChange={setDraft} />
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" className={primaryButton} disabled={busy} onClick={save}>
              {busy ? "Saving…" : "Save"}
            </button>
            <button type="button" className={secondaryButton} disabled={busy} onClick={() => { setEditing(false); setDraft({ fullName: person.fullName, email: person.email }); setError(null); }}>
              Cancel
            </button>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="text-[13.5px]">
            <span className="font-semibold">{person.fullName}</span> <span className="text-ink-soft">· {person.email}</span>
          </div>
          <div className="flex gap-2">
            <button type="button" className={secondaryButton} onClick={() => setEditing(true)}>
              Edit
            </button>
            <button type="button" className={dangerButton} disabled={busy} onClick={remove}>
              Remove
            </button>
          </div>
        </div>
      )}
      {error && <div className="mt-2"><Notice ok={false}>{error}</Notice></div>}
    </li>
  );
}

export function SupervisorManager() {
  const { data, error, loading, reload } = useApi<{ supervisors: AdminPerson[] }>("/api/admin/supervisors");
  const [draft, setDraft] = useState<PersonDraft>({ fullName: "", email: "" });
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  async function add() {
    setBusy(true);
    setMessage(null);
    try {
      await sendJson("/api/admin/supervisors", draft);
      setDraft({ fullName: "", email: "" });
      setMessage({ ok: true, text: "Supervisor added." });
      reload();
    } catch (e) {
      setMessage({ ok: false, text: errorMessage(e) });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="rounded-[3px] border border-line-strong bg-white p-[18px]">
        <h3 className="mb-1 text-base font-semibold">Add a supervisor</h3>
        <p className="mb-3.5 text-xs text-ink-soft">A supervisor is common for all hostels: they see the cleaning schedule of every hostel.</p>
        <PersonFields value={draft} onChange={setDraft} />
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <button type="button" className={primaryButton} disabled={busy} onClick={add}>
            {busy ? "Adding…" : "Add supervisor"}
          </button>
          {message && <Notice ok={message.ok}>{message.text}</Notice>}
        </div>
      </div>

      <div className="rounded-[3px] border border-line bg-white p-[18px]">
        <h3 className="mb-2 text-base font-semibold">Supervisors</h3>
        {loading && !data && <p className="text-sm text-ink-soft">Loading supervisors…</p>}
        {error && <Notice ok={false}>{error}</Notice>}
        {data && data.supervisors.length === 0 && <p className="text-sm text-ink-soft">No supervisor yet.</p>}
        <ul>{data?.supervisors.map((s) => <SupervisorRow key={s.id} person={s} onChanged={reload} />)}</ul>
      </div>
    </div>
  );
}
