import type { KeyValueStorage } from "@/lib/storage";
import {
  CHECKLIST_ANSWERS_KEY, CHECKLISTS_KEY, QUALITY_GATES_KEY, SNAGS_KEY, type Answer, type Blocker, type Checklist, type ChecklistAnswer, type ChecklistTemplate, type ChecklistView,
  type GateState, type QualityGate, type QualitySummary, type Snag, type SnagPriority, type SnagStatus,
} from "./types";

export const PRIORITIES: { value: SnagPriority; label: string }[] = [
  { value: "high", label: "High" },
  { value: "medium", label: "Medium" },
  { value: "low", label: "Low" },
];
export const SNAG_STATUSES: { value: SnagStatus; label: string }[] = [
  { value: "open", label: "Open" },
  { value: "in_progress", label: "In progress" },
  { value: "closed", label: "Closed" },
];
export const ANSWERS: { value: Answer; label: string }[] = [
  { value: "ok", label: "OK" },
  { value: "not_ok", label: "Not OK" },
  { value: "na", label: "N/A" },
];
export const labelOf = <T extends string>(list: { value: T; label: string }[], value: T) => list.find((x) => x.value === value)!.label;

export const isOverdue = (s: Pick<Snag, "status" | "dueDate">, today: string) => s.status !== "closed" && !!s.dueDate && s.dueDate < today;

/** Open ones first: overdue, then by priority, then the earliest due date. Closed ones last, newest first. */
export function compareSnags(a: Snag, b: Snag, today: string): number {
  if ((a.status === "closed") !== (b.status === "closed")) return a.status === "closed" ? 1 : -1;
  if (a.status === "closed") return (b.closedAt ?? "").localeCompare(a.closedAt ?? "");
  const rank = (s: Snag) => PRIORITIES.findIndex((p) => p.value === s.priority);
  return (
    Number(isOverdue(b, today)) - Number(isOverdue(a, today)) || rank(a) - rank(b) || (a.dueDate || "9999").localeCompare(b.dueDate || "9999") || a.number - b.number
  );
}

/** The checklist with its answers; questions added on site come last, in the order they were added. */
export function checklistView({ questions, ...c }: Checklist, answers: ChecklistAnswer[]): ChecklistView {
  const mine = answers.filter((x) => x.checklistId === c.id);
  const byId = new Map(mine.map((x) => [x.questionId, x]));
  const added = mine.filter((x) => x.added).sort((x, y) => x.added!.at.localeCompare(y.added!.at) || x.id.localeCompare(y.id));
  const rows = [...questions, ...added.map((x) => ({ id: x.questionId, text: x.added!.text }))].map((q) => {
    const x = byId.get(q.id);
    return { questionId: q.id, text: q.text, result: x?.result ?? null, remark: x?.remark ?? "", by: x?.by ?? null, at: x?.at ?? null };
  });
  const answered = rows.filter((r) => r.result).length;
  const notOk = rows.filter((r) => r.result === "not_ok").length;
  return { ...c, rows, answered, notOk, passed: rows.length > 0 && answered === rows.length && notOk === 0 };
}

/** Raw quality records as stored. */
export interface QualityRecords {
  snags: Snag[];
  checklists: Checklist[];
  answers: ChecklistAnswer[];
  gates: QualityGate[];
}
export function readQuality(storage: KeyValueStorage): QualityRecords {
  const list = <T>(key: string): T[] => {
    try {
      const v = JSON.parse(storage.getItem(key) ?? "[]");
      return Array.isArray(v) ? v : [];
    } catch {
      return [];
    }
  };
  return { snags: list(SNAGS_KEY), checklists: list(CHECKLISTS_KEY), answers: list(CHECKLIST_ANSWERS_KEY), gates: list(QUALITY_GATES_KEY) };
}

/**
 * What stands between a project and its handover: open high-priority snags, and every required checklist that was not started
 * or did not pass. A checklist may be done several times (one per frame); all of them must pass. Required checklists that were
 * since removed from Settings no longer count, because nobody could start one.
 */
export function gateState(projectId: string, r: QualityRecords, templates: ChecklistTemplate[]): GateState {
  const gate = r.gates.find((g) => g.id === projectId);
  const required = (gate?.required ?? []).filter((k) => templates.some((t) => t.key === k));
  const blockers: Blocker[] = r.snags
    .filter((s) => s.projectId === projectId && !s.deletedAt && s.priority === "high" && s.status !== "closed")
    .sort((a, b) => a.number - b.number)
    .map((s) => ({ id: `snag:${s.id}`, text: `Snag ${s.number} is open: ${s.title}` }));
  for (const key of required) {
    const name = templates.find((t) => t.key === key)!.name;
    const done = r.checklists.filter((c) => c.projectId === projectId && !c.deletedAt && c.templateKey === key).map((c) => checklistView(c, r.answers));
    const notOk = done.reduce((n, c) => n + c.notOk, 0);
    const why = !done.length ? "not started" : notOk ? `${notOk} not OK` : done.every((c) => c.passed) ? "" : "not finished";
    if (why) blockers.push({ id: `checklist:${key}`, text: `Checklist ${name}: ${why}` });
  }
  const override = gate?.override ?? null;
  return { on: !!gate?.on, required, override, blockers, blocking: gate?.on ? blockers.filter((b) => !override?.covers.includes(b.id)) : [] };
}

export function qualitySummary(projectId: string, r: QualityRecords, templates: ChecklistTemplate[], today: string): QualitySummary {
  const open = r.snags.filter((s) => s.projectId === projectId && !s.deletedAt && s.status !== "closed");
  return {
    open: open.length,
    high: open.filter((s) => s.priority === "high").length,
    overdue: open.filter((s) => isOverdue(s, today)).length,
    blocking: gateState(projectId, r, templates).blocking.length,
  };
}

/** The message shown when handover is refused. */
export const blockedIssues = (blocking: Blocker[]) =>
  blocking.length ? ["Handover is blocked by the quality gate. Clear these first, or ask an admin to allow it on the Quality tab:", ...blocking.map((b) => b.text)] : [];
