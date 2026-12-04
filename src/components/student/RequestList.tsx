"use client";

import { useEffect, useState } from "react";
import {
  CLEANING_FEEDBACK_MAX_CHARS,
  CLEANING_FEEDBACK_MIN_CHARS,
  COMPLAINT_CATEGORIES,
  ROOM_DECLINE_REASON_MAX_CHARS,
  ROOM_DECLINE_REASON_MIN_CHARS,
  SWAP_CANCEL_REASON_MAX_CHARS,
  SWAP_CANCEL_REASON_MIN_CHARS,
} from "@/lib/constants";
import { formatAssignedRoom } from "@/lib/assigned-room";
import { apiFetch, errorMessage, sendJson } from "@/lib/api-client";
import { addDays, formatDateLabel } from "@/lib/dates";
import type { CleaningBookingDTO, ComplaintDTO, SwapDTO } from "@/types";
import { swapStatusLabel } from "@/lib/swap-labels";
import { StatusChip } from "./StatusChip";

type Row = {
  id: string;
  kind: "cleaning" | "complaint" | "swap";
  category?: string;
  typeLabel: string;
  title: string;
  meta: string;
  status: string;
  statusLabel?: string; // wording shown to the student when it differs from the stored status
  open: boolean;
  sortKey: string; // newest first; cleaning uses its booking time, so upcoming bookings come first
  rank?: number; // breaks a tie in sortKey: a re-registered complaint shares its date with the old one and goes first
  notes: string[];
  attachment?: { name: string; url: string | null };
  reregisterId?: string;
  resolveId?: string; // a complaint the student can still mark as resolved
  cancel?: { label: string; needsReason: boolean }; // set while the student may still cancel this request
  roomResponseId?: string; // a swap request whose assigned room the student can still accept or reject
  feedbackId?: string; // a cleaning the student can now write feedback for (once)
};

const CANCEL_CONFIRM: Record<Row["kind"], string> = {
  cleaning: "Are you sure you want to cancel this room cleaning?",
  complaint: "Are you sure you want to cancel this complaint?",
  swap: "Are you sure you want to cancel this room swap request?",
};

const shortId = (id: string) => id.slice(0, 8).toUpperCase();
const fullDay = (iso: string) => new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
const day = (iso: string) => new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short" });

function buildRows(c: CleaningBookingDTO[], q: ComplaintDTO[], s: SwapDTO[]): Row[] {
  const rows: Row[] = [
    ...c.map<Row>((b) => ({
      id: b.id,
      kind: "cleaning",
      typeLabel: "Room cleaning",
      title: `${b.floorLabel} · ${b.label} · ${formatDateLabel(b.date)}`,
      meta: `Room ${b.roomNo} · seat ${b.seat}`,
      status: b.status,
      open: b.status === "Confirmed",
      sortKey: `${b.date}T${b.slotStart}`,
      notes: [
        ...(b.canCancel ? [`You can cancel this until 11:59 PM on ${formatDateLabel(addDays(b.date, -1))}.`] : []),
        ...(b.feedback ? [`Your feedback · ${b.feedback}`] : []),
      ],
      cancel: b.canCancel ? { label: "Cancel booking", needsReason: false } : undefined,
      feedbackId: b.canGiveFeedback ? b.id : undefined,
    })),
    ...q.map<Row>((x) => ({
      id: x.id,
      kind: "complaint",
      category: x.category,
      typeLabel: `Complaint · ${x.category}`,
      title: x.description,
      meta: `${day(x.createdAt)} · ${x.daysOld} day${x.daysOld === 1 ? "" : "s"} ago`,
      status: x.status,
      open: x.status !== "Resolved" && x.status !== "Cancelled",
      sortKey: x.createdAt,
      rank: x.reregisteredFrom ? 1 : 0,
      notes: [
        ...(x.reregisteredFrom ? [`Re-registered from ${shortId(x.reregisteredFrom)} after no response within a week.`] : []),
        ...(x.reregistered ? ["Re-registered — see the newer ticket."] : []),
        ...(x.status === "Cancelled" && x.cancelledAt
          ? [`Cancelled on ${day(x.cancelledAt)}.`]
          : []),
      ],
      reregisterId: x.canReregister ? x.id : undefined,
      resolveId: x.status !== "Resolved" && x.status !== "Cancelled" && !x.reregistered ? x.id : undefined,
      cancel: x.canCancel ? { label: "Cancel complaint", needsReason: false } : undefined,
    })),
    ...s.map<Row>((x) => ({
      id: x.id,
      kind: "swap",
      typeLabel: "Room swap",
      title: x.reason,
      meta: day(x.createdAt),
      status: x.status,
      statusLabel: swapStatusLabel(x.status),
      open: !["Rejected", "RoomAccepted", "RoomDeclined", "Cancelled"].includes(x.status),
      sortKey: x.createdAt,
      notes: [
        ...(x.wardenComment ? x.wardenComment.split("\n").map((l) => `Message · ${l}`) : []),
        ...(x.assignedRoom ? [`New room assigned: ${formatAssignedRoom(x)}`] : []),
        ...(x.status === "RoomAssigned" ? ["Please accept or reject this room. You can still cancel the request until you accept the room."] : []),
        ...(x.status === "RoomAccepted" && x.roomRespondedAt ? [`You accepted room ${formatAssignedRoom(x)} on ${day(x.roomRespondedAt)}.`] : []),
        ...(x.status === "RoomDeclined" && x.roomRespondedAt
          ? [`You rejected room ${formatAssignedRoom(x)} on ${day(x.roomRespondedAt)}. Reason: ${x.roomResponseReason ?? ""} Your warden and caretaker can read this. You can send a new request.`]
          : []),
        ...(x.status === "Cancelled" && x.cancelledAt
          ? [
              `You cancelled this request on ${day(x.cancelledAt)}.` + (x.cancelReason ? ` Reason: ${x.cancelReason}` : ""),
            ]
          : []),
        ...(x.reapplyOn ? [`You can send a new room swap request on ${fullDay(x.reapplyOn)}.`] : []),
      ],
      attachment: x.attachmentName ? { name: x.attachmentName, url: x.attachmentUrl } : undefined,
      cancel: x.canCancel ? { label: "Cancel request", needsReason: x.cancelNeedsReason } : undefined,
      roomResponseId: x.canRespondToRoom ? x.id : undefined,
    })),
  ];
  return rows.sort((a, b) => b.sortKey.localeCompare(a.sortKey) || (b.rank ?? 0) - (a.rank ?? 0));
}

type Loaded = { key: string; rows: Row[]; error: string | null };

export function RequestList({ refreshKey, onChanged }: { refreshKey: number; onChanged?: () => void }) {
  const [tick, setTick] = useState(0);
  const [filter, setFilter] = useState("All");
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [resolvingId, setResolvingId] = useState<string | null>(null);
  const [cancellingId, setCancellingId] = useState<string | null>(null);
  const [reasonFor, setReasonFor] = useState<{ id: string; text: string } | null>(null); // swap cancel box (forwarded requests)
  const [rejectRoom, setRejectRoom] = useState<{ id: string; text: string } | null>(null); // reject-room box
  const [respondingId, setRespondingId] = useState<string | null>(null);
  const [feedbackFor, setFeedbackFor] = useState<{ id: string; text: string } | null>(null); // cleaning feedback box
  const [sendingFeedbackId, setSendingFeedbackId] = useState<string | null>(null);
  const key = `${refreshKey}-${tick}`;

  useEffect(() => {
    let cancelled = false;
    Promise.all([
      apiFetch<{ bookings: CleaningBookingDTO[] }>("/api/cleaning/bookings"),
      apiFetch<{ complaints: ComplaintDTO[] }>("/api/complaints"),
      apiFetch<{ swaps: SwapDTO[] }>("/api/swaps"),
    ])
      .then(([b, c, s]) => !cancelled && setLoaded({ key, rows: buildRows(b.bookings, c.complaints, s.swaps), error: null }))
      .catch((e) => !cancelled && setLoaded({ key, rows: [], error: errorMessage(e) }));
    return () => {
      cancelled = true;
    };
  }, [key]);

  async function reregister(id: string) {
    setActionError(null);
    try {
      await apiFetch(`/api/complaints/${id}/reregister`, { method: "POST" });
      setTick((n) => n + 1);
    } catch (e) {
      setActionError(errorMessage(e));
    }
  }

  async function markResolved(id: string) {
    if (!window.confirm("Mark this complaint as resolved? It cannot be reopened.")) return;
    setActionError(null);
    setResolvingId(id);
    try {
      await apiFetch(`/api/complaints/${id}/resolve`, { method: "POST" });
      setTick((n) => n + 1);
    } catch (e) {
      setActionError(errorMessage(e));
    } finally {
      setResolvingId(null);
    }
  }

  async function doCancel(r: Row, reason?: string) {
    setActionError(null);
    setCancellingId(r.id);
    try {
      if (r.kind === "cleaning") await apiFetch(`/api/cleaning/bookings/${r.id}`, { method: "DELETE" });
      else if (r.kind === "complaint") await sendJson(`/api/complaints/${r.id}/cancel`);
      else await sendJson(`/api/swaps/${r.id}/cancel`, { reason });
      setReasonFor(null);
    } catch (e) {
      setActionError(errorMessage(e));
    } finally {
      setCancellingId(null);
      setTick((n) => n + 1); // reload: a cleaning booking is gone, the others now show "Cancelled"
      onChanged?.(); // refresh the rest of the student page too (after every cancel, cleaning included)
    }
  }

  async function respondToRoom(id: string, decision: "Accept" | "Reject", reason?: string) {
    setActionError(null);
    setRespondingId(id);
    try {
      await sendJson(`/api/swaps/${id}/room-response`, { decision, reason });
      setRejectRoom(null);
    } catch (e) {
      setActionError(errorMessage(e));
    } finally {
      setRespondingId(null);
      setTick((n) => n + 1);
      onChanged?.();
    }
  }

  function acceptRoom(r: Row) {
    if (window.confirm("Accept this room? Your room swap request will be closed.")) void respondToRoom(r.id, "Accept");
  }

  function confirmRejectRoom(r: Row) {
    const text = rejectRoom?.text.trim() ?? "";
    if (text.length < ROOM_DECLINE_REASON_MIN_CHARS) {
      setActionError(`Please tell us why you are rejecting this room (at least ${ROOM_DECLINE_REASON_MIN_CHARS} characters).`);
      return;
    }
    if (window.confirm("Reject this room? Your warden and caretaker will see your reason.")) void respondToRoom(r.id, "Reject", text);
  }

  async function sendFeedback(r: Row) {
    const text = feedbackFor?.text.trim() ?? "";
    if (text.length < CLEANING_FEEDBACK_MIN_CHARS) {
      setActionError(`Please write at least ${CLEANING_FEEDBACK_MIN_CHARS} characters of feedback.`);
      return;
    }
    setActionError(null);
    setSendingFeedbackId(r.id);
    try {
      await sendJson(`/api/cleaning/bookings/${r.id}/feedback`, { message: text });
      setFeedbackFor(null);
    } catch (e) {
      setActionError(errorMessage(e));
    } finally {
      setSendingFeedbackId(null);
      setTick((n) => n + 1);
      onChanged?.();
    }
  }

  function startCancel(r: Row) {
    setActionError(null);
    // A swap request that was already forwarded to the warden needs a justification first.
    if (r.kind === "swap" && r.cancel?.needsReason) {
      setReasonFor({ id: r.id, text: "" });
      return;
    }
    if (window.confirm(CANCEL_CONFIRM[r.kind])) void doCancel(r);
  }

  function confirmCancelWithReason(r: Row) {
    const text = reasonFor?.text.trim() ?? "";
    if (text.length < SWAP_CANCEL_REASON_MIN_CHARS) {
      setActionError(`Please tell us why you want to cancel (at least ${SWAP_CANCEL_REASON_MIN_CHARS} characters).`);
      return;
    }
    if (window.confirm(CANCEL_CONFIRM.swap)) void doCancel(r, text);
  }

  const rows = loaded?.rows ?? [];
  const visible = rows.filter((r) => {
    if (filter === "All") return true;
    if (filter === "Cleaning") return r.kind === "cleaning";
    if (filter === "Swap") return r.kind === "swap";
    return r.kind === "complaint" && r.category === filter;
  });
  const openCount = rows.filter((r) => r.open).length;

  return (
    <section>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-[15px]">My requests</h3>
        <span className="font-mono text-xs text-ink-soft">{openCount} open</span>
      </div>

      <div className="mb-3.5 flex flex-wrap gap-1.5">
        {["All", "Cleaning", "Swap", ...COMPLAINT_CATEGORIES].map((f) => (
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
          </button>
        ))}
      </div>

      {loaded?.error && <p className="mb-3 text-sm text-brick">{loaded.error}</p>}
      {actionError && <p className="mb-3 text-sm text-brick">{actionError}</p>}

      {loaded === null ? (
        <p className="text-sm text-ink-soft">Loading your requests…</p>
      ) : visible.length === 0 ? (
        <p className="rounded-[3px] border border-dashed border-line-strong p-[18px] text-center text-[13px] text-ink-soft">
          {rows.length === 0
            ? "No requests yet. Your cleaning bookings, complaints and room-swap requests will appear here."
            : "No requests match this filter."}
        </p>
      ) : (
        <ul className="flex flex-col gap-2.5">
          {visible.map((r) => (
            <li key={`${r.kind}-${r.id}`} className="flex items-start justify-between gap-3 rounded-[3px] border border-line bg-white p-3.5">
              <div className="min-w-0">
                <div className="mb-1 flex flex-wrap items-center gap-2">
                  <span className="font-mono text-[11.5px] font-semibold text-ink-soft">{shortId(r.id)}</span>
                  <span className="text-[11.5px] text-ink-soft">{r.typeLabel}</span>
                </div>
                <div className="break-words text-sm font-medium">{r.title}</div>
                <div className="mt-1 text-xs text-ink-soft">{r.meta}</div>
                {r.notes.map((n) => (
                  <div key={n} className="mt-1.5 rounded-[3px] bg-paper px-2.5 py-1.5 text-xs text-ink-soft">
                    {n}
                  </div>
                ))}
                {r.attachment && (
                  <div className="mt-1.5 rounded-[3px] bg-paper px-2.5 py-1.5 text-xs text-ink-soft">
                    Attachment:{" "}
                    {r.attachment.url ? (
                      <a
                        href={r.attachment.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="font-semibold text-teal underline"
                      >
                        {r.attachment.name} (view document)
                      </a>
                    ) : (
                      r.attachment.name
                    )}
                  </div>
                )}
                {r.cancel && reasonFor?.id !== r.id && rejectRoom?.id !== r.id && (
                  <button
                    type="button"
                    disabled={cancellingId === r.id}
                    onClick={() => startCancel(r)}
                    className="mr-2 mt-2 rounded-[3px] border border-brick px-3 py-1.5 text-xs font-semibold text-brick hover:bg-brick-soft disabled:opacity-50"
                  >
                    {cancellingId === r.id ? "Cancelling…" : r.cancel.label}
                  </button>
                )}
                {r.cancel && reasonFor?.id === r.id && (
                  <div className="mt-2 rounded-[3px] border border-line-strong bg-paper p-3">
                    <p className="mb-1.5 text-xs text-ink-soft">
                      This request was already sent to the warden. Please tell us why you want to cancel it.
                    </p>
                    <textarea
                      value={reasonFor.text}
                      onChange={(e) => setReasonFor({ id: r.id, text: e.target.value })}
                      maxLength={SWAP_CANCEL_REASON_MAX_CHARS}
                      rows={3}
                      placeholder="Reason for cancelling"
                      className="w-full rounded-[3px] border border-line-strong bg-white px-2.5 py-1.5 text-sm"
                    />
                    <div className="mt-2 flex flex-wrap gap-2">
                      <button
                        type="button"
                        disabled={cancellingId === r.id}
                        onClick={() => confirmCancelWithReason(r)}
                        className="rounded-[3px] border border-brick px-3 py-1.5 text-xs font-semibold text-brick hover:bg-brick-soft disabled:opacity-50"
                      >
                        {cancellingId === r.id ? "Cancelling…" : "Confirm cancellation"}
                      </button>
                      <button
                        type="button"
                        onClick={() => setReasonFor(null)}
                        className="rounded-[3px] border border-line-strong px-3 py-1.5 text-xs font-semibold hover:border-ink"
                      >
                        Keep request
                      </button>
                    </div>
                  </div>
                )}
                {r.roomResponseId && rejectRoom?.id !== r.id && (
                  <div className="mt-2 flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={respondingId === r.id}
                      onClick={() => acceptRoom(r)}
                      className="rounded-[3px] border border-green bg-green px-3 py-1.5 text-xs font-semibold text-white hover:opacity-90 disabled:opacity-50"
                    >
                      {respondingId === r.id ? "Saving…" : "Accept room"}
                    </button>
                    <button
                      type="button"
                      disabled={respondingId === r.id}
                      onClick={() => {
                        setActionError(null);
                        setRejectRoom({ id: r.id, text: "" });
                      }}
                      className="rounded-[3px] border border-brick px-3 py-1.5 text-xs font-semibold text-brick hover:bg-brick-soft disabled:opacity-50"
                    >
                      Reject room
                    </button>
                  </div>
                )}
                {r.roomResponseId && rejectRoom?.id === r.id && (
                  <div className="mt-2 rounded-[3px] border border-line-strong bg-paper p-3">
                    <p className="mb-1.5 text-xs text-ink-soft">
                      Why are you rejecting this room? Your warden and caretaker will be able to read your reason.
                    </p>
                    <textarea
                      value={rejectRoom.text}
                      onChange={(e) => setRejectRoom({ id: r.id, text: e.target.value })}
                      maxLength={ROOM_DECLINE_REASON_MAX_CHARS}
                      rows={3}
                      placeholder="Reason for rejecting the room"
                      className="w-full rounded-[3px] border border-line-strong bg-white px-2.5 py-1.5 text-sm"
                    />
                    <div className="mt-2 flex flex-wrap gap-2">
                      <button
                        type="button"
                        disabled={respondingId === r.id}
                        onClick={() => confirmRejectRoom(r)}
                        className="rounded-[3px] border border-brick bg-brick px-3 py-1.5 text-xs font-semibold text-white hover:opacity-90 disabled:opacity-50"
                      >
                        {respondingId === r.id ? "Saving…" : "Confirm rejection"}
                      </button>
                      <button
                        type="button"
                        onClick={() => setRejectRoom(null)}
                        className="rounded-[3px] border border-line-strong px-3 py-1.5 text-xs font-semibold hover:border-ink"
                      >
                        Back
                      </button>
                    </div>
                  </div>
                )}
                {r.feedbackId && feedbackFor?.id !== r.id && (
                  <button
                    type="button"
                    onClick={() => {
                      setActionError(null);
                      setFeedbackFor({ id: r.id, text: "" });
                    }}
                    className="mr-2 mt-2 rounded-[3px] border border-line-strong px-3 py-1.5 text-xs font-semibold hover:border-ink"
                  >
                    Give feedback
                  </button>
                )}
                {r.feedbackId && feedbackFor?.id === r.id && (
                  <div className="mt-2 rounded-[3px] border border-line-strong bg-paper p-3">
                    <p className="mb-1.5 text-xs text-ink-soft">How was the cleaning? You can send feedback only once for each cleaning.</p>
                    <textarea
                      value={feedbackFor.text}
                      onChange={(e) => setFeedbackFor({ id: r.id, text: e.target.value })}
                      maxLength={CLEANING_FEEDBACK_MAX_CHARS}
                      rows={3}
                      placeholder="Your feedback"
                      className="w-full rounded-[3px] border border-line-strong bg-white px-2.5 py-1.5 text-sm"
                    />
                    <div className="mt-2 flex flex-wrap gap-2">
                      <button
                        type="button"
                        disabled={sendingFeedbackId === r.id}
                        onClick={() => void sendFeedback(r)}
                        className="rounded-[3px] border border-ink bg-ink px-3 py-1.5 text-xs font-semibold text-white hover:opacity-90 disabled:opacity-50"
                      >
                        {sendingFeedbackId === r.id ? "Sending…" : "Send feedback"}
                      </button>
                      <button
                        type="button"
                        onClick={() => setFeedbackFor(null)}
                        className="rounded-[3px] border border-line-strong px-3 py-1.5 text-xs font-semibold hover:border-ink"
                      >
                        Back
                      </button>
                    </div>
                  </div>
                )}
                {r.resolveId && (
                  <button
                    type="button"
                    disabled={resolvingId === r.resolveId}
                    onClick={() => markResolved(r.resolveId!)}
                    className="mr-2 mt-2 rounded-[3px] border border-line-strong px-3 py-1.5 text-xs font-semibold hover:border-ink disabled:opacity-50"
                  >
                    {resolvingId === r.resolveId ? "Saving…" : "Mark as resolved"}
                  </button>
                )}
                {r.reregisterId && (
                  <button
                    type="button"
                    onClick={() => reregister(r.reregisterId!)}
                    className="mt-2 rounded-[3px] border border-line-strong px-3 py-1.5 text-xs font-semibold hover:border-ink"
                  >
                    Re-register complaint
                  </button>
                )}
              </div>
              <StatusChip status={r.status} label={r.statusLabel} />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
