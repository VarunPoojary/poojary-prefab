"use client";

import { useState } from "react";
import { formatPaise } from "@/lib/paise";
import type { AgeingBucket, CashMonth } from "@/lib/overview/types";

/*
 * Overview charts, in the style of components/dashboards/parts.tsx: thin marks, recessive axes, text in ink colours.
 * Cash in / out colours were checked with the dataviz palette validator (light surface, CVD and contrast pass).
 */
export const IN_COLOR = "#2a6fb0";
export const OUT_COLOR = "#b9772a";

/** ₹ in lakh / crore for axis and labels ("₹12.4 L"). */
export function shortPaise(p: number) {
  const r = Math.abs(p) / 100;
  const sign = p < 0 ? "−" : "";
  if (r >= 1e7) return `${sign}₹${(r / 1e7).toFixed(2)} Cr`;
  if (r >= 1e5) return `${sign}₹${(r / 1e5).toFixed(1)} L`;
  if (r >= 1e3) return `${sign}₹${(r / 1e3).toFixed(0)}k`;
  return `${sign}₹${Math.round(r)}`;
}

function Legend({ items }: { items: { label: string; color: string; line?: boolean }[] }) {
  return (
    <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-600">
      {items.map((i) => (
        <span key={i.label} className="inline-flex items-center gap-1.5">
          {i.line ? <span className="h-0.5 w-4 rounded-full" style={{ background: i.color }} /> : <span className="h-2.5 w-2.5 rounded-sm" style={{ background: i.color }} />}
          {i.label}
        </span>
      ))}
    </div>
  );
}

/** Money in vs out per month (12 months), grouped bars on one axis, with the net as a line. Hover a month for figures. */
export function CashBars({ months }: { months: CashMonth[] }) {
  const [hover, setHover] = useState<number | null>(null);
  const W = 640;
  const H = 190;
  const padL = 60;
  const padB = 22;
  const top = 8;
  const max = Math.max(1, ...months.map((m) => Math.max(m.inPaise, m.outPaise)));
  const min = Math.min(0, ...months.map((m) => m.netPaise));
  const span = max - min;
  const y = (v: number) => top + ((max - v) / span) * (H - padB - top);
  const slot = (W - padL) / months.length;
  const bw = Math.max(3, Math.min(14, slot / 3 - 2));
  const ticks = [max, max / 2, 0, ...(min < 0 ? [min] : [])];
  const h = hover !== null ? months[hover] : null;
  const total = months.reduce((a, m) => ({ inP: a.inP + m.inPaise, outP: a.outP + m.outPaise }), { inP: 0, outP: 0 });
  return (
    <div>
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <Legend
          items={[
            { label: "Money in (payments received)", color: IN_COLOR },
            { label: "Money out (paid expenses + salaries)", color: OUT_COLOR },
            { label: "Net", color: "var(--color-slate-700)", line: true },
          ]}
        />
        <span className="text-xs tabular-nums text-slate-600">
          {h ? (
            <>
              <span className="font-medium text-slate-900">{h.label}</span> · in {shortPaise(h.inPaise)} · out {shortPaise(h.outPaise)} · net {shortPaise(h.netPaise)}
            </>
          ) : (
            <>
              12 months · in {shortPaise(total.inP)} · out {shortPaise(total.outP)}
            </>
          )}
        </span>
      </div>
      <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" role="img" aria-label={`Money in and out, last 12 months. In ${shortPaise(total.inP)}, out ${shortPaise(total.outP)}.`} onMouseLeave={() => setHover(null)}>
        {ticks.map((t) => (
          <g key={t}>
            <line x1={padL} x2={W} y1={y(t)} y2={y(t)} stroke="var(--color-slate-200)" strokeWidth={t === 0 ? 1.5 : 1} />
            <text x={padL - 6} y={y(t) + 3} textAnchor="end" fontSize="10" fill="var(--color-slate-500)" fontFamily="var(--font-mono)">
              {shortPaise(t)}
            </text>
          </g>
        ))}
        {months.map((m, i) => {
          const cx = padL + slot * i + slot / 2;
          const bar = (v: number, x: number, color: string) => {
            const yy = y(Math.max(0, v));
            const hh = Math.max(0, y(0) - yy);
            return hh > 0 ? <rect x={x} y={yy} width={bw} height={hh} rx={Math.min(3, bw / 2)} fill={color} /> : null;
          };
          return (
            <g key={m.month} onMouseEnter={() => setHover(i)} opacity={hover === null || hover === i ? 1 : 0.45}>
              <rect x={padL + slot * i} y={top} width={slot} height={H - padB - top} fill="transparent" />
              {bar(m.inPaise, cx - bw - 1, IN_COLOR)}
              {bar(m.outPaise, cx + 1, OUT_COLOR)}
              <text x={cx} y={H - 6} textAnchor="middle" fontSize="10" fill="var(--color-slate-500)" fontFamily="var(--font-mono)">
                {m.label}
              </text>
              <title>{`${m.label}: in ${formatPaise(m.inPaise)}, out ${formatPaise(m.outPaise)}, net ${formatPaise(m.netPaise, { sign: true })}`}</title>
            </g>
          );
        })}
        <polyline
          points={months.map((m, i) => `${padL + slot * i + slot / 2},${y(m.netPaise)}`).join(" ")}
          fill="none"
          stroke="var(--color-slate-700)"
          strokeWidth={2}
          strokeLinejoin="round"
          pointerEvents="none"
        />
        {months.map((m, i) => (
          <circle key={m.month} cx={padL + slot * i + slot / 2} cy={y(m.netPaise)} r={hover === i ? 4 : 2.5} fill={m.netPaise < 0 ? "var(--color-red-700)" : "var(--color-slate-700)"} stroke="white" strokeWidth={1.5} pointerEvents="none" />
        ))}
      </svg>
    </div>
  );
}

/** Amounts still due on payment milestones by how late they are: one stacked bar, darker = older. */
const AGE_COLORS: Record<AgeingBucket["key"], string> = {
  not_due: "var(--color-slate-300)",
  d30: "#e7a9a4",
  d60: "#c96b64",
  d90: "#9a2a25",
  d90plus: "#5a0a0c",
};
export function AgeingBar({ buckets }: { buckets: AgeingBucket[] }) {
  const total = buckets.reduce((a, b) => a + b.paise, 0);
  if (!total) return <p className="text-sm text-slate-500">Nothing owed on payment milestones.</p>;
  return (
    <div>
      <div className="flex h-4 w-full gap-[2px] overflow-hidden rounded-full" role="img" aria-label={buckets.map((b) => `${b.label} ${formatPaise(b.paise)}`).join(", ")}>
        {buckets
          .filter((b) => b.paise > 0)
          .map((b) => (
            <div key={b.key} className="h-full first:rounded-l-full last:rounded-r-full" style={{ width: `${(b.paise / total) * 100}%`, background: AGE_COLORS[b.key], minWidth: 4 }} title={`${b.label}: ${formatPaise(b.paise)}`} />
          ))}
      </div>
      <ul className="mt-3 flex flex-wrap gap-x-5 gap-y-2 text-xs">
        {buckets.map((b) => (
          <li key={b.key} className="min-w-0">
            <span className="flex items-center gap-1.5 whitespace-nowrap text-slate-600">
              <span className="h-2.5 w-2.5 shrink-0 rounded-sm" style={{ background: AGE_COLORS[b.key] }} />
              {b.label}
            </span>
            <span className={`block tabular-nums ${b.key !== "not_due" && b.paise ? "font-medium text-slate-900" : "text-slate-500"}`}>{shortPaise(b.paise)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Small daily bars (e.g. % of staff present over 30 days). Days without data are a faint stub. */
export function MiniBars({ days, label }: { days: { date: string; pct: number | null }[]; label: string }) {
  const W = 300;
  const H = 56;
  const slot = W / days.length;
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="h-14 w-full" role="img" aria-label={label}>
      {days.map((d, i) => {
        const v = d.pct ?? 0;
        const h = d.pct === null ? 2 : Math.max(2, (v / 100) * (H - 4));
        return (
          <rect key={d.date} x={i * slot + 1} y={H - h} width={Math.max(2, slot - 2)} height={h} rx={1.5} fill={d.pct === null ? "var(--color-slate-200)" : v < 80 ? "var(--color-amber-500)" : "var(--color-slate-400)"}>
            <title>{`${d.date}: ${d.pct === null ? "not logged / holiday" : `${d.pct}% present`}`}</title>
          </rect>
        );
      })}
    </svg>
  );
}
