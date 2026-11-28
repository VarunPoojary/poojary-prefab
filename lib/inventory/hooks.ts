"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { inventoryRepo } from "./index";

export const inventoryKeys = {
  all: ["inventory"] as const,
  access: ["inventory", "access"] as const,
  data: ["inventory", "data"] as const,
  project: (id: string) => ["inventory", "project", id] as const,
};

export const useInventoryAccess = () => useQuery({ queryKey: inventoryKeys.access, queryFn: () => inventoryRepo.access() });
export const useInventoryData = (enabled = true) => useQuery({ queryKey: inventoryKeys.data, queryFn: () => inventoryRepo.data(), enabled, refetchInterval: 60_000 });
export const useProjectInventory = (projectId: string) => useQuery({ queryKey: inventoryKeys.project(projectId), queryFn: () => inventoryRepo.projectInventory(projectId) });

/** Inventory entries also show in project timelines and notifications. */
export function useInventoryMutation<A, R>(fn: (args: A) => Promise<R>) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: inventoryKeys.all });
      void qc.invalidateQueries({ queryKey: ["projects"] });
      void qc.invalidateQueries({ queryKey: ["notifications"] });
    },
  });
}
