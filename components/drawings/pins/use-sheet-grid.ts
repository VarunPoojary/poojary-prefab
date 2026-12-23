"use client";

import { useEffect, useMemo, useState } from "react";
import { buildGrid } from "@/lib/building/grid";
import { findSheetGrid, suggestPlace, type Place, type SheetGrid } from "@/lib/building/place";
import type { SiteGrid } from "@/lib/drawings";
import { readGeometry } from "@/lib/drawings/measure/geometry";
import type { Point, Size } from "@/lib/drawings/view";
import { loadPdfJs } from "@/lib/pdf/pdfjs";
import type { PDFPageProxy } from "../pdf";

/** Reads the grid bubbles of the open sheet, so that a tap can suggest "Grid B-3". Suggests nothing on photos and on sheets without a grid. */
export function useSheetGrid(page: PDFPageProxy | null, wanted: boolean, saved: SiteGrid | null) {
  const grid = useMemo(() => saved && buildGrid(saved), [saved]);
  const [found, setFound] = useState<{ page: PDFPageProxy; grid: typeof grid; sheet: SheetGrid | null } | null>(null);
  const done = !!found && found.page === page && found.grid === grid;
  useEffect(() => {
    if (!page || !wanted || !grid || done) return;
    let stopped = false;
    (async () => {
      const [text, ops, { OPS }] = await Promise.all([page.getTextContent(), page.getOperatorList(), loadPdfJs()]);
      if (stopped) return;
      const view = page.getViewport({ scale: 1 });
      const labels = text.items.flatMap((i) => {
        if (!("str" in i) || !i.str.trim() || i.str.trim().length > 3) return [];
        // The middle of the letters, not the start of their baseline.
        const [a, b, c, d, e, f] = i.transform as number[];
        const along = Math.hypot(a, b) || 1;
        const [x, y] = view.convertToViewportPoint(e + (a / along) * (i.width / 2) + c * 0.35, f + (b / along) * (i.width / 2) + d * 0.35);
        return [{ text: i.str, x, y }];
      });
      setFound({ page, grid, sheet: findSheetGrid(labels, readGeometry(ops, OPS, view.transform).centres, grid) });
    })().catch((e) => {
      console.error("The grid of this sheet could not be read", e);
      if (!stopped) setFound({ page, grid, sheet: null });
    });
    return () => {
      stopped = true;
    };
  }, [page, wanted, done, grid]);
  const sheet = done ? found.sheet : null;
  return {
    grid,
    suggest: (p: Point, size: Size): Place | null => (sheet && grid ? suggestPlace({ x: p.x * size.width, y: p.y * size.height }, sheet, grid) : null),
  };
}
