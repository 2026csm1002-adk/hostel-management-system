"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { IdStrip } from "./IdStrip";
import { RequestList } from "./RequestList";
import { StudentActions } from "./StudentActions";
import { useProfile } from "./useProfile";

export function StudentDashboard({ fallback }: { fallback: { rollNo: string | null; batch: string | null } }) {
  const { profile, loading, error, reload: reloadProfile } = useProfile();
  const [refreshKey, setRefreshKey] = useState(0);
  // Refreshing the page also reloads the profile, so the wing / room in the strip above is the new one right after
  // the student accepts the room the caretaker assigned.
  const refresh = useCallback(() => {
    setRefreshKey((n) => n + 1);
    reloadProfile();
  }, [reloadProfile]);

  // Keep the page current: a request the warden rejects, or a room the caretaker assigns, shows up without a manual reload.
  useEffect(() => {
    const onVisible = () => document.visibilityState === "visible" && refresh();
    const timer = window.setInterval(onVisible, 30_000);
    window.addEventListener("focus", onVisible);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", onVisible);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [refresh]);

  return (
    <>
      <IdStrip profile={profile} fallback={fallback} />

      {error && <p className="mb-4 text-sm text-brick">{error}</p>}
      {!loading && !profile && !error && (
        <p className="mb-5 rounded-[3px] border border-amber/35 bg-amber-soft p-3 text-[13px] text-amber">
          Your hostel details are not saved yet.{" "}
          <Link href="/student/profile" className="font-semibold underline">
            Complete your profile
          </Link>{" "}
          to book cleaning, raise complaints and request a room swap.
        </p>
      )}

      <StudentActions profile={profile} onCreated={refresh} refreshKey={refreshKey} />
      <RequestList refreshKey={refreshKey} onChanged={refresh} />
    </>
  );
}
