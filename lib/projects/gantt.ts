import { addDays, daysBetween, stagePct, taskPct } from "./rules";
import type { ProgressUpdate, Stage, Task } from "./types";

/** Done at this %, the same rule as the rest of Progress. */
const DONE = 99.999;
/** Days of space before the first and after the last date. */
const PAD_DAYS = 3;

export interface Span {
  start: string;
  end: string;
}

/** The days the chart shows: every planned, original and actual date plus today, with a little space at both ends. */
export function ganttRange(stages: Stage[], updates: ProgressUpdate[], today: string): Span | null {
  const dates: string[] = [];
  for (const s of stages) {
    dates.push(s.plannedStart, s.plannedEnd, s.baselineStart, s.baselineEnd);
    for (const t of s.tasks) dates.push(t.plannedStart, t.plannedEnd);
  }
  const planned = dates.filter(Boolean);
  // Without a single planned date there is nothing to draw against.
  if (!planned.length) return null;
  const all = [...planned, ...updates.map((u) => u.workDate).filter(Boolean), today].sort();
  return { start: addDays(all[0], -PAD_DAYS), end: addDays(all[all.length - 1], PAD_DAYS) };
}

/** Number of days the range covers, both ends included. */
export const spanDays = (r: Span) => daysBetween(r.start, r.end) + 1;

/** Zoom levels: the whole project fitted to the screen, or a fixed scale that scrolls sideways. */
export type GanttZoom = "fit" | "week" | "day";
const FIXED_PPD = { week: 9, day: 28 } as const;
/** Below this a day is too thin to see. */
const MIN_PPD = 1.5;

/** Pixels per day for a zoom level; "fit" fills the available width (but not thinner than MIN_PPD). */
export function pxPerDay(zoom: GanttZoom, days: number, available: number): number {
  if (zoom !== "fit") return FIXED_PPD[zoom];
  if (days <= 0 || available <= 0) return FIXED_PPD.week;
  return Math.max(MIN_PPD, available / days);
}

/** Left offset and width (in days from the range start) of a bar from start to end, both days included. */
export function barDays(range: Span, start: string, end: string): { offset: number; length: number } | null {
  if (!start || !end) return null;
  const [a, b] = start <= end ? [start, end] : [end, start];
  return { offset: daysBetween(range.start, a), length: daysBetween(a, b) + 1 };
}

/** When work was actually done on a task: first update to last update once done, else to today. */
export function taskActual(task: Task, updates: ProgressUpdate[], today: string): Span | null {
  const mine = updates.filter((u) => u.taskId === task.id && u.workDate).map((u) => u.workDate).sort();
  if (!mine.length) return null;
  const done = (taskPct(task) ?? 0) >= DONE;
  return { start: mine[0], end: done ? mine[mine.length - 1] : today < mine[0] ? mine[0] : today };
}

/** The same for a stage, across all its tasks. */
export function stageActual(stage: Stage, updates: ProgressUpdate[], today: string): Span | null {
  const mine = updates.filter((u) => u.stageKey === stage.key && u.workDate).map((u) => u.workDate).sort();
  if (!mine.length) return null;
  const done = stagePct(stage) >= DONE;
  return { start: mine[0], end: done ? mine[mine.length - 1] : today < mine[0] ? mine[0] : today };
}

/** Month bands for the header: label and the days each covers inside the range. */
export function monthBands(range: Span): { key: string; label: string; offset: number; length: number }[] {
  const bands: { key: string; label: string; offset: number; length: number }[] = [];
  let cur = range.start;
  while (cur <= range.end) {
    const [y, m] = cur.split("-").map(Number);
    const nextMonth = `${m === 12 ? y + 1 : y}-${String(m === 12 ? 1 : m + 1).padStart(2, "0")}-01`;
    const last = addDays(nextMonth, -1) < range.end ? addDays(nextMonth, -1) : range.end;
    const label = new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString("en-IN", { month: "short", year: "numeric", timeZone: "UTC" });
    bands.push({ key: cur.slice(0, 7), label, offset: daysBetween(range.start, cur), length: daysBetween(cur, last) + 1 });
    cur = nextMonth;
  }
  return bands;
}

/** Day of the week, 0 = Sunday, for an ISO date. */
export const weekday = (iso: string) => {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
};
