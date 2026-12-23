import type { Calibration } from "./measure/measure";
import type { Approval, DrawingSheet, Measurement, MeasurementInput, OpenDrawing, ProjectDrawings, SheetInput } from "./types";

export interface DrawingRepository {
  readonly label: string;
  /** Every drawing of a project with its revisions. Team members, Admin, and roles with the Design page on open projects. */
  list(projectId: string): Promise<ProjectDrawings>;
  /** One revision with its sheets. */
  open(projectId: string, docId: string): Promise<OpenDrawing>;
  /** Keeps what was read from the file the first time it was opened, and brings the scale and measurements of the earlier revision. Sheets already saved are left as they are. */
  saveSheets(projectId: string, docId: string, sheets: SheetInput[]): Promise<void>;
  renameSheet(projectId: string, sheetId: string, input: { number: string; name: string }): Promise<DrawingSheet>;
  /** The scale of a sheet; every reading on it follows. Site engineers, the design team, the project manager and Admin. */
  setScale(projectId: string, sheetId: string, calibration: Calibration): Promise<void>;
  /** The scale that came from an earlier revision is still right. */
  confirmScale(projectId: string, sheetId: string): Promise<void>;
  /** People change their own measurements; Admin and the project manager everyone's. */
  saveMeasurement(projectId: string, input: MeasurementInput): Promise<Measurement>;
  confirmMeasurement(projectId: string, id: string): Promise<void>;
  deleteMeasurement(projectId: string, id: string): Promise<void>;
  /** Admin and the project manager. null withdraws the approval. */
  setApproval(projectId: string, docId: string, approval: Approval | null): Promise<void>;
  resetDemoData?(): Promise<void>;
}
