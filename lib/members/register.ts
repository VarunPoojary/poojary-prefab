import type { Member, MemberCategory, MemberCounts, MemberFields } from "./types";

/* The member register: categories, checks and weights. Unit-tested in register.test.ts. */

export const MEMBER_CATEGORIES: { value: MemberCategory; label: string }[] = [
  { value: "column", label: "Columns" },
  { value: "rafter", label: "Rafters" },
  { value: "purlin", label: "Purlins" },
  { value: "girt", label: "Girts" },
  { value: "bracing", label: "Bracing" },
  { value: "sheeting", label: "Sheeting" },
  { value: "other", label: "Other" },
];
export const categoryLabel = (c: MemberCategory) => MEMBER_CATEGORIES.find((x) => x.value === c)?.label ?? c;

export const MAX_MEMBERS = 5000;
export const MAX_LENGTH_MM = 60_000;
const MAX_QTY = 1_000_000;
const MAX_WEIGHT_KG = 100_000;

export const markKey = (mark: string) => mark.trim().toUpperCase().replace(/\s+/g, " ");
export const memberId = (projectId: string, mark: string) => `mem_${projectId}_${markKey(mark)}`;

export function validateMember(m: MemberFields): string[] {
  const issues: string[] = [];
  if (!m.mark.trim()) issues.push("Enter the piece mark.");
  if (!(m.lengthMm > 0 && m.lengthMm <= MAX_LENGTH_MM)) issues.push("Enter the length in mm, up to 60,000.");
  if (!(Number.isInteger(m.qty) && m.qty > 0 && m.qty <= MAX_QTY)) issues.push("Enter the number of pieces.");
  if (!(m.unitWeightKg > 0 && m.unitWeightKg <= MAX_WEIGHT_KG)) issues.push("Enter the weight of one piece in kg.");
  return issues;
}

/** "MC1 – 300-800x6, 7600 mm" */
export const memberText = (m: Pick<Member, "mark" | "section" | "lengthMm">) => `${m.mark} – ${[m.section, `${m.lengthMm} mm`].filter(Boolean).join(", ")}`;

type Weighed = Pick<MemberFields, "qty" | "unitWeightKg" | "category"> & Pick<MemberCounts, "dispatched" | "received" | "erected">;
/** Weights are added up in grams, so thousands of rows do not drift. */
const grams = (pieces: number, kg: number) => Math.round(pieces * Math.round(kg * 1000));
export const weightKg = (rows: { qty: number; unitWeightKg: number }[]) => rows.reduce((sum, m) => sum + grams(m.qty, m.unitWeightKg), 0) / 1000;

export function memberTotals(rows: Weighed[]) {
  const add = (pick: (m: Weighed) => number) => rows.reduce((sum, m) => sum + grams(pick(m), m.unitWeightKg), 0) / 1000;
  return {
    marks: rows.length,
    pieces: rows.reduce((s, m) => s + m.qty, 0),
    kg: add((m) => m.qty),
    dispatchedKg: add((m) => m.dispatched),
    receivedKg: add((m) => m.received),
    erectedKg: add((m) => m.erected),
  };
}
export const totalsByCategory = (rows: Weighed[]) => MEMBER_CATEGORIES.map((c) => ({ category: c.value, ...memberTotals(rows.filter((r) => r.category === c.value)) })).filter((c) => c.marks);

export const sortMembers = <T extends Pick<Member, "mark" | "category">>(rows: T[]) => {
  const order = new Map(MEMBER_CATEGORIES.map((c, i) => [c.value, i]));
  return [...rows].sort((a, b) => order.get(a.category)! - order.get(b.category)! || a.mark.localeCompare(b.mark, "en", { numeric: true }));
};
