import type { ProgressReport, ProjectReports } from "./types";

export interface NewReport {
  number: number;
  from: string;
  to: string;
  percent: number;
  pdf: Blob;
}
export interface ReportRepository {
  readonly label: string;
  open(projectId: string): Promise<ProjectReports>;
  /** Stores the PDF and lists it. Admin, project manager and site engineers. */
  add(projectId: string, input: NewReport): Promise<ProgressReport>;
  /** Removes it and its file; links to it stop working. Admin and project manager. */
  remove(projectId: string, id: string): Promise<void>;
  resetDemoData?(): Promise<void>;
}
