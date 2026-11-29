"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { vendorRepo } from "./index";
import type { VendorListParams } from "./types";

export const vendorKeys = {
  all: ["vendors"] as const,
  access: ["vendors", "access"] as const,
  list: (p: VendorListParams) => ["vendors", "list", p] as const,
  search: (q: string, inactive: boolean) => ["vendors", "search", q, inactive] as const,
  one: (id: string) => ["vendors", "one", id] as const,
  activity: (id: string) => ["vendors", "activity", id] as const,
  past: ["vendors", "past"] as const,
};

export const useVendorAccess = () => useQuery({ queryKey: vendorKeys.access, queryFn: () => vendorRepo.access() });
export const useVendors = (p: VendorListParams) => useQuery({ queryKey: vendorKeys.list(p), queryFn: () => vendorRepo.list(p), placeholderData: (prev) => prev });
export const useVendorSearch = (q: string, enabled: boolean, includeInactive = false) =>
  useQuery({ queryKey: vendorKeys.search(q, includeInactive), queryFn: () => vendorRepo.search(q, 8, includeInactive), enabled });
export const useVendor = (id: string | null | undefined) => useQuery({ queryKey: vendorKeys.one(id ?? ""), queryFn: () => vendorRepo.get(id!), enabled: !!id });
export const useVendorActivity = (id: string) => useQuery({ queryKey: vendorKeys.activity(id), queryFn: () => vendorRepo.activity(id) });
export const usePastNames = (enabled: boolean) => useQuery({ queryKey: vendorKeys.past, queryFn: () => vendorRepo.pastNames(), enabled });

/** Vendor changes also show on inventory and expenses (names, links). */
export function useVendorMutation<A, R>(fn: (args: A) => Promise<R>) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: vendorKeys.all });
      void qc.invalidateQueries({ queryKey: ["inventory"] });
      void qc.invalidateQueries({ queryKey: ["expenses"] });
    },
  });
}
