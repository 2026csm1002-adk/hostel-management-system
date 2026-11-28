"use client";

import type { CatalogHostel } from "@/lib/hostel-catalog";
import { useApi } from "./useApi";

/** The hostels (with wings and floors) from the database. catalog is null until they have loaded. */
export function useHostels() {
  const { data, error, loading } = useApi<{ hostels: CatalogHostel[] }>("/api/hostels");
  return { catalog: data?.hostels ?? null, error, loading };
}
