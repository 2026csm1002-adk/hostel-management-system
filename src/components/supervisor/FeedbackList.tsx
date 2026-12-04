"use client";

import { useEffect, useState } from "react";
import { apiFetch, errorMessage } from "@/lib/api-client";
import { formatDateLabel } from "@/lib/dates";
import type { CleaningFeedbackDTO } from "@/types";

type Loaded = { hostelId: string; feedback: CleaningFeedbackDTO[]; error: string | null };

/** What students wrote about their cleanings in one hostel (kept about 6 months). Shown under the supervisor's board. */
export function FeedbackList({ hostelId, refresh }: { hostelId: string; refresh: number }) {
  const [loaded, setLoaded] = useState<(Loaded & { refresh: number }) | null>(null);

  useEffect(() => {
    let cancelled = false;
    apiFetch<{ feedback: CleaningFeedbackDTO[] }>(`/api/cleaning/feedback?hostelId=${hostelId}`)
      .then((d) => !cancelled && setLoaded({ hostelId, refresh, feedback: d.feedback, error: null }))
      .catch((e) => !cancelled && setLoaded({ hostelId, refresh, feedback: [], error: errorMessage(e) }));
    return () => {
      cancelled = true;
    };
  }, [hostelId, refresh]);

  const current = loaded && loaded.hostelId === hostelId ? loaded : null;

  return (
    <section className="mt-8">
      <h3 className="mb-2 font-display text-[15px] font-semibold">Student feedback on cleaning</h3>
      {current?.error && <p className="mb-2 text-sm text-brick">{current.error}</p>}
      {!current ? (
        <p className="text-sm text-ink-soft">Loading feedback…</p>
      ) : current.feedback.length === 0 && !current.error ? (
        <p className="rounded-[3px] border border-dashed border-line-strong p-[18px] text-center text-[13px] text-ink-soft">
          No feedback yet. Feedback is kept for about 6 months.
        </p>
      ) : (
        <ul className="flex flex-col gap-2.5">
          {current.feedback.map((f) => (
            <li key={f.id} className="rounded-[3px] border border-line bg-white p-3.5">
              <div className="mb-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-ink-soft">
                <span className="font-semibold text-ink">{f.studentName}</span>
                <span>
                  {f.wing ? `${f.wing}-` : ""}
                  {f.roomNo}
                </span>
                <span>
                  {formatDateLabel(f.date)} · {f.label} · {f.floorLabel}
                </span>
              </div>
              <p className="break-words text-sm">{f.message}</p>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
