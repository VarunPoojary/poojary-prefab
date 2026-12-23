import type { ProjectStatus } from "@/lib/projects/types";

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
  /** Admin, project manager, site engineers and the Design page: sheet names (later: scale). */
  canEdit: boolean;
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
  access: DrawingAccess;
}
