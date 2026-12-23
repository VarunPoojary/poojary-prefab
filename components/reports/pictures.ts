import { openStoredPdf } from "@/components/drawings/pdf";
import { placeLabel } from "@/lib/building/place";
import { describe } from "@/lib/drawings/measure/display";
import { measure } from "@/lib/drawings/measure/measure";
import type { DrawingSheet, Measurement, OpenDrawing, SitePhoto } from "@/lib/drawings/types";
import type { Point } from "@/lib/drawings/view";
import { fileStore } from "@/lib/files";
import { photoPlace } from "@/lib/reports/rules";

/* Turns stored drawings and photos into small pictures for the report, in the browser. */

/** Longest side. About 190 dpi on the A4 page, so 2.5 mm lettering of an A1 sheet can still be read when zoomed in. */
const SHEET_PIXELS = 2200;
const PHOTO_PIXELS = 1100;

export interface Picture {
  src: string;
  width: number;
  height: number;
}
export interface SheetPicture extends Picture {
  title: string;
  revision: string;
  sheet: string;
  approval: string;
  /** What the numbered marks on the sheet are. */
  marks: { mark: string; text: string }[];
  measured: boolean;
}
export interface PhotoPicture extends Picture {
  day: string;
  place: string;
}

async function toPicture(canvas: HTMLCanvasElement, quality: number): Promise<Picture> {
  const { width, height } = canvas;
  const src = canvas.toDataURL("image/jpeg", quality);
  // Frees the memory at once; phones have little for canvases.
  canvas.width = canvas.height = 0;
  if (!src.startsWith("data:image/jpeg")) throw new Error("This device could not draw the picture. Choose fewer sheets.");
  return { src, width, height };
}
function newCanvas(width: number, height: number) {
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(width));
  canvas.height = Math.max(1, Math.round(height));
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("This device could not draw the picture.");
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  return { canvas, ctx };
}

async function drawImage(fileId: string, longest: number) {
  const file = await fileStore.get(fileId);
  if (!file) throw new Error("A file could not be found.");
  const bmp = await createImageBitmap(file.blob, { imageOrientation: "from-image" });
  const k = Math.min(1, longest / Math.max(bmp.width, bmp.height));
  const { canvas, ctx } = newCanvas(bmp.width * k, bmp.height * k);
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(bmp, 0, 0, canvas.width, canvas.height);
  bmp.close();
  return { canvas, ctx };
}

/* ---------- marks on a sheet ---------- */

const BLUE = "#1d4ed8";
const RED = "#b91c1c";

function outlined(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, size: number, colour: string) {
  ctx.font = `600 ${size}px sans-serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.lineJoin = "round";
  ctx.lineWidth = size / 3;
  ctx.strokeStyle = "#fff";
  ctx.strokeText(text, x, y);
  ctx.fillStyle = colour;
  ctx.fillText(text, x, y);
}

function textWidth(ctx: CanvasRenderingContext2D, text: string, size: number) {
  ctx.font = `600 ${size}px sans-serif`;
  return ctx.measureText(text).width;
}
function drawMeasurement(ctx: CanvasRenderingContext2D, m: Measurement, label: string, at: (p: Point) => Point, unit: number) {
  const p = m.points.map(at);
  if (p.length < 2) return;
  const [a, b] = p;
  ctx.strokeStyle = BLUE;
  ctx.lineWidth = unit * 0.18;
  ctx.beginPath();
  p.forEach((q, i) => (i ? ctx.lineTo(q.x, q.y) : ctx.moveTo(q.x, q.y)));
  if (m.kind === "area") {
    ctx.closePath();
    ctx.fillStyle = "rgba(29, 78, 216, 0.12)";
    ctx.fill();
  }
  ctx.stroke();
  if (m.kind === "distance") {
    const length = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    const n = { x: (-(b.y - a.y) / length) * unit * 0.5, y: ((b.x - a.x) / length) * unit * 0.5 };
    ctx.beginPath();
    for (const q of [a, b]) {
      ctx.moveTo(q.x - n.x, q.y - n.y);
      ctx.lineTo(q.x + n.x, q.y + n.y);
    }
    ctx.stroke();
  }
  // Beside an upright line, above a level one, as in the viewer.
  const upright = Math.abs(b.y - a.y) > Math.hypot(b.x - a.x, b.y - a.y) * 0.7;
  const middle = m.kind === "area" ? { x: p.reduce((s, q) => s + q.x, 0) / p.length, y: p.reduce((s, q) => s + q.y, 0) / p.length } : m.kind === "angle" ? { x: b.x, y: b.y + unit * 1.6 } : { x: (a.x + b.x) / 2 + (upright ? textWidth(ctx, label, unit) / 2 + unit * 0.6 : 0), y: (a.y + b.y) / 2 - (upright ? 0 : unit * 0.9) };
  outlined(ctx, label, middle.x, middle.y, unit, BLUE);
}

function drawMark(ctx: CanvasRenderingContext2D, mark: string, p: Point, unit: number, colour: string) {
  const r = unit * 0.95;
  const y = p.y - r * 1.7;
  ctx.fillStyle = colour;
  ctx.strokeStyle = "#fff";
  ctx.lineWidth = unit * 0.14;
  // The tip is the exact place.
  ctx.beginPath();
  ctx.moveTo(p.x, p.y);
  ctx.lineTo(p.x - r * 0.75, y + r * 0.6);
  ctx.lineTo(p.x + r * 0.75, y + r * 0.6);
  ctx.closePath();
  ctx.fill();
  ctx.beginPath();
  ctx.arc(p.x, y, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = "#fff";
  ctx.font = `600 ${unit * (mark.length > 2 ? 0.72 : 0.95)}px sans-serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(mark, p.x, y);
}

/** Marks that go on a sheet. Snags only when the report shows snags; pins without their notes. */
export function sheetMarks(d: OpenDrawing, sheet: DrawingSheet, snags: Map<string, { number: number; title: string }> | null) {
  let n = 0;
  return d.pins
    .filter((x) => x.sheetId === sheet.id)
    .flatMap((x) => {
      const place = x.place ? placeLabel(x.place) : "";
      if (x.snagId) {
        const snag = snags?.get(x.snagId);
        return snag ? [{ pin: x, snag: true, mark: `S${snag.number}`, text: [`Snag: ${snag.title}`, place].filter(Boolean).join(", ") }] : [];
      }
      const photos = x.entries.reduce((s, e) => s + e.files.filter((f) => f.type.startsWith("image/")).length, 0);
      return [{ pin: x, snag: false, mark: String(++n), text: [place, photos ? `${photos} ${photos === 1 ? "photo" : "photos"}` : "Site note"].filter(Boolean).join(", ") }];
    });
}
export const sheetMeasurements = (d: OpenDrawing, sheet: DrawingSheet) => d.measurements.filter((m) => m.sheetId === sheet.id);

/** Draws the chosen sheets of one drawing with their marks. The file is opened only once. */
export async function sheetPictures(d: OpenDrawing, sheets: DrawingSheet[], snags: Map<string, { number: number; title: string }> | null, approval: string, onSheet: () => void): Promise<SheetPicture[]> {
  const doc = d.revision.opens === "pdf" ? await openStoredPdf(d.revision.fileId) : null;
  try {
    const made: SheetPicture[] = [];
    for (const sheet of sheets) {
      onSheet();
      let drawn: { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D };
      if (doc) {
        const page = await doc.getPage(sheet.page);
        const viewport = page.getViewport({ scale: SHEET_PIXELS / Math.max(sheet.width, sheet.height) });
        drawn = newCanvas(viewport.width, viewport.height);
        // "print" does not wait for the screen, so it goes on while the person looks at another tab.
        await page.render({ canvas: drawn.canvas, viewport, intent: "print" }).promise;
        page.cleanup();
      } else drawn = await drawImage(d.revision.fileId, SHEET_PIXELS);
      const { canvas, ctx } = drawn;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      const at = (p: Point) => ({ x: p.x * canvas.width, y: p.y * canvas.height });
      const unit = Math.max(canvas.width, canvas.height) / 85;
      const calibration = d.scales.find((s) => s.id === sheet.id)?.calibration ?? null;
      const measurements = sheetMeasurements(d, sheet);
      for (const m of measurements) drawMeasurement(ctx, m, describe(measure(m.kind, m.points, sheet, calibration)).main, at, unit);
      const marks = sheetMarks(d, sheet, snags);
      for (const m of marks) drawMark(ctx, m.mark, at(m.pin), unit, m.snag ? RED : "#334155");
      made.push({
        ...(await toPicture(canvas, 0.82)),
        title: d.drawing.title,
        revision: d.revision.label,
        sheet: [sheet.number || `Sheet ${sheet.page}`, sheet.name].filter(Boolean).join(", "),
        approval,
        marks: marks.map(({ mark, text }) => ({ mark, text })),
        measured: measurements.length > 0,
      });
    }
    return made;
  } finally {
    void doc?.loadingTask.destroy();
  }
}

export async function photoPicture(x: SitePhoto): Promise<PhotoPicture> {
  const { canvas } = await drawImage(x.photo.fileId, PHOTO_PIXELS);
  return { ...(await toPicture(canvas, 0.75)), day: x.day, place: photoPlace(x) };
}
