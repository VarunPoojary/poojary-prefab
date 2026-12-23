import type { Place } from "@/lib/building/place";
import type { ListedPin, SiteContext } from "@/lib/drawings/types";
import type { PhotoRef } from "@/lib/files/types";

export const SNAGS_KEY = "pppl.snags.v1";
export const CHECKLISTS_KEY = "pppl.checklists.v1";
export const CHECKLIST_ANSWERS_KEY = "pppl.checklist-answers.v1";
export const QUALITY_GATES_KEY = "pppl.quality-gates.v1";

/* ---------- snags ---------- */

export type SnagPriority = "low" | "medium" | "high";
export type SnagStatus = "open" | "in_progress" | "closed";
/** A team member, or an external party of the project. The party's name is kept in case it is removed later. */
export type Assignee = { type: "member"; id: string } | { type: "party"; id: string; name: string };

/** A defect to put right. Its place, photos and remarks are those of its pin (see SitePin). */
export interface Snag {
  id: string;
  projectId: string;
  /** 1, 2, 3… in the project. */
  number: number;
  pinId: string;
  title: string;
  description: string;
  priority: SnagPriority;
  assignee: Assignee | null;
  /** YYYY-MM-DD, or "". */
  dueDate: string;
  status: SnagStatus;
  closedAt: string | null;
  closedBy: string | null;
  createdBy: string;
  createdAt: string;
  deletedAt: string | null;
}
export type SnagFields = Pick<Snag, "title" | "description" | "priority" | "assignee" | "dueDate">;
export type SnagView = Snag & { overdue: boolean; pin: ListedPin | null };

export interface MySnag {
  snag: Snag;
  projectCode: string;
  projectName: string;
  overdue: boolean;
}

/* ---------- checklists ---------- */

/** Kept in Settings. Changing it does not touch checklists already started. */
export interface ChecklistTemplate {
  key: string;
  name: string;
  questions: string[];
}

export type Answer = "ok" | "not_ok" | "na";

export interface Checklist {
  id: string;
  projectId: string;
  templateKey: string;
  name: string;
  place: Place | null;
  /** As they were when the checklist was started. */
  questions: { id: string; text: string }[];
  createdBy: string;
  createdAt: string;
  deletedAt: string | null;
}

/** One record per answer, so two people filling in the same checklist do not overwrite each other. */
export interface ChecklistAnswer {
  /** `${checklistId}:${questionId}` */
  id: string;
  projectId: string;
  checklistId: string;
  questionId: string;
  /** Set for a question added on site to this checklist only. */
  added: { text: string; at: string } | null;
  result: Answer | null;
  remark: string;
  by: string | null;
  at: string | null;
}

export interface ChecklistRow {
  questionId: string;
  text: string;
  result: Answer | null;
  remark: string;
  by: string | null;
  at: string | null;
}
export type ChecklistView = Omit<Checklist, "questions"> & {
  rows: ChecklistRow[];
  answered: number;
  notOk: number;
  /** Every question answered and none "Not OK". */
  passed: boolean;
};

/* ---------- handover gate ---------- */

/** One per project. No record = off. */
export interface QualityGate {
  /** The project's id. */
  id: string;
  on: boolean;
  /** Template keys that must be passed before handover. */
  required: string[];
  /** Admin let the handover go ahead. Only for the problems that were open then (blocker ids). */
  override: { reason: string; at: string; by: string; covers: string[] } | null;
  by: string;
  at: string;
}

export interface Blocker {
  /** "snag:<id>" or "checklist:<template key>" */
  id: string;
  text: string;
}
export interface GateState {
  on: boolean;
  required: string[];
  override: QualityGate["override"];
  /** Everything open that the gate looks at, also when an admin allowed it. */
  blockers: Blocker[];
  /** What stops the handover now: on, and not covered by the override. */
  blocking: Blocker[];
}

/** Counts for the dashboards. */
export interface QualitySummary {
  open: number;
  high: number;
  overdue: number;
  /** Things that stop the handover now. */
  blocking: number;
}

/* ---------- the Quality tab ---------- */

export interface ProjectQuality {
  snags: SnagView[];
  checklists: ChecklistView[];
  gate: GateState;
  templates: ChecklistTemplate[];
  /** External parties a snag can be given to. */
  parties: { id: string; name: string }[];
  site: SiteContext;
  access: QualityAccess;
}
export interface QualityAccess {
  /** The team while the project is running, and Admin: raise and close snags, fill in checklists. */
  canWrite: boolean;
  /** Admin, project manager, site engineers: change and delete what others raised. Others only their own. */
  canManage: boolean;
  /** Admin: the handover gate. */
  canGate: boolean;
  /** Set or change the building grid. */
  canEditGrid: boolean;
}

export interface NewSnag extends SnagFields {
  photos: PhotoRef[];
  /** On an existing pin, or at a new place. */
  pinId?: string;
  place: Place | null;
  at: import("@/lib/drawings/types").SheetPoint | null;
}
