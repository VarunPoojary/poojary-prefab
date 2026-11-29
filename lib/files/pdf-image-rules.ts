/* Pure helpers for re-compressing the images inside a PDF (unit-tested; the browser work is in pdf-images.ts). */

export interface PdfImageFacts {
  /** /Filter names, in order (e.g. ["FlateDecode"]). */
  filters: string[];
  /** Device colour components: 1 (grey), 3 (RGB); 4 = CMYK, 0 = indexed / unknown. */
  components: number;
  bitsPerComponent: number;
  width: number;
  height: number;
  /** Encoded size in the PDF, bytes. */
  bytes: number;
  imageMask: boolean;
  /** Has a /Decode array (inverted or remapped colours). */
  hasDecode: boolean;
  /** /DecodeParms /Predictor (1 = none). */
  predictor: number;
}

/** Images smaller than this (encoded) aren't worth re-encoding. */
export const MIN_IMAGE_BYTES = 40 * 1024;

/** How an image can be decoded in the browser, or null to leave it as it is. */
export function imagePlan(f: PdfImageFacts): "jpeg" | "raw" | null {
  if (f.imageMask || f.hasDecode || f.bytes < MIN_IMAGE_BYTES || f.width < 16 || f.height < 16) return null;
  if (f.filters.length === 1 && f.filters[0] === "DCTDecode") return f.components === 1 || f.components === 3 ? "jpeg" : null;
  // Uncompressed or Flate pixels: 8-bit grey / RGB, no predictor or a PNG predictor.
  const flateOnly = f.filters.every((x) => x === "FlateDecode") && f.filters.length <= 1;
  if (flateOnly && f.bitsPerComponent === 8 && (f.components === 1 || f.components === 3) && (f.predictor === 1 || f.predictor >= 10)) return "raw";
  return null;
}

/** Undoes PNG row predictors (DecodeParms /Predictor ≥ 10): each row starts with a filter-type byte. */
export function pngUnpredict(data: Uint8Array, colors: number, bpc: number, columns: number): Uint8Array {
  const bpp = Math.max(1, Math.ceil((colors * bpc) / 8));
  const rowLen = Math.ceil((colors * bpc * columns) / 8);
  const rows = Math.floor(data.length / (rowLen + 1));
  const out = new Uint8Array(rows * rowLen);
  for (let r = 0; r < rows; r++) {
    const type = data[r * (rowLen + 1)];
    const src = r * (rowLen + 1) + 1;
    const dst = r * rowLen;
    const up = dst - rowLen;
    for (let i = 0; i < rowLen; i++) {
      const x = data[src + i];
      const a = i >= bpp ? out[dst + i - bpp] : 0;
      const b = r > 0 ? out[up + i] : 0;
      const c = r > 0 && i >= bpp ? out[up + i - bpp] : 0;
      let v: number;
      switch (type) {
        case 1: v = x + a; break;
        case 2: v = x + b; break;
        case 3: v = x + ((a + b) >> 1); break;
        case 4: {
          const p = a + b - c;
          const pa = Math.abs(p - a);
          const pb = Math.abs(p - b);
          const pc = Math.abs(p - c);
          v = x + (pa <= pb && pa <= pc ? a : pb <= pc ? b : c);
          break;
        }
        default: v = x;
      }
      out[dst + i] = v & 0xff;
    }
  }
  return out;
}

/** Grey or RGB 8-bit pixels → RGBA (for an ImageData). Returns null when there are too few bytes. */
export function toRgba(pixels: Uint8Array, components: 1 | 3, width: number, height: number): Uint8ClampedArray<ArrayBuffer> | null {
  const n = width * height;
  if (pixels.length < n * components) return null;
  const out = new Uint8ClampedArray(n * 4);
  for (let i = 0; i < n; i++) {
    const o = i * 4;
    if (components === 1) {
      const g = pixels[i];
      out[o] = out[o + 1] = out[o + 2] = g;
    } else {
      out[o] = pixels[i * 3];
      out[o + 1] = pixels[i * 3 + 1];
      out[o + 2] = pixels[i * 3 + 2];
    }
    out[o + 3] = 255;
  }
  return out;
}
