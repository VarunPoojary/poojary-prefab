import type { PDFDocumentProxy, PDFPageProxy } from "pdfjs-dist";
import { fileStore } from "@/lib/files";
import { loadPdfJs, PDF_ASSETS } from "@/lib/pdf/pdfjs";

export type { PDFDocumentProxy, PDFPageProxy };

/** Opens a stored PDF. With cloud storage only the parts of the file that the open sheet needs are fetched. */
export async function openStoredPdf(fileId: string): Promise<PDFDocumentProxy> {
  const pdfjs = await loadPdfJs();
  const url = await fileStore.signedUrl?.(fileId);
  if (url) return pdfjs.getDocument({ ...PDF_ASSETS, url, disableAutoFetch: true, disableStream: true, rangeChunkSize: 256 * 1024 }).promise;
  const file = await fileStore.get(fileId);
  if (!file) throw new Error("The file could not be found.");
  return pdfjs.getDocument({ ...PDF_ASSETS, data: new Uint8Array(await file.blob.arrayBuffer()) }).promise;
}

export const isCancelled = (error: unknown) => (error as Error)?.name === "RenderingCancelledException";
