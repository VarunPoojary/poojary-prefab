import type { Calibration } from "./measure/measure";
import type { Place } from "@/lib/building/place";
import type { Approval, DrawingSheet, EntryInput, Measurement, MeasurementInput, OpenDrawing, ProjectDrawings, ProjectPhotos, SheetInput, SheetPoint } from "./types";

export interface DrawingRepository {
  readonly label: string;
  /** Every drawing of a project with its revisions. Team members, Admin, and roles with the Design page on open projects. */
  list(projectId: string): Promise<ProjectDrawings>;
  /** One revision with its sheets. */
  open(projectId: string, docId: string): Promise<OpenDrawing>;
  /** Keeps what was read from the file the first time it was opened, and brings the scale, measurements and pins of the earlier revision. Sheets already saved are left as they are. */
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
  /** Every site photo of a project and its pins. Team members and Admin. */
  photos(projectId: string): Promise<ProjectPhotos>;
  /** A photo or note at a place on a sheet (at) and/or in the building (place). It is also a timeline note. Returns the pin's id. */
  addPin(projectId: string, input: EntryInput & { place: Place | null; at: SheetPoint | null; snagId?: string }): Promise<string>;
  /** Another photo or note at the same place. */
  addToPin(projectId: string, pinId: string, input: EntryInput): Promise<void>;
  /** Moves it on a sheet and/or in the building: whoever placed it, and everyone who can edit sheets. */
  movePin(projectId: string, pinId: string, to: { place: Place | null; at: SheetPoint | null }): Promise<void>;
  /** A pin copied from an earlier revision is still in the right place. */
  confirmPin(projectId: string, docId: string, pinId: string): Promise<void>;
  /** The building grid, in mm. Same people as the scale. */
  setGrid(projectId: string, input: { bays: number[]; rows: number[] }): Promise<void>;
  /** Admin and the project manager. null withdraws the approval. */
  setApproval(projectId: string, docId: string, approval: Approval | null): Promise<void>;
  resetDemoData?(): Promise<void>;
}
