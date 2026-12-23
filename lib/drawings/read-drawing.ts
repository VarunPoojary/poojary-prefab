import type { PdfJs } from "@/lib/pdf/pdfjs";
import { MAX_DRAWING_PAGES } from "./rules";
import { guessSheetNumber, type TextItem } from "./sheet-number";
import type { SheetInput } from "./types";

export type FileProblem = "damaged" | "password" | "tooManyPages";

const MESSAGES: Record<FileProblem, string> = {
  damaged: "This file is damaged or is not a drawing the app can read. Export it again and upload it as a new version.",
  password: "This PDF is protected with a password. Save a copy without the password and upload that.",
  tooManyPages: `This PDF has more than ${MAX_DRAWING_PAGES} pages. Split it into smaller sets.`,
};

export class DrawingFileError extends Error {
  constructor(readonly problem: FileProblem) {
    super(MESSAGES[problem]);
    this.name = "DrawingFileError";
  }
}

/** Fingerprints are a convenience. Past this they are skipped, and whatever is carried to the next revision is checked by a person. */
const HASH_BUDGET_MS = 20_000;

/** Reads the pages of a PDF: size, sheet number from the title block, and a fingerprint of what is drawn. */
export async function readPdfSheets(pdfjs: PdfJs, data: Uint8Array, assets: object = {}, onPage?: (page: number, of: number) => void): Promise<SheetInput[]> {
  const task = pdfjs.getDocument({ ...assets, data, verbosity: 0 });
  try {
    const doc = await task.promise;
    if (doc.numPages > MAX_DRAWING_PAGES) throw new DrawingFileError("tooManyPages");
    const sheets: SheetInput[] = [];
    const started = Date.now();
    for (let page = 1; page <= doc.numPages; page++) {
      onPage?.(page, doc.numPages);
      const p = await doc.getPage(page);
      const view = p.getViewport({ scale: 1 });
      const content = await p.getTextContent();
      const items: TextItem[] = content.items.flatMap((i) => {
        if (!("str" in i) || !i.str.trim()) return [];
        const [x, y] = view.convertToViewportPoint(i.transform[4], i.transform[5]);
        return [{ text: i.str, x: x / view.width, y: y / view.height }];
      });
      const hash = Date.now() - started < HASH_BUDGET_MS ? await fingerprint(await p.getOperatorList(), pdfjs.OPS, items) : null;
      sheets.push({ page, number: guessSheetNumber(items) ?? "", width: view.width, height: view.height, hash });
      p.cleanup();
    }
    return sheets;
  } catch (e) {
    if (e instanceof DrawingFileError) throw e;
    throw new DrawingFileError((e as Error)?.name === "PasswordException" ? "password" : "damaged");
  } finally {
    await task.destroy();
  }
}

/** A photographed drawing is one sheet, as large as the picture (turned upright). */
export async function readImageSheet(blob: Blob): Promise<SheetInput[]> {
  try {
    const bmp = await createImageBitmap(blob, { imageOrientation: "from-image" });
    const { width, height } = bmp;
    bmp.close();
    return [{ page: 1, number: "", width, height, hash: await sha256(new Uint8Array(await blob.arrayBuffer())) }];
  } catch {
    throw new DrawingFileError("damaged");
  }
}

/** null where the browser has no Web Crypto (a page opened without https). */
async function sha256(data: Uint8Array<ArrayBuffer>): Promise<string | null> {
  if (!globalThis.crypto?.subtle) return null;
  return [...new Uint8Array(await crypto.subtle.digest("SHA-256", data))].map((b) => b.toString(16).padStart(2, "0")).join("");
}

const CHUNK = 1_000_000;

/**
 * Hash of the drawing commands and text on a page. A scanned page is one picture that this cannot see into, so any page
 * with a picture gets no fingerprint. Long pages are hashed in chunks, each on top of the last, to keep memory low.
 */
async function fingerprint(ops: { fnArray: number[]; argsArray: unknown[] }, OPS: Record<string, number>, items: TextItem[]): Promise<string | null> {
  const pictures = new Set(Object.entries(OPS).filter(([name]) => /image/i.test(name)).map(([, code]) => code));
  if (ops.fnArray.some((fn) => pictures.has(fn))) return null;
  const plain = (_: string, value: unknown) => {
    if (ArrayBuffer.isView(value)) return Array.from(value as Float32Array);
    // Font names are numbered per opened document (g_d3_f1); the document number is not part of the drawing.
    return typeof value === "string" ? value.replace(/^g_d\d+_/, "") : value;
  };
  const encoder = new TextEncoder();
  let hash = "";
  let text = JSON.stringify(items);
  for (let i = 0; i < ops.fnArray.length; i++) {
    text += `${ops.fnArray[i]}:${JSON.stringify(ops.argsArray[i], plain) ?? ""};`;
    if (text.length < CHUNK) continue;
    const next = await sha256(encoder.encode(hash + text));
    if (!next) return null;
    hash = next;
    text = "";
  }
  return sha256(encoder.encode(hash + text));
}
