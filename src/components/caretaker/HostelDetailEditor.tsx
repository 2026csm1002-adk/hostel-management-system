"use client";

import { useState } from "react";
import { apiFetch, errorMessage } from "@/lib/api-client";
import { useApi } from "@/components/shared/useApi";
import type { HostelDetailDTO } from "@/types/hostel-detail";

const inputClass = "w-full rounded-[3px] border border-line-strong bg-white px-[11px] py-[9px]";

type Draft = { roomStart: string; roomEnd: string; notForStudents: string };
const keyOf = (wing: string, floor: number) => `${wing}|${floor}`;

function draftsOf(detail: HostelDetailDTO): Record<string, Draft> {
  const drafts: Record<string, Draft> = {};
  for (const w of detail.wings) {
    for (const f of w.floors) drafts[keyOf(w.wing, f.floor)] = { roomStart: f.roomStart, roomEnd: f.roomEnd, notForStudents: f.notForStudents };
  }
  return drafts;
}

function Editor({ detail }: { detail: HostelDetailDTO }) {
  const [saved, setSaved] = useState(detail);
  const [drafts, setDrafts] = useState(() => draftsOf(detail));
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  const set = (wing: string, floor: number, patch: Partial<Draft>) =>
    setDrafts((d) => ({ ...d, [keyOf(wing, floor)]: { ...d[keyOf(wing, floor)], ...patch } }));

  async function save() {
    setBusy(true);
    setMessage(null);
    try {
      const floors = saved.wings.flatMap((w) =>
        w.floors.map((f) => ({ wing: w.wing, floor: f.floor, ...drafts[keyOf(w.wing, f.floor)] })),
      );
      const data = await apiFetch<{ detail: HostelDetailDTO }>("/api/caretaker/hostel-detail", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ floors }),
      });
      setSaved(data.detail);
      setDrafts(draftsOf(data.detail)); // the saved values, written the same way everywhere (007, 105 ...)
      setMessage({ ok: true, text: "Hostel detail saved." });
    } catch (e) {
      setMessage({ ok: false, text: errorMessage(e) });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div>
      <p className="mb-1 text-[13.5px]">
        Set the first and last room number of every wing and floor of <strong>{saved.hostelName}</strong>. A student who
        types a room outside it gets an error. {saved.roomHint}
      </p>
      <p className="mb-5 text-xs text-ink-soft">
        Leave a floor empty for no limit. In &quot;Rooms not for students&quot; write the room numbers separated by commas
        (for example 205, 211): students cannot choose them.
      </p>

      <div className="space-y-5">
        {saved.wings.map((w) => (
          <section key={w.wing} className="rounded-[3px] border border-line bg-white p-[18px]">
            <h3 className="mb-3 text-base font-semibold">Wing {w.wing}</h3>
            <div className="hidden gap-3 pb-1.5 text-[12.5px] font-semibold sm:grid sm:grid-cols-[120px_110px_110px_1fr]">
              <span>Floor</span>
              <span>Room number start</span>
              <span>Room number end</span>
              <span>Rooms not for students</span>
            </div>
            <div className="space-y-2.5">
              {w.floors.map((f) => {
                const d = drafts[keyOf(w.wing, f.floor)];
                const label = `Wing ${w.wing}, ${f.label}`;
                return (
                  <div key={f.floor} className="grid items-center gap-2 sm:grid-cols-[120px_110px_110px_1fr] sm:gap-3">
                    <span className="text-[13px] font-semibold">{f.label}</span>
                    <input aria-label={`${label}: room number start`} className={inputClass} inputMode="numeric" placeholder="Start" value={d.roomStart} onChange={(e) => set(w.wing, f.floor, { roomStart: e.target.value })} />
                    <input aria-label={`${label}: room number end`} className={inputClass} inputMode="numeric" placeholder="End" value={d.roomEnd} onChange={(e) => set(w.wing, f.floor, { roomEnd: e.target.value })} />
                    <input aria-label={`${label}: rooms not for students`} className={inputClass} placeholder="e.g. 205, 211" value={d.notForStudents} onChange={(e) => set(w.wing, f.floor, { notForStudents: e.target.value })} />
                  </div>
                );
              })}
            </div>
          </section>
        ))}
      </div>

      <div className="mt-5 flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={save}
          disabled={busy}
          className="rounded-[3px] bg-ink px-[18px] py-2.5 font-display text-[13.5px] font-semibold text-white hover:opacity-90 disabled:opacity-50"
        >
          {busy ? "Saving…" : "Save hostel detail"}
        </button>
        {message && (
          <span role={message.ok ? "status" : "alert"} className={"text-[13px] " + (message.ok ? "text-green" : "text-brick")}>
            {message.text}
          </span>
        )}
      </div>
    </div>
  );
}

export function HostelDetailEditor() {
  const { data, error, loading } = useApi<{ detail: HostelDetailDTO }>("/api/caretaker/hostel-detail");
  if (loading && !data) return <p className="text-sm text-ink-soft">Loading hostel detail…</p>;
  if (error) return <p className="text-sm text-brick">{error}</p>;
  if (!data) return null;
  return <Editor detail={data.detail} />;
}
