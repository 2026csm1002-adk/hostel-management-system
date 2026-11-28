"use client";

import { useCallback, useEffect, useState } from "react";
import { apiFetch, errorMessage } from "@/lib/api-client";
import type { StudentProfile } from "@/types";

type State = { profile: StudentProfile | null; error: string | null } | null; // null = still loading

/**
 * Loads GET /api/profile. `setProfile` lets a form update it after saving. `reload` fetches it again (the old profile
 * stays on screen meanwhile): the dashboard uses it so the wing and room change as soon as the student accepts a new room.
 */
export function useProfile() {
  const [state, setState] = useState<State>(null);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    let cancelled = false;
    apiFetch<{ profile: StudentProfile | null }>("/api/profile")
      .then((d) => !cancelled && setState({ profile: d.profile, error: null }))
      .catch((e) => !cancelled && setState({ profile: null, error: errorMessage(e) }));
    return () => {
      cancelled = true;
    };
  }, [tick]);

  const reload = useCallback(() => setTick((n) => n + 1), []);

  const setProfile = useCallback(
    (profile: StudentProfile) => setState({ profile, error: null }),
    [],
  );

  return {
    loading: state === null,
    profile: state?.profile ?? null,
    error: state?.error ?? null,
    setProfile,
    reload,
  };
}
