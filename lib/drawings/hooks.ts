"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { drawingRepo } from "./index";
import type { Approval, SheetInput } from "./types";

const retry = (n: number, e: Error) => e.name !== "NotFoundError" && e.name !== "ForbiddenError" && n < 2;

/** Under "projects", so an upload, a removal or a team change refreshes the drawings too. */
export const drawingKeys = {
  list: (projectId: string) => ["projects", "drawings", projectId] as const,
  photos: (projectId: string) => ["projects", "drawings", projectId, "photos"] as const,
  open: (projectId: string, docId: string) => ["projects", "drawings", projectId, docId] as const,
};

export const useDrawings = (projectId: string) => useQuery({ queryKey: drawingKeys.list(projectId), queryFn: () => drawingRepo.list(projectId), retry });

export const useOpenDrawing = (projectId: string, docId: string) =>
  useQuery({ queryKey: drawingKeys.open(projectId, docId), queryFn: () => drawingRepo.open(projectId, docId), retry });

export const useProjectPhotos = (projectId: string) => useQuery({ queryKey: drawingKeys.photos(projectId), queryFn: () => drawingRepo.photos(projectId), retry });

function useDrawingMutation<A, R>(projectId: string, fn: (args: A) => Promise<R>, alsoTimeline = false) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: async () => {
      if (alsoTimeline) {
        void qc.invalidateQueries({ queryKey: ["projects"] });
        void qc.invalidateQueries({ queryKey: ["notifications"] });
      }
      await qc.invalidateQueries({ queryKey: drawingKeys.list(projectId) });
    },
  });
}

export const useSaveSheets = (projectId: string) => useDrawingMutation(projectId, ({ docId, sheets }: { docId: string; sheets: SheetInput[] }) => drawingRepo.saveSheets(projectId, docId, sheets));
export const useRenameSheet = (projectId: string) =>
  useDrawingMutation(projectId, ({ sheetId, ...input }: { sheetId: string; number: string; name: string }) => drawingRepo.renameSheet(projectId, sheetId, input));
/** Runs one change to scales or measurements, then shows the new state. */
export const useDrawingAction = (projectId: string) => useDrawingMutation(projectId, (change: () => Promise<unknown>) => change());
/** The same for pins, whose notes are on the timeline too. */
export const useSiteAction = (projectId: string) => useDrawingMutation(projectId, (change: () => Promise<unknown>) => change(), true);
export const useSetApproval = (projectId: string) =>
  useDrawingMutation(projectId, ({ docId, approval }: { docId: string; approval: Approval | null }) => drawingRepo.setApproval(projectId, docId, approval), true);
