"use client";

import { useState } from "react";
import { drawingRepo, type DrawingSheet, type EntryInput, type OpenDrawing } from "@/lib/drawings";
import { useSiteAction } from "@/lib/drawings/hooks";
import type { Point } from "@/lib/drawings/view";
import type { Place } from "@/lib/building/place";
import type { PDFPageProxy } from "../pdf";
import { useSheetGrid } from "./use-sheet-grid";

type Mode = { kind: "idle" } | { kind: "add"; point: Point | null } | { kind: "open"; id: string } | { kind: "move"; id: string; point: Point };

/** Pins of one sheet: the one that is open, or the one being placed. */
export function usePins({ data, sheet, page, initial }: { data: OpenDrawing; sheet: DrawingSheet; page: PDFPageProxy | null; /** Opened from a link. */ initial: string | null }) {
  const projectId = data.project.id;
  const pins = data.pins.filter((x) => x.sheetId === sheet.id);
  const [mode, setMode] = useState<Mode>(() => (initial && pins.some((x) => x.id === initial) ? { kind: "open", id: initial } : { kind: "idle" }));
  const [shown, setShown] = useState(true);
  // undefined: nothing chosen by hand, so the place read from the sheet is used.
  const [chosen, setChosen] = useState<Place | null | undefined>(undefined);
  const [problem, setProblem] = useState<string | null>(null);
  const action = useSiteAction(projectId);
  const { grid, suggest } = useSheetGrid(page, mode.kind === "add" || mode.kind === "move", data.site.grid);
  const point = mode.kind === "add" || mode.kind === "move" ? mode.point : null;
  const selected = mode.kind === "open" || mode.kind === "move" ? (pins.find((x) => x.id === mode.id) ?? null) : null;
  const moved = mode.kind === "move" && selected && (selected.x !== mode.point.x || selected.y !== mode.point.y);
  const suggestion = point && (mode.kind === "add" || moved) ? suggest(point, sheet) : null;
  const place = chosen !== undefined ? chosen : (suggestion ?? (mode.kind === "move" ? (selected?.place ?? null) : null));

  const go = (next: Mode) => {
    setMode(next);
    setChosen(undefined);
    setProblem(null);
  };
  function run(change: () => Promise<unknown>, after?: (result: unknown) => void) {
    setProblem(null);
    action.mutate(change, { onSuccess: after, onError: (e) => setProblem(e.message) });
  }
  // A pin that was deleted, here or on another device, closes its panel.
  const open = mode.kind === "add" || !!selected;
  return {
    pins, mode, shown, selected, point, place, grid, problem, open,
    suggested: chosen === undefined && !!suggestion,
    busy: action.isPending,
    /** The place being set on the sheet. */
    at: point && { sheetId: sheet.id, point },
    /** A tap sets the place. */
    placing: open && (mode.kind === "add" || mode.kind === "move"),
    setShown,
    setPlace: (p: Place | null) => setChosen(p),
    begin: () => {
      setShown(true);
      go({ kind: "add", point: null });
    },
    pick: (id: string) => go({ kind: "open", id }),
    move: () => selected && go({ kind: "move", id: selected.id, point: { x: selected.x, y: selected.y } }),
    close: () => go({ kind: "idle" }),
    tap: (p: Point) => setMode((m) => (m.kind === "add" || m.kind === "move" ? { ...m, point: p } : m)),
    save: (input: EntryInput) => point && run(() => drawingRepo.addPin(projectId, { ...input, place, at: { sheetId: sheet.id, point } }), () => go({ kind: "idle" })),
    saveMove: () => selected && point && run(() => drawingRepo.movePin(projectId, selected.id, { place, at: { sheetId: sheet.id, point } }), () => go({ kind: "open", id: selected.id })),
    confirm: () => selected && run(() => drawingRepo.confirmPin(projectId, sheet.docId, selected.id)),
  };
}
export type Pins = ReturnType<typeof usePins>;
