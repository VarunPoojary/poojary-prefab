import { MAX_RAW_BYTES, PDF_MIN_BYTES, PROFILES, type CompressProfile } from "./config";
import { fitScale, keepCompressed, kindOf, renameTo } from "./compress-rules";
import { readTakenAt } from "./exif";

/*
 * On-device compression of uploads, before they are stored (nothing is sent anywhere first):
 * - photos (JPEG / PNG / WebP) are resized to the profile's longest side and saved as JPEG;
 * - iPhone HEIC / HEIF photos are converted to JPEG (the browser's own decoder, else a decoder loaded only then);
 * - scanned PDFs are rebuilt with smaller page images; other PDFs keep their text and lines and only the photos inside
 *   are made smaller;
 * - everything else (DWG, DXF, Office files, CSV) is kept as it is.
 * When compression doesn't save at least 20%, the original is kept. When a photo was taken is read from the
 * original bytes first, because the new file carries no EXIF data.
 */

export interface PreparedFile {
  blob: Blob;
  name: string;
  type: string;
  width: number;
  height: number;
  takenAt: string | null;
  originalSize: number;
  /** The stored file differs from the one picked (smaller or converted). */
  compressed: boolean;
  /** Something the person should know (e.g. an iPhone photo that couldn't be converted). */
  note?: string;
}

export interface PrepareOptions {
  profile?: CompressProfile;
  /** Store the file exactly as picked. */
  keepOriginal?: boolean;
  /** Progress of slow work (scanned PDFs page by page). */
  onProgress?: (text: string) => void;
}

export class FileTooBigToProcessError extends Error {
  constructor(name: string) {
    super(`${name} is larger than ${MAX_RAW_BYTES / 1024 / 1024} MB and can't be uploaded.`);
    this.name = "FileTooBigToProcessError";
  }
}

const EXIF_HEAD = 512 * 1024;

export async function prepareFile(file: File, opts: PrepareOptions = {}): Promise<PreparedFile> {
  if (file.size > MAX_RAW_BYTES) throw new FileTooBigToProcessError(file.name);
  const kind = kindOf(file);
  const settings = PROFILES[opts.profile ?? "photo"];
  const original: PreparedFile = { blob: file, name: file.name, type: file.type || "application/octet-stream", width: 0, height: 0, takenAt: null, originalSize: file.size, compressed: false };

  if (kind === "image" || kind === "heic") {
    // HEIC keeps its EXIF item anywhere in the file; other formats near the start.
    original.takenAt = readTakenAt(await (kind === "heic" ? file : file.slice(0, EXIF_HEAD)).arrayBuffer());
  }
  if (opts.keepOriginal || typeof document === "undefined") return original;

  try {
    if (kind === "image" || kind === "heic") {
      opts.onProgress?.("Compressing…");
      const bmp = await decode(file, kind);
      if (!bmp) return { ...original, note: kind === "heic" ? "This iPhone photo couldn't be converted; it may only open on an iPhone or Mac." : undefined };
      const scale = fitScale(bmp.width, bmp.height, settings.maxPx);
      const width = Math.max(1, Math.round(bmp.width * scale));
      const height = Math.max(1, Math.round(bmp.height * scale));
      const blob = await toJpeg(bmp, width, height, settings.quality);
      bmp.close();
      if (!blob || !keepCompressed(file.size, blob.size, kind === "heic")) return { ...original, width, height };
      return { ...original, blob, name: renameTo(file.name, "jpg"), type: "image/jpeg", width, height, compressed: true };
    }
    if (kind === "pdf" && file.size >= PDF_MIN_BYTES) {
      opts.onProgress?.("Checking PDF…");
      const { compressScannedPdf } = await import("./pdf-compress");
      // Pure scans: every page redrawn as one smaller image. Anything else (text, drawings, photos with text):
      // only the photos inside are made smaller; text and lines are left exactly as they are.
      const scanned = await compressScannedPdf(file, (n, of) => opts.onProgress?.(`Compressing page ${n} of ${of}…`));
      if (scanned) return { ...original, blob: scanned, type: "application/pdf", compressed: true };
      const { compressPdfImages } = await import("./pdf-images");
      const out = await compressPdfImages(file, (n, of) => opts.onProgress?.(`Compressing image ${n} of ${of}…`));
      if (out) return { ...original, blob: out, type: "application/pdf", compressed: true };
    }
  } catch {
    // Any failure: store the original.
  }
  return original;
}

/** Decodes a photo, turned upright. HEIC: the browser's own decoder (Safari) first, else the heic-to decoder. */
async function decode(file: File, kind: "image" | "heic"): Promise<ImageBitmap | null> {
  if (typeof createImageBitmap === "undefined") return null;
  try {
    return await createImageBitmap(file, { imageOrientation: "from-image" });
  } catch {
    if (kind !== "heic") return null;
  }
  try {
    const { heicTo } = await import("heic-to/next");
    return await heicTo({ blob: file, type: "bitmap", options: { imageOrientation: "from-image" } });
  } catch {
    return null;
  }
}

async function toJpeg(bmp: ImageBitmap, width: number, height: number, quality: number): Promise<Blob | null> {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  // White under transparent PNG areas (JPEG has no transparency).
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, width, height);
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(bmp, 0, 0, width, height);
  const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, "image/jpeg", quality));
  canvas.width = canvas.height = 0;
  return blob;
}

/** Shrinks an image to a JPEG data URL (quotation annexure photos, which live inside the quotation). */
export async function imageToDataUrl(file: File, profile: CompressProfile = "annexure"): Promise<{ dataUrl: string; width: number; height: number }> {
  const p = await prepareFile(file, { profile });
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(r.error);
    r.readAsDataURL(p.blob);
  });
  return { dataUrl, width: p.width, height: p.height };
}
