import type { PhotoRef } from "@/lib/files/types";
import type { SiteContext } from "@/lib/drawings/types";

/*
 * From the factory to the erected building, by piece mark. Only what people enter is stored: the member register, what
 * arrived with each challan, what was erected, and how much of each bay is sheeted. Dispatched comes from the challans.
 */

export const MEMBERS_KEY = "pppl.members.v1";
export const RECEIPTS_KEY = "pppl.site-receipts.v1";
export const ERECTIONS_KEY = "pppl.erections.v1";
export const BAY_PROGRESS_KEY = "pppl.bay-progress.v1";
export const AUTO_PROGRESS_KEY = "pppl.auto-progress.v1";

export type MemberCategory = "column" | "rafter" | "purlin" | "girt" | "bracing" | "sheeting" | "other";

export interface MemberFields {
  mark: string;
  category: MemberCategory;
  section: string;
  lengthMm: number;
  qty: number;
  unitWeightKg: number;
  /** Dispatch lot, as free text. */
  lot: string;
}
export interface Member extends MemberFields {
  /** Made from the project and the mark, so the same list imported on two devices gives the same rows. */
  id: string;
  projectId: string;
  createdAt: string;
  createdBy: string;
  updatedAt: string;
  updatedBy: string;
}

/** What arrived of one piece-mark line of a challan. Short = sent − received. */
export interface ReceiptLine {
  lineId: string;
  memberId: string;
  received: number;
  /** Of those received: too damaged to use. */
  damaged: number;
}
/** One per challan; its id is made from the challan's. */
export interface SiteReceipt {
  id: string;
  projectId: string;
  challanId: string;
  date: string;
  lines: ReceiptLine[];
  remarks: string;
  photos: PhotoRef[];
  createdAt: string;
  createdBy: string;
  updatedAt: string;
  updatedBy: string;
}

export interface ErectionEntry {
  id: string;
  projectId: string;
  /** Day the pieces were erected. */
  date: string;
  lines: { memberId: string; qty: number }[];
  remarks: string;
  photos: PhotoRef[];
  createdAt: string;
  createdBy: string;
}

export type SheetingArea = "roof" | "wall";
/** Sheeting of one bay (or one end wall). Keeps what was reached on which day, for the progress curve. */
export interface BayProgress {
  id: string;
  projectId: string;
  area: SheetingArea;
  bay: string;
  /** In order of date, one per day. */
  steps: { date: string; percent: number; by: string }[];
}

/** Project tasks that can be worked out from these records. Same keys as the task templates. */
export type AutoKey = "dispatched_mt" | "trucks" | "received_site" | "columns" | "rafters" | "purlins_fixed" | "bracing" | "roof_sheeting" | "wall_cladding";
export interface AutoProgress {
  /** The project's id. */
  id: string;
  keys: AutoKey[];
  /**
   * Task id → first day that is worked out. Empty = from the first record. Tasks that already had updates when this was
   * switched on start that day, so their history stays as it was entered.
   */
  starts: Record<string, string>;
  at: string;
  by: string;
}

/* ---------- views ---------- */

/** Pieces of one mark. */
export interface MemberCounts {
  /** Sent on challans, without replacements. */
  dispatched: number;
  /** Replacements sent. */
  replaced: number;
  /** Arrived and usable, replacements included. */
  received: number;
  /** On challans that have no site receipt yet. */
  onWay: number;
  /** Came short or damaged, over all challans. */
  missing: number;
  /** Of these, the pieces for which no replacement was sent yet. */
  toReplace: number;
  erected: number;
}
export type MemberView = Member & MemberCounts;

export interface PieceLine {
  lineId: string;
  memberId: string;
  mark: string;
  description: string;
  qty: number;
  replacement: boolean;
}
/** A challan with piece marks, and what the site said about it. */
export interface Delivery {
  challanId: string;
  code: string;
  date: string;
  vehicleNo: string;
  lines: PieceLine[];
  receipt: SiteReceipt | null;
}

export interface SheetingCell {
  bay: string;
  label: string;
  /** Share of the area; the end walls count by their width. */
  weight: number;
  percent: number;
}

export interface AutoRow {
  key: AutoKey;
  taskId: string;
  /** Null: this task cannot be worked out yet, for this reason. */
  result: { completed: number; total: number | null } | null;
  reason: string;
}

export interface SiteWork {
  members: MemberView[];
  deliveries: Delivery[];
  erections: ErectionEntry[];
  sheeting: Record<SheetingArea, SheetingCell[]>;
  site: SiteContext;
  auto: {
    /** Null while switched off. */
    setting: AutoProgress | null;
    rows: AutoRow[];
    /** Tasks that take no manual entries now. */
    taskIds: string[];
    /** What is shown in Progress is no longer what the records say. */
    stale: boolean;
  };
  access: {
    /** Receipts, erection and sheeting: the project's team. */
    canWrite: boolean;
    /** Register: site engineers, the design team, the project manager and Admin. */
    canManage: boolean;
    /** Automatic progress: the project manager and Admin. */
    canAuto: boolean;
  };
}

export interface ReceiptInput {
  date: string;
  lines: ReceiptLine[];
  remarks: string;
  photos: PhotoRef[];
}
export interface ErectionInput {
  date: string;
  lines: { memberId: string; qty: number }[];
  remarks: string;
  photos: PhotoRef[];
}
export interface ImportResult {
  added: number;
  updated: number;
  /** In the register but not in the file. */
  untouched: number;
}
