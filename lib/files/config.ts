/*
 * How uploads are compressed on the device before they are stored. Change sizes and qualities here.
 */

export type CompressProfile = "photo" | "document" | "annexure";

export interface ProfileSettings {
  /** Longest side of the stored image, px. */
  maxPx: number;
  /** JPEG quality, 0–1. */
  quality: number;
}

export const PROFILES: Record<CompressProfile, ProfileSettings> = {
  /** Attendance, progress, timeline and factory photos. A 4 MB phone photo becomes about 300 KB. */
  photo: { maxPx: 1600, quality: 0.8 },
  /** Project documents, bills, employee documents, enquiry attachments: sharp enough to read drawing text. */
  document: { maxPx: 3000, quality: 0.85 },
  /** Photos of similar buildings in a quotation's annexure (stored inside the quotation). */
  annexure: { maxPx: 1400, quality: 0.85 },
};

/** A compressed file is only used when it is at least this much smaller (fraction); otherwise the original is kept. */
export const MIN_SAVING = 0.2;

/** Files larger than this are refused before any work, so a phone doesn't run out of memory. */
export const MAX_RAW_BYTES = 200 * 1024 * 1024;

/** PDFs smaller than this are stored as they are. */
export const PDF_MIN_BYTES = 300 * 1024;
/** Scanned PDFs: longest side of each page image, px (about 170 dpi on A4). */
export const PDF_PAGE_PX = 2000;
export const PDF_QUALITY = 0.7;
/** Scanned PDFs with more pages than this are stored as they are (too slow on a phone). */
export const PDF_MAX_PAGES = 60;
/** PDFs with text (reports, bills with photos): photos inside are resized to this longest side, px, and this JPEG quality. */
export const PDF_IMAGE_MAX_PX = 2000;
export const PDF_IMAGE_QUALITY = 0.75;
