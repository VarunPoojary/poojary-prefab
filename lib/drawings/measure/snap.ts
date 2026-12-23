import type { Point } from "../view";
import type { Geometry } from "./geometry";
import { nearestOn } from "./measure";

export type SnapKind = "corner" | "centre" | "line";
export type Snap = Point & { kind: SnapKind };

const CELL = 24;
/** Grid lines are often drawn as separate dashes, so two lines may meet in a gap this wide (sheet units, about 3 mm of paper). */
const REACH = 9;
const NEAR_LIMIT = 80;

/** Finds the line crossing, line end, circle centre or line closest to a tap. Everything is in sheet units. */
export class Snapper {
  private cells = new Map<string, number[]>();
  constructor(private geometry: Geometry) {
    const { lines } = geometry;
    for (let i = 0; i < lines.length; i += 4) {
      const [x1, y1, x2, y2] = [lines[i], lines[i + 1], lines[i + 2], lines[i + 3]];
      const steps = Math.max(1, Math.ceil(Math.hypot(x2 - x1, y2 - y1) / (CELL / 2)));
      let last = "";
      // Walks along the line, so a long diagonal does not land in every cell of its bounding box.
      for (let s = 0; s <= steps; s++) {
        const key = `${Math.floor((x1 + ((x2 - x1) * s) / steps) / CELL)},${Math.floor((y1 + ((y2 - y1) * s) / steps) / CELL)}`;
        if (key === last) continue;
        last = key;
        const cell = this.cells.get(key);
        if (cell) cell.push(i);
        else this.cells.set(key, [i]);
      }
    }
  }

  get empty() {
    return !this.geometry.lines.length && !this.geometry.centres.length;
  }

  private near(p: Point, radius: number): [Point, Point][] {
    const { lines } = this.geometry;
    const seen = new Set<number>();
    const r = radius + CELL;
    for (let x = Math.floor((p.x - r) / CELL); x <= Math.floor((p.x + r) / CELL); x++) {
      for (let y = Math.floor((p.y - r) / CELL); y <= Math.floor((p.y + r) / CELL); y++) {
        for (const i of this.cells.get(`${x},${y}`) ?? []) seen.add(i);
      }
    }
    return [...seen]
      .map((i): [Point, Point] => [{ x: lines[i], y: lines[i + 1] }, { x: lines[i + 2], y: lines[i + 3] }])
      .map((line) => ({ line, d: far(p, nearestOn(line[0], line[1], p)) }))
      .filter((l) => l.d <= radius + REACH)
      .sort((a, b) => a.d - b.d)
      .slice(0, NEAR_LIMIT)
      .map((l) => l.line);
  }

  find(p: Point, radius: number): Snap | null {
    let best: Snap | null = null;
    let bestScore = Infinity;
    const offer = (q: Point, kind: SnapKind, bonus = 0) => {
      const d = far(p, q);
      if (d <= radius && d - bonus < bestScore) [best, bestScore] = [{ x: q.x, y: q.y, kind }, d - bonus];
    };
    // A little better than the crossing marks drawn through a bolt, which may be a hair off. Not more than that:
    // zoomed out, four bolts and the grid crossing between them are all under one finger.
    for (const c of this.geometry.centres) offer(c, "centre", 2);
    const lines = this.near(p, radius);
    for (const [a, b] of lines) {
      offer(a, "corner");
      offer(b, "corner");
    }
    // Zoomed out, a grid crossing, its bolts and the corner of its column are all under the finger, and the grid is what
    // people mean. So a crossing of two lines that are long on the screen counts as nearer than it is. Zoomed in, the
    // same corner is far enough from the grid to be picked by itself.
    const long = lines.map(([a, b]) => far(a, b) >= 6 * radius);
    for (let i = 0; i < lines.length; i++) {
      for (let j = i + 1; j < lines.length; j++) {
        const q = meet(lines[i], lines[j]);
        if (q) offer(q, "corner", long[i] && long[j] ? Math.max(radius / 2, 1.5) : 1.5);
      }
    }
    if (best) return best;
    for (const [a, b] of lines) offer(nearestOn(a, b, p), "line");
    return best;
  }
}

const far = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);

/** Where two lines cross, allowing each to be extended a little. null for lines within about 6° of parallel. */
function meet([a, b]: [Point, Point], [c, d]: [Point, Point]): Point | null {
  const [r, s] = [{ x: b.x - a.x, y: b.y - a.y }, { x: d.x - c.x, y: d.y - c.y }];
  const [lr, ls] = [Math.hypot(r.x, r.y), Math.hypot(s.x, s.y)];
  const cross = r.x * s.y - r.y * s.x;
  if (!lr || !ls || Math.abs(cross) < 0.1 * lr * ls) return null;
  const t = ((c.x - a.x) * s.y - (c.y - a.y) * s.x) / cross;
  const u = ((c.x - a.x) * r.y - (c.y - a.y) * r.x) / cross;
  const [et, eu] = [REACH / lr, REACH / ls];
  return t >= -et && t <= 1 + et && u >= -eu && u <= 1 + eu ? { x: a.x + t * r.x, y: a.y + t * r.y } : null;
}
