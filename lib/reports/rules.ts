import { placeLabel } from "@/lib/building/place";
import type { SitePhoto } from "@/lib/drawings/types";
import { memberTotals } from "@/lib/members/register";
import { sheetingPct } from "@/lib/members/rules";
import type { SiteWork } from "@/lib/members/types";
import { stageMeta } from "@/lib/projects/config";
import { projectPct, stageActualDates, stagePct } from "@/lib/projects/rules";
import type { ProgressUpdate, Project } from "@/lib/projects/types";
import type { SnagView } from "@/lib/quality/types";
import type { ReportFacts, SheetingTotals, SnagLine, StageLine, SteelTotals, WorkLine } from "./types";

/* What a client may be told about a project. Used by progress reports and by shared links. Unit-tested in reports.test.ts. */

export const stageLines = (p: Pick<Project, "stages">, updates: ProgressUpdate[]): StageLine[] =>
  p.stages
    .filter((s) => !s.notApplicable)
    .map((s) => {
      const actual = stageActualDates(s, updates);
      return { label: stageMeta(s.key).label, percent: stagePct(s), plannedStart: s.plannedStart, plannedEnd: s.plannedEnd, actualStart: actual.start, actualEnd: actual.end };
    });

/** What was done from the first to the last day of the period, task by task. */
export function workLines(p: Pick<Project, "stages">, updates: ProgressUpdate[], from: string, to: string): WorkLine[] {
  const done = new Map<string, number>();
  for (const u of updates) if (u.workDate >= from && u.workDate <= to) done.set(u.taskId, (done.get(u.taskId) ?? 0) + u.quantity);
  return p.stages
    .filter((s) => !s.notApplicable)
    .flatMap((s) =>
      s.tasks.flatMap((t) => {
        const quantity = Math.round((done.get(t.id) ?? 0) * 1000) / 1000;
        return quantity ? [{ stage: stageMeta(s.key).label, task: t.name, unit: t.unit, done: quantity, completed: t.completed, total: t.total }] : [];
      }),
    );
}

export function steelTotals(members: SiteWork["members"]): SteelTotals | null {
  if (!members.length) return null;
  const { kg, dispatchedKg, receivedKg, erectedKg } = memberTotals(members);
  return { totalKg: kg, dispatchedKg, receivedKg, erectedKg };
}

/** Left out until something was recorded, so a project that does not use the bay map shows no 0%. */
export function sheetingTotals({ roof, wall }: SiteWork["sheeting"]): SheetingTotals {
  const percent = (cells: SiteWork["sheeting"]["roof"]) => (cells.some((c) => c.percent > 0) ? sheetingPct(cells) : null);
  return { roof: percent(roof), wall: percent(wall) };
}

/** Snags that are still open. Without their description, remarks and who they were given to. */
export const openSnags = (snags: SnagView[]): SnagLine[] =>
  snags
    .filter((s) => s.status !== "closed")
    .map((s) => ({ number: s.number, title: s.title, place: s.pin?.place ? placeLabel(s.pin.place) : "", priority: s.priority, status: s.status, dueDate: s.dueDate }));

/** Photos taken for progress. Plain timeline notes may be internal, and receipts and snags show faults. */
export const isProgressPhoto = (x: Pick<SitePhoto, "source">, withSnags: boolean) =>
  x.source === "update" || x.source === "erection" || x.source === "pin" || (withSnags && (x.source === "snag" || x.source === "receipt"));

/** Where a photo was taken. Never its caption, which is somebody's note. */
export const photoPlace = (x: Pick<SitePhoto, "pin" | "stageKey">) => (x.pin?.place ? placeLabel(x.pin.place) : x.stageKey ? stageMeta(x.stageKey).label : "");

export interface FactsInput {
  project: Project;
  updates: ProgressUpdate[];
  work: Pick<SiteWork, "members" | "sheeting">;
  snags: SnagView[];
  number: number;
  from: string;
  to: string;
  today: string;
  withSnags: boolean;
}
export function reportFacts(x: FactsInput): ReportFacts {
  const p = x.project;
  const updates = x.updates.filter((u) => u.projectId === p.id);
  return {
    project: { code: p.code, name: p.name, siteLocation: p.siteLocation },
    number: x.number,
    from: x.from,
    to: x.to,
    madeOn: x.today,
    percent: projectPct(p.stages),
    plannedCompletion: p.plannedCompletion,
    stages: stageLines(p, updates),
    work: workLines(p, updates, x.from, x.to),
    steel: steelTotals(x.work.members),
    sheeting: sheetingTotals(x.work.sheeting),
    snags: x.withSnags ? openSnags(x.snags) : null,
  };
}

const isDay = (d: string) => /^\d{4}-\d{2}-\d{2}$/.test(d);
export function periodIssues(from: string, to: string, today: string): string[] {
  if (!isDay(from) || !isDay(to)) return ["Enter both dates of the period."];
  if (from > to) return ["The period must end on or after the day it starts."];
  if (to > today) return ["The period can't end in the future."];
  return [];
}
