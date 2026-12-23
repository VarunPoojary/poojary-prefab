"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { inventoryKeys } from "@/lib/inventory/hooks";
import { challanRepo } from "./index";
import type { ChallanFilters, ChallanInput } from "./types";

export const challanKeys = {
  all: ["challans"] as const,
  access: ["challans", "access"] as const,
  list: (f: ChallanFilters) => ["challans", "list", f] as const,
  detail: (id: string) => ["challans", "detail", id] as const,
  projects: ["challans", "projects"] as const,
  stock: ["inventory", "challan-stock"] as const,
  pieces: (projectId: string) => ["challans", "pieces", projectId] as const,
};

export const useChallanAccess = () => useQuery({ queryKey: challanKeys.access, queryFn: () => challanRepo.access() });
export const useChallans = (f: ChallanFilters = {}) => useQuery({ queryKey: challanKeys.list(f), queryFn: () => challanRepo.list(f) });
export const useChallan = (id: string | null) => useQuery({ queryKey: challanKeys.detail(id ?? ""), queryFn: () => challanRepo.get(id!), enabled: !!id });

export const useChallanProjects = () => useQuery({ queryKey: challanKeys.projects, queryFn: () => challanRepo.projectOptions() });

export const useChallanStock = () => useQuery({ queryKey: challanKeys.stock, queryFn: () => challanRepo.stockItems() });
export const usePieceOptions = (projectId: string) => useQuery({ queryKey: challanKeys.pieces(projectId), queryFn: () => challanRepo.pieceOptions(projectId), enabled: !!projectId });
export const usePrefill = () => useMutation({ mutationFn: (projectId: string) => challanRepo.prefill(projectId) });

/** Challans move stock, so the inventory, project timelines and notifications refresh too. */
function useChallanMutation<A, R>(fn: (args: A) => Promise<R>) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: challanKeys.all });
      void qc.invalidateQueries({ queryKey: inventoryKeys.all });
      void qc.invalidateQueries({ queryKey: ["projects"] });
      void qc.invalidateQueries({ queryKey: ["notifications"] });
    },
  });
}

export const useSaveChallan = () => useChallanMutation(({ id, input }: { id: string | null; input: ChallanInput }) => (id ? challanRepo.update(id, input) : challanRepo.create(input)));
export const useDeleteChallan = () => useChallanMutation((id: string) => challanRepo.remove(id));
