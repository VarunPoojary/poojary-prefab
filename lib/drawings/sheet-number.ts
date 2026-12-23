export type TextItem = { text: string; /** 0–1 of the page, from the top left. */ x: number; y: number };

const looksLikeNumber = /^[A-Z]{1,6}(?:[-/ ][A-Z]{1,4}){0,2}[-/ ]?\d{1,4}[A-Z]?$/;
// Things in a title block that have the same shape but are never the sheet number.
const never = /^(?:A[0-4]|M\d+|R(?:EV)?[-. ]?\d+|ISMB.*|IS[- ]?\d+|E\d{3}|FE\d+|NO\d+|DIA\d+)$/;

/** Sheet number from the title block, which sits at the bottom right. Returns null rather than a poor guess. */
export function guessSheetNumber(items: TextItem[]): string | null {
  const candidates = items
    .map((i) => ({ ...i, text: i.text.trim().toUpperCase() }))
    .filter((i) => i.x > 0.6 && i.y > 0.7 && i.text.length <= 16 && looksLikeNumber.test(i.text) && !never.test(i.text));
  candidates.sort((a, b) => b.x + b.y - (a.x + a.y));
  return candidates[0]?.text ?? null;
}
