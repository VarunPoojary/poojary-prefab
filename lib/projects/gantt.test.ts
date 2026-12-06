import { describe, expect, it } from "vitest";
import { barDays, ganttRange, monthBands, pxPerDay, spanDays, stageActual, taskActual, weekday } from "./gantt";
import type { ProgressUpdate, Stage, Task } from "./types";

const task = (o: Partial<Task> = {}): Task => ({
  id: "t1",
  name: "T",
  templateKey: null,
  measure: "percent",
  unit: "%",
  total: 100,
  completed: 0,
  weight: 1,
  plannedStart: "",
  plannedEnd: "",
  assignedTo: "",
  blocked: null,
  createdAt: "",
  createdBy: "",
  ...o,
});
const stage = (o: Partial<Stage> = {}): Stage => ({
  key: "design",
  weight: 10,
  notApplicable: false,
  plannedStart: "",
  plannedEnd: "",
  baselineStart: "",
  baselineEnd: "",
  tasks: [],
  ...o,
});
const upd = (taskId: string, workDate: string, stageKey: Stage["key"] = "design"): ProgressUpdate => ({
  id: `${taskId}-${workDate}`,
  projectId: "p",
  stageKey,
  taskId,
  workDate,
  recordedAt: workDate,
  quantity: 10,
  runningTotal: 10,
  remarks: "",
  delayReason: "",
  photos: [],
  by: "u",
});

describe("Gantt chart layout", () => {
  it("has no range until something is planned", () => {
    expect(ganttRange([stage()], [upd("t1", "2026-01-05")], "2026-01-10")).toBeNull();
  });

  it("covers planned, original and actual dates and today, with 3 days either side", () => {
    const s = stage({ plannedStart: "2026-02-01", plannedEnd: "2026-02-20", baselineStart: "2026-01-25", baselineEnd: "2026-02-15", tasks: [task({ plannedStart: "2026-02-02", plannedEnd: "2026-03-01" })] });
    const r = ganttRange([s], [upd("t1", "2026-01-20")], "2026-02-10")!;
    expect(r).toEqual({ start: "2026-01-17", end: "2026-03-04" });
    expect(spanDays(r)).toBe(47);
    expect(ganttRange([s], [], "2026-04-01")!.end).toBe("2026-04-04");
  });

  it("places bars by day, both ends included, and tolerates reversed or missing dates", () => {
    const r = { start: "2026-01-01", end: "2026-01-31" };
    expect(barDays(r, "2026-01-03", "2026-01-05")).toEqual({ offset: 2, length: 3 });
    expect(barDays(r, "2026-01-05", "2026-01-03")).toEqual({ offset: 2, length: 3 });
    expect(barDays(r, "", "2026-01-05")).toBeNull();
  });

  it("fits the whole project to the width, or uses a fixed scale for weeks and days", () => {
    expect(pxPerDay("fit", 100, 800)).toBe(8);
    expect(pxPerDay("fit", 1000, 300)).toBe(1.5);
    expect(pxPerDay("fit", 100, 0)).toBe(9);
    expect(pxPerDay("week", 100, 800)).toBe(9);
    expect(pxPerDay("day", 100, 800)).toBe(28);
  });

  it("actual work runs from the first update to the last once done, otherwise to today", () => {
    const t = task({ completed: 40 });
    const ups = [upd("t1", "2026-01-12"), upd("t1", "2026-01-08"), upd("other", "2026-01-01")];
    expect(taskActual(t, ups, "2026-01-20")).toEqual({ start: "2026-01-08", end: "2026-01-20" });
    expect(taskActual(task({ completed: 100 }), ups, "2026-01-20")).toEqual({ start: "2026-01-08", end: "2026-01-12" });
    expect(taskActual(t, [], "2026-01-20")).toBeNull();
    const s = stage({ tasks: [task({ completed: 100 })] });
    expect(stageActual(s, [...ups, upd("x", "2026-01-30", "erection")], "2026-02-01")).toEqual({ start: "2026-01-01", end: "2026-01-12" });
  });

  it("splits the range into month bands", () => {
    const bands = monthBands({ start: "2026-01-29", end: "2026-03-02" });
    expect(bands.map((b) => [b.key, b.offset, b.length])).toEqual([
      ["2026-01", 0, 3],
      ["2026-02", 3, 28],
      ["2026-03", 31, 2],
    ]);
    expect(bands[1].label).toMatch(/Feb/);
    expect(monthBands({ start: "2026-12-30", end: "2027-01-02" }).map((b) => b.key)).toEqual(["2026-12", "2027-01"]);
  });

  it("knows the weekday", () => {
    expect(weekday("2026-12-06")).toBe(0); // Sunday
    expect(weekday("2026-12-07")).toBe(1);
  });
});
