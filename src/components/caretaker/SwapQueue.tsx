"use client";

import { formatAssignedRoom } from "@/lib/assigned-room";
import { useState } from "react";
import { AssignRoomForm } from "@/components/caretaker/AssignRoomForm";
import { ForwardForm } from "@/components/caretaker/ForwardForm";
import { Ticket, daysAgo } from "@/components/shared/Ticket";
import { useApi } from "@/components/shared/useApi";
import { errorMessage, sendJson } from "@/lib/api-client";
import type { CaretakerSwapDTO, SwapSettingDTO } from "@/types/caretaker";
import type { HostelDetailDTO } from "@/types/hostel-detail";

const CARETAKER_CHANGED_EVENT = "caretaker:changed";
const btn = "rounded-[3px] border border-line-strong bg-white px-3 py-1.5 text-xs font-semibold hover:border-ink disabled:opacity-50";
const day = (iso: string) => new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short" });

// The filter chips group the statuses by who has to act next.
const GROUPS: Record<string, string[] | null> = {
  All: null,
  "To forward": ["Pending"],
  "With warden": ["Forwarded"],
  "Room to assign": ["Accepted", "AwaitingRoom", "Waiting"],
  "Student to answer": ["RoomAssigned"],
  Closed: ["Rejected", "RoomAccepted", "RoomDeclined"],
  Cancelled: ["Cancelled"],
};
const ORDER = ["Pending", "Accepted", "AwaitingRoom", "Forwarded", "Waiting", "RoomDeclined", "RoomAssigned", "RoomAccepted", "Rejected", "Cancelled"];
const NEEDS_ME = ["Pending", "Accepted", "AwaitingRoom", "Waiting"];

/** "New swap requests" switch: when off, a student who submits a new request gets a pop-up instead. */
function NewRequestsSwitch() {
  const { data, error, loading, reload } = useApi<{ setting: SwapSettingDTO }>("/api/caretaker/swap-setting");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const enabled = data?.setting.enabled ?? null;

  async function change(next: boolean) {
    setBusy(true);
    setMessage(null);
    try {
      await sendJson("/api/caretaker/swap-setting", { enabled: next }, "PUT");
      setMessage({ ok: true, text: next ? "New swap requests are now enabled." : "New swap requests are now disabled." });
      reload();
    } catch (e) {
      setMessage({ ok: false, text: errorMessage(e) });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mb-4 rounded-[3px] border border-line bg-white p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-[15px]">New swap requests</h3>
          <p className="mt-1 text-xs text-ink-soft">
            {enabled === false
              ? "Disabled. Students of your hostel get a pop-up asking them to contact you when they try to send a new request."
              : "Enabled. Students can send new room swap requests as usual."}{" "}
            Requests already in progress are not affected.
          </p>
        </div>
        <div className="flex items-center gap-3">
          {enabled !== null && (
            <span
              className={
                "rounded-full border px-2.5 py-0.5 font-mono text-[11px] font-semibold " +
                (enabled ? "border-green text-green" : "border-brick text-brick")
              }
            >
              {enabled ? "ENABLED" : "DISABLED"}
            </span>
          )}
          <button
            type="button"
            role="switch"
            aria-checked={enabled === true}
            aria-label="Allow new swap requests"
            disabled={busy || loading || enabled === null}
            onClick={() => change(!enabled)}
            className={
              "relative h-6 w-11 rounded-full border transition-colors disabled:opacity-50 " +
              (enabled ? "border-green bg-green" : "border-line-strong bg-paper")
            }
          >
            <span
              className={
                "absolute top-0.5 rounded-full bg-white shadow transition-all " + (enabled ? "left-[22px]" : "left-0.5")
              }
              style={{ height: 18, width: 18 }}
            />
          </button>
        </div>
      </div>
      {error && <p className="mt-2 text-xs text-brick">{error}</p>}
      {message && (
        <p role="status" className={"mt-2 text-xs " + (message.ok ? "text-green" : "text-brick")}>
          {message.text}
        </p>
      )}
    </div>
  );
}

export function SwapQueue() {
  const { data, error, loading, reload } = useApi<{ swaps: CaretakerSwapDTO[] }>("/api/swaps");
  // The wings of this caretaker's hostel come from the hostel record (the same list Hostel detail shows).
  const hostelData = useApi<{ detail: HostelDetailDTO }>("/api/caretaker/hostel-detail");
  const hostelWings = hostelData.data?.detail.wings.map((w) => w.wing) ?? [];
  const [filter, setFilter] = useState("All");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  async function act(id: string, path: string, body?: unknown) {
    setBusyId(id);
    setActionError(null);
    try {
      await sendJson(`/api/swaps/${id}/${path}`, body);
    } catch (e) {
      setActionError(errorMessage(e)); // the list may be out of date, so it is reloaded below either way
    } finally {
      setBusyId(null);
      refresh();
    }
  }

  function refresh() {
    reload();
    window.dispatchEvent(new Event(CARETAKER_CHANGED_EVENT)); // refresh the numbers on the tabs
  }

  /** For the "Mark waiting" box: it shows the error itself, so this one throws it. */
  async function sendMessage(id: string, path: string, body: unknown) {
    try {
      await sendJson(`/api/swaps/${id}/${path}`, body);
    } finally {
      refresh();
    }
  }

  const all = data?.swaps ?? [];
  const allowed = GROUPS[filter];
  const visible = all
    .filter((s) => !allowed || allowed.includes(s.status))
    .sort((a, b) => ORDER.indexOf(a.status) - ORDER.indexOf(b.status)); // what needs me comes first
  const needsMe = all.filter((s) => NEEDS_ME.includes(s.status)).length;
  const countIn = (group: string) => {
    const statuses = GROUPS[group];
    return statuses ? all.filter((s) => statuses.includes(s.status)).length : all.length;
  };

  return (
    <section>
      <NewRequestsSwitch />
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-3">
          <h3 className="text-[15px]">Swap requests</h3>
          <span className="font-mono text-xs text-ink-soft">{needsMe} need your action</span>
        </div>
        <button type="button" onClick={refresh} disabled={loading} className={btn}>
          {loading ? "Refreshing…" : "Refresh"}
        </button>
      </div>

      <div className="mb-3.5 flex flex-wrap gap-1.5">
        {Object.keys(GROUPS).map((f) => (
          <button
            key={f}
            type="button"
            aria-pressed={filter === f}
            onClick={() => setFilter(f)}
            className={
              "rounded-full border px-3 py-1 text-xs font-semibold " +
              (filter === f ? "border-ink bg-ink text-white" : "border-line-strong bg-white hover:border-ink")
            }
          >
            {f}
            {countIn(f) > 0 && <span className={"ml-1.5 font-mono " + (filter === f ? "text-white/80" : "text-ink-soft")}>{countIn(f)}</span>}
          </button>
        ))}
      </div>

      {error && <p className="mb-3 text-sm text-brick">{error}</p>}
      {actionError && <p className="mb-3 text-sm text-brick">{actionError}</p>}

      {data === null && !error ? (
        <p className="text-sm text-ink-soft">Loading swap requests…</p>
      ) : visible.length === 0 && !error ? (
        <p className="rounded-[3px] border border-dashed border-line-strong p-[18px] text-center text-[13px] text-ink-soft">
          {all.length === 0 ? "No swap requests from your hostel yet." : "Nothing in this group."}
        </p>
      ) : (
        <ul className={"flex flex-col gap-2 " + (loading ? "opacity-70" : "")}>
          {visible.map((s) => {
            const busy = busyId === s.id;
            const notes = [
              ...(s.caretakerComment ? [`Your comment to the warden: ${s.caretakerComment}`] : []),
              ...(s.wardenComment ? s.wardenComment.split("\n").map((l) => `Message to student · ${l}`) : []),
              ...(s.assignedRoom ? [`New room assigned: ${formatAssignedRoom(s)}`] : []),
              ...(s.status === "Forwarded" ? ["Waiting for the warden’s decision."] : []),
              ...(s.status === "Waiting" ? ["Accepted, but no room was free. Assign one as soon as it is."] : []),
              ...(s.status === "Accepted" ? ["The warden accepted this request. Please assign a room."] : []),
              ...(s.status === "AwaitingRoom" ? ["Accepted, but no room was free. Assign one when it is."] : []),
              ...(s.status === "RoomAssigned" ? ["Waiting for the student to accept or reject the assigned room."] : []),
              ...(s.status === "RoomAccepted" ? ["The student accepted the assigned room."] : []),
              ...(s.status === "RoomDeclined"
                ? [`The student rejected the assigned room. Reason: ${s.roomResponseReason ?? "not given"}`]
                : []),
              ...(s.status === "Cancelled"
                ? [
                    "The student cancelled this request." + (s.cancelReason ? ` Reason: ${s.cancelReason}` : ""),
                  ]
                : []),
            ];
            return (
              <Ticket
                key={s.id}
                id={s.id}
                typeLabel="Room swap"
                ago={daysAgo(s.createdAt)}
                fields={[
                  { label: "Name", value: s.studentName, bold: true },
                  { label: "Email", value: s.email, breakAll: true },
                  { label: "Mobile No.", value: s.mobileNo || "not given" },
                  { label: "Room No.", value: `${s.wing}-${s.roomNo}` },
                  { label: "Batch", value: s.batch },
                  { label: "Course", value: s.course },
                  { label: "Reason", value: s.reason, bold: true, wide: true },
                ]}
                status={s.status}
                notes={notes}
              >
                {/* The student's document: opens in Google Drive in a new tab. */}
                {s.attachmentName &&
                  (s.attachmentUrl ? (
                    <a href={s.attachmentUrl} target="_blank" rel="noopener noreferrer" className={btn}>
                      View document · {s.attachmentName}
                    </a>
                  ) : (
                    <span className="text-xs text-ink-soft">Document: {s.attachmentName} (no link available)</span>
                  ))}
                {/* the action buttons sit on their own row, below the document */}
                {(s.status === "Pending" || s.status === "Accepted" || s.status === "AwaitingRoom" || s.status === "Waiting") && (
                  <div className="flex w-full flex-wrap items-center gap-2">
                  {s.status === "Pending" && (
                    <ForwardForm swapId={s.id} busy={busy} onForward={(comment) => act(s.id, "forward", { comment })} />
                  )}
                  {(s.status === "Accepted" || s.status === "AwaitingRoom" || s.status === "Waiting") && (
                    <AssignRoomForm
                      swapId={s.id}
                      wings={hostelWings.length > 0 ? hostelWings : (s.hostelWings ?? [])}
                      currentWing={s.wing ?? ""}
                      canMarkWaiting={s.status !== "Waiting"}
                      busy={busy}
                      onAssign={(wing, room) => act(s.id, "assign-room", { wing, room })}
                      onWaiting={(message) => sendMessage(s.id, "waiting", { message })}
                    />
                  )}
                  </div>
                )}
              </Ticket>
            );
          })}
        </ul>
      )}
    </section>
  );
}
