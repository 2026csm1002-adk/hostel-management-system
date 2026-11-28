"use client";

import { useState } from "react";
import { useApi } from "@/components/shared/useApi";
import { useHostels } from "@/components/shared/useHostels";
import { errorMessage, sendJson } from "@/lib/api-client";
import { sameSlots } from "@/lib/slot-schedule";
import type { CatalogHostel } from "@/lib/hostel-catalog";
import type { SlotBookingsAffected, SlotOption, SlotPlanDTO } from "@/types/slot-plan";

const buttonClass =
  "rounded-[3px] border border-line-strong bg-white px-3 py-[7px] text-[12.5px] font-semibold hover:border-ink disabled:opacity-50";
const primaryClass =
  "rounded-[3px] border border-ink bg-ink px-3 py-[7px] text-[12.5px] font-semibold text-white hover:opacity-90 disabled:opacity-50";

/** One checkbox chip per slot. `value` is the list of open slots. */
function SlotChecks({ options, value, onChange, disabled }: { options: SlotOption[]; value: string[]; onChange: (v: string[]) => void; disabled?: boolean }) {
  const toggle = (slot: string) => onChange(value.includes(slot) ? value.filter((s) => s !== slot) : [...value, slot]);
  return (
    <div className="flex flex-wrap gap-2">
      {options.map((o) => {
        const on = value.includes(o.slotStart);
        return (
          <label
            key={o.slotStart}
            className={
              "flex cursor-pointer items-center gap-2 rounded-[3px] border px-2.5 py-1.5 font-mono text-xs font-semibold " +
              (on ? "border-indigo bg-indigo-soft text-indigo" : "border-line-strong bg-white text-ink-soft") +
              (disabled ? " opacity-60" : "")
            }
          >
            <input type="checkbox" checked={on} disabled={disabled} onChange={() => toggle(o.slotStart)} className="accent-[#3B4C86]" />
            {o.label}
          </label>
        );
      })}
    </div>
  );
}

type Save = (body: Record<string, unknown>) => Promise<boolean>;

function DefaultCard({ plan, save, busy }: { plan: SlotPlanDTO; save: Save; busy: boolean }) {
  const [slots, setSlots] = useState(plan.defaultSlots);
  const [all, setAll] = useState(false);
  const changed = !sameSlots([...slots].sort(), [...plan.defaultSlots].sort());

  return (
    <section className="mb-8 rounded-[3px] border border-line bg-white p-4">
      <h3 className="font-display text-base font-semibold">Default</h3>
      <p className="mb-3 mt-1 max-w-[70ch] text-[13px] text-ink-soft">
        The slots that are open <strong>every day</strong> for {plan.hostelName}. Students can book only these slots, unless you change a particular day below.
        {plan.defaultIsBuiltIn && " (Nothing saved yet: the usual 9–1 and 2–4 slots are open.)"}
      </p>
      <SlotChecks options={plan.options} value={slots} onChange={setSlots} disabled={busy} />
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <button type="button" disabled={busy || slots.length === 0 || (!changed && !all)} onClick={() => save({ scope: "default", slots, applyToAll: all })} className={primaryClass}>
          Save default
        </button>
        <label className="flex items-center gap-2 text-[13px]">
          <input type="checkbox" checked={all} onChange={(e) => setAll(e.target.checked)} className="accent-[#3B4C86]" />
          Apply to all hostels
        </label>
        {slots.length === 0 && <span className="text-[12.5px] text-brick">Keep at least one slot open.</span>}
      </div>
    </section>
  );
}

function DayCard({ day, plan, save, busy }: { day: SlotPlanDTO["days"][number]; plan: SlotPlanDTO; save: Save; busy: boolean }) {
  const [slots, setSlots] = useState(day.slots);
  const [all, setAll] = useState(false);
  const changed = !sameSlots([...slots].sort(), [...day.slots].sort());

  return (
    <div className="rounded-[3px] border border-line bg-white p-3.5">
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <h4 className="font-display text-[14px] font-semibold">{day.label}</h4>
        <span
          className={
            "rounded-[3px] border px-2 py-0.5 text-[11px] font-semibold " +
            (day.custom ? "border-amber/35 bg-amber-soft text-amber" : "border-line bg-paper text-ink-soft")
          }
        >
          {day.custom ? "Changed for this day" : "Follows the default"}
        </span>
        {day.slots.length === 0 && <span className="text-[11px] font-semibold text-brick">No cleaning this day</span>}
      </div>
      <SlotChecks options={plan.options} value={slots} onChange={setSlots} disabled={busy} />
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <button type="button" disabled={busy || !changed} onClick={() => save({ scope: "day", date: day.date, slots, applyToAll: all })} className={primaryClass}>
          Save this day
        </button>
        {day.custom && (
          <button type="button" disabled={busy} onClick={() => save({ scope: "day", date: day.date, slots: null, applyToAll: all })} className={buttonClass}>
            Use default
          </button>
        )}
        <label className="flex items-center gap-2 text-[13px]">
          <input type="checkbox" checked={all} onChange={(e) => setAll(e.target.checked)} className="accent-[#3B4C86]" />
          Apply to all hostels
        </label>
      </div>
    </div>
  );
}

function Planner({ hostels }: { hostels: CatalogHostel[] }) {
  const [hostelId, setHostelId] = useState(hostels[0]?.id ?? "");
  const { data, error, loading, reload } = useApi<{ plan: SlotPlanDTO }>(`/api/cleaning/slot-plan?hostelId=${hostelId}`);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const plan = data?.plan ?? null;

  const save: Save = async (body) => {
    setBusy(true);
    setMessage(null);
    try {
      let res = await sendJson<{ plan: SlotPlanDTO } | SlotBookingsAffected>("/api/cleaning/slot-plan", { hostelId, ...body }, "PUT");
      if ("needsConfirmation" in res) {
        // Students already booked a slot that is being closed: warn, and delete those bookings only after OK.
        const lines = res.affected.map((a) => `• ${a.hostelName}, ${a.dateLabel}, ${a.slotLabel}: ${a.count} booking(s)`).join("\n");
        const ok = window.confirm(
          `Students have already booked ${res.total === 1 ? "this slot" : "these slots"}:\n\n${lines}\n\n` +
            `If you continue, ${res.total === 1 ? "that booking is" : "those bookings are"} deleted and the slot is closed. Continue?`,
        );
        if (!ok) return false;
        res = await sendJson<{ plan: SlotPlanDTO } | SlotBookingsAffected>("/api/cleaning/slot-plan", { hostelId, ...body, confirmDeleteBookings: true }, "PUT");
      }
      setMessage({ ok: true, text: "Saved." });
      reload();
      return true;
    } catch (e) {
      setMessage({ ok: false, text: errorMessage(e) });
      return false;
    } finally {
      setBusy(false);
    }
  };

  // The cards keep a draft of the checkboxes; a new key (after a save or another hostel) starts them from the saved slots.
  const version = plan ? `${plan.hostelId}|${plan.defaultSlots.join()}|${plan.days.map((d) => `${d.date}:${d.custom}:${d.slots.join()}`).join(";")}` : "";

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <label className="text-[13px] font-semibold" htmlFor="slot-hostel">Hostel</label>
        <select
          id="slot-hostel"
          value={hostelId}
          onChange={(e) => {
            setHostelId(e.target.value);
            setMessage(null);
          }}
          className="rounded-[3px] border border-line-strong bg-white px-2.5 py-[7px] text-[13px]"
        >
          {hostels.map((h) => (
            <option key={h.id} value={h.id}>{h.name}</option>
          ))}
        </select>
      </div>

      {message && <p className={`mb-3 text-sm ${message.ok ? "text-green" : "text-brick"}`}>{message.text}</p>}
      {error && <p className="mb-3 text-sm text-brick">{error}</p>}
      {!plan && !error && <p className="text-sm text-ink-soft">Loading the schedule…</p>}

      {plan && plan.hostelId === hostelId && (
        <div key={version} className={loading ? "opacity-70" : ""}>
          <DefaultCard plan={plan} save={save} busy={busy} />
          <h3 className="font-display text-base font-semibold">Plan the next 7 days</h3>
          <p className="mb-3 mt-1 max-w-[70ch] text-[13px] text-ink-soft">
            Change the slots of one day only (for example a holiday). Every other day keeps following the default. If you close a slot that students already booked, you get a warning first, and the bookings in it are deleted when you continue.
          </p>
          <div className="grid gap-3 md:grid-cols-2">
            {plan.days.map((d) => (
              <DayCard key={d.date} day={d} plan={plan} save={save} busy={busy} />
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

export function SlotSchedule() {
  const { catalog, error } = useHostels();
  if (error) return <p className="text-sm text-brick">{error}</p>;
  if (!catalog) return <p className="text-sm text-ink-soft">Loading hostels…</p>;
  if (catalog.length === 0) return <p className="text-sm text-ink-soft">No hostels yet.</p>;
  return <Planner hostels={catalog} />;
}
