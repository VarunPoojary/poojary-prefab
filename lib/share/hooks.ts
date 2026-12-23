"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { shareRepo } from "./index";

const key = (projectId: string) => ["projects", "share-links", projectId] as const;

export const useShareLinks = (projectId: string) => useQuery({ queryKey: key(projectId), queryFn: () => shareRepo.list(projectId), retry: false });

export function useShareAction<A, R>(projectId: string, run: (args: A) => Promise<R>) {
  const qc = useQueryClient();
  return useMutation({ mutationFn: run, onSuccess: () => qc.invalidateQueries({ queryKey: key(projectId) }) });
}
