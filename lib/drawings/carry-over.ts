import type { DrawingSheet, Measurement, PinPlacement, SheetScale } from "./types";

export type SheetInfo = Pick<DrawingSheet, "id" | "page" | "number" | "width" | "height" | "hash">;
export type SheetMatch = { from: SheetInfo; to: SheetInfo | null; needsReview: boolean };

const key = (n: string) => n.trim().toUpperCase().replace(/[\s/]+/g, "-");

export const samePageSize = (a: SheetInfo, b: SheetInfo) => Math.abs(a.width - b.width) <= 1 && Math.abs(a.height - b.height) <= 1;

/** Sheet numbers that appear once. A repeated number cannot identify a sheet. */
function byNumber(sheets: SheetInfo[]) {
  const map = new Map<string, SheetInfo | null>();
  for (const s of sheets) {
    const k = key(s.number);
    if (k) map.set(k, map.has(k) ? null : s);
  }
  return map;
}

/**
 * Pairs every old sheet with its new version: by sheet number first, then by page for sheets with no usable number.
 * What is copied needs a review unless the sheet is known to be drawn exactly the same.
 */
export function matchSheets(before: SheetInfo[], after: SheetInfo[]): SheetMatch[] {
  const [oldNumbers, newNumbers] = [byNumber(before), byNumber(after)];
  const taken = new Set<string>();
  const found = new Map<string, SheetInfo>();
  const take = (from: SheetInfo, to: SheetInfo | null | undefined) => {
    if (!to || taken.has(to.id)) return;
    found.set(from.id, to);
    taken.add(to.id);
  };
  for (const s of before) {
    const k = key(s.number);
    if (k && oldNumbers.get(k)) take(s, newNumbers.get(k));
  }
  for (const s of before) {
    if (found.has(s.id)) continue;
    const samePage = after.find((a) => a.page === s.page);
    const [a, b] = [key(s.number), key(samePage?.number ?? "")];
    // Two different numbers on the same page are two different drawings.
    if (samePage && !(a && b && a !== b)) take(s, samePage);
  }
  return before.map((from) => {
    const to = found.get(from.id) ?? null;
    const identical = !!to && !!from.hash && from.hash === to.hash && samePageSize(from, to);
    return { from, to, needsReview: !identical };
  });
}

/**
 * Scales, measurements and pins to add to a revision, from the revisions before it (`older`, newest first). The old ones stay where
 * they are. The copies have fixed ids, so two devices opening a new revision at the same moment make the same records.
 */
export function carryOver({ docId, older, sheets, scales, measurements, placements }: { docId: string; older: string[]; sheets: DrawingSheet[]; scales: SheetScale[]; measurements: Measurement[]; placements: PinPlacement[] }) {
  const target = sheets.filter((s) => s.docId === docId);
  const hasScale = new Set(scales.filter((s) => s.docId === docId).map((s) => s.id));
  // Deleted ones count too: what was removed on a newer revision does not come back from an older one.
  const known = new Set(measurements.filter((m) => m.docId === docId).map((m) => m.root));
  const pinned = new Set(placements.filter((x) => x.docId === docId).map((x) => x.pinId));
  const added = { scales: [] as SheetScale[], measurements: [] as Measurement[], placements: [] as PinPlacement[] };
  if (!target.length) return added;

  for (const from of older) {
    for (const match of matchSheets(sheets.filter((s) => s.docId === from), target)) {
      const { to } = match;
      if (!to) continue;
      const scale = scales.find((s) => s.id === match.from.id);
      // Another page size means the scale has to be set again.
      if (scale && !hasScale.has(to.id) && samePageSize(match.from, to)) {
        hasScale.add(to.id);
        added.scales.push({ ...scale, id: to.id, docId, needsReview: match.needsReview || scale.needsReview });
      }
      for (const m of measurements) {
        if (m.sheetId !== match.from.id || known.has(m.root)) continue;
        known.add(m.root);
        if (!m.deletedAt) added.measurements.push({ ...m, id: `${docId}:${m.root}`, docId, sheetId: to.id, needsReview: match.needsReview || m.needsReview });
      }
      for (const x of placements) {
        if (x.sheetId !== match.from.id || pinned.has(x.pinId)) continue;
        pinned.add(x.pinId);
        added.placements.push({ ...x, id: `${docId}:${x.pinId}`, docId, sheetId: to.id, needsReview: match.needsReview || x.needsReview });
      }
    }
  }
  return added;
}
