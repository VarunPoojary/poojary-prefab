"use client";

import { useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import type { Size, View } from "@/lib/drawings/view";
import { isCancelled, type PDFPageProxy } from "./pdf";

const BASE_PIXELS = 1600;
const SETTLE_MS = 90;

/**
 * Draws one PDF page. Only the visible part is drawn at full sharpness, so an A0 sheet at high zoom needs no more
 * memory than the screen. While a finger is moving, the last picture is moved and stretched, over a rough copy of the whole sheet.
 */
export function PdfSurface({ page, sheet, screen, view, onReady }: { page: PDFPageProxy; sheet: Size; screen: Size; view: View; onReady: () => void }) {
  const base = useRef<HTMLCanvasElement>(null);
  const sharp = useRef<HTMLCanvasElement>(null);
  const [drawn, setDrawn] = useState<View | null>(null);

  useEffect(() => {
    const canvas = base.current!;
    const viewport = page.getViewport({ scale: BASE_PIXELS / Math.max(sheet.width, sheet.height) });
    canvas.width = Math.ceil(viewport.width);
    canvas.height = Math.ceil(viewport.height);
    const task = page.render({ canvas, viewport });
    task.promise.then(onReady, (e) => isCancelled(e) || console.error(e));
    return () => task.cancel();
  }, [page, sheet.width, sheet.height, onReady]);

  useEffect(() => {
    let task: ReturnType<PDFPageProxy["render"]> | undefined;
    const timer = setTimeout(() => {
      const ratio = Math.min(window.devicePixelRatio || 1, 2);
      const buffer = document.createElement("canvas");
      buffer.width = Math.round(screen.width * ratio);
      buffer.height = Math.round(screen.height * ratio);
      const viewport = page.getViewport({ scale: view.scale * ratio, offsetX: view.x * ratio, offsetY: view.y * ratio });
      task = page.render({ canvas: buffer, viewport });
      task.promise.then(
        () => {
          const canvas = sharp.current;
          if (!canvas) return;
          canvas.width = buffer.width;
          canvas.height = buffer.height;
          // PDF.js fills everything it draws on, so keep only the part that is the sheet.
          const x = Math.max(0, view.x * ratio);
          const y = Math.max(0, view.y * ratio);
          const w = Math.min(buffer.width, (view.x + sheet.width * view.scale) * ratio) - x;
          const h = Math.min(buffer.height, (view.y + sheet.height * view.scale) * ratio) - y;
          if (w > 0 && h > 0) canvas.getContext("2d")!.drawImage(buffer, x, y, w, h, x, y, w, h);
          // The new picture and its new position have to appear in the same frame.
          flushSync(() => setDrawn(view));
        },
        (e) => isCancelled(e) || console.error(e),
      );
    }, SETTLE_MS);
    return () => {
      clearTimeout(timer);
      task?.cancel();
    };
  }, [page, view, screen, sheet.width, sheet.height]);

  const k = drawn ? view.scale / drawn.scale : 1;
  return (
    <>
      <canvas
        ref={base}
        aria-hidden="true"
        className="absolute top-0 left-0 origin-top-left bg-white"
        style={{ width: sheet.width, height: sheet.height, transform: `translate(${view.x}px, ${view.y}px) scale(${view.scale})` }}
      />
      <canvas
        ref={sharp}
        aria-hidden="true"
        data-testid="sharp"
        data-drawn={drawn === view}
        className="absolute top-0 left-0 origin-top-left"
        style={{
          width: screen.width, height: screen.height, visibility: drawn ? "visible" : "hidden",
          transform: drawn ? `translate(${view.x - drawn.x * k}px, ${view.y - drawn.y * k}px) scale(${k})` : undefined,
        }}
      />
    </>
  );
}
