import { PDFArray, PDFDict, PDFDocument, PDFName, PDFNumber, PDFRawStream, PDFRef, PDFStream, decodePDFRawStream } from "@cantoo/pdf-lib";
import { PDF_IMAGE_MAX_PX, PDF_IMAGE_QUALITY } from "./config";
import { fitScale, keepCompressed } from "./compress-rules";
import { imagePlan, pngUnpredict, toRgba, type PdfImageFacts } from "./pdf-image-rules";

/*
 * Shrinks the photos and scans inside a PDF without touching anything else: text stays selectable, lines stay sharp.
 * Each large JPEG or 8-bit grey / RGB image is decoded in the browser, resized to PDF_IMAGE_MAX_PX and stored again
 * as JPEG, but only when that is smaller. Other images (CMYK, masks, JPEG 2000, fax-style scans…) are left alone.
 */

const name = (o: unknown) => (o instanceof PDFName ? o.decodeText() : "");

function filtersOf(dict: PDFDict): string[] {
  const f = dict.lookup(PDFName.of("Filter"));
  if (f instanceof PDFName) return [name(f)];
  if (f instanceof PDFArray) return f.asArray().map((x) => name(dict.context.lookup(x)));
  return [];
}

/** Colour components of the image's colour space: 1 grey, 3 RGB, 4 CMYK, 0 other (indexed, separation…). */
function componentsOf(dict: PDFDict): number {
  const cs = dict.lookup(PDFName.of("ColorSpace"));
  const byName: Record<string, number> = { DeviceGray: 1, CalGray: 1, DeviceRGB: 3, CalRGB: 3, DeviceCMYK: 4 };
  if (cs instanceof PDFName) return byName[name(cs)] ?? 0;
  if (cs instanceof PDFArray) {
    const kind = name(cs.lookup(0));
    if (kind === "ICCBased") {
      const icc = cs.lookup(1);
      const n = icc instanceof PDFStream ? icc.dict.lookup(PDFName.of("N")) : null;
      return n instanceof PDFNumber ? n.asNumber() : 0;
    }
    return byName[kind] ?? 0;
  }
  return 0;
}

const num = (dict: PDFDict, key: string, dflt = 0) => {
  const v = dict.lookup(PDFName.of(key));
  return v instanceof PDFNumber ? v.asNumber() : dflt;
};

function factsOf(s: PDFRawStream): PdfImageFacts {
  const d = s.dict;
  const parms = d.lookup(PDFName.of("DecodeParms"));
  const p = parms instanceof PDFDict ? parms : parms instanceof PDFArray ? parms.lookup(0) : null;
  const mask = d.lookup(PDFName.of("ImageMask"));
  return {
    filters: filtersOf(d),
    components: componentsOf(d),
    bitsPerComponent: num(d, "BitsPerComponent", 8),
    width: num(d, "Width"),
    height: num(d, "Height"),
    bytes: s.contents.length,
    imageMask: mask !== undefined && mask.toString() === "true",
    hasDecode: d.has(PDFName.of("Decode")),
    predictor: p instanceof PDFDict ? num(p, "Predictor", 1) : 1,
  };
}

async function decodeImage(s: PDFRawStream, f: PdfImageFacts, plan: "jpeg" | "raw"): Promise<ImageBitmap | null> {
  if (plan === "jpeg") return createImageBitmap(new Blob([s.contents as BlobPart], { type: "image/jpeg" }), { imageOrientation: "none" }); // PDF viewers ignore EXIF rotation
  let pixels = f.filters.length ? decodePDFRawStream(s).decode() : s.contents;
  if (f.predictor >= 10) {
    const parms = s.dict.lookup(PDFName.of("DecodeParms"));
    const p = parms instanceof PDFDict ? parms : null;
    pixels = pngUnpredict(pixels, p ? num(p, "Colors", 1) : 1, p ? num(p, "BitsPerComponent", 8) : 8, p ? num(p, "Columns", 1) : 1);
  }
  const rgba = toRgba(pixels, f.components as 1 | 3, f.width, f.height);
  return rgba ? createImageBitmap(new ImageData(rgba, f.width, f.height)) : null;
}

async function encodeJpeg(bmp: ImageBitmap, width: number, height: number): Promise<Uint8Array | null> {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, width, height);
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(bmp, 0, 0, width, height);
  const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, "image/jpeg", PDF_IMAGE_QUALITY));
  canvas.width = canvas.height = 0;
  return blob ? new Uint8Array(await blob.arrayBuffer()) : null;
}

/**
 * Returns a smaller PDF, or null (keep the original) when nothing could be made at least 20% smaller, or for
 * encrypted / broken files.
 */
export async function compressPdfImages(file: Blob, onProgress?: (done: number, total: number) => void): Promise<Blob | null> {
  if (typeof document === "undefined") return null;
  let doc: PDFDocument;
  try {
    doc = await PDFDocument.load(new Uint8Array(await file.arrayBuffer()), { updateMetadata: false });
  } catch {
    return null; // encrypted or unreadable
  }
  const images: [PDFRef, PDFRawStream, PdfImageFacts, "jpeg" | "raw"][] = [];
  for (const [ref, obj] of doc.context.enumerateIndirectObjects()) {
    if (!(obj instanceof PDFRawStream) || name(obj.dict.lookup(PDFName.of("Subtype"))) !== "Image") continue;
    const facts = factsOf(obj);
    const plan = imagePlan(facts);
    if (plan) images.push([ref, obj, facts, plan]);
  }
  if (!images.length) return null;

  let changed = 0;
  for (const [i, [ref, s, f, plan]] of images.entries()) {
    onProgress?.(i + 1, images.length);
    try {
      const bmp = await decodeImage(s, f, plan);
      if (!bmp) continue;
      const scale = fitScale(bmp.width, bmp.height, PDF_IMAGE_MAX_PX);
      const width = Math.max(1, Math.round(bmp.width * scale));
      const height = Math.max(1, Math.round(bmp.height * scale));
      const jpeg = await encodeJpeg(bmp, width, height);
      bmp.close();
      if (!jpeg || jpeg.length >= f.bytes * 0.9) continue;
      // Same image object (so every page using it keeps pointing at it), new pixels. A soft mask (/SMask) is kept;
      // PDF stretches it over the image whatever its size.
      const dict = s.dict.clone(doc.context);
      for (const k of ["Filter", "DecodeParms", "Decode", "ColorSpace", "Length", "Width", "Height", "BitsPerComponent"]) dict.delete(PDFName.of(k));
      dict.set(PDFName.of("Filter"), PDFName.of("DCTDecode"));
      dict.set(PDFName.of("ColorSpace"), PDFName.of("DeviceRGB"));
      dict.set(PDFName.of("BitsPerComponent"), PDFNumber.of(8));
      dict.set(PDFName.of("Width"), PDFNumber.of(width));
      dict.set(PDFName.of("Height"), PDFNumber.of(height));
      doc.context.assign(ref, PDFRawStream.of(dict, jpeg));
      changed++;
    } catch {
      // This image stays as it was.
    }
  }
  if (!changed) return null;
  const out = await doc.save({ useObjectStreams: true, updateFieldAppearances: false });
  return keepCompressed(file.size, out.length) ? new Blob([out], { type: "application/pdf" }) : null;
}
