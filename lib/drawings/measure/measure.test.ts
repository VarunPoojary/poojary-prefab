import { degrees, PDFDocument } from "@cantoo/pdf-lib";
import * as pdfjs from "pdfjs-dist/legacy/build/pdf.mjs";
import { describe, expect, it } from "vitest";
import { describe as show } from "./display";
import { readGeometry } from "./geometry";
import { distanceTo, measure, mmPerUnit, scaleRatio, straighten, usualScale, type Calibration } from "./measure";
import { Snapper } from "./snap";

/* Mostly from PEBSetu, with drawings made here. */

const PT = 72 / 25.4;
/** An A1 sheet with a plan at 1:100 whose corner is 120, 120 mm from the top left. */
const A1 = { width: 841 * PT, height: 594 * PT };
const plan = (xMm: number, yMm: number) => ({ x: (120 + xMm / 100) / 841, y: (120 + yMm / 100) / 594 });
const bay: Calibration = { method: "twoPoint", a: plan(0, 0), b: plan(7_500, 0), realMm: 7_500 };
const mm = (r: ReturnType<typeof measure>) => (typeof r === "object" && r.kind === "distance" ? r.mm : NaN);

describe("scale", () => {
  it("from one bay reads other dimensions in every direction", () => {
    expect(mm(measure("distance", [plan(0, 0), plan(60_000, 0)], A1, bay))).toBeCloseTo(60_000, 3);
    // Across the sheet too: a sheet is not square, so using 0–1 values directly would fail here.
    expect(mm(measure("distance", [plan(0, 0), plan(0, 30_000)], A1, bay))).toBeCloseTo(30_000, 3);
    expect(mm(measure("distance", [plan(0, 0), plan(60_000, 30_000)], A1, bay))).toBeCloseTo(67_082.04, 2);
  });
  it("agrees between a known dimension and the printed scale", () => {
    expect(scaleRatio(mmPerUnit(bay, A1)!)).toBeCloseTo(100, 6);
    expect(mmPerUnit({ method: "scale", ratio: 100 }, A1)).toBeCloseTo(mmPerUnit(bay, A1)!, 9);
  });
  it("gives nothing without a scale or from two equal points", () => {
    expect(measure("distance", [plan(0, 0), plan(1, 0)], A1, null)).toBe("noScale");
    expect(mmPerUnit({ ...bay, b: bay.a } as Calibration, A1)).toBeNull();
  });
  it("recognises usual drawing scales and doubts others", () => {
    expect([100, 99.4, 50.3, 200].map(usualScale)).toEqual([100, 100, 50, 200]);
    expect([93, 141, 70.7].map(usualScale)).toEqual([null, null, null]);
  });
});

describe("area, slope and angle", () => {
  const corners = [plan(0, 0), plan(60_000, 0), plan(60_000, 30_000), plan(0, 30_000)];
  it("measures the building, whichever way round", () => {
    const r = measure("area", corners, A1, bay);
    expect(show(r)).toEqual({ main: "1,800 m²", extra: "19,375 sq ft, perimeter 180 m" });
    expect(show(measure("area", [...corners].reverse(), A1, bay)).main).toBe("1,800 m²");
  });
  it("handles an L shape and refuses a crossed outline", () => {
    const l = [plan(0, 0), plan(20_000, 0), plan(20_000, 10_000), plan(10_000, 10_000), plan(10_000, 20_000), plan(0, 20_000)];
    expect(show(measure("area", l, A1, bay)).main).toBe("300 m²");
    expect(measure("area", [corners[0], corners[2], corners[1], corners[3]], A1, bay)).toBe("crossed");
  });
  it("reads a roof slope of 1:10 in any direction, without a scale", () => {
    for (const [a, b] of [[plan(0, 1_500), plan(15_000, 0)], [plan(15_000, 0), plan(0, 1_500)], [plan(0, 0), plan(15_000, 1_500)]])
      expect(show(measure("slope", [a, b], A1, null))).toEqual({ main: "1:10", extra: "5.71°" });
    expect(show(measure("slope", [plan(0, 0), plan(9_000, 0)], A1, null))).toEqual({ main: "0°", extra: "Level or upright" });
  });
  it("reads an angle at the second point", () => {
    expect(show(measure("angle", [plan(0, 0), plan(10_000, 10_000), plan(20_000, 0)], A1, null)).main).toBe("90°");
  });
  it("shows metres only where they help, with Indian grouping", () => {
    expect(show({ kind: "distance", mm: 299.8 })).toEqual({ main: "300 mm", extra: undefined });
    expect(show({ kind: "distance", mm: 7_500 })).toEqual({ main: "7,500 mm", extra: "7.5 m" });
    expect(show({ kind: "distance", mm: 100_000 }).main).toBe("1,00,000 mm");
  });
  it("locks to level or upright, and finds the nearest measurement", () => {
    const [a, b] = [plan(0, 0), plan(9_000, 400)];
    expect(straighten(a, b, A1)).toEqual({ x: b.x, y: a.y });
    expect(straighten(a, plan(300, 9_000), A1).x).toBe(a.x);
    expect(distanceTo([a, plan(9_000, 0)], false, plan(4_000, 1_000), A1)).toBeCloseTo(10 * PT, 4);
  });
});

async function snapperFor(doc: PDFDocument) {
  const page = await (await pdfjs.getDocument({ data: new Uint8Array(await doc.save()), verbosity: 0 }).promise).getPage(1);
  const view = page.getViewport({ scale: 1 });
  const snapper = new Snapper(readGeometry(await page.getOperatorList(), pdfjs.OPS, view.transform));
  return { snapper, width: view.width, height: view.height };
}

describe("snapping to the drawing", () => {
  /** Two grid lines crossing at 250, 250 with four bolts and a column corner close by. */
  async function base() {
    const doc = await PDFDocument.create();
    const page = doc.addPage([500, 500]);
    page.drawLine({ start: { x: 10, y: 250 }, end: { x: 490, y: 250 } });
    page.drawLine({ start: { x: 250, y: 10 }, end: { x: 250, y: 490 } });
    for (const [x, y] of [[-4, -6], [4, -6], [-4, 6], [4, 6]]) page.drawCircle({ x: 250 + x, y: 250 + y, size: 1, borderWidth: 0.3 });
    return snapperFor(doc);
  }
  it("takes the grid crossing when zoomed out, and one bolt when zoomed in", async () => {
    const { snapper } = await base();
    for (const radius of [60, 35, 20])
      for (let angle = 0; angle < 360; angle += 15) {
        const slip = radius * 0.25;
        const q = snapper.find({ x: 250 + slip * Math.cos((angle * Math.PI) / 180), y: 250 + slip * Math.sin((angle * Math.PI) / 180) }, radius)!;
        expect(Math.hypot(q.x - 250, q.y - 250), `radius ${radius}, ${angle}°`).toBeLessThan(0.01);
      }
    const bolt = snapper.find({ x: 254.5, y: 256 }, 2)!;
    expect(bolt.kind).toBe("centre");
    expect(Math.hypot(bolt.x - 254, bolt.y - 256)).toBeLessThan(0.01);
  });
  it("finds the crossing in the gap of a line drawn as dashes, and circles drawn as short lines", async () => {
    const doc = await PDFDocument.create();
    const page = doc.addPage([500, 500]);
    for (let i = 0; i < 40; i++) {
      page.drawLine({ start: { x: 4 + i * 12, y: 250 }, end: { x: 10 + i * 12, y: 250 } });
      page.drawLine({ start: { x: 253, y: 4 + i * 12 }, end: { x: 253, y: 10 + i * 12 } });
    }
    const ring = Array.from({ length: 24 }, (_, i) => [100 + 8 * Math.cos((i * Math.PI) / 12), 100 + 8 * Math.sin((i * Math.PI) / 12)]);
    page.drawSvgPath(`M${ring.map((p) => p.join(" ")).join("L")}Z`, { x: 0, y: 500, borderWidth: 1 });
    const { snapper } = await snapperFor(doc);
    const cross = snapper.find({ x: 256, y: 247 }, 8)!;
    expect(cross.x).toBeCloseTo(253, 3);
    expect(cross.y).toBeCloseTo(250, 3);
    expect(snapper.find({ x: 102, y: 98 }, 6)).toMatchObject({ kind: "centre" });
  });
  it("leaves a tap alone where nothing is drawn, and has nothing for an empty page", async () => {
    expect((await base()).snapper.find({ x: 60, y: 60 }, 5)).toBeNull();
    const doc = await PDFDocument.create();
    doc.addPage();
    expect((await snapperFor(doc)).snapper.empty).toBe(true);
  });
});

/** With snapping, any dimension on the sheet is within 1 mm + 0.01%, from a scale set on one bay. */
describe("accuracy at 1:50, 1:100 and 1:200", () => {
  it.each([[50, 0], [100, 0], [200, 0], [100, 90], [100, 270]])("scale 1:%i, page turned %i°", async (ratio, turn) => {
    const real = [0, 6_000, 13_500, 21_000, 28_500, 36_000, 42_000];
    const at = (v: number) => 60 + (v / ratio) * PT;
    const doc = await PDFDocument.create();
    const page = doc.addPage([2_600, 2_600]);
    page.setRotation(degrees(turn));
    for (const v of real) {
      page.drawLine({ start: { x: at(v), y: at(0) - 20 }, end: { x: at(v), y: at(42_000) + 20 }, thickness: 0.4 });
      page.drawLine({ start: { x: at(0) - 20, y: at(v) }, end: { x: at(42_000) + 20, y: at(v) }, thickness: 0.4 });
    }
    const { snapper, width, height } = await snapperFor(doc);
    // Where a finger would come down: off by up to 4 units, differently each time.
    let n = 0;
    const tap = (x: number, y: number) => {
      const raw = turn === 90 ? { x: at(y), y: at(x) } : turn === 270 ? { x: 2_600 - at(y), y: 2_600 - at(x) } : { x: at(x), y: 2_600 - at(y) };
      n++;
      const p = snapper.find({ x: raw.x + 4 * Math.sin(n * 7), y: raw.y + 4 * Math.cos(n * 5) }, 8)!;
      return { x: p.x / width, y: p.y / height };
    };
    const scale: Calibration = { method: "twoPoint", a: tap(6_000, 0), b: tap(13_500, 0), realMm: 7_500 };
    for (const [x1, y1, x2, y2] of [[0, 0, 42_000, 0], [0, 0, 0, 42_000], [0, 0, 6_000, 0], [13_500, 6_000, 36_000, 42_000]]) {
      const truth = Math.hypot(x2 - x1, y2 - y1);
      expect(Math.abs(mm(measure("distance", [tap(x1, y1), tap(x2, y2)], { width, height }, scale)) - truth)).toBeLessThan(1 + truth * 0.0001);
    }
  });
});
