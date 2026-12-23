import { describe, expect, it } from "vitest";
import { buildGrid, fillSpacing, formatSpacing, parseSpacing, rowLabel, sum } from "./grid";
import { findSheetGrid, isPlace, suggestPlace, touchesBay, type PlaceType } from "./place";

const grid = buildGrid({ bays: Array(8).fill(7500), rows: Array(4).fill(7500) });

describe("building grid", () => {
  it("numbers frames along the length and letters across, without I and O", () => {
    expect(grid.bays.map((b) => b.label)).toEqual(["1-2", "2-3", "3-4", "4-5", "5-6", "6-7", "7-8", "8-9"]);
    expect(grid.rows.map((r) => r.label)).toEqual(["A", "B", "C", "D", "E"]);
    expect([grid.lengthMm, grid.widthMm]).toEqual([60_000, 30_000]);
    expect([7, 8, 13, 23, 24].map(rowLabel)).toEqual(["H", "J", "P", "Z", "AA"]);
  });
  it("reads spacings the way drawings write them", () => {
    expect(parseSpacing("7.5")).toEqual({ equal: 7500 });
    expect(parseSpacing("1 @ 6, 2@7.5 + 6")).toEqual({ list: [6000, 7500, 7500, 6000] });
    for (const bad of ["", "abc", "0@6", "0", "7.5m", "999@1"]) expect(parseSpacing(bad)).toBeNull();
    expect(formatSpacing([6000, 7500, 7500, 6000])).toBe("1@6, 2@7.5, 1@6");
  });
  it("fills the length exactly, or says why not", () => {
    expect(fillSpacing(60_000, "7.5")).toEqual(Array(8).fill(7500));
    expect(sum(fillSpacing(50_000, "7") as number[])).toBe(50_000);
    expect(fillSpacing(57_000, "1@6, 6@7.5, 1@6")).toHaveLength(8);
    expect(fillSpacing(60_000, "1@6, 6@7.5, 1@6")).toBe("These spacings add up to 57 m, not 60 m.");
    expect(fillSpacing(60_000, "x")).toMatch(/metres/);
  });
});

describe("places", () => {
  it("accepts only what exists", () => {
    const is = (type: string, ref: string) => isPlace(grid, { type: type as PlaceType, ref });
    expect([is("grid", "B-3"), is("frame", "9"), is("bay", "4-5")]).toEqual([true, true, true]);
    for (const [t, r] of [["grid", "Z-3"], ["grid", "B-99"], ["grid", ""], ["frame", "10"], ["bay", "4-6"], ["roof", "1"]]) expect(is(t, r)).toBe(false);
  });
  it("puts a frame or grid point in the bays on both sides", () => {
    const bays = (type: PlaceType, ref: string) => grid.bays.filter((b) => touchesBay({ type, ref }, b.label)).map((b) => b.label);
    expect(bays("grid", "B-3")).toEqual(["2-3", "3-4"]);
    expect(bays("frame", "1")).toEqual(["1-2"]);
    expect(bays("bay", "4-5")).toEqual(["4-5"]);
  });

  const bubbles = [...grid.frames.map((f) => ({ text: f.label, x: 100 + f.at / 100, y: 50 })), ...grid.rows.map((r) => ({ text: r.label, x: 60, y: 90 + r.at / 100 }))];
  it("finds the grid on a sheet, level or turned, and suggests grid point, frame or bay", () => {
    const sheet = findSheetGrid(bubbles, bubbles, grid)!;
    expect(suggestPlace({ x: 255, y: 163 }, sheet, grid)).toEqual({ type: "grid", ref: "B-3" });
    expect(suggestPlace({ x: 551, y: 200 }, sheet, grid)).toEqual({ type: "frame", ref: "7" });
    expect(suggestPlace({ x: 360, y: 200 }, sheet, grid)).toEqual({ type: "bay", ref: "4-5" });
    expect(suggestPlace({ x: 900, y: 200 }, sheet, grid)).toBeNull();
    const flipped = bubbles.map((b) => ({ ...b, x: b.y, y: b.x }));
    expect(suggestPlace({ x: 163, y: 255 }, findSheetGrid(flipped, flipped, grid)!, grid)).toEqual({ type: "grid", ref: "B-3" });
  });
  it("does not take loose numbers for a grid", () => {
    const loose = [{ text: "1", x: 10, y: 10 }, { text: "2", x: 200, y: 90 }, { text: "3", x: 60, y: 300 }];
    expect(findSheetGrid(loose, loose, grid)).toBeNull();
    expect(findSheetGrid(bubbles, [], grid)).toBeNull();
  });
});
