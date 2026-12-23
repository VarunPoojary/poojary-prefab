import { describe, expect, it } from "vitest";
import { buildMembers, guessCategory, guessColumns, parseCsv, toNumber, type Cell } from "./import";
import { memberTotals, totalsByCategory } from "./register";

const sheet: Cell[][] = [
  ["SAHYADRI STEEL BUILDINGS"],
  ["Member list, Chakan warehouse", null, null, "Rev 0"],
  ["Sr. No.", "Part Mark", "Description", "Section", "Length (mm)", "Qty", "Unit Wt (kg)", "Total Wt (kg)", "Lot No"],
  [1, "MC1", "Main column", "300-800x6", 7600, 14, 487.5, 6825, "L1"],
  [2, "RF1", "Rafter", "400-600x5", "15,075", 14, 720.25, 10083.5, "L2"],
  ["", "SECONDARY MEMBERS"],
  [3, "P1", "", "Z 200x60x20x2.0", 8250, 176, "44.55 kg", 7840.8, "L3"],
  ["", "", "Total", "", "", 204, "", 24749.3],
];

describe("finding the columns", () => {
  it("skips the title and understands the headings", () => {
    const g = guessColumns(sheet);
    expect(g).toEqual({ headerRow: 2, map: { pieceMark: 1, category: 2, section: 3, length: 4, qty: 5, unitWeight: 6, totalWeight: 7, lot: 8 }, units: { length: "mm", weight: "kg" } });
  });
  it("copes with other ways of writing them", () => {
    const cases: [string[], Record<string, number>][] = [
      [["Assembly Mark", "Profile", "Length (m)", "Nos", "Weight Each", "Total Weight (MT)"], { pieceMark: 0, section: 1, length: 2, qty: 3, unitWeight: 4, totalWeight: 5 }],
      [["ITEM CODE", "SIZE", "LENGTH", "QTY.", "WT/PC", "TOT WT"], { pieceMark: 0, section: 1, length: 2, qty: 3, unitWeight: 4, totalWeight: 5 }],
      [["Mark No.", "Type", "Len", "No. of pcs", "Weight", "Dispatched Qty", "Received at site", "Erected"], { pieceMark: 0, category: 1, length: 2, qty: 3, unitWeight: 4 }],
    ];
    for (const [head, map] of cases) expect(guessColumns([head]).map).toEqual(map);
  });
  it("takes metres from the heading or from small figures", () => {
    expect(guessColumns([["Mark", "Length (m)", "Qty"], ["A", 7600, 1]]).units.length).toBe("m");
    expect(guessColumns([["Mark", "Length", "Qty"], ["A", 7.6, 1], ["B", 8.25, 1]]).units.length).toBe("m");
    expect(guessColumns([["Mark", "Length", "Qty"], ["A", 7600, 1]]).units.length).toBe("mm");
  });
});

describe("building the register", () => {
  const run = (rows: Cell[][]) => { const g = guessColumns(rows); return buildMembers(rows, g.headerRow, g.map, g.units); };

  it("adds up to the total in the list, and leaves out headings and totals", () => {
    const r = run(sheet);
    expect(r.problems).toEqual([]);
    expect(r.members.map((m) => [m.mark, m.category, m.lengthMm, m.qty, m.lot])).toEqual([["MC1", "column", 7600, 14, "L1"], ["RF1", "rafter", 15075, 14, "L2"], ["P1", "purlin", 8250, 176, "L3"]]);
    expect(r.totals).toMatchObject({ kg: 24749.3, pieces: 204, marks: 3 });
  });
  it("works out the weight of one piece from the total, also in tonnes and metres", () => {
    const r = run([["Mark", "Length (m)", "Qty", "Total Weight (MT)"], ["C1", 7.6, 4, 1.95]]);
    expect(r.members[0]).toMatchObject({ lengthMm: 7600, unitWeightKg: 487.5 });
    expect(r.totals.kg).toBe(1950);
  });
  it("joins a mark sent in two lots, but not two different parts with one mark", () => {
    const head = ["Mark", "Length", "Qty", "Unit weight", "Lot"];
    const r = run([head, ["P1", 8250, 100, 44.55, "L3"], ["p1 ", 8250, 76, 44.55, "L4"], ["G1", 8250, 10, 35, "L4"], ["G1", 6000, 10, 26, "L4"]]);
    expect(r.members).toHaveLength(2);
    expect(r.members[0]).toMatchObject({ qty: 176, lot: "L3, L4" });
    expect(r.merged).toBe(1);
    expect(r.problems).toEqual([{ row: 5, mark: "G1", kind: "sameMark" }]);
  });
  it("names the row and the reason for anything it cannot take", () => {
    const head = ["Mark", "Length", "Qty", "Unit weight", "Total weight"];
    const r = run([head,
      ["", 6000, 2, 10, 20], ["A", 0, 2, 10, 20], ["B", 6000, 1.5, 10, 15], ["C", 6000, 2, "", ""], ["D", 6000, 2, 10, 200], ["F", 90_000, 2, 10, 20], ["OK", 6000, 2, 10, 20]]);
    expect(r.problems.map((p) => [p.row, p.kind])).toEqual([[2, "noMark"], [3, "length"], [4, "qty"], [5, "weight"], [6, "weightsDiffer"], [7, "tooLong"]]);
    expect(r.members).toMatchObject([{ mark: "OK", qty: 2 }]);
  });
  it("reads CSV with quotes and other separators", () => {
    expect(parseCsv('\ufeffMark;"Section; type"\r\nMC1;"300 ""x"" 6"\r\n\r\n')).toEqual([["Mark", "Section; type"], ["MC1", '300 "x" 6']]);
    expect(parseCsv('a,b\n"1,234",2')).toEqual([["a", "b"], ["1,234", "2"]]);
    expect([toNumber("1,234.5 kg"), toNumber("7600mm"), toNumber(12)]).toEqual([1234.5, 7600, 12]);
    expect(toNumber("12 x 5")).toBeNaN();
  });
  it("guesses the kind of member from words, then from the mark", () => {
    expect([guessCategory("Roof purlin", "X1"), guessCategory("", "MC-12"), guessCategory("Sag rod", "P9"), guessCategory("", "ABC")]).toEqual(["purlin", "column", "bracing", "other"]);
  });
});

describe("register totals", () => {
  it("does not drift over thousands of rows", () => {
    const rows = Array.from({ length: 5000 }, () => ({ category: "purlin" as const, qty: 3, dispatched: 2, received: 1, erected: 0, unitWeightKg: 0.1 }));
    expect(memberTotals(rows)).toEqual({ kg: 1500, dispatchedKg: 1000, receivedKg: 500, erectedKg: 0, pieces: 15_000, marks: 5000 });
    expect(totalsByCategory(rows).map((c) => c.category)).toEqual(["purlin"]);
  });
});
