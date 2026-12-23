import type { Point, Size } from "../view";

/**
 * Measuring on a sheet. Points are 0–1 of the sheet. A sheet is not square, so nothing here may measure in
 * 0–1 directly: points are first turned into sheet units (PDF points, 1/72 inch of paper, or photo pixels).
 */
export type Calibration =
  | { method: "twoPoint"; a: Point; b: Point; realMm: number }
  /** Printed scale, 1:ratio. Only true for a PDF, where a sheet unit has a known size on paper. */
  | { method: "scale"; ratio: number };
export type MeasureKind = "distance" | "area" | "slope" | "angle";

export const MM_PER_POINT = 25.4 / 72;
export const MAX_AREA_POINTS = 60;

export const toUnits = (p: Point, s: Size): Point => ({ x: p.x * s.width, y: p.y * s.height });
const gap = (a: Point, b: Point) => Math.hypot(b.x - a.x, b.y - a.y);

/** Real millimetres for one sheet unit, or null if the calibration cannot give one. */
export function mmPerUnit(c: Calibration | null, s: Size): number | null {
  if (!c) return null;
  if (c.method === "scale") return c.ratio > 0 ? c.ratio * MM_PER_POINT : null;
  const length = gap(toUnits(c.a, s), toUnits(c.b, s));
  return length > 0 && c.realMm > 0 ? c.realMm / length : null;
}

/** What 1:N a PDF's calibration works out to. */
export const scaleRatio = (mmPerPt: number) => mmPerPt / MM_PER_POINT;

const usual = [1, 2, 5, 10, 15, 20, 25, 30, 40, 50, 60, 75, 80, 100, 120, 125, 150, 175, 200, 250, 300, 400, 500, 600, 750, 1000];

/** The usual drawing scale within 1%, or null. null is a sign of a wrong point, a wrong figure, or a print that was resized. */
export function usualScale(ratio: number): number | null {
  const nearest = usual.reduce((a, b) => (Math.abs(b - ratio) < Math.abs(a - ratio) ? b : a));
  return Math.abs(nearest - ratio) / nearest <= 0.01 ? nearest : null;
}

export const pointsNeeded: Record<MeasureKind, { min: number; max: number }> = {
  distance: { min: 2, max: 2 },
  slope: { min: 2, max: 2 },
  angle: { min: 3, max: 3 },
  area: { min: 3, max: MAX_AREA_POINTS },
};

export const needsScale = (kind: MeasureKind) => kind === "distance" || kind === "area";

export type Result =
  | { kind: "distance"; mm: number }
  | { kind: "area"; sqM: number; perimeterMm: number }
  /** Degrees from horizontal, 0–90. run is the N of 1:N, or null for a level or upright line. */
  | { kind: "slope"; degrees: number; run: number | null }
  | { kind: "angle"; degrees: number };
export type Problem = "noScale" | "points" | "crossed";

export function measure(kind: MeasureKind, points: Point[], sheet: Size, calibration: Calibration | null): Result | Problem {
  const { min, max } = pointsNeeded[kind];
  if (points.length < min || points.length > max) return "points";
  const p = points.map((q) => toUnits(q, sheet));
  if (kind === "slope") {
    const [dx, dy] = [Math.abs(p[1].x - p[0].x), Math.abs(p[1].y - p[0].y)];
    if (!dx && !dy) return "points";
    const degrees = (Math.atan2(dy, dx) * 180) / Math.PI;
    return { kind, degrees, run: degrees < 0.02 || degrees > 89.98 ? null : dx / dy };
  }
  if (kind === "angle") {
    // The corner is the second point, as people naturally tap: along one side, corner, along the other.
    const [u, v] = [{ x: p[0].x - p[1].x, y: p[0].y - p[1].y }, { x: p[2].x - p[1].x, y: p[2].y - p[1].y }];
    if (!Math.hypot(u.x, u.y) || !Math.hypot(v.x, v.y)) return "points";
    return { kind, degrees: (Math.atan2(Math.abs(u.x * v.y - u.y * v.x), u.x * v.x + u.y * v.y) * 180) / Math.PI };
  }
  const mm = mmPerUnit(calibration, sheet);
  if (!mm) return "noScale";
  if (kind === "distance") return { kind, mm: gap(p[0], p[1]) * mm };
  if (crosses(p)) return "crossed";
  const twice = p.reduce((total, a, i) => {
    const b = p[(i + 1) % p.length];
    return total + a.x * b.y - b.x * a.y;
  }, 0);
  const around = p.reduce((total, a, i) => total + gap(a, p[(i + 1) % p.length]), 0);
  return { kind, sqM: (Math.abs(twice) / 2) * mm * mm * 1e-6, perimeterMm: around * mm };
}

const side = (a: Point, b: Point, c: Point) => Math.sign((b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x));

/** True if the outline crosses itself. The area formula would then subtract one part from the other. */
function crosses(p: Point[]): boolean {
  const n = p.length;
  for (let i = 0; i < n; i++) {
    for (let j = i + 2; j < n; j++) {
      if (i === 0 && j === n - 1) continue; // Neighbours share a corner.
      const [a, b, c, d] = [p[i], p[i + 1], p[j], p[(j + 1) % n]];
      if (side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0) return true;
    }
  }
  return false;
}

/** Moves p so that the line from anchor is exactly level or upright on the sheet, whichever is nearer. */
export function straighten(anchor: Point, p: Point, s: Size): Point {
  const [a, b] = [toUnits(anchor, s), toUnits(p, s)];
  return Math.abs(b.x - a.x) >= Math.abs(b.y - a.y) ? { x: p.x, y: anchor.y } : { x: anchor.x, y: p.y };
}

/** Distance in sheet units from p to a saved measurement, for picking it with a tap. */
export function distanceTo(points: Point[], closed: boolean, p: Point, s: Size): number {
  const q = toUnits(p, s);
  const line = points.map((x) => toUnits(x, s));
  if (closed && line.length > 2) line.push(line[0]);
  let best = Infinity;
  for (let i = 1; i < line.length; i++) best = Math.min(best, gap(q, nearestOn(line[i - 1], line[i], q)));
  return best;
}

export function nearestOn(a: Point, b: Point, p: Point): Point {
  const [dx, dy] = [b.x - a.x, b.y - a.y];
  const length2 = dx * dx + dy * dy;
  const t = length2 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / length2)) : 0;
  return { x: a.x + t * dx, y: a.y + t * dy };
}
