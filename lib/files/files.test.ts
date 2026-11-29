import { describe, expect, it } from "vitest";
import { fitScale, isScannedPage, keepCompressed, kindOf, renameTo } from "./compress-rules";
import { FileTooBigToProcessError, prepareFile } from "./compress";
import { MAX_RAW_BYTES } from "./config";
import { readTakenAt } from "./exif";
import { buildImagePdf } from "./pdf-writer";
import { imagePlan, pngUnpredict, toRgba, type PdfImageFacts } from "./pdf-image-rules";
import { savedLabel } from "./index";

/* EXIF test data: a little-endian TIFF block whose IFD0 points to an Exif IFD holding DateTimeOriginal. */
function tiff(date = "2026:11:20 09:15:00"): number[] {
  const t: number[] = [0x49, 0x49, 0x2a, 0x00, 8, 0, 0, 0];
  t.push(1, 0, 0x69, 0x87, 4, 0, 1, 0, 0, 0, 26, 0, 0, 0, 0, 0, 0, 0); // IFD0 → Exif IFD at 26
  t.push(1, 0, 0x03, 0x90, 2, 0, 20, 0, 0, 0, 44, 0, 0, 0, 0, 0, 0, 0); // DateTimeOriginal at 44
  for (const c of `${date}\0`) t.push(c.charCodeAt(0));
  return t;
}
const ascii = (s: string) => [...s].map((c) => c.charCodeAt(0));
const u32be = (n: number) => [(n >>> 24) & 0xff, (n >>> 16) & 0xff, (n >>> 8) & 0xff, n & 0xff];
const u32le = (n: number) => u32be(n).reverse();
const buf = (bytes: number[]) => new Uint8Array(bytes).buffer;

describe("photo date (EXIF)", () => {
  it("reads JPEG, WebP, PNG and HEIC", () => {
    const app1 = [...ascii("Exif"), 0, 0, ...tiff()];
    const jpeg = [0xff, 0xd8, 0xff, 0xe1, ((app1.length + 2) >> 8) & 0xff, (app1.length + 2) & 0xff, ...app1, 0xff, 0xd9];
    expect(readTakenAt(buf(jpeg))).toBe("2026-11-20T09:15:00");

    const exifChunk = [...ascii("EXIF"), ...u32le(tiff().length), ...tiff()];
    const webp = [...ascii("RIFF"), ...u32le(4 + 18 + exifChunk.length), ...ascii("WEBP"), ...ascii("VP8 "), ...u32le(10), ...new Array(10).fill(0), ...exifChunk];
    expect(readTakenAt(buf(webp))).toBe("2026-11-20T09:15:00");

    const png = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, ...u32be(tiff().length), ...ascii("eXIf"), ...tiff(), 0, 0, 0, 0, ...u32be(0), ...ascii("IEND"), 0, 0, 0, 0];
    expect(readTakenAt(buf(png))).toBe("2026-11-20T09:15:00");

    // HEIC: ISO box header, then (somewhere in the file) the Exif item: 4-byte offset, "Exif\0\0", TIFF.
    const heic = [...u32be(24), ...ascii("ftypheic"), ...new Array(12).fill(0), ...new Array(40).fill(7), 0, 0, 0, 6, ...ascii("Exif"), 0, 0, ...tiff("2026:11:29 08:01:02")];
    expect(readTakenAt(buf(heic))).toBe("2026-11-29T08:01:02");
  });

  it("returns null for missing, empty or broken data", () => {
    expect(readTakenAt(buf([]))).toBeNull();
    expect(readTakenAt(buf([0xff, 0xd8, 0xff, 0xd9, 0, 0, 0, 0, 0, 0, 0, 0]))).toBeNull();
    expect(readTakenAt(buf([...ascii("Exif"), 0, 0, 0x49, 0x49, 0x2a, 0, 0xff, 0xff, 0xff, 0xff]))).toBeNull();
    expect(readTakenAt(buf([...ascii("Exif"), 0, 0, ...tiff("0000:00:00 00:00:00")]))).toBeNull();
  });
});

describe("compression decisions", () => {
  it("knows the kind of file, also without a MIME type", () => {
    expect(kindOf({ name: "a.jpg", type: "image/jpeg" })).toBe("image");
    expect(kindOf({ name: "IMG_1.HEIC", type: "" })).toBe("heic");
    expect(kindOf({ name: "x.heif", type: "image/heif" })).toBe("heic");
    expect(kindOf({ name: "bill.pdf", type: "application/pdf" })).toBe("pdf");
    expect(kindOf({ name: "plan.dwg", type: "" })).toBe("other");
    expect(kindOf({ name: "anim.gif", type: "image/gif" })).toBe("other");
  });

  it("keeps the original unless compression saves 20%; converted HEIC is always kept", () => {
    expect(keepCompressed(1000, 800)).toBe(true);
    expect(keepCompressed(1000, 801)).toBe(false);
    expect(keepCompressed(1000, 1200, true)).toBe(true);
    expect(fitScale(4000, 3000, 1600)).toBe(0.4);
    expect(fitScale(800, 600, 1600)).toBe(1);
    expect(renameTo("Site photo.HEIC", "jpg")).toBe("Site photo.jpg");
    expect(renameTo("noext", "jpg")).toBe("noext.jpg");
  });

  it("only redraws scanned pages", () => {
    expect(isScannedPage({ textChars: 0, imageOps: 1, pathOps: 0 })).toBe(true);
    expect(isScannedPage({ textChars: 120, imageOps: 1, pathOps: 0 })).toBe(false); // typed or OCR'd
    expect(isScannedPage({ textChars: 0, imageOps: 0, pathOps: 400 })).toBe(false); // vector drawing
    expect(isScannedPage({ textChars: 0, imageOps: 1, pathOps: 500 })).toBe(false); // drawing with a logo
  });

  it("reads the date before compressing, honours keep original and refuses huge files", async () => {
    const app1 = [...ascii("Exif"), 0, 0, ...tiff()];
    const jpeg = [0xff, 0xd8, 0xff, 0xe1, ((app1.length + 2) >> 8) & 0xff, (app1.length + 2) & 0xff, ...app1, 0xff, 0xd9];
    const f = new File([new Uint8Array(jpeg)], "crew.jpg", { type: "image/jpeg" });
    const p = await prepareFile(f, { keepOriginal: true });
    expect(p).toMatchObject({ name: "crew.jpg", takenAt: "2026-11-20T09:15:00", compressed: false, originalSize: f.size });
    expect(p.blob).toBe(f);
    const big = { name: "huge.pdf", type: "application/pdf", size: MAX_RAW_BYTES + 1 } as File;
    await expect(prepareFile(big)).rejects.toBeInstanceOf(FileTooBigToProcessError);
    expect(savedLabel({ size: 400, originalSize: 4000 }, (n) => `${n} B`)).toBe("4000 B → 400 B");
    expect(savedLabel({ size: 400 }, String)).toBe("");
  });
});

describe("images inside PDFs with text", () => {
  const base: PdfImageFacts = { filters: ["DCTDecode"], components: 3, bitsPerComponent: 8, width: 3000, height: 2000, bytes: 900_000, imageMask: false, hasDecode: false, predictor: 1 };
  it("re-encodes only large JPEG and 8-bit grey / RGB images", () => {
    expect(imagePlan(base)).toBe("jpeg");
    expect(imagePlan({ ...base, components: 1 })).toBe("jpeg");
    expect(imagePlan({ ...base, components: 4 })).toBeNull(); // CMYK
    expect(imagePlan({ ...base, bytes: 10_000 })).toBeNull(); // small logo
    expect(imagePlan({ ...base, filters: ["JPXDecode"] })).toBeNull();
    expect(imagePlan({ ...base, filters: ["CCITTFaxDecode"], components: 1, bitsPerComponent: 1 })).toBeNull();
    expect(imagePlan({ ...base, imageMask: true })).toBeNull();
    expect(imagePlan({ ...base, hasDecode: true })).toBeNull();
    expect(imagePlan({ ...base, filters: ["FlateDecode"] })).toBe("raw");
    expect(imagePlan({ ...base, filters: ["FlateDecode"], predictor: 15 })).toBe("raw");
    expect(imagePlan({ ...base, filters: ["FlateDecode"], predictor: 2 })).toBeNull(); // TIFF predictor
    expect(imagePlan({ ...base, filters: ["FlateDecode"], bitsPerComponent: 1, components: 1 })).toBeNull();
    expect(imagePlan({ ...base, filters: ["FlateDecode"], components: 0 })).toBeNull(); // indexed
  });

  it("undoes PNG predictors and builds RGBA pixels", () => {
    // 2×2 grey: row 0 "Sub" (1): 10, +5 → 10, 15; row 1 "Up" (2): +1, +1 → 11, 16.
    expect([...pngUnpredict(new Uint8Array([1, 10, 5, 2, 1, 1]), 1, 8, 2)]).toEqual([10, 15, 11, 16]);
    // Paeth (4) on the second row: left 0 / up 10 → picks up.
    expect([...pngUnpredict(new Uint8Array([0, 10, 20, 4, 1, 1]), 1, 8, 2)]).toEqual([10, 20, 11, 21]);
    // Average (3): (left + up) / 2 → (0 + 10) / 2 = 5, then (5 + 20) / 2 = 12.
    expect([...pngUnpredict(new Uint8Array([0, 10, 20, 3, 0, 0]), 1, 8, 2)]).toEqual([10, 20, 5, 12]);
    expect([...toRgba(new Uint8Array([7, 9]), 1, 2, 1)!]).toEqual([7, 7, 7, 255, 9, 9, 9, 255]);
    expect([...toRgba(new Uint8Array([1, 2, 3]), 3, 1, 1)!]).toEqual([1, 2, 3, 255]);
    expect(toRgba(new Uint8Array([1, 2]), 3, 1, 1)).toBeNull();
  });
});

describe("scanned PDF writer", () => {
  it("writes one JPEG page per page with a correct cross-reference table", () => {
    const jpeg = new Uint8Array([0xff, 0xd8, 1, 2, 3, 0xff, 0xd9]);
    const out = buildImagePdf([
      { widthPt: 595.28, heightPt: 841.89, pxW: 1414, pxH: 2000, jpeg },
      { widthPt: 841.89, heightPt: 595.28, pxW: 2000, pxH: 1414, jpeg },
    ]);
    const text = new TextDecoder("latin1").decode(out);
    expect(text.startsWith("%PDF-1.4")).toBe(true);
    expect(text).toContain("/Type /Pages /Count 2 /Kids [3 0 R 6 0 R]");
    expect(text).toContain("/MediaBox [0 0 595.28 841.89]");
    expect(text).toContain("/MediaBox [0 0 841.89 595.28]");
    expect(text.match(/\/Filter \/DCTDecode/g)).toHaveLength(2);
    expect(text.trimEnd().endsWith("%%EOF")).toBe(true);
    // Every xref entry points at "<n> 0 obj".
    const bytes = out;
    const xrefAt = Number(/startxref\n(\d+)/.exec(text)![1]);
    const table = new TextDecoder("latin1").decode(bytes.slice(xrefAt)).split("\n");
    expect(table[1]).toBe("0 9");
    for (let i = 1; i < 9; i++) {
      const off = Number(table[2 + i].slice(0, 10));
      expect(new TextDecoder("latin1").decode(bytes.slice(off, off + 12))).toMatch(new RegExp(`^${i} 0 obj`));
    }
  });
});
