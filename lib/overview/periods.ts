/* Reporting periods for the Overview. The year is the Indian financial year (1 April – 31 March). */

export type PeriodKind = "this_month" | "last_month" | "this_quarter" | "this_fy" | "last_fy";

export interface Period {
  kind: PeriodKind;
  from: string;
  to: string;
  label: string;
  /** Months it covers (for targets: monthly target × months). */
  months: number;
  /** The period before, of the same kind (month before, quarter before, year before). */
  previous: { from: string; to: string; label: string };
}

export const PERIOD_LABELS: Record<PeriodKind, string> = {
  this_month: "This month",
  last_month: "Last month",
  this_quarter: "This quarter",
  this_fy: "This financial year",
  last_fy: "Last financial year",
};

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const pad = (n: number) => String(n).padStart(2, "0");
const ymd = (y: number, m: number, d: number) => `${y}-${pad(m)}-${pad(d)}`;
const lastDay = (y: number, m: number) => new Date(y, m, 0).getDate();

/** First day of the month `delta` months from y-m (m is 1–12). */
function shift(y: number, m: number, delta: number): [number, number] {
  const i = y * 12 + (m - 1) + delta;
  return [Math.floor(i / 12), (i % 12) + 1];
}
function monthRange(y: number, m: number, count: number) {
  const [ey, em] = shift(y, m, count - 1);
  return { from: ymd(y, m, 1), to: ymd(ey, em, lastDay(ey, em)) };
}
/** Financial year that contains y-m: its starting calendar year. */
export const fyStart = (y: number, m: number) => (m >= 4 ? y : y - 1);
export const fyLabel = (start: number) => `FY ${start}–${String(start + 1).slice(2)}`;
const monthLabel = (y: number, m: number) => `${MONTHS[m - 1]} ${y}`;

/** The FY quarter (Apr–Jun = Q1 …) containing y-m: first month. */
function quarterStart(y: number, m: number): [number, number] {
  const fy = fyStart(y, m);
  const idx = Math.floor(((m - 4 + 12) % 12) / 3);
  return shift(fy, 4, idx * 3);
}
const quarterLabel = (y: number, m: number) => {
  const fy = fyStart(y, m);
  const q = Math.floor(((m - 4 + 12) % 12) / 3) + 1;
  return `Q${q} ${fyLabel(fy)}`;
};

export function periodRange(kind: PeriodKind, today: string): Period {
  const [y, m] = today.split("-").map(Number);
  switch (kind) {
    case "this_month":
    case "last_month": {
      const [py, pm] = kind === "this_month" ? [y, m] : shift(y, m, -1);
      const [qy, qm] = shift(py, pm, -1);
      return { kind, ...monthRange(py, pm, 1), label: monthLabel(py, pm), months: 1, previous: { ...monthRange(qy, qm, 1), label: monthLabel(qy, qm) } };
    }
    case "this_quarter": {
      const [qy, qm] = quarterStart(y, m);
      const [py, pm] = shift(qy, qm, -3);
      return { kind, ...monthRange(qy, qm, 3), label: quarterLabel(qy, qm), months: 3, previous: { ...monthRange(py, pm, 3), label: quarterLabel(py, pm) } };
    }
    case "this_fy":
    case "last_fy": {
      const fy = fyStart(y, m) - (kind === "last_fy" ? 1 : 0);
      return { kind, ...monthRange(fy, 4, 12), label: fyLabel(fy), months: 12, previous: { ...monthRange(fy - 1, 4, 12), label: fyLabel(fy - 1) } };
    }
  }
}

/** The last 12 calendar months ending with today's, as yyyy-mm with a short label. */
export function lastTwelveMonths(today: string): { month: string; label: string }[] {
  const [y, m] = today.split("-").map(Number);
  return Array.from({ length: 12 }, (_, i) => {
    const [yy, mm] = shift(y, m, i - 11);
    return { month: `${yy}-${pad(mm)}`, label: `${MONTHS[mm - 1]}${mm === 1 || i === 0 ? ` ${String(yy).slice(2)}` : ""}` };
  });
}

export const monthOf = (date: string) => date.slice(0, 7);
export const inRange = (date: string, r: { from: string; to: string }) => !!date && date >= r.from && date <= r.to;
