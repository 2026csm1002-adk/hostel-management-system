"use client";

import { useEffect, useRef, useState } from "react";
import {
  ALLOWED_ATTACHMENT_TYPES,
  MAX_ATTACHMENT_BYTES,
  SWAP_REASON_MAX_CHARS,
  SWAP_REASON_MIN_CHARS,
} from "@/lib/constants";
import { apiFetch, errorMessage } from "@/lib/api-client";
import { SWAP_DISABLED_MESSAGE, reapplyMessage, swapStatusLabel } from "@/lib/swap-labels";
import type { SwapDTO } from "@/types";

// RoomAssigned is still open: the student has to accept or reject the new room first.
const FINISHED = ["Rejected", "RoomAccepted", "RoomDeclined", "Cancelled"];

export function SwapForm({ onCreated, refreshKey = 0 }: { onCreated: () => void; refreshKey?: number }) {
  const [reason, setReason] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  // undefined = still checking, null = nothing open (the form is shown), otherwise the open request
  const [open, setOpen] = useState<SwapDTO | null | undefined>(undefined);
  // the latest finished request that still blocks a new one (rejected / cancelled / room answered less than 60 days ago)
  const [blocking, setBlocking] = useState<SwapDTO | null>(null);

  function remember(swaps: SwapDTO[]) {
    setOpen(swaps.find((s) => !FINISHED.includes(s.status)) ?? null);
    setBlocking(
      swaps
        .filter((s) => s.reapplyOn && s.closedAt)
        .sort((a, b) => b.reapplyOn!.localeCompare(a.reapplyOn!))[0] ?? null,
    );
  }

  useEffect(() => {
    let cancelled = false;
    apiFetch<{ swaps: SwapDTO[] }>("/api/swaps")
      .then((r) => !cancelled && remember(r.swaps))
      .catch(() => !cancelled && setOpen(null)); // the server still refuses a second request
    return () => {
      cancelled = true;
    };
  }, [refreshKey]); // reloaded whenever the student cancels / answers a request or the page refreshes itself

  function pickFile(f: File | null) {
    setMessage(null);
    if (f && !(ALLOWED_ATTACHMENT_TYPES as readonly string[]).includes(f.type)) {
      setMessage({ ok: false, text: "Attach a PDF, JPG or PNG file." });
      if (fileInput.current) fileInput.current.value = "";
      return setFile(null);
    }
    if (f && f.size > MAX_ATTACHMENT_BYTES) {
      setMessage({ ok: false, text: `The file is too large (maximum ${MAX_ATTACHMENT_BYTES / 1024 / 1024} MB).` });
      if (fileInput.current) fileInput.current.value = "";
      return setFile(null);
    }
    setFile(f);
  }

  async function submit() {
    // Too soon after a rejected / cancelled / answered request: a pop-up tells the student why and when to come back.
    if (blocking?.closedAt) {
      window.alert(reapplyMessage(blocking.status, blocking.closedAt));
      return;
    }
    setBusy(true);
    setMessage(null);
    try {
      const form = new FormData();
      form.set("reason", reason);
      if (file) form.set("file", file);
      await apiFetch("/api/swaps", { method: "POST", body: form }); // browser sets the multipart header
      setReason("");
      setFile(null);
      if (fileInput.current) fileInput.current.value = "";
      setMessage({ ok: true, text: "Request submitted. Track it under My requests." });
      onCreated();
      const r = await apiFetch<{ swaps: SwapDTO[] }>("/api/swaps");
      remember(r.swaps);
    } catch (e) {
      setMessage({ ok: false, text: errorMessage(e) });
      // the server's waiting-period rule, or the caretaker has switched new swap requests off
      if (errorMessage(e).startsWith("Your last room swap request") || errorMessage(e) === SWAP_DISABLED_MESSAGE) {
        window.alert(errorMessage(e));
      }
    } finally {
      setBusy(false);
    }
  }

  if (open === undefined) return <p className="text-sm text-ink-soft">Checking your requests…</p>;

  if (open) {
    return (
      <div className="rounded-[3px] border border-line-strong bg-paper p-4 text-[13px]">
        <p className="mb-1 font-semibold">You already have a room swap request in progress.</p>
        <p className="text-ink-soft">
          Current status: <span className="font-semibold text-ink">{swapStatusLabel(open.status)}</span>. You can send a new
          request after it is rejected, or after you accept or reject the room you were given. Track it under My requests.
        </p>
        {message?.ok && <p role="status" className="mt-2 text-green">{message.text}</p>}
      </div>
    );
  }

  return (
    <div>
      <div className="mb-3.5">
        <label htmlFor="swap-reason" className="mb-1.5 block text-[12.5px] font-semibold">
          Reason for the swap
        </label>
        <textarea
          id="swap-reason"
          rows={4}
          maxLength={SWAP_REASON_MAX_CHARS}
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          placeholder="e.g. Current room is far from the washroom block; requesting a room closer on the same floor."
          className="w-full rounded-[3px] border border-line-strong bg-white px-[11px] py-[9px]"
        />
      </div>

      <div className="mb-3.5">
        <label htmlFor="swap-file" className="mb-1.5 block text-[12.5px] font-semibold">
          Supporting document (optional)
        </label>
        <input
          id="swap-file"
          ref={fileInput}
          type="file"
          accept=".pdf,.jpg,.jpeg,.png"
          onChange={(e) => pickFile(e.target.files?.[0] ?? null)}
          className="block text-[13px]"
        />
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={submit}
          disabled={reason.trim().length < SWAP_REASON_MIN_CHARS || busy}
          className="rounded-[3px] bg-teal px-[18px] py-2.5 font-display text-[13.5px] font-semibold text-white hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {busy ? "Submitting…" : "Submit request"}
        </button>
        {message && (
          <span role="status" className={"text-[12.5px] " + (message.ok ? "text-green" : "text-brick")}>
            {message.text}
          </span>
        )}
      </div>
      <p className="mt-3 text-xs text-ink-soft">
        After a rejection, a cancellation or an accepted / rejected room, a new request can be sent only after 60 days. Attach a document (PDF, JPG or PNG, up to 5 MB) only if your reason needs proof, for example a medical
        certificate. Your caretaker reviews it first, then forwards it to the warden. If the warden accepts, it goes
        back to your caretaker to assign a room.
      </p>
    </div>
  );
}
