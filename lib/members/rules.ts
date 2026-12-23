import { buildGrid, sum } from "@/lib/building/grid";
import type { DeliveryChallan } from "@/lib/challans/types";
import type { SiteGrid } from "@/lib/drawings/types";
import { projectPct, stagePct, taskPct } from "@/lib/projects/rules";
import type { ProgressUpdate, Project, Stage, Task } from "@/lib/projects/types";
import type { KeyValueStorage } from "@/lib/storage";
import { memberTotals, weightKg } from "./register";
import {
  AUTO_PROGRESS_KEY, BAY_PROGRESS_KEY, ERECTIONS_KEY, MEMBERS_KEY, RECEIPTS_KEY, type AutoKey, type AutoProgress, type AutoRow, type BayProgress, type Delivery, type ErectionEntry, type Member,
  type MemberCounts, type MemberView, type ReceiptLine, type SheetingArea, type SheetingCell, type SiteReceipt,
} from "./types";

/* Pieces from the factory to the building, and the progress they give. Unit-tested in members.test.ts. */

export interface MemberRecords {
  members: Member[];
  receipts: SiteReceipt[];
  erections: ErectionEntry[];
  bays: BayProgress[];
  auto: AutoProgress[];
}
const list = <T>(storage: KeyValueStorage, key: string): T[] => {
  try {
    const v = JSON.parse(storage.getItem(key) ?? "[]");
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
};
/** The records of one project. */
export function readMembers(storage: KeyValueStorage, projectId: string): MemberRecords {
  const mine = <T extends { projectId: string }>(key: string) => list<T>(storage, key).filter((x) => x.projectId === projectId);
  return { members: mine(MEMBERS_KEY), receipts: mine(RECEIPTS_KEY), erections: mine(ERECTIONS_KEY), bays: mine(BAY_PROGRESS_KEY), auto: list<AutoProgress>(storage, AUTO_PROGRESS_KEY).filter((x) => x.id === projectId) };
}

/* ---------- pieces ---------- */

type Pieces = Pick<DeliveryChallan, "groups" | "date">;
const pieceLines = (c: Pick<Pieces, "groups">) => c.groups.flatMap((g) => g.items.filter((l) => l.kind === "piece" && l.memberId));

/** Challans that carry piece marks, newest first. */
export const deliveriesOf = (challans: DeliveryChallan[], members: Member[], receipts: SiteReceipt[]): Delivery[] => {
  const marks = new Map(members.map((m) => [m.id, m.mark]));
  return challans
    .map((c) => ({
      challanId: c.id,
      code: c.code,
      date: c.date,
      vehicleNo: c.refs.vehicleNo,
      lines: pieceLines(c).map((l) => ({ lineId: l.id, memberId: l.memberId!, mark: marks.get(l.memberId!) ?? l.description, description: l.description, qty: Number(l.qty ?? 0), replacement: !!l.replacement })),
      receipt: receipts.find((r) => r.challanId === c.id) ?? null,
    }))
    .filter((d) => d.lines.length)
    .sort((a, b) => b.date.localeCompare(a.date) || b.code.localeCompare(a.code));
};

export const lineResult = (qty: number, r: ReceiptLine | undefined) => (r ? { good: r.received - r.damaged, short: qty - r.received, damaged: r.damaged } : null);

/**
 * Pieces of every mark. A replacement is sent for a piece that came short or damaged, so it is not dispatched a second time;
 * it only fills the gap in what was received.
 */
export function countPieces(deliveries: Pick<Delivery, "lines" | "receipt">[], erections: Pick<ErectionEntry, "lines">[]): Map<string, MemberCounts> {
  const counts = new Map<string, MemberCounts>();
  const of = (id: string) => {
    if (!counts.has(id)) counts.set(id, { dispatched: 0, replaced: 0, received: 0, onWay: 0, toReplace: 0, erected: 0, missing: 0 });
    return counts.get(id)!;
  };
  for (const d of deliveries)
    for (const l of d.lines) {
      const c = of(l.memberId);
      if (l.replacement) c.replaced += l.qty;
      else c.dispatched += l.qty;
      const r = lineResult(l.qty, d.receipt?.lines.find((x) => x.lineId === l.lineId));
      if (!r) c.onWay += l.qty;
      else {
        c.received += r.good;
        c.missing += r.short + r.damaged;
      }
    }
  for (const e of erections) for (const l of e.lines) of(l.memberId).erected += l.qty;
  for (const c of counts.values()) c.toReplace = Math.max(0, c.missing - c.replaced);
  return counts;
}
const NONE: MemberCounts = { dispatched: 0, replaced: 0, received: 0, onWay: 0, missing: 0, toReplace: 0, erected: 0 };
export const memberViews = (members: Member[], counts: Map<string, MemberCounts>): MemberView[] => members.map((m) => ({ ...m, ...(counts.get(m.id) ?? NONE) }));

/** What a challan may still carry of a mark. `own` are its lines as saved now, which count as available again. */
export function available(m: MemberView, own: { memberId: string; qty: number; replacement: boolean }[] = []) {
  const mine = (replacement: boolean) => own.filter((l) => l.memberId === m.id && l.replacement === replacement).reduce((n, l) => n + l.qty, 0);
  return { normal: m.qty - m.dispatched + mine(false), replacement: m.toReplace + mine(true) };
}

/** Problems with the piece-mark lines of a challan, before it is saved. */
export function checkPieces(challan: Pieces, saved: Delivery | null, members: MemberView[]): string[] {
  const issues: string[] = [];
  const lines = pieceLines(challan);
  const byId = new Map(members.map((m) => [m.id, m]));
  const wanted = new Map<string, { member: MemberView; replacement: boolean; qty: number }>();
  for (const l of lines) {
    const member = byId.get(l.memberId!);
    if (!member) {
      issues.push(`${l.description || "A piece mark"} is not in this project's member register.`);
      continue;
    }
    const key = `${member.id}|${!!l.replacement}`;
    const w = wanted.get(key) ?? { member, replacement: !!l.replacement, qty: 0 };
    wanted.set(key, { ...w, qty: w.qty + Number(l.qty ?? 0) });
  }
  for (const { member, replacement, qty } of wanted.values()) {
    const left = available(member, saved?.lines)[replacement ? "replacement" : "normal"];
    if (qty > left)
      issues.push(
        replacement
          ? `${member.mark}: ${left ? `only ${left} came` : "none came"} short or damaged without a replacement sent yet.`
          : `${member.mark}: only ${left} of ${member.qty} ${left === 1 ? "is" : "are"} left to send. Mark pieces sent again as a replacement.`,
      );
  }
  if (saved?.receipt && challan.date > saved.receipt.date) issues.push("The challan can't be dated after the day the material was received at site.");
  // What the site already confirmed must stay as it was sent.
  for (const r of saved?.receipt?.lines ?? []) {
    const before = saved!.lines.find((l) => l.lineId === r.lineId);
    const now = lines.find((l) => l.id === r.lineId);
    if (before && (!now || now.memberId !== before.memberId || Number(now.qty) !== before.qty || !!now.replacement !== before.replacement)) issues.push(`${before.mark} was already received at site. Change or delete the site receipt first.`);
  }
  return issues;
}

/** Why these counts cannot be right: a change to a site receipt must not pull pieces away from what happened after it. */
export const conflicts = (members: MemberView[]) =>
  members.flatMap((m) => [
    ...(m.erected > m.received ? [`${m.mark}: ${m.erected} are already erected, so at least that many must have been received.`] : []),
    ...(m.replaced > m.missing ? [`${m.mark}: a replacement was already sent for a short or damaged piece. Correct that challan first.`] : []),
  ]);

/* ---------- sheeting ---------- */

export const bayId = (projectId: string, area: SheetingArea, bay: string) => `bay_${projectId}_${area}_${bay}`;
export const END_WALLS = ["end-1", "end-2"] as const;

/** The bays of the roof, or of the walls with both end walls, and what each reached (up to a day, if given). */
export function sheetingCells(grid: SiteGrid | null, bays: BayProgress[], area: SheetingArea, until = "9999"): SheetingCell[] {
  if (!grid) return [];
  const g = buildGrid(grid);
  const percent = (bay: string) => bays.find((b) => b.area === area && b.bay === bay)?.steps.filter((s) => s.date <= until).at(-1)?.percent ?? 0;
  const along = g.bays.map((b) => ({ bay: b.label, label: `Bay ${b.label}`, weight: (b.to - b.from) * (area === "wall" ? 2 : 1), percent: percent(b.label) }));
  if (area === "roof") return along;
  const ends = END_WALLS.map((bay, i) => ({ bay, label: `End wall ${i ? g.frames.at(-1)!.label : g.frames[0].label}`, weight: sum(grid.rows), percent: percent(bay) }));
  return [...along, ...ends];
}
export const sheetingPct = (cells: SheetingCell[]) => {
  const all = cells.reduce((n, c) => n + c.weight, 0);
  return all ? cells.reduce((n, c) => n + c.weight * c.percent, 0) / all : 0;
};

/* ---------- automatic progress ---------- */

export const AUTO_TASKS: { key: AutoKey; unit: string; from: string }[] = [
  { key: "dispatched_mt", unit: "MT", from: "Weight of the piece marks on challans" },
  { key: "trucks", unit: "trucks", from: "Vehicles on the project's delivery challans" },
  { key: "received_site", unit: "MT", from: "Weight received at site, without damaged pieces" },
  { key: "columns", unit: "Nos", from: "Columns erected" },
  { key: "rafters", unit: "Nos", from: "Rafters erected" },
  { key: "purlins_fixed", unit: "MT", from: "Weight of purlins and girts erected" },
  { key: "bracing", unit: "Nos", from: "Bracing erected" },
  { key: "roof_sheeting", unit: "sq ft", from: "Roof bays" },
  { key: "wall_cladding", unit: "sq ft", from: "Wall bays and end walls" },
];
/** Where the records of a task are entered. */
export const siteWorkHref = (projectId: string, templateKey: string | null) => {
  const view = templateKey === "dispatched_mt" || templateKey === "trucks" || templateKey === "received_site" ? "deliveries" : templateKey === "roof_sheeting" || templateKey === "wall_cladding" ? "sheeting" : "erection";
  return `/projects/${projectId}/site?view=${view}`;
};
const isArea = (k: AutoKey) => k === "roof_sheeting" || k === "wall_cladding";
/** The total of these tasks is the member register's, not typed in. */
export const totalFromRegister = (k: AutoKey) => k !== "trucks" && !isArea(k);
const sameUnit = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
const round3 = (n: number) => Math.round(n * 1000) / 1000;

/** Everything the totals are worked out from. */
export interface AutoSource extends MemberRecords {
  deliveries: Delivery[];
  /** All delivery challans of the project, also those without piece marks. */
  trucks: { date: string; vehicleNo: string; id: string }[];
  grid: SiteGrid | null;
}

export const autoTask = (project: Pick<Project, "stages">, taskId: string) => project.stages.filter((s) => !s.notApplicable).flatMap((s) => s.tasks).find((t) => t.id === taskId) ?? null;
/** Tasks of the project that take no manual entries, by the saved setting. */
export function autoTasks(project: Pick<Project, "stages">, setting: AutoProgress | null | undefined): { key: AutoKey; task: Task; stage: Stage }[] {
  if (!setting) return [];
  return project.stages.filter((s) => !s.notApplicable).flatMap((stage) => stage.tasks.filter((t) => setting.keys.includes(t.templateKey as AutoKey)).map((task) => ({ key: task.templateKey as AutoKey, task, stage })));
}

/** What the records give for a task up to and including a day. */
function doneOn(key: AutoKey, task: Pick<Task, "total">, src: AutoSource, day: string): number {
  if (isArea(key)) {
    const pct = sheetingPct(sheetingCells(src.grid, src.bays, key === "roof_sheeting" ? "roof" : "wall", day));
    return pct >= 100 ? task.total! : Math.round((task.total! * pct) / 10) / 10;
  }
  if (key === "trucks") {
    // One vehicle on one day is one truck, however many challans it carried. Without a number each challan counts.
    const sent = src.trucks.filter((c) => c.date <= day);
    return new Set(sent.map((c) => (c.vehicleNo.trim() ? `${c.date}|${c.vehicleNo.replace(/[\s-]/g, "").toUpperCase()}` : c.id))).size;
  }
  const sent = src.deliveries.filter((d) => d.date <= day).map((d) => ({ ...d, receipt: d.receipt && d.receipt.date <= day ? d.receipt : null }));
  const rows = memberViews(src.members, countPieces(sent, src.erections.filter((e) => e.date <= day)));
  if (key === "dispatched_mt") return round3(memberTotals(rows).dispatchedKg / 1000);
  if (key === "received_site") return round3(memberTotals(rows).receivedKg / 1000);
  const mine = rows.filter(inTask(key));
  return key === "purlins_fixed" ? round3(memberTotals(mine).erectedKg / 1000) : mine.reduce((n, m) => n + m.erected, 0);
}
const inTask = (key: AutoKey) => (m: Pick<Member, "category">) =>
  key === "columns" ? m.category === "column" : key === "rafters" ? m.category === "rafter" : key === "bracing" ? m.category === "bracing" : key === "purlins_fixed" ? m.category === "purlin" || m.category === "girt" : true;

function reasonAgainst(key: AutoKey, task: Task, src: AutoSource): string {
  const { unit } = AUTO_TASKS.find((t) => t.key === key)!;
  if (task.measure !== "quantity" || !sameUnit(task.unit, unit)) return `The task is measured in ${task.unit}, not ${unit}.`;
  if (key === "trucks") return "";
  if (isArea(key)) return !src.grid ? "Set the building grid first." : !task.total ? `Set the task's total in ${unit} first.` : "";
  return src.members.some(inTask(key)) ? "" : src.members.length ? "The register has no such members." : "The member register is empty.";
}
function totalOf(key: AutoKey, task: Task, src: AutoSource): number | null {
  if (!totalFromRegister(key)) return task.total;
  const mine = src.members.filter(inTask(key));
  return key === "dispatched_mt" || key === "received_site" || key === "purlins_fixed" ? round3(weightKg(mine) / 1000) : mine.reduce((n, m) => n + m.qty, 0);
}

/** Every task that could be worked out, with today's result. */
export const autoRows = (project: Pick<Project, "stages">, src: AutoSource): AutoRow[] =>
  AUTO_TASKS.flatMap(({ key }) =>
    project.stages
      .filter((s) => !s.notApplicable)
      .flatMap((s) => s.tasks)
      .filter((t) => t.templateKey === key)
      .map((task) => {
        const reason = reasonAgainst(key, task, src);
        return { key, taskId: task.id, reason, result: reason ? null : { completed: doneOn(key, task, src, "9999"), total: totalOf(key, task, src) } };
      }),
  );

/** The stages as they would be with these results, for the preview. */
export const withResults = (stages: Stage[], rows: AutoRow[]): Stage[] => {
  const results = new Map(rows.map((r) => [r.taskId, r.result]));
  return stages.map((s) => ({ ...s, tasks: s.tasks.map((t) => ({ ...t, ...(results.get(t.id) ?? {}) })) }));
};
export const progressOf = (stages: Stage[]) => ({ project: projectPct(stages), stages: Object.fromEntries(stages.map((s) => [s.key, stagePct(s)])) });
export const rowPct = (task: Task, row: AutoRow) => ({ before: taskPct(task) ?? 0, after: taskPct({ ...task, ...row.result }) ?? 0 });

export interface DayTotal {
  date: string;
  completed: number;
}
/** The running total on every day it can have changed, from `start` on ("" = from the first record). */
export function autoHistory(key: AutoKey, task: Task, src: AutoSource, start: string): DayTotal[] {
  const days = isArea(key)
    ? src.bays.filter((b) => b.area === (key === "roof_sheeting" ? "roof" : "wall")).flatMap((b) => b.steps.map((s) => s.date))
    : key === "trucks"
      ? src.trucks.map((c) => c.date)
      : key === "dispatched_mt"
        ? src.deliveries.map((d) => d.date)
        : key === "received_site"
          ? src.receipts.map((r) => r.date)
          : src.erections.map((e) => e.date);
  // Anything from before the start is part of the first total.
  return [...new Set(days.map((d) => (d < start ? start : d)).concat(start || []))].sort().map((date) => ({ date, completed: doneOn(key, task, src, date) }));
}

const autoPrefix = (taskId: string) => `auto_${taskId}_`;
/**
 * The progress updates that stand for a history. Ids come from the task and the day, so working them out again, or on a
 * second device, writes the same rows. Rows that are still right are returned as they are.
 */
export function historyUpdates(o: { task: Task; stage: Stage; projectId: string; history: DayTotal[]; start: string; since: string; existing: ProgressUpdate[]; by: string; now: string; remarks: string }): ProgressUpdate[] {
  const prefix = autoPrefix(o.task.id);
  const replaced = (u: ProgressUpdate) => u.id.startsWith(prefix) && u.workDate >= o.start;
  const old = new Map(o.existing.filter(replaced).map((u) => [u.id, u]));
  const kept = o.existing.filter((u) => u.taskId === o.task.id && !replaced(u)).sort((a, b) => a.workDate.localeCompare(b.workDate) || a.recordedAt.localeCompare(b.recordedAt));
  let total = kept.at(-1)?.runningTotal ?? 0;
  const rows: ProgressUpdate[] = [];
  for (const h of o.history) {
    if (h.completed === total) continue;
    const id = `${prefix}${h.date}`;
    const quantity = round3(h.completed - total);
    total = h.completed;
    const was = old.get(id);
    // A row written before this was switched on again would sort before the manual entries of that day.
    const same = was && was.runningTotal === total && was.quantity === quantity && was.recordedAt >= o.since;
    rows.push(same ? was : { id, projectId: o.projectId, stageKey: o.stage.key, taskId: o.task.id, workDate: h.date, recordedAt: o.now, quantity, runningTotal: total, remarks: o.remarks, delayReason: "", photos: [], by: o.by });
  }
  return rows;
}
export const isReplacedBy = (u: ProgressUpdate, taskId: string, start: string) => u.taskId === taskId && u.id.startsWith(autoPrefix(taskId)) && u.workDate >= start;
