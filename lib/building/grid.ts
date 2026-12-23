/** Grid of a rectangular building. All values in whole mm from the corner A-1. */
export interface GridLine {
  label: string;
  at: number;
}
export interface Bay {
  label: string;
  from: number;
  to: number;
}
export interface BuildingGrid {
  lengthMm: number;
  widthMm: number;
  /** Numbered lines along the length, one per main frame. */
  frames: GridLine[];
  /** Lettered lines across the width: side walls and end wall columns. */
  rows: GridLine[];
  bays: Bay[];
}

/** A…Z, AA, AB… without I and O, which are read as 1 and 0 on drawings. */
export function rowLabel(index: number): string {
  const letters = "ABCDEFGHJKLMNPQRSTUVWXYZ";
  let label = "";
  let n = index;
  do {
    label = letters[n % letters.length] + label;
    n = Math.floor(n / letters.length) - 1;
  } while (n >= 0);
  return label;
}

export const sum = (mm: number[]) => mm.reduce((a, b) => a + b, 0);

/** bays: frame spacings in order from grid 1. rows: end wall column spacings in order from grid A. */
export function buildGrid({ bays: along, rows: across }: { bays: number[]; rows: number[] }): BuildingGrid {
  if (!along.length || !across.length || [...along, ...across].some((mm) => !(mm > 0))) throw new RangeError("Spacings must be more than zero");
  const lines = (mm: number[]) => mm.reduce((at, s) => [...at, at[at.length - 1] + s], [0]);
  const frames = lines(along).map((at, i) => ({ label: String(i + 1), at }));
  const rows = lines(across).map((at, i) => ({ label: rowLabel(i), at }));
  const bays = frames.slice(1).map((f, i) => ({ label: `${frames[i].label}-${f.label}`, from: frames[i].at, to: f.at }));
  return { lengthMm: sum(along), widthMm: sum(across), frames, rows, bays };
}

/* ---------- spacings as drawings write them ---------- */

export const MAX_SPACINGS = 200;

type Spacing = { equal: number } | { list: number[] };

/** In metres: "7.5" is equal bays; "1@6, 6@7.5, 1@6" or "6 + 6@7.5 + 6" lists them in order. */
export function parseSpacing(input: string): Spacing | null {
  const text = input.trim().replace(/\s*@\s*/g, "@");
  const parts = text.split(/[\s,+;]+/).filter(Boolean);
  if (!parts.length) return null;
  const list: number[] = [];
  for (const part of parts) {
    const match = /^(?:(\d{1,3})@)?(\d{1,3}(?:\.\d+)?)$/.exec(part);
    if (!match) return null;
    const count = match[1] ? Number(match[1]) : 1;
    const size = Math.round(Number(match[2]) * 1000);
    if (!count || !size || list.length + count > MAX_SPACINGS) return null;
    for (let i = 0; i < count; i++) list.push(size);
  }
  return parts.length === 1 && !text.includes("@") ? { equal: list[0] } : { list };
}

/** Splits a length into equal spacings, as close as possible to the wanted one. */
function divide(total: number, target: number): number[] {
  const count = Math.max(1, Math.round(total / target));
  const at = Array.from({ length: count + 1 }, (_, i) => Math.round((total * i) / count));
  return at.slice(1).map((v, i) => v - at[i]);
}

/** Turns what was typed into spacings that fill the length, or says what is wrong. */
export function fillSpacing(totalMm: number, input: string): number[] | string {
  const spacing = parseSpacing(input);
  if (!spacing) return "Write spacings in metres, e.g. 7.5 or 1@6, 6@7.5, 1@6.";
  if ("equal" in spacing) {
    const list = divide(totalMm, spacing.equal);
    return list.length > MAX_SPACINGS ? `That gives more than ${MAX_SPACINGS} spacings.` : list;
  }
  const total = sum(spacing.list);
  return total === totalMm ? spacing.list : `These spacings add up to ${total / 1000} m, not ${totalMm / 1000} m.`;
}

/** "1@6, 6@7.5, 1@6". */
export function formatSpacing(mm: number[]): string {
  const runs: { size: number; count: number }[] = [];
  for (const size of mm) {
    const last = runs.at(-1);
    if (last?.size === size) last.count++;
    else runs.push({ size, count: 1 });
  }
  return runs.map((r) => `${r.count}@${r.size / 1000}`).join(", ");
}
