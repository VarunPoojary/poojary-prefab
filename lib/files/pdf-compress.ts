import { loadPdfJs, PDF_ASSETS } from "@/lib/pdf/pdfjs";
import { PDF_MAX_PAGES, PDF_MIN_BYTES, PDF_PAGE_PX, PDF_QUALITY } from "./config";
import { isScannedPage, keepCompressed } from "./compress-rules";
import { buildImagePdf, type ImagePage } from "./pdf-writer";

/**
 * Makes a scanned PDF smaller on the device: every page is redrawn with pdf.js at about 170 dpi and stored as one
 * JPEG per page. Returns null (keep the original) for PDFs with text or drawings, small, encrypted or broken files,
 * or when the result isn't clearly smaller.
 */
export async function compressScannedPdf(file: Blob, onProgress?: (page: number, pages: number) => void): Promise<Blob | null> {
  if (file.size < PDF_MIN_BYTES || typeof document === "undefined") return null;
  const pdfjs = await loadPdfJs();
  const task = pdfjs.getDocument({ ...PDF_ASSETS, data: new Uint8Array(await file.arrayBuffer()) });
  try {
    const doc = await task.promise;
    if (doc.numPages > PDF_MAX_PAGES) return null;
    const { OPS } = pdfjs;
    const imageOps = new Set<number>([OPS.paintImageXObject, OPS.paintInlineImageXObject, OPS.paintImageXObjectRepeat, OPS.paintInlineImageXObjectGroup]);

    // 1. Every page must be a scan; stop at the first one that isn't.
    for (let n = 1; n <= doc.numPages; n++) {
      const page = await doc.getPage(n);
      const text = await page.getTextContent();
      const textChars = text.items.reduce((a, i) => a + ("str" in i ? i.str.trim().length : 0), 0);
      const ops = await page.getOperatorList();
      let images = 0;
      let paths = 0;
      for (const fn of ops.fnArray) {
        if (imageOps.has(fn)) images++;
        else if (fn === OPS.constructPath) paths++;
      }
      page.cleanup();
      if (!isScannedPage({ textChars, imageOps: images, pathOps: paths })) return null;
    }

    // 2. Redraw each page and keep it as a JPEG.
    const pages: ImagePage[] = [];
    for (let n = 1; n <= doc.numPages; n++) {
      onProgress?.(n, doc.numPages);
      const page = await doc.getPage(n);
      const base = page.getViewport({ scale: 1 });
      // Longest side about PDF_PAGE_PX (A4 at about 170 dpi); never more than 3× the page size in points.
      const scale = Math.min(3, PDF_PAGE_PX / Math.max(base.width, base.height));
      const viewport = page.getViewport({ scale });
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(viewport.width));
      canvas.height = Math.max(1, Math.round(viewport.height));
      const ctx = canvas.getContext("2d")!;
      ctx.fillStyle = "#fff";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      await page.render({ canvas, viewport }).promise;
      const jpeg = await new Promise<Blob | null>((r) => canvas.toBlob(r, "image/jpeg", PDF_QUALITY));
      page.cleanup();
      if (!jpeg) return null;
      pages.push({ widthPt: base.width, heightPt: base.height, pxW: canvas.width, pxH: canvas.height, jpeg: new Uint8Array(await jpeg.arrayBuffer()) });
      canvas.width = canvas.height = 0;
    }
    const out = new Blob([buildImagePdf(pages) as BlobPart], { type: "application/pdf" });
    return keepCompressed(file.size, out.size) ? out : null;
  } catch {
    // Encrypted, broken or unsupported: keep the original.
    return null;
  } finally {
    void task.destroy();
  }
}
