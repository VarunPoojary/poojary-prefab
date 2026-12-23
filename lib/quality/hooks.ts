"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { qualityRepo } from "./index";

/** Under "projects", so that a change to the project, its team or its pins refreshes these too. */
export const qualityKeys = {
  project: (projectId: string) => ["projects", "quality", projectId] as const,
  mine: ["projects", "my-snags"] as const,
};

export const useQuality = (projectId: string, enabled = true) =>
  useQuery({
    queryKey: qualityKeys.project(projectId),
    queryFn: () => qualityRepo.open(projectId),
    enabled,
    retry: (n, e) => e.name !== "NotFoundError" && e.name !== "ForbiddenError" && n < 2,
  });

export const useMySnags = () => useQuery({ queryKey: qualityKeys.mine, queryFn: () => qualityRepo.mySnags() });

/** Runs one change to snags, checklists or the gate, then shows the new state everywhere. */
export function useQualityAction(projectId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (change: () => Promise<unknown>) => change(),
    onSuccess: async () => {
      void qc.invalidateQueries({ queryKey: ["notifications"] });
      void qc.invalidateQueries({ queryKey: ["projects"] });
      await qc.invalidateQueries({ queryKey: qualityKeys.project(projectId) });
    },
  });
}

/** One checklist answer. Lighter than useQualityAction: it is called for every tap. */
export function useAnswer(projectId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ checklistId, questionId, ...input }: { checklistId: string; questionId: string } & Parameters<typeof qualityRepo.answer>[3]) => qualityRepo.answer(projectId, checklistId, questionId, input),
    onSuccess: () => qc.invalidateQueries({ queryKey: qualityKeys.project(projectId) }),
  });
}
