import type { Point } from "../view";

/** Lines and circle centres of a PDF page, in sheet units from the top left. */
export type Geometry = { /** x1, y1, x2, y2 for each line. */ lines: Float32Array; centres: Point[]; /** True if the page had more lines than are kept. */ cut: boolean };

type Matrix = [number, number, number, number, number, number];
type Ops = { fnArray: ArrayLike<number>; argsArray: ArrayLike<unknown> };
export type OpCodes = { save: number; restore: number; transform: number; constructPath: number; paintFormXObjectBegin: number; paintFormXObjectEnd: number };

const MAX_LINES = 150_000;
const [MOVE, LINE, CURVE, QUADRATIC, CLOSE] = [0, 1, 2, 3, 4];

const times = (m: Matrix, n: Matrix): Matrix => [
  m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1],
  m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3],
  m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5],
];

/** Reads PDF.js drawing commands. view is the matrix of the page's viewport at scale 1. */
export function readGeometry(ops: Ops, OPS: OpCodes, view: number[]): Geometry {
  const lines: number[] = [];
  const centres: Point[] = [];
  let cut = false;
  let matrix = view as Matrix;
  const stack: Matrix[] = [];

  function path(data: ArrayLike<number>) {
    let current: Point[] = [];
    let curves = 0;
    const at = (i: number): Point => ({
      x: matrix[0] * data[i] + matrix[2] * data[i + 1] + matrix[4],
      y: matrix[1] * data[i] + matrix[3] * data[i + 1] + matrix[5],
    });
    const finish = (closed: boolean) => {
      const points = current;
      const curved = curves;
      current = [];
      curves = 0;
      if (points.length < 2) return;
      const [first, last] = [points[0], points[points.length - 1]];
      const joined = Math.hypot(first.x - last.x, first.y - last.y) < 0.01;
      const centre = closed || joined ? circleCentre(points, curved) : null;
      if (centre) return void centres.push(centre);
      if (curved) return; // Arcs and other curves give no useful line to snap to.
      if (closed && !joined) points.push(first);
      for (let i = 1; i < points.length; i++) {
        const [a, b] = [points[i - 1], points[i]];
        if (Math.hypot(a.x - b.x, a.y - b.y) < 0.05) continue;
        if (lines.length >= MAX_LINES * 4) return void (cut = true);
        lines.push(a.x, a.y, b.x, b.y);
      }
    };
    for (let i = 0; i < data.length; ) {
      const op = data[i++];
      if (op === MOVE) { finish(false); current.push(at(i)); i += 2; }
      else if (op === LINE) { current.push(at(i)); i += 2; }
      else if (op === CURVE) { current.push(at(i + 4)); curves++; i += 6; }
      else if (op === QUADRATIC) { current.push(at(i + 2)); curves++; i += 4; }
      else if (op === CLOSE) {
        const start = current[0];
        finish(true);
        if (start) current.push(start);
      } else return; // Unknown command: stop rather than read numbers as something else.
    }
    finish(false);
  }

  for (let i = 0; i < ops.fnArray.length; i++) {
    const fn = ops.fnArray[i];
    const args = ops.argsArray[i] as unknown[] | null;
    if (fn === OPS.save) stack.push(matrix);
    else if (fn === OPS.restore) matrix = stack.pop() ?? matrix;
    else if (fn === OPS.transform) matrix = times(matrix, args as unknown as Matrix);
    else if (fn === OPS.paintFormXObjectBegin) {
      stack.push(matrix);
      if (args?.[0]) matrix = times(matrix, Array.from(args[0] as ArrayLike<number>) as Matrix);
    } else if (fn === OPS.paintFormXObjectEnd) matrix = stack.pop() ?? matrix;
    else if (fn === OPS.constructPath) {
      const data = (args?.[1] as unknown[] | undefined)?.[0];
      if (data && typeof (data as ArrayLike<number>).length === "number") path(data as ArrayLike<number>);
    }
  }
  return { lines: new Float32Array(lines), centres, cut };
}

/** Bolt holes and grid bubbles: curves, or the many short lines some CAD exports use for a circle. */
function circleCentre(points: Point[], curves: number): Point | null {
  if (curves < 2 && points.length < 9) return null;
  if (curves && curves < points.length - 2) return null;
  const xs = points.map((p) => p.x);
  const ys = points.map((p) => p.y);
  const [w, h] = [Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)];
  // Two or three curves do not touch all four sides of their circle, so their box is not a reliable test.
  if (curves && points.length < 5) return null;
  if (!w || !h || Math.abs(w - h) > 0.03 * Math.max(w, h)) return null;
  const centre = { x: Math.min(...xs) + w / 2, y: Math.min(...ys) + h / 2 };
  const r = (w + h) / 4;
  return points.every((p) => Math.abs(Math.hypot(p.x - centre.x, p.y - centre.y) - r) < 0.05 * r) ? centre : null;
}
