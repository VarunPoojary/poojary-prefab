/*
 * Loads pdf.js on demand (browser only), with its worker set up once. Used by the quotation preview and by the
 * scanned-PDF compression of uploads.
 * The legacy build includes polyfills for features not yet in all browsers (e.g. Map.getOrInsertComputed).
 */
export type PdfJs = typeof import("pdfjs-dist/legacy/build/pdf.mjs");
let pdfjsPromise: Promise<PdfJs> | null = null;

export function loadPdfJs() {
  pdfjsPromise ??= import("pdfjs-dist/legacy/build/pdf.mjs").then((lib) => {
    lib.GlobalWorkerOptions.workerSrc = new URL("pdfjs-dist/legacy/build/pdf.worker.min.mjs", import.meta.url).toString();
    return lib;
  });
  return pdfjsPromise;
}
