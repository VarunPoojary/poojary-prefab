"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { memberRepo } from "./index";

/** Under "projects", so that a change to the project, its challans or its grid refreshes it too. */
export const memberKeys = { project: (projectId: string) => ["projects", "site-work", projectId] as const };

export const useSiteWork = (projectId: string) =>
  useQuery({
    queryKey: memberKeys.project(projectId),
    queryFn: () => memberRepo.open(projectId),
    retry: (n, e) => e.name !== "NotFoundError" && e.name !== "ForbiddenError" && n < 2,
  });

/** Runs one change to the site records, then shows the new state everywhere. */
export function useSiteWorkAction(projectId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (change: () => Promise<unknown>) => change(),
    onSuccess: async () => {
      void qc.invalidateQueries({ queryKey: ["notifications"] });
      void qc.invalidateQueries({ queryKey: ["challans"] });
      void qc.invalidateQueries({ queryKey: ["projects"] });
      await qc.invalidateQueries({ queryKey: memberKeys.project(projectId) });
    },
  });
}
