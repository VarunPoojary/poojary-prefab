import type { Place } from "@/lib/building/place";
import type { PhotoRef } from "@/lib/files/types";
import type { ProjectEvent, ProjectStatus, StageKey } from "@/lib/projects/types";
import type { Calibration, MeasureKind } from "./measure/measure";
import type { Point } from "./view";

/* A drawing is a project document of a type ticked "Drawing" in Settings; its older versions are its earlier revisions. */

export type Approval = "fabrication" | "erection";

/** Stored per document (id = document id) once somebody has decided on it. No record: nothing was ever recorded. */
export interface DrawingRecord {
  id: string;
  projectId: string;
  /** null: approval withdrawn. */
  approval: Approval | null;
  at: string;
  by: string;
}

/** One page of a drawing. id = `<document id>:p<page>`, so reading the same file on two devices makes no duplicates. */
export interface DrawingSheet {
  id: string;
  projectId: string;
  docId: string;
  page: number;
  /** From the title block, or typed by hand. */
  number: string;
  name: string;
  /** PDF points, or pixels for a photographed drawing. */
  width: number;
  height: number;
  /** Fingerprint of what is drawn; null when it can't be compared (scans). */
  hash: string | null;
}

/** Scale of one sheet (id = sheet id). Kept apart from the sheet, so naming a sheet and setting its scale can't undo each other. */
export interface SheetScale {
  id: string;
  projectId: string;
  docId: string;
  calibration: Calibration;
  /** Came from an earlier revision whose sheet is not known to be drawn the same. */
  needsReview: boolean;
  by: string;
  at: string;
}

/** Only the points are stored: the reading always follows the sheet's scale. */
export interface Measurement {
  id: string;
  projectId: string;
  docId: string;
  sheetId: string;
  kind: MeasureKind;
  /** 0–1 of the sheet, from the top left. */
  points: Point[];
  label: string;
  createdBy: string;
  createdAt: string;
  needsReview: boolean;
  /** Id of the first measurement this one was copied from, its own id when it is that one. */
  root: string;
  /** Deleted ones are kept, so that a copy from an earlier revision does not bring them back. */
  deletedAt: string | null;
}

export interface MeasurementInput {
  /** Set when changing a saved one. */
  id?: string;
  sheetId: string;
  kind: MeasureKind;
  points: Point[];
  label: string;
}

/** Grid of the project's building (id = project id): every spacing in order, whole mm. */
export interface SiteGrid {
  id: string;
  /** Between frames, from grid 1. */
  bays: number[];
  /** Between end wall columns, from grid A. */
  rows: number[];
  by: string;
  at: string;
}

/** A place where photos and notes were added. These are ordinary timeline notes that carry the pin's id. */
export interface SitePin {
  id: string;
  projectId: string;
  /** null: no grid position given. */
  place: Place | null;
  createdBy: string;
  createdAt: string;
  /** The snag raised here (lib/quality). Such a pin stays when its notes are deleted. */
  snagId?: string;
}

/** Where a pin sits on one revision of a drawing. id = `<document id>:<pin id>`, so copying twice makes no duplicates. */
export interface PinPlacement {
  id: string;
  projectId: string;
  pinId: string;
  docId: string;
  sheetId: string;
  /** 0–1 of the sheet, from the top left. */
  x: number;
  y: number;
  /** Came from an earlier revision whose sheet is not known to be drawn the same. */
  needsReview: boolean;
}

export interface PinView extends SitePin {
  /** Oldest first. Empty only at a snag: any other pin whose notes are all deleted is not shown. */
  entries: ProjectEvent[];
}
export type SheetPin = PinView & Pick<PinPlacement, "sheetId" | "x" | "y" | "needsReview">;

/** The drawing a pin is opened on: the revision to build from if it is there, else the newest one that has it. */
export interface PinSpot {
  drawingId: string;
  title: string;
  docId: string;
  revision: string;
  page: number;
  sheet: string;
}
export type ListedPin = PinView & { spot: PinSpot | null };

/** Where a photo was added: a progress update, an erection entry, a site receipt, a pin, a snag or a plain timeline note. */
export type PhotoSource = "update" | "erection" | "receipt" | "pin" | "snag" | "note";
export interface SitePhoto {
  photo: PhotoRef;
  source: PhotoSource;
  /** Caption: the note, or the task and remarks of a progress update. */
  text: string;
  by: string;
  /** YYYY-MM-DD: when it was taken, or added when the photo doesn't say. */
  day: string;
  stageKey: StageKey | null;
  pin: ListedPin | null;
}

/** What the "add photo or note" form needs to know about the project. */
export interface SiteContext {
  projectId: string;
  grid: SiteGrid | null;
  /** From the project's building size, metres. */
  size: { length: number | null; width: number | null };
  stages: StageKey[];
  /** The stage the project is in now. */
  stage: StageKey | null;
  /** People who can be mentioned. */
  team: string[];
}

export interface EntryInput {
  text: string;
  photos: PhotoRef[];
  mentions: string[];
  stageKey: StageKey | null;
  /** At a snag: the photos show the finished repair. */
  repair?: boolean;
}
export interface SheetPoint {
  sheetId: string;
  point: Point;
}

export interface ProjectPhotos {
  photos: SitePhoto[];
  pins: ListedPin[];
  site: SiteContext;
  access: DrawingAccess;
}

export type SheetInput = Pick<DrawingSheet, "page" | "number" | "width" | "height" | "hash">;

/**
 * - unrecorded: no approval was ever recorded for this drawing (e.g. uploaded before approvals existed)
 * - draft: uploaded, not approved
 * - superseded: a newer revision is approved
 */
export type RevisionStatus = "unrecorded" | "draft" | "fabrication" | "erection" | "superseded";

export interface DrawingRevision {
  docId: string;
  fileId: string;
  fileName: string;
  size: number;
  /** "R2", or "Version 2" when no revision was typed. */
  label: string;
  uploadedAt: string;
  uploadedBy: string;
  status: RevisionStatus;
  /** Last approval decision. */
  decidedAt: string | null;
  decidedBy: string | null;
  /** How it opens: CAD files and iPhone photos can only be downloaded. */
  opens: "pdf" | "image" | null;
}

export interface Drawing {
  /** Document id of the latest revision. */
  id: string;
  slot: string;
  title: string;
  /** Newest first. */
  revisions: DrawingRevision[];
  /** The revision to build from: the newest approved one. null: none is approved. */
  current: DrawingRevision | null;
}

export interface DrawingAccess {
  /** Admin and the project manager. */
  canApprove: boolean;
  /** Admin, project manager, site engineers and the Design page: sheet names and scale. */
  canEdit: boolean;
  /** Everyone on the team as well: save measurements. */
  canMeasure: boolean;
  /** Add photos and notes. Timeline notes belong to the team, so not the design team on other projects. */
  canPin: boolean;
  /** Admin or on the project's team; false for the design team on other projects. */
  onTeam: boolean;
}

export interface ProjectDrawings {
  drawings: Drawing[];
  access: DrawingAccess;
}

export interface OpenDrawing {
  project: { id: string; code: string; name: string; status: ProjectStatus };
  drawing: Drawing;
  revision: DrawingRevision;
  /** In page order. Empty until the file has been read once. */
  sheets: DrawingSheet[];
  scales: SheetScale[];
  measurements: Measurement[];
  /** Empty for people who are not on the team. */
  pins: SheetPin[];
  site: SiteContext;
  access: DrawingAccess;
}
