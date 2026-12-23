"use client";

import { useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import type { Point, Size } from "@/lib/drawings/view";
import { isCancelled, type PDFPageProxy } from "../pdf";

const SIZE = 116;

/** Enlarged picture of the exact point, because a finger covers what it is pointing at. */
export function Loupe({ source, sheet, point, scale, at, screen }: {
  source: PDFPageProxy | string;
  sheet: Size;
  point: Point;
  scale: number;
  /** Where the point is on the screen, so that the magnifier can keep out of its way. */
  at: Point;
  screen: Size;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [drawn, setDrawn] = useState<{ x: number; y: number; zoom: number } | null>(null);
  const zoom = Math.min(Math.max(scale * 4, 4), 48);
  const [x, y] = [point.x * sheet.width * zoom, point.y * sheet.height * zoom];

  useEffect(() => {
    if (typeof source === "string") return;
    let task: ReturnType<PDFPageProxy["render"]> | undefined;
    const timer = setTimeout(() => {
      const ratio = Math.min(window.devicePixelRatio || 1, 2);
      const buffer = document.createElement("canvas");
      buffer.width = buffer.height = SIZE * ratio;
      const middle = (SIZE / 2) * ratio;
      task = source.render({ canvas: buffer, viewport: source.getViewport({ scale: zoom * ratio, offsetX: middle - x * ratio, offsetY: middle - y * ratio }) });
      task.promise.then(
        () => {
          const el = canvas.current;
          if (!el) return;
          el.width = el.height = buffer.width;
          el.getContext("2d")!.drawImage(buffer, 0, 0);
          flushSync(() => setDrawn({ x, y, zoom }));
        },
        (e) => isCancelled(e) || console.error(e),
      );
    }, 16);
    return () => {
      clearTimeout(timer);
      task?.cancel();
    };
  }, [source, x, y, zoom]);

  const shift = drawn && drawn.zoom === zoom ? { x: drawn.x - x, y: drawn.y - y } : null;
  const inTheWay = at.x < SIZE + 50 && at.y > screen.height - SIZE - 50;
  return (
    <div
      role="img"
      aria-label="Magnified view of the point"
      data-testid="loupe"
      className={`pointer-events-none absolute bottom-2 overflow-hidden rounded-full border-2 border-slate-700 bg-white ${inTheWay ? "right-2" : "left-2"}`}
      style={{ width: SIZE + 4, height: SIZE + 4 }}
    >
      {typeof source === "string" ? (
        // eslint-disable-next-line @next/next/no-img-element -- a stored file, not a public image
        <img
          src={source}
          alt=""
          className="absolute left-0 top-0 max-w-none origin-top-left"
          style={{ width: sheet.width, height: sheet.height, transform: `translate(${SIZE / 2 - x}px, ${SIZE / 2 - y}px) scale(${zoom})` }}
        />
      ) : (
        <canvas ref={canvas} style={{ width: SIZE, height: SIZE, visibility: shift ? "visible" : "hidden", transform: shift ? `translate(${shift.x}px, ${shift.y}px)` : undefined }} />
      )}
      <svg viewBox="0 0 116 116" className="absolute inset-0 h-full w-full text-red-700" aria-hidden="true">
        {/* Open in the middle, so the crosshair does not hide the point itself. */}
        <path d="M0 58H50M66 58H116M58 0V50M58 66V116" stroke="currentColor" strokeWidth="1.25" />
        <circle cx="58" cy="58" r="1.25" fill="currentColor" />
      </svg>
    </div>
  );
}
