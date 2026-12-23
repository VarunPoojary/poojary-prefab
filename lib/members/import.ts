import { markKey, MAX_LENGTH_MM, weightKg } from "./register";
import type { MemberCategory, MemberFields } from "./types";

/** Turns a member list from Excel or CSV into rows for the register. Every fabricator lays it out differently, so nothing is assumed silently. */
export type Cell = string | number | boolean | Date | null | undefined;
export const importFields = ["pieceMark", "category", "section", "length", "qty", "unitWeight", "totalWeight", "lot"] as const;
export type ImportField = (typeof importFields)[number];
export type ColumnMap = Partial<Record<ImportField, number>>;
export type Units = { length: "mm" | "m"; weight: "kg" | "t" };

/** Reads CSV with quotes, and with comma, semicolon or tab between the cells. */
export function parseCsv(text: string): string[][] {
  const clean = text.replace(/^\ufeff/, "");
  const first = clean.slice(0, clean.search(/\r?\n|$/));
  const separator = [",", ";", "\t"].sort((a, b) => first.split(b).length - first.split(a).length)[0];
  const rows: string[][] = [[]];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < clean.length; i++) {
    const c = clean[i];
    if (quoted) {
      if (c === '"' && clean[i + 1] === '"') { cell += '"'; i++; }
      else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"' && !cell) quoted = true;
    else if (c === separator) { rows[rows.length - 1].push(cell); cell = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && clean[i + 1] === "\n") i++;
      rows[rows.length - 1].push(cell);
      cell = "";
      rows.push([]);
    } else cell += c;
  }
  rows[rows.length - 1].push(cell);
  return rows.filter((r) => r.some((v) => v.trim()));
}

const text = (c: Cell) => (c === null || c === undefined ? "" : String(c).trim());

/** "1,234.5 kg" is 1234.5. NaN for anything that is not one plain number. */
export function toNumber(c: Cell): number {
  if (typeof c === "number") return c;
  const match = /^(-?\d[\d,]*(?:\.\d+)?|-?\.\d+)\s*(?:mm|m|kgs?|mt|t|nos?\.?|pcs?\.?)?$/i.exec(text(c));
  return match ? Number(match[1].replace(/,/g, "")) : NaN;
}

/**
 * Tried in this order. A more exact name comes first, so "Total weight" is not taken for the weight of one piece. Counts of
 * pieces sent, received or erected are recognised only to leave them out: they come from challans and site records.
 */
const names: [ImportField | null, RegExp][] = [
  [null, /dispatch(ed)?\s*(qty|quantity|nos?)|(qty|quantity|nos?)\s*(dispatch|desp)|^dispatched$|^despatched$/],
  [null, /receiv|recd/],
  [null, /erect/],
  ["lot", /\blot\b|lorry|truck|consignment|shipment|phase no/],
  ["totalWeight", /(total|tot|gross|net|assembly)\.?\s*(wt|weight)|(wt|weight)\s*\(?(total|all)/],
  ["unitWeight", /(unit|each|per|single|one)\D*(wt|weight)|(wt|weight)\D*(each|unit|\/|per)|^(wt|weight)\b/],
  ["qty", /\bqty\b|quantity|^nos?\.?$|no\.? of|\bpcs\b|pieces/],
  ["length", /length|\blen\b|^l\b/],
  ["section", /section|profile|\bsize\b|material desc|specification/],
  ["category", /category|\btype\b|member name|^description|\bgroup\b|^member$|^item$/],
  ["pieceMark", /mark|part\s*(no|number)|assembly|assy|piece|\bcode\b|member\s*(no|id)|item\s*(no|code)/],
];

function guessRow(row: Cell[]): ColumnMap {
  const map: ColumnMap = {};
  const taken = new Set<number>();
  const heads = row.map((c) => (typeof c === "string" ? c.toLowerCase().replace(/[_\n]+/g, " ").trim() : ""));
  for (const [field, pattern] of names) {
    const at = heads.findIndex((h, i) => h && h.length <= 40 && !taken.has(i) && pattern.test(h));
    if (at >= 0) {
      if (field) map[field] = at;
      taken.add(at);
    }
  }
  return map;
}

/** Finds the heading row, which usually sits under a company name and a title, and what each column means. */
export function guessColumns(rows: Cell[][]): { headerRow: number; map: ColumnMap; units: Units } {
  let best = { headerRow: 0, map: {} as ColumnMap, score: 0 };
  rows.slice(0, 30).forEach((row, headerRow) => {
    const map = guessRow(row);
    const score = Object.keys(map).length + (map.pieceMark !== undefined ? 1 : 0) + (map.qty !== undefined ? 1 : 0);
    if (score > best.score) best = { headerRow, map, score };
  });
  const { headerRow, map } = best;
  const heading = (f: ImportField) => (map[f] === undefined ? "" : text(rows[headerRow]?.[map[f]!]).toLowerCase());
  const lengths = map.length === undefined ? [] : rows.slice(headerRow + 1).map((r) => toNumber(r[map.length!])).filter((n) => n > 0).sort((a, b) => a - b);
  const middle = lengths[Math.floor(lengths.length / 2)] ?? 0;
  const said = heading("length");
  const metres = /\bmm\b|\(mm\)/.test(said) ? false : /\bm\b|mtr|met(er|re)/.test(said) ? true : middle > 0 && middle < 100;
  const heavy = /\bmt\b|tonne|\(t\)|\bton\b/.test(`${heading("unitWeight")} ${heading("totalWeight")}`);
  return { headerRow, map, units: { length: metres ? "m" : "mm", weight: heavy ? "t" : "kg" } };
}

const kinds: [MemberCategory, RegExp][] = [
  ["purlin", /purlin/], ["girt", /girt|side runner/], ["rafter", /rafter|\brf\b/], ["column", /column|\bcol\b/],
  ["bracing", /brac|tie rod|sag rod|\brod\b|angle brac|flange brace|\bfb\b/], ["sheeting", /sheet|cladding|skylight|flashing|gutter|ridge cap|down ?pipe/],
];
const prefixes: [MemberCategory, RegExp][] = [
  ["column", /^(MC|EC|WC|IC|COL|C)-?\d/], ["rafter", /^(RF|MR|ER|RAF|R)-?\d/], ["purlin", /^(PU|PR|P|Z)-?\d/], ["girt", /^(GR|GT|G)-?\d/],
  ["bracing", /^(RB|WB|CB|BR|SR|TR|FB)-?\d/], ["sheeting", /^(RS|WS|SH)-?\d/],
];

/** From the words in the list first, then from the usual letters of the piece mark. */
export function guessCategory(words: string, mark: string): MemberCategory {
  const said = words.toLowerCase();
  return kinds.find(([, r]) => r.test(said))?.[0] ?? prefixes.find(([, r]) => r.test(mark.toUpperCase()))?.[0] ?? "other";
}

export type ProblemKind = "noMark" | "length" | "qty" | "weight" | "weightsDiffer" | "sameMark" | "tooLong";
export type ReadResult = { members: MemberFields[]; problems: { row: number; mark: string; kind: ProblemKind }[]; /** Rows added to an earlier row with the same mark. */ merged: number; totals: { kg: number; pieces: number; marks: number } };

export function buildMembers(rows: Cell[][], headerRow: number, map: ColumnMap, units: Units): ReadResult {
  const problems: ReadResult["problems"] = [];
  const found = new Map<string, MemberFields>();
  let merged = 0;
  const cell = (row: Cell[], f: ImportField): Cell => (map[f] === undefined ? undefined : row[map[f]!]);

  rows.forEach((row, index) => {
    if (index <= headerRow || !row.some((c) => text(c))) return;
    const mark = text(cell(row, "pieceMark")).slice(0, 60);
    const qty = toNumber(cell(row, "qty"));
    // Totals, subtotals and headings between groups have no mark, or no quantity and no length.
    if (/^(grand |sub ?)?total/i.test(mark) || row.some((c) => /^(grand |sub ?)?total\b/i.test(text(c)))) return;
    if (!mark && !(qty > 0)) return;
    const length = toNumber(cell(row, "length"));
    if (mark && Number.isNaN(qty) && Number.isNaN(length)) return;
    const fail = (kind: ProblemKind) => void problems.push({ row: index + 1, mark, kind });
    if (!mark) return fail("noMark");
    if (!(Number.isInteger(qty) && qty > 0 && qty <= 1_000_000)) return fail("qty");
    const lengthMm = Math.round(units.length === "m" ? length * 1000 : length);
    if (!(lengthMm > 0)) return fail("length");
    if (lengthMm > MAX_LENGTH_MM) return fail("tooLong");
    const factor = units.weight === "t" ? 1000 : 1;
    const [one, all] = [toNumber(cell(row, "unitWeight")) * factor, toNumber(cell(row, "totalWeight")) * factor];
    if (!(one > 0) && !(all > 0)) return fail("weight");
    // Both given: they have to agree within rounding, otherwise one of the columns is not what it seems.
    if (one > 0 && all > 0 && Math.abs(one * qty - all) > Math.max(1, all * 0.02)) return fail("weightsDiffer");
    const section = text(cell(row, "section")).slice(0, 120);
    const words = text(cell(row, "category"));
    const m: MemberFields = {
      mark, category: guessCategory(`${words} ${section}`, mark), section, lengthMm, qty,
      unitWeightKg: Math.round((one > 0 ? one : all / qty) * 1000) / 1000, lot: text(cell(row, "lot")).slice(0, 60),
    };
    const key = markKey(mark);
    const earlier = found.get(key);
    if (!earlier) return void found.set(key, m);
    // The same mark listed twice is normal when it goes out in two lots. A different length or weight under one mark is a mistake.
    if (earlier.lengthMm !== m.lengthMm || Math.abs(earlier.unitWeightKg - m.unitWeightKg) > Math.max(0.05, m.unitWeightKg * 0.01)) return fail("sameMark");
    merged++;
    earlier.qty += m.qty;
    if (m.lot && !earlier.lot.split(", ").includes(m.lot)) earlier.lot = [earlier.lot, m.lot].filter(Boolean).join(", ").slice(0, 60);
  });
  const members = [...found.values()];
  return { members, problems, merged, totals: { kg: weightKg(members), pieces: members.reduce((n, m) => n + m.qty, 0), marks: members.length } };
}
