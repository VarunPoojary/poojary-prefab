"use client";

import { useRef } from "react";
import { describe } from "@/lib/drawings/measure/display";
import { measure, type MeasureKind } from "@/lib/drawings/measure/measure";
import type { SnapKind } from "@/lib/drawings/measure/snap";
import type { Point } from "@/lib/drawings/view";
import type { Overlay } from "../Stage";
import { draftResult, type Measure } from "./use-measure";

/** One measurement. Points come in as screen positions; the colour is the text colour around it. */
function Shape({ kind, p, label, strong }: { kind: MeasureKind | "scale"; p: Point[]; label?: string; strong?: boolean }) {
  if (!p.length) return null;
  const d = p.map((q, i) => `${i ? "L" : "M"}${q.x} ${q.y}`).join("");
  let at = p[0];
  let shift = { x: 0, y: -12 };
  if (kind === "area" && p.length > 2) at = { x: p.reduce((s, q) => s + q.x, 0) / p.length, y: p.reduce((s, q) => s + q.y, 0) / p.length };
  else if (kind === "angle" && p.length > 1) {
    at = p[1];
    shift = { x: 0, y: 26 };
  } else if (p.length > 1) {
    at = { x: (p[0].x + p[1].x) / 2, y: (p[0].y + p[1].y) / 2 };
    const length = Math.hypot(p[1].x - p[0].x, p[1].y - p[0].y) || 1;
    // Beside an upright line, above a level one.
    if (Math.abs(p[1].y - p[0].y) / length > 0.7) shift = { x: 44, y: 5 };
  }
  const tick = (a: Point, b: Point) => {
    const length = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    const [nx, ny] = [(-(b.y - a.y) / length) * 8, ((b.x - a.x) / length) * 8];
    return <path d={`M${a.x - nx} ${a.y - ny}L${a.x + nx} ${a.y + ny}`} />;
  };
  return (
    <g>
      <g fill="none" stroke="currentColor" strokeWidth={strong ? 3.5 : 2} strokeLinejoin="round">
        <path d={kind === "area" && p.length > 2 ? `${d}Z` : d} fill={kind === "area" ? "currentColor" : "none"} fillOpacity={0.12} />
        {(kind === "distance" || kind === "scale") && p.length === 2 ? (
          <>
            {tick(p[0], p[1])}
            {tick(p[1], p[0])}
          </>
        ) : null}
        {kind === "slope" && p.length === 2 ? <path d={`M${p[0].x} ${p[0].y}H${p[1].x}V${p[1].y}`} strokeWidth="1.25" strokeDasharray="5 4" /> : null}
      </g>
      {label ? (
        <text x={at.x + shift.x} y={at.y + shift.y} textAnchor="middle" fontSize={strong ? 16 : 14} fontWeight="600" fill="currentColor" stroke="#fff" strokeWidth="4" strokeLinejoin="round" paintOrder="stroke">
          {label}
        </text>
      ) : null}
    </g>
  );
}

/** Finger or mouse position within the stage. */
const locate = (e: React.PointerEvent<HTMLElement>): Point => {
  const box = e.currentTarget.offsetParent!.getBoundingClientRect();
  return { x: e.clientX - box.left, y: e.clientY - box.top };
};

const STEPS: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };

/** Saved measurements and the one being made. */
export function MeasureLayer({ m, overlay }: { m: Measure; overlay: Overlay }) {
  const { place, view, screen } = overlay;
  const { draft, hover, sheet } = m;
  const drag = useRef<{ index: number; from: Point; grabbed: Point } | null>(null);
  const live = draftResult(m);
  const shown = draft ? [...draft.points, ...(hover ? [hover.point] : [])] : [];
  return (
    <>
      <svg width={screen.width} height={screen.height} className="pointer-events-none absolute inset-0" aria-hidden="true" data-testid="measure-layer">
        {m.measurements
          .filter((x) => x.id !== draft?.saved?.id)
          .map((x) => (
            <g key={x.id} opacity={draft ? 0.45 : 1} className={x.needsReview ? "text-amber-700" : "text-emerald-700"}>
              <Shape
                kind={x.kind}
                p={x.points.map(place)}
                strong={x.id === m.picked}
                label={(m.labels && !draft) || x.id === m.picked ? describe(measure(x.kind, x.points, sheet, m.calibration)).main : undefined}
              />
            </g>
          ))}
        {draft ? (
          <g className="text-red-700">
            <Shape kind={draft.tool} p={shown.map(place)} strong label={live ? describe(live).main : undefined} />
          </g>
        ) : null}
        {hover ? <HoverMark at={place(hover.point)} snapped={hover.kind} /> : null}
      </svg>
      {draft?.points.map((p, i) => {
        const at = place(p);
        // Until all points are down, the next tap may be close to this one, so it must not be caught here.
        const loose = draft.tool === "area" || draft.points.length === (draft.tool === "angle" ? 3 : 2);
        return (
          <button
            key={i}
            type="button"
            aria-label={`Point ${i + 1}`}
            aria-pressed={draft.active === i}
            data-testid="point"
            className={`absolute flex -translate-x-1/2 -translate-y-1/2 touch-none items-center justify-center rounded-full ${draft.tool === "area" ? "h-9 w-9" : "h-12 w-12"} ${loose ? "cursor-move" : "pointer-events-none"}`}
            style={{ left: at.x, top: at.y }}
            onPointerDown={(e) => {
              e.stopPropagation();
              e.currentTarget.setPointerCapture(e.pointerId);
              drag.current = { index: i, from: p, grabbed: locate(e) };
              m.select(i);
            }}
            onPointerMove={(e) => {
              const d = drag.current;
              if (!d) return;
              const now = locate(e);
              const moved = { x: now.x - d.grabbed.x, y: now.y - d.grabbed.y };
              // Picking a point to look at it must not move it.
              if (Math.hypot(moved.x, moved.y) < 3) return;
              m.drag(d.index, { x: d.from.x + moved.x / (sheet.width * view.scale), y: d.from.y + moved.y / (sheet.height * view.scale) }, view, e.pointerType !== "mouse");
            }}
            onPointerUp={() => (drag.current = null)}
            onPointerCancel={() => (drag.current = null)}
            onDoubleClick={(e) => e.stopPropagation()}
            onKeyDown={(e) => {
              const step = STEPS[e.key];
              if (!step) return;
              e.preventDefault();
              m.nudge(step[0], step[1], view);
            }}
          >
            <span aria-hidden="true" className={`block h-4 w-4 rounded-full border-2 border-red-700 ${draft.active === i ? "bg-red-700/25" : "bg-white/60"}`} />
          </button>
        );
      })}
    </>
  );
}

/** Square for a corner or crossing, circle for a bolt centre, cross for a point on a line. */
function HoverMark({ at, snapped }: { at: Point; snapped: SnapKind | null }) {
  const mark = { fill: "none", stroke: "currentColor", strokeWidth: 2.5, className: "text-emerald-600" };
  if (snapped === "corner") return <rect x={at.x - 7} y={at.y - 7} width="14" height="14" {...mark} />;
  if (snapped === "centre") return <circle cx={at.x} cy={at.y} r="8" {...mark} />;
  if (snapped === "line") return <path d={`M${at.x - 6} ${at.y - 6}l12 12M${at.x + 6} ${at.y - 6}l-12 12`} {...mark} />;
  return <circle cx={at.x} cy={at.y} r="3" className="fill-red-700" />;
}
