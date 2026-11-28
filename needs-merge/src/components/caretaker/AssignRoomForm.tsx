"use client";

import { useState } from "react";
import { MessageForm } from "@/components/shared/MessageForm";

const btn = "rounded-[3px] border border-line-strong bg-white px-2.5 py-1 text-xs font-semibold hover:border-ink disabled:opacity-50";

/**
 * The room box of an accepted request: pick the wing, type the room number and Assign room, or Mark waiting when no
 * room is free (that needs a message for the student). "Mark waiting" is offered only until the request is already waiting.
 * The room is saved as "SE-294"; the student's wing and room change when the student accepts it.
 */
export function AssignRoomForm({
  swapId,
  wings,
  currentWing,
  canMarkWaiting,
  busy,
  onAssign,
  onWaiting,
}: {
  swapId: string;
  wings: string[]; // the wings of the student's hostel
  currentWing: string; // preselected: the student's present wing
  canMarkWaiting: boolean;
  busy: boolean;
  onAssign: (wing: string, room: string) => void;
  onWaiting: (message: string) => Promise<void>;
}) {
  const [room, setRoom] = useState("");
  const [wing, setWing] = useState(wings.includes(currentWing.toUpperCase()) ? currentWing.toUpperCase() : (wings[0] ?? ""));
  return (
    <>
      <select
        aria-label="Wing of the new room"
        value={wing}
        onChange={(e) => setWing(e.target.value)}
        className="rounded-[3px] border border-line-strong bg-white px-2 py-1 text-xs"
      >
        {wings.map((w) => (
          <option key={w} value={w}>
            {w}
          </option>
        ))}
      </select>
      <input
        aria-label="New room number"
        value={room}
        onChange={(e) => setRoom(e.target.value)}
        placeholder="Room no., e.g. 214"
        maxLength={10}
        className="w-36 rounded-[3px] border border-line-strong bg-white px-2.5 py-1 text-xs"
      />
      <button type="button" disabled={busy || wing === "" || room.trim() === ""} onClick={() => onAssign(wing, room.trim())} className={btn}>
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
    </>
  );
}
