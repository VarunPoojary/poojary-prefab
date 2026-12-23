"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { reportRepo } from "./index";

/** Under "projects", so that a team change refreshes it too. */
export const reportKeys = { project: (projectId: string) => ["projects", "reports", projectId] as const };

export const useReports = (projectId: string) =>
  useQuery({
    queryKey: reportKeys.project(projectId),
    queryFn: () => reportRepo.open(projectId),
    retry: (n, e) => e.name !== "NotFoundError" && e.name !== "ForbiddenError" && n < 2,
  });

/** Runs one change to the reports, then shows the new state, the timeline included. */
export function useReportAction() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (change: () => Promise<unknown>) => change(),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["projects"] }),
  });
}
