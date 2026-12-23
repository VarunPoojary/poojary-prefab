import type { BuildingGrid, GridLine } from "./grid";

interface Point {
  x: number;
  y: number;
}

/** A grid point ("B-3"), a frame ("3") or a bay ("3-4") of the building. */
export type PlaceType = "grid" | "frame" | "bay";
export interface Place {
  type: PlaceType;
  ref: string;
}

export const PLACE_TYPES: { value: PlaceType; label: string }[] = [
  { value: "grid", label: "Grid point" },
  { value: "frame", label: "Frame" },
  { value: "bay", label: "Bay" },
];

export const placeLabel = (p: Place) => `${p.type === "grid" ? "Grid" : p.type === "frame" ? "Frame" : "Bay"} ${p.ref}`;

/** Row and frame of a grid point. */
export function splitGridRef(ref: string): [row: string, frame: string] {
  const cut = ref.indexOf("-");
  return [ref.slice(0, Math.max(cut, 0)), ref.slice(cut + 1)];
}

/** Only places that exist in this building. */
export function isPlace(grid: BuildingGrid, { type, ref }: Place): boolean {
  if (type === "frame") return grid.frames.some((f) => f.label === ref);
  if (type === "bay") return grid.bays.some((b) => b.label === ref);
  if (type !== "grid") return false;
  const [row, frame] = splitGridRef(ref);
  return grid.rows.some((r) => r.label === row) && grid.frames.some((f) => f.label === frame);
}

/** A frame or grid point belongs to the bays on both sides of it. */
export function touchesBay(place: Place, bay: string): boolean {
  if (place.type === "bay") return place.ref === bay;
  const frame = place.type === "frame" ? place.ref : splitGridRef(place.ref)[1];
  return bay.split("-").includes(frame);
}

/* ---------- finding the grid on a sheet ---------- */

/** Where a sheet shows the grid lines, in sheet units. */
export interface SheetGrid {
  frames: GridLine[];
  rows: GridLine[];
  /** Frame numbers run along the sheet's height. */
  turned: boolean;
}
type Label = Point & { text: string };

/** Longest run of grid labels standing in one line, in the order of the building. */
function line(labels: Label[], names: string[], along: "x" | "y", tolerance: number): GridLine[] {
  const across = along === "x" ? "y" : "x";
  let best: GridLine[] = [];
  for (const start of labels) {
    const row = labels.filter((l) => Math.abs(l[across] - start[across]) <= tolerance);
    const found = names.flatMap((name) => {
      const own = row.filter((l) => l.text === name);
      return own.length === 1 ? [{ label: name, at: own[0][along] }] : [];
    });
    const steps = found.slice(1).map((f, i) => Math.sign(f.at - found[i].at));
    if (found.length > best.length && steps.every((s) => s && s === steps[0])) best = found;
  }
  return best.length >= Math.max(2, Math.ceil(names.length * 0.6)) ? best : [];
}

/**
 * Finds the grid from the labels written inside its bubbles. Used only to suggest a place: the person saving always sees it
 * and can change it.
 */
export function findSheetGrid(texts: Label[], bubbles: Point[], grid: BuildingGrid, tolerance = 6): SheetGrid | null {
  const labels = texts
    .map((t) => ({ ...t, text: t.text.trim().toUpperCase() }))
    .filter((t) => t.text.length <= 3 && bubbles.some((b) => Math.hypot(b.x - t.x, b.y - t.y) <= tolerance * 2));
  const [frameNames, rowNames] = [grid.frames.map((f) => f.label), grid.rows.map((r) => r.label)];
  const level = { frames: line(labels, frameNames, "x", tolerance), rows: line(labels, rowNames, "y", tolerance), turned: false };
  const turned = { frames: line(labels, frameNames, "y", tolerance), rows: line(labels, rowNames, "x", tolerance), turned: true };
  const best = turned.frames.length + turned.rows.length > level.frames.length + level.rows.length ? turned : level;
  return best.frames.length ? best : null;
}

/** Grid point, frame or bay nearest to a point on the sheet. */
export function suggestPlace(p: Point, sheet: SheetGrid, grid: BuildingGrid): Place | null {
  const [along, across] = sheet.turned ? [p.y, p.x] : [p.x, p.y];
  const near = (lines: GridLine[], v: number) => {
    if (lines.length < 2) return null;
    const sorted = [...lines].sort((a, b) => Math.abs(a.at - v) - Math.abs(b.at - v));
    const step = Math.abs(sorted[0].at - sorted[1].at);
    return Math.abs(sorted[0].at - v) <= step * 0.2 ? sorted[0].label : null;
  };
  const [frame, row] = [near(sheet.frames, along), near(sheet.rows, across)];
  if (frame && row) return { type: "grid", ref: `${row}-${frame}` };
  if (frame) return { type: "frame", ref: frame };
  const bay = grid.bays.find((b) => {
    const [from, to] = b.label.split("-").map((l) => sheet.frames.find((f) => f.label === l)?.at);
    return from !== undefined && to !== undefined && along > Math.min(from, to) && along < Math.max(from, to);
  });
  return bay ? { type: "bay", ref: bay.label } : null;
}
