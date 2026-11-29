import { MIN_SAVING } from "./config";

/* Pure decisions behind on-device compression (unit-tested; the canvas / pdf.js work is in compress.ts). */

export type FileKind = "image" | "heic" | "pdf" | "other";

const ext = (name: string) => name.split(".").pop()?.toLowerCase() ?? "";

/** What kind of file this is, by MIME type or (when the browser gives none, e.g. HEIC on Windows) by extension. */
export function kindOf(file: { name: string; type: string }): FileKind {
  const t = file.type.toLowerCase();
  const e = ext(file.name);
  if (t === "image/heic" || t === "image/heif" || e === "heic" || e === "heif") return "heic";
  if (/^image\/(jpeg|png|webp)$/.test(t) || (!t && ["jpg", "jpeg", "png", "webp"].includes(e))) return "image";
  if (t === "application/pdf" || e === "pdf") return "pdf";
  return "other";
}

/** Use the compressed file only when it saves at least MIN_SAVING. A converted HEIC is always used (it can be shown). */
export function keepCompressed(originalSize: number, newSize: number, mustConvert = false): boolean {
  if (mustConvert) return true;
  return newSize <= originalSize * (1 - MIN_SAVING);
}

/** Scale (≤ 1) so the longest side fits maxPx. */
export function fitScale(width: number, height: number, maxPx: number): number {
  const longest = Math.max(width, height);
  return longest > maxPx ? maxPx / longest : 1;
}

/** "Site photo.HEIC" → "Site photo.jpg". */
export function renameTo(name: string, extension: string): string {
  const base = name.replace(/\.[^./\\]+$/, "");
  return `${base || "file"}.${extension}`;
}

export interface PageFacts {
  /** Characters of real text on the page. */
  textChars: number;
  /** Images drawn on the page. */
  imageOps: number;
  /** Vector paths drawn on the page. */
  pathOps: number;
}

/**
 * A page is "scanned" when it has no text, draws at least one image and hardly any vector lines.
 * Drawings (lines), typed documents (text) and OCR'd scans (searchable text) are never redrawn.
 */
export function isScannedPage(p: PageFacts): boolean {
  return p.textChars === 0 && p.imageOps > 0 && p.pathOps <= 30;
}
