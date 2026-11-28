"use client";

import { useState } from "react";
import { MessageForm } from "@/components/shared/MessageForm";

const btn = "rounded-[3px] border border-line-strong bg-white px-2.5 py-1 text-xs font-semibold hover:border-ink disabled:opacity-50";
const box = "w-full rounded-[3px] border border-line-strong bg-white px-2.5 py-1 text-xs";

/**
 * The room boxes of an accepted request: choose the new WING from the list and type the new ROOM NUMBER, then Assign room.
 * Or Mark waiting when no room is free (that needs a message for the student).
 *
 * The list holds the wings of the student's hostel (the wings the Admin set), so a wing that does not exist cannot be
 * chosen. If the list could not be loaded the box falls back to typing (made upper case). The server checks the wing
 * again, together with the room number against Hostel detail.
 */
export function AssignRoomForm({
  swapId,
  wings = [],
  currentWing = "",
  canMarkWaiting,
  busy,
  onAssign,
  onWaiting,
}: {
  swapId: string;
  wings?: string[]; // the wings of the student's hostel (may be missing: then only the server checks the wing)
  currentWing?: string; // the wing the student lives in now (the box starts with it)
  canMarkWaiting: boolean;
  busy: boolean;
  onAssign: (wing: string, room: string) => void;
  onWaiting: (message: string) => Promise<void>;
}) {
  // Start with the wing the student lives in now, when it is one of the wings in the list.
  const [wing, setWing] = useState(() => {
    const now = currentWing.toUpperCase();
    return wings.some((w) => w.toUpperCase() === now) ? now : "";
  });
  const [room, setRoom] = useState("");
  const [problem, setProblem] = useState<string | null>(null);

  function assign() {
    const w = wing.trim().toUpperCase();
    const r = room.trim();
    if (!w || !r) {
      setProblem("Fill in both the wing and the room number.");
      return;
    }
    // Quick check for typing mistakes; the server verifies the wing and the room again.
    if (wings.length > 0 && !wings.some((x) => x.toUpperCase() === w)) {
      setProblem(`There is no wing "${w}" in this hostel. Wings: ${wings.join(", ")}.`);
      return;
    }
    if (!/^\d{1,4}$/.test(r)) {
      setProblem("Write the room number in digits only, for example 214.");
      return;
    }
    setProblem(null);
    onAssign(w, r);
  }

  return (
    <div className="w-full">
      <div className="flex flex-wrap items-start gap-2">
        <div className="w-44">
          <label className="mb-1 block text-[11.5px] font-semibold" htmlFor={`wing-${swapId}`}>
            New wing
          </label>
          {wings.length > 0 ? (
            <select
              id={`wing-${swapId}`}
              value={wing}
              onChange={(e) => {
                setProblem(null);
                setWing(e.target.value);
              }}
              className={box}
            >
              <option value="">Select wing</option>
              {wings.map((w) => (
                <option key={w} value={w.toUpperCase()}>
                  {w.toUpperCase()}
                </option>
              ))}
            </select>
          ) : (
            <input
              id={`wing-${swapId}`}
              value={wing}
              onChange={(e) => {
                setProblem(null);
                setWing(e.target.value.toUpperCase());
              }}
              placeholder="e.g. SE"
              maxLength={10}
              autoCapitalize="characters"
              className={box}
            />
          )}
          <p className="mt-1 text-[11px] text-ink-soft">
            {wings.length > 0 ? "Choose the wing of the new room." : "Write the wing letters, for example SE."}
          </p>
        </div>
        <div className="w-44">
          <label className="mb-1 block text-[11.5px] font-semibold" htmlFor={`room-${swapId}`}>
            New room number
          </label>
          <input
            id={`room-${swapId}`}
            value={room}
            onChange={(e) => {
              setProblem(null);
              setRoom(e.target.value);
            }}
            placeholder="e.g. 214"
            inputMode="numeric"
            maxLength={4}
            className={box}
          />
          <p className="mt-1 text-[11px] text-ink-soft">
            Digits only. It must be inside the room numbers set in Hostel detail, and not a room kept back from students.
          </p>
        </div>
        <div className="flex items-center gap-2 pt-[19px]">
          <button type="button" disabled={busy || wing.trim() === "" || room.trim() === ""} onClick={assign} className={btn}>
            Assign room
          </button>
          {canMarkWaiting && (
            <MessageForm
              id={`w-${swapId}`}
              buttonLabel="Mark waiting"
              label="Message for the student: why they are waiting"
              placeholder="e.g. No room is free right now. You will get one as soon as it is"
              confirmLabel="Confirm waiting"
              disabled={busy}
              onSend={onWaiting}
            />
          )}
        </div>
      </div>
      {problem && (
        <p role="alert" className="mt-1.5 text-xs text-brick">
          {problem}
        </p>
      )}
    </div>
  );
}
