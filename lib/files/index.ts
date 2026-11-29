import { supabase } from "@/lib/supabase/client";
import { cloudEnabled } from "@/lib/supabase/config";
import { IndexedDbFileStore } from "./indexeddb-store";
import { prepareFile, type PrepareOptions } from "./compress";
import { SupabaseFileStore } from "./supabase-store";
import type { FileStore, PhotoRef, StoredFileMeta } from "./types";

/*
 * The one place that decides where uploaded files are kept:
 * Supabase Storage when Supabase is configured, otherwise this browser's IndexedDB.
 */
export const fileStore: FileStore = cloudEnabled ? new SupabaseFileStore(supabase) : new IndexedDbFileStore();

/** Largest file accepted for upload by default, checked after compression on the device. Project documents allow more. */
export const MAX_FILE_BYTES = 10 * 1024 * 1024;

export class FileTooLargeError extends Error {
  constructor(name: string, size: number, max = MAX_FILE_BYTES) {
    super(`${name} is ${(size / 1024 / 1024).toFixed(1)} MB; the limit is ${max / 1024 / 1024} MB.`);
    this.name = "FileTooLargeError";
  }
}

export interface UploadOptions extends PrepareOptions {
  maxBytes?: number;
}

export type UploadedFile = StoredFileMeta & {
  takenAt: string | null;
  width: number;
  height: number;
  /** Size of the file as picked. */
  originalSize: number;
  compressed: boolean;
  note?: string;
};

/**
 * Compresses a file on the device (lib/files/compress.ts), checks the size limit on the result and stores it.
 * Profile "photo" by default; documents use "document"; keepOriginal stores it exactly as picked.
 */
export async function uploadFile(file: File, opts: UploadOptions = {}): Promise<UploadedFile> {
  const max = opts.maxBytes ?? MAX_FILE_BYTES;
  const p = await prepareFile(file, opts);
  if (p.blob.size > max) throw new FileTooLargeError(file.name, p.blob.size, max);
  opts.onProgress?.("Uploading…");
  const blob = p.blob.type === p.type ? p.blob : new Blob([p.blob], { type: p.type });
  const meta = await fileStore.put(blob, p.name);
  return { ...meta, takenAt: p.takenAt, width: p.width, height: p.height, originalSize: p.originalSize, compressed: p.compressed, note: p.note };
}

export const toPhotoRef = (m: UploadedFile): PhotoRef => ({
  fileId: m.id,
  name: m.name,
  type: m.type,
  size: m.size,
  takenAt: m.takenAt,
  uploadedAt: m.createdAt,
  width: m.width,
  height: m.height,
  ...(m.compressed ? { originalSize: m.originalSize } : {}),
});

export async function uploadPhoto(file: File, opts: UploadOptions = {}): Promise<PhotoRef> {
  return toPhotoRef(await uploadFile(file, opts));
}

/** "4.2 MB → 380 KB" when the file was made smaller on the device, else "". */
export function savedLabel(m: { size: number; originalSize?: number }, format: (n: number) => string): string {
  return m.originalSize && m.originalSize > m.size ? `${format(m.originalSize)} → ${format(m.size)}` : "";
}

/** Something that points at file bytes: a stored file id, or (older records) a data: URL. */
export interface FileSource {
  fileId?: string | null;
  url?: string | null;
  name: string;
}

export async function fileBlob(src: FileSource): Promise<Blob | null> {
  if (src.fileId) return (await fileStore.get(src.fileId))?.blob ?? null;
  if (src.url) return (await fetch(src.url)).blob();
  return null;
}

/** Opens a file in a new tab (view = true) or downloads it. */
export async function openFile(src: FileSource, view = true) {
  // Open the tab synchronously so pop-up blockers allow it, then point it at the file.
  const win = view ? window.open("", "_blank") : null;
  const blob = await fileBlob(src);
  if (!blob) {
    win?.close();
    throw new Error(cloudEnabled ? `${src.name} could not be found in the file storage.` : `${src.name} could not be found in this browser.`);
  }
  const url = URL.createObjectURL(blob);
  if (win) win.location.href = url;
  else {
    const a = document.createElement("a");
    a.href = url;
    a.download = src.name;
    a.click();
  }
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

export type { FileStore, PhotoRef, StoredFileMeta } from "./types";
export type { CompressProfile } from "./config";
