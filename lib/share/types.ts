import type { SheetingTotals, SnagLine, SteelTotals } from "@/lib/reports/types";

/** What a link opens: the project as it is today, or one stored report. */
export type ShareKind = "project" | "report";
export interface ShareOptions {
  drawings: boolean;
  photos: boolean;
  snags: boolean;
}

/** As stored. Only the server reads these in Supabase mode (table share_links); browsers have no access to the table. */
export interface ShareLinkRow {
  id: string;
  projectId: string;
  kind: ShareKind;
  /** The report's id; null for a project. */
  targetId: string | null;
  /** For whom, as typed. Never shown on the page. */
  label: string;
  /** SHA-256 of the token. The token itself is not stored, so a link can't be shown again. */
  tokenHash: string;
  passwordHash: string | null;
  options: ShareOptions;
  expiresAt: string;
  revokedAt: string | null;
  createdBy: string;
  createdAt: string;
  views: number;
  lastViewedAt: string | null;
  failedAttempts: number;
  lockedUntil: string | null;
}

/** What Admin and the project manager see in the list. */
export type ShareLink = Pick<ShareLinkRow, "id" | "projectId" | "kind" | "targetId" | "label" | "options" | "expiresAt" | "revokedAt" | "createdBy" | "createdAt" | "views" | "lastViewedAt"> & { hasPassword: boolean };

export interface NewShareLink {
  kind: ShareKind;
  targetId: string | null;
  label: string;
  /** One of EXPIRY_DAYS. */
  days: number;
  /** Empty: none. */
  password: string;
  options: ShareOptions;
}

/* ---------- what the client gets ---------- */

export interface SharedFile {
  id: string;
  /** Name for saving; never the name it was uploaded with. */
  name: string;
}
export interface SharedDrawing {
  file: SharedFile;
  title: string;
  revision: string;
  approval: string;
  approvedAt: string | null;
  opens: "pdf" | "image" | null;
}
export interface SharedPhoto {
  file: SharedFile;
  day: string;
  place: string;
}
export interface SharedProject {
  kind: "project";
  name: string;
  percent: number;
  plannedCompletion: string;
  completedOn: string;
  stages: { label: string; percent: number }[];
  steel: SteelTotals | null;
  sheeting: SheetingTotals;
  /** null: not part of this link. */
  drawings: SharedDrawing[] | null;
  photos: SharedPhoto[] | null;
  snags: SnagLine[] | null;
}
export interface SharedReport {
  kind: "report";
  name: string;
  number: number;
  from: string;
  to: string;
  file: SharedFile;
  size: number;
}
export type SharedView = SharedProject | SharedReport;

export type Opened =
  | { state: "ok"; view: SharedView }
  /** A password is needed. */
  | { state: "locked" }
  /** Unknown, expired and revoked links all look the same. */
  | { state: "gone" };
export type Unlocked = { state: "ok"; proof: string } | { state: "wrong" } | { state: "wait"; until: string } | { state: "gone" };
