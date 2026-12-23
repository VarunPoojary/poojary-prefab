import type { SnagPriority, SnagStatus } from "@/lib/quality/types";

export const REPORTS_KEY = "pppl.reports.v1";

/** A progress report that was made. The PDF is stored and never made again, so it stays as it was sent. */
export interface ProgressReport {
  id: string;
  projectId: string;
  /** 1, 2, 3… in the project. Numbers of deleted reports are not used again. */
  number: number;
  /** YYYY-MM-DD */
  from: string;
  to: string;
  /** Overall progress on the day it was made. */
  percent: number;
  fileId: string;
  size: number;
  createdBy: string;
  createdAt: string;
  deletedAt: string | null;
}

export interface ProjectReports {
  /** Newest first. */
  reports: ProgressReport[];
  nextNumber: number;
  access: {
    /** Admin, the project manager and site engineers. */
    canMake: boolean;
    /** Admin and the project manager: delete reports, and make links for clients. */
    canShare: boolean;
  };
}

/* ---------- what is printed ---------- */

export interface StageLine {
  label: string;
  percent: number;
  plannedStart: string;
  plannedEnd: string;
  actualStart: string;
  actualEnd: string;
}
/** Work of one task inside the period. */
export interface WorkLine {
  stage: string;
  task: string;
  unit: string;
  done: number;
  completed: number;
  total: number | null;
}
export interface SnagLine {
  number: number;
  title: string;
  place: string;
  priority: SnagPriority;
  status: SnagStatus;
  dueDate: string;
}
export interface SteelTotals {
  totalKg: number;
  dispatchedKg: number;
  receivedKg: number;
  erectedKg: number;
}
/** Percent of the area, null where the project has none. */
export interface SheetingTotals {
  roof: number | null;
  wall: number | null;
}

/** Everything in a report except its pictures. Holds no money, notes or names of people. */
export interface ReportFacts {
  project: { code: string; name: string; siteLocation: string };
  number: number;
  from: string;
  to: string;
  /** Day the report was made: progress is that of this day. */
  madeOn: string;
  percent: number;
  plannedCompletion: string;
  stages: StageLine[];
  work: WorkLine[];
  steel: SteelTotals | null;
  sheeting: SheetingTotals;
  /** null: left out of the report. */
  snags: SnagLine[] | null;
}
