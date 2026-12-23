"use client";

import { Maximize, ZoomIn, ZoomOut } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Icon } from "@/components/ui/icons";
import { clampView, fitView, pinch, zoomAt, type Point, type Size, type View } from "@/lib/drawings/view";
import type { PDFPageProxy } from "./pdf";
import { PdfSurface } from "./PdfSurface";

/** Movement of a finger or the mouse, px, before it counts as a drag. */
const DRAG_PX = 8;

/** One sheet that can be dragged, pinched and zoomed. */
export function Stage({ sheet, source, children }: {
  sheet: Size;
  /** A PDF page, or the address of a photographed drawing. null while it is loading. */
  source: PDFPageProxy | string | null;
  /** Shown over the sheet, outside the area that listens for drags and the mouse wheel. */
  children?: React.ReactNode;
}) {
  const box = useRef<HTMLDivElement>(null);
  const fingers = useRef(new Map<number, Point>());
  const travelled = useRef(0);
  const [screen, setScreen] = useState<Size | null>(null);
  // null = fitted, and it stays fitted when the phone is turned.
  const [moved, setMoved] = useState<View | null>(null);
  const [ready, setReady] = useState(false);
  // Clamped here as well, because the screen may have changed size since the last move. Memoised so that unrelated
  // updates do not draw the page again.
  const view = useMemo(() => screen && (moved ? clampView(moved, sheet, screen) : fitView(sheet, screen)), [moved, sheet, screen]);
  const markReady = useCallback(() => setReady(true), []);

  useEffect(() => {
    const el = box.current!;
    const observer = new ResizeObserver(() => setScreen({ width: el.clientWidth, height: el.clientHeight }));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const change = useCallback(
    (next: (view: View, screen: Size) => View) => {
      if (screen) setMoved((old) => next(old ?? fitView(sheet, screen), screen));
    },
    [screen, sheet],
  );

  useEffect(() => {
    const el = box.current!;
    // React's own wheel listener cannot stop the page from scrolling.
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      const rect = el.getBoundingClientRect();
      const steps = e.deltaMode === WheelEvent.DOM_DELTA_LINE ? e.deltaY * 16 : e.deltaY;
      const factor = Math.exp(-Math.max(-300, Math.min(300, steps)) * (e.ctrlKey ? 0.01 : 0.0018));
      change((v, s) => zoomAt(v, { x: e.clientX - rect.left, y: e.clientY - rect.top }, factor, sheet, s));
    };
    el.addEventListener("wheel", wheel, { passive: false });
    return () => el.removeEventListener("wheel", wheel);
  }, [change, sheet]);

  const local = (e: { clientX: number; clientY: number }): Point => {
    const rect = box.current!.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  };

  function down(e: React.PointerEvent) {
    if (e.button !== 0 && e.button !== 1) return;
    box.current!.setPointerCapture(e.pointerId);
    if (!fingers.current.size) travelled.current = 0;
    fingers.current.set(e.pointerId, local(e));
    if (fingers.current.size > 1) travelled.current = Infinity;
  }

  function move(e: React.PointerEvent) {
    const from = fingers.current.get(e.pointerId);
    if (!from) return;
    const to = local(e);
    const others = [...fingers.current].filter(([id]) => id !== e.pointerId).map(([, p]) => p);
    travelled.current += Math.hypot(to.x - from.x, to.y - from.y);
    if (travelled.current < DRAG_PX) return;
    fingers.current.set(e.pointerId, to);
    if (others.length === 1) change((v, s) => pinch(v, [from, others[0]], [to, others[0]], sheet, s));
    else if (!others.length) change((v, s) => clampView({ ...v, x: v.x + to.x - from.x, y: v.y + to.y - from.y }, sheet, s));
  }

  const up = (e: React.PointerEvent) => void fingers.current.delete(e.pointerId);

  const zoom = (factor: number) => change((v, s) => zoomAt(v, { x: s.width / 2, y: s.height / 2 }, factor, sheet, s));
  const pan = (x: number, y: number) => change((v, s) => clampView({ ...v, x: v.x + x, y: v.y + y }, sheet, s));

  function key(e: React.KeyboardEvent) {
    const actions: Record<string, () => void> = {
      "+": () => zoom(1.5), "=": () => zoom(1.5), "-": () => zoom(1 / 1.5), "0": () => setMoved(null),
      ArrowLeft: () => pan(80, 0), ArrowRight: () => pan(-80, 0), ArrowUp: () => pan(0, 80), ArrowDown: () => pan(0, -80),
    };
    if (!actions[e.key] || e.ctrlKey || e.metaKey) return;
    e.preventDefault();
    actions[e.key]();
  }

  const tool = "flex h-11 w-11 items-center justify-center bg-white text-slate-700 transition-colors hover:bg-slate-100";
  return (
    <div className="relative min-h-0 min-w-0 flex-1 overflow-hidden bg-slate-300">
      <div
        ref={box}
        role="application"
        aria-label="Drawing sheet. Use + and - to zoom, arrow keys to move, 0 to fit."
        tabIndex={0}
        data-testid="stage"
        className="absolute inset-0 cursor-grab touch-none select-none overflow-hidden outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-red-700 active:cursor-grabbing"
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={up}
        onPointerCancel={up}
        onDoubleClick={(e) => {
          const at = local(e);
          change((v, s) => zoomAt(v, at, 2, sheet, s));
        }}
        onKeyDown={key}
      >
        {view && screen && source ? (
          typeof source === "string" ? (
            // eslint-disable-next-line @next/next/no-img-element -- a stored file, not a public image
            <img
              src={source}
              alt=""
              draggable={false}
              onLoad={markReady}
              className="absolute left-0 top-0 max-w-none origin-top-left"
              style={{ width: sheet.width, height: sheet.height, transform: `translate(${view.x}px, ${view.y}px) scale(${view.scale})` }}
            />
          ) : (
            <PdfSurface page={source} sheet={sheet} screen={screen} view={view} onReady={markReady} />
          )
        ) : null}
      </div>
      {!ready ? (
        <p role="status" className="pointer-events-none absolute inset-x-0 top-1/3 text-center text-sm font-medium text-slate-700">
          <span className="rounded-lg bg-white px-4 py-2">Opening the sheet…</span>
        </p>
      ) : null}
      <div className="absolute right-3 top-3 grid divide-y divide-slate-200 overflow-hidden rounded-lg border border-slate-300">
        <button type="button" className={tool} aria-label="Zoom in" onClick={() => zoom(1.5)}>
          <Icon icon={ZoomIn} size={18} />
        </button>
        <button type="button" className={tool} aria-label="Zoom out" onClick={() => zoom(1 / 1.5)}>
          <Icon icon={ZoomOut} size={18} />
        </button>
        <button type="button" className={tool} aria-label="Fit to screen" onClick={() => setMoved(null)}>
          <Icon icon={Maximize} size={18} />
        </button>
      </div>
      {children}
    </div>
  );
}
