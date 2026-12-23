"use client";

import { useEffect, useState } from "react";
import { drawingRepo, type DrawingSheet, type Measurement } from "@/lib/drawings";
import { useDrawingAction } from "@/lib/drawings/hooks";
import { readGeometry } from "@/lib/drawings/measure/geometry";
import { distanceTo, measure, needsScale, pointsNeeded, straighten, toUnits, type Calibration, type MeasureKind } from "@/lib/drawings/measure/measure";
import { Snapper, type SnapKind } from "@/lib/drawings/measure/snap";
import type { Point, View } from "@/lib/drawings/view";
import { loadPdfJs } from "@/lib/pdf/pdfjs";
import type { PDFPageProxy } from "../pdf";

export type Tool = MeasureKind | "scale";
export interface Draft {
  tool: Tool;
  points: Point[];
  /** Point shown in the magnifier and moved by the arrows. */
  active: number | null;
  /** Set when changing a saved one. */
  saved?: Measurement;
}
export interface Hover {
  point: Point;
  kind: SnapKind | null;
}

const TOUCH_PX = 18;
const MOUSE_PX = 10;
const limit = (tool: Tool) => (tool === "scale" ? { min: 2, max: 2 } : pointsNeeded[tool]);
const inside = (p: Point): Point => ({ x: Math.min(1, Math.max(0, p.x)), y: Math.min(1, Math.max(0, p.y)) });

/** Measuring on one sheet: the tool in use, the points placed so far, and saving. */
export function useMeasure({ projectId, sheet, calibration, measurements, page }: {
  projectId: string;
  sheet: DrawingSheet;
  calibration: Calibration | null;
  measurements: Measurement[];
  page: PDFPageProxy | null;
}) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [hover, setHover] = useState<Hover | null>(null);
  const [picked, setPicked] = useState<string | null>(null);
  const [straight, setStraight] = useState(false);
  const [snap, setSnap] = useState(true);
  const [labels, setLabels] = useState(true);
  const [problem, setProblem] = useState<string | null>(null);
  const action = useDrawingAction(projectId);
  const snapper = useSnapper(page, open);

  /** Applies snapping, then the straight lock, so a locked line still ends level with the thing it was snapped to. */
  function refine(raw: Point, index: number, d: Draft, view: View, touch: boolean): Hover {
    const found = snap && snapper ? snapper.find(toUnits(raw, sheet), (touch ? TOUCH_PX : MOUSE_PX) / view.scale) : null;
    let point = found ? { x: found.x / sheet.width, y: found.y / sheet.height } : raw;
    const anchor = index > 0 ? d.points[index - 1] : d.points[1];
    if (straight && anchor && d.tool !== "slope" && d.tool !== "angle") point = straighten(anchor, point, sheet);
    return { point: inside(point), kind: found?.kind ?? null };
  }

  const replace = (index: number, p: Point) => setDraft((d) => d && { ...d, active: index, points: d.points.map((q, i) => (i === index ? p : q)) });

  function run(change: () => Promise<unknown>, after?: () => void) {
    setProblem(null);
    action.mutate(change, { onSuccess: after, onError: (e) => setProblem(e.message) });
  }

  function begin(tool: Tool) {
    setDraft({ tool, points: [], active: null });
    setOpen(true);
    setPicked(null);
    setHover(null);
    setProblem(null);
  }
  function stop() {
    setDraft(null);
    setHover(null);
    setProblem(null);
  }
  function pick(id: string | null) {
    setPicked(id);
    setProblem(null);
    if (id) setOpen(true);
  }

  return {
    sheet, calibration, measurements,
    open, draft, hover, picked, straight, snap, labels, problem,
    busy: action.isPending,
    canSnap: !!snapper,
    selected: measurements.find((m) => m.id === picked) ?? null,
    setStraight, setSnap, setLabels, begin, stop, pick,
    openPanel: () => setOpen(true),
    close: () => {
      stop();
      setOpen(false);
      setPicked(null);
    },
    select: (index: number) => setDraft((d) => d && { ...d, active: index }),

    tap(p: Point, view: View, touch: boolean) {
      if (draft) {
        const index = draft.points.length;
        if (index >= limit(draft.tool).max) return;
        const { point } = refine(p, index, draft, view, touch);
        const last = draft.points[index - 1];
        // The same place twice is a double tap, not a second point.
        if (!last || Math.hypot((point.x - last.x) * sheet.width, (point.y - last.y) * sheet.height) * view.scale > 2)
          setDraft({ ...draft, points: [...draft.points, point], active: index });
        setHover(null);
        return;
      }
      const reach = (touch ? TOUCH_PX : MOUSE_PX) / view.scale;
      const near = measurements
        .map((m) => ({ id: m.id, d: distanceTo(m.points, m.kind === "area", p, sheet) }))
        .filter((m) => m.d <= reach)
        .sort((a, b) => a.d - b.d)[0];
      pick(near?.id ?? null);
    },
    point(p: Point | null, view: View) {
      if (!draft || !p || draft.points.length >= limit(draft.tool).max) {
        if (hover) setHover(null);
        return;
      }
      setHover(refine(p, draft.points.length, draft, view, false));
    },
    drag(index: number, raw: Point, view: View, touch: boolean) {
      if (draft) replace(index, refine(raw, index, draft, view, touch).point);
    },
    /** One screen pixel, so zooming in makes the arrows finer. */
    nudge(dx: number, dy: number, view: View) {
      if (!draft || draft.active === null) return;
      const p = draft.points[draft.active];
      replace(draft.active, inside({ x: p.x + dx / (sheet.width * view.scale), y: p.y + dy / (sheet.height * view.scale) }));
    },
    undo: () => setDraft((d) => d && { ...d, points: d.points.slice(0, -1), active: d.points.length > 1 ? d.points.length - 2 : null }),
    edit(m: Measurement) {
      begin(m.kind);
      setDraft({ tool: m.kind, points: m.points, active: 0, saved: m });
    },

    save(label: string, onSaved: () => void) {
      if (!draft || draft.tool === "scale") return;
      const { tool: kind, points, saved } = draft;
      run(
        () => drawingRepo.saveMeasurement(projectId, { id: saved?.id, sheetId: sheet.id, kind, points, label }),
        () => {
          onSaved();
          if (saved) {
            stop();
            setPicked(saved.id);
            // Ready for the next one of the same kind: bolts are measured one after the other.
          } else begin(kind);
        },
      );
    },
    rename: (m: Measurement, label: string) => run(() => drawingRepo.saveMeasurement(projectId, { ...m, label })),
    remove: (m: Measurement) => run(() => drawingRepo.deleteMeasurement(projectId, m.id), () => setPicked(null)),
    confirm: (m: Measurement) => run(() => drawingRepo.confirmMeasurement(projectId, m.id)),
    saveScale: (c: Calibration) => run(() => drawingRepo.setScale(projectId, sheet.id, c), stop),
    confirmScale: () => run(() => drawingRepo.confirmScale(projectId, sheet.id)),
  };
}
export type Measure = ReturnType<typeof useMeasure>;

/** Reading of a draft, using the point under the mouse while the last one is still missing. */
export function draftResult({ draft, hover, sheet, calibration }: Measure) {
  if (!draft || draft.tool === "scale") return null;
  const { min, max } = pointsNeeded[draft.tool];
  const points = hover && draft.points.length < max ? [...draft.points, hover.point] : draft.points;
  if (points.length < min || (needsScale(draft.tool) && !calibration)) return null;
  return measure(draft.tool, points, sheet, calibration);
}

/** Reads the lines of the page once, when someone starts to measure. A photo or a scan has none, and then there is nothing to snap to. */
function useSnapper(page: PDFPageProxy | null, wanted: boolean): Snapper | null {
  const [ready, setReady] = useState<{ page: PDFPageProxy; snapper: Snapper | null } | null>(null);
  const done = ready?.page === page;
  useEffect(() => {
    if (!page || !wanted || done) return;
    let stopped = false;
    (async () => {
      const [ops, { OPS }] = await Promise.all([page.getOperatorList(), loadPdfJs()]);
      if (stopped) return;
      const snapper = new Snapper(readGeometry(ops, OPS, page.getViewport({ scale: 1 }).transform));
      setReady({ page, snapper: snapper.empty ? null : snapper });
    })().catch((e) => {
      console.error("Lines of this sheet could not be read", e);
      if (!stopped) setReady({ page, snapper: null });
    });
    return () => {
      stopped = true;
    };
  }, [page, wanted, done]);
  return done ? (ready?.snapper ?? null) : null;
}
