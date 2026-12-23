import type { Approval, DrawingSheet, OpenDrawing, ProjectDrawings, SheetInput } from "./types";

export interface DrawingRepository {
  readonly label: string;
  /** Every drawing of a project with its revisions. Team members, Admin, and roles with the Design page on open projects. */
  list(projectId: string): Promise<ProjectDrawings>;
  /** One revision with its sheets. */
  open(projectId: string, docId: string): Promise<OpenDrawing>;
  /** Keeps what was read from the file the first time it was opened. Sheets already saved are left as they are. */
  saveSheets(projectId: string, docId: string, sheets: SheetInput[]): Promise<void>;
  renameSheet(projectId: string, sheetId: string, input: { number: string; name: string }): Promise<DrawingSheet>;
  /** Admin and the project manager. null withdraws the approval. */
  setApproval(projectId: string, docId: string, approval: Approval | null): Promise<void>;
  resetDemoData?(): Promise<void>;
}
