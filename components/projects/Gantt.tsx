"use client";

import { ChevronDown } from "lucide-react";
import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { Icon, STAGE_ICONS } from "@/components/ui/icons";
import { formatDate } from "@/lib/format";
import { stageMeta } from "@/lib/projects/config";
import { barDays, ganttRange, monthBands, pxPerDay, spanDays, stageActual, taskActual, weekday, type GanttZoom, type Span } from "@/lib/projects/gantt";
import { addDays, daysBetween, stageBehind, stagePct, taskBehind, taskPct, taskStatus, todayIso } from "@/lib/projects/rules";
import type { ProgressUpdate, Project, Stage, StageKey, Task } from "@/lib/projects/types";
import { pctText } from "./bits";

const STAGE_ROW = "h-12";
const TASK_ROW = "h-10";
/** Name column: narrower on phones so the timeline keeps most of the screen. */
const LABEL_COL = "w-36 sm:w-64";

type Tone = "done" | "behind" | "blocked" | "normal";

/** Bar colours: track (planned span) and fill (% done). */
const TONES: Record<Tone, { track: string; fill: string }> = {
  normal: { track: "bg-slate-200", fill: "bg-red-700" },
  done: { track: "bg-emerald-100", fill: "bg-emerald-600" },
  behind: { track: "bg-red-100 ring-1 ring-inset ring-red-300", fill: "bg-red-600" },
  blocked: { track: "bg-amber-100 ring-1 ring-inset ring-amber-300", fill: "bg-amber-500" },
};

/** Space kept after the timeline for the "% done" text of bars that end on the last day. */
const END_ROOM = 44;

const ZOOMS: { value: GanttZoom; label: string }[] = [
  { value: "fit", label: "Whole project" },
  { value: "week", label: "Weeks" },
  { value: "day", label: "Days" },
];

const spanText =(s: Span | null, empty = "not set") => (s ? `${formatDate(s.start)} – ${formatDate(s.end)}` : empty);

/**
 * Progress as a Gantt chart: one row per stage with its tasks under it, on a shared day scale.
 * Bars are the planned dates, filled to the % done; the thin line under a bar is when work was actually recorded.
 * On phones the chart scrolls sideways with the names kept in view.
 */
export function GanttChart({ project, updates, onOpenTask }: { project: Project; updates: ProgressUpdate[]; onOpenTask: (stage: Stage, task: Task) => void }) {
  const [today] = useState(() => todayIso());
  const [collapsed, setCollapsed] = useState<Partial<Record<StageKey, boolean>>>({});
  const [zoom, setZoom] = useState<GanttZoom>("fit");
  /** Width of the timeline area on screen, for "Whole project". */
  const [available, setAvailable] = useState(0);
  const scrollRef = useRef<HTMLDivElement>(null);
  const labelRef = useRef<HTMLDivElement>(null);

  const range = useMemo(() => ganttRange(project.stages, updates, today), [project.stages, updates, today]);
  const days = range ? spanDays(range) : 0;
  const ppd = pxPerDay(zoom, days, available);
  const width = Math.round(days * ppd);
  const todayOffset = range ? daysBetween(range.start, today) : -1;
  const showToday = range !== null && todayOffset >= 0 && todayOffset < days;

  // Follow the screen width (rotating a phone, resizing the window).
  const hasRange = range !== null;
  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    // Room for the "% done" text after the last bar.
    const measure = () => setAvailable(Math.max(0, el.clientWidth - (labelRef.current?.offsetWidth ?? 0) - END_ROOM));
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [hasRange]);

  // Weeks and Days scroll sideways: open them with today in the middle.
  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    if (zoom === "fit" || !showToday) {
      el.scrollLeft = 0;
      return;
    }
    const label = labelRef.current?.offsetWidth ?? 0;
    el.scrollLeft = Math.max(0, todayOffset * ppd - (el.clientWidth - label) / 2);
  }, [zoom, showToday, todayOffset, ppd]);

  if (!range) {
    return (
      <div className="rounded-xl border border-dashed border-slate-300 bg-white p-6 text-center text-sm text-slate-600" data-testid="gantt-empty">
        The Gantt chart needs planned dates. Plan the stage dates, or give tasks a start and end date.
      </div>
    );
  }

  // Weekends shaded and a line at each Monday, drawn as a repeating background (cheap for long projects).
  const satOffset = (6 - weekday(range.start) + 7) % 7;
  const monOffset = (1 - weekday(range.start) + 7) % 7;
  const grid: React.CSSProperties =
    ppd >= 9
      ? {
          backgroundImage: `linear-gradient(to right, var(--color-slate-100) 0 1px, transparent 1px), linear-gradient(to right, rgb(248 250 252) 0 ${2 * ppd}px, transparent ${2 * ppd}px)`,
          backgroundSize: `${7 * ppd}px 100%, ${7 * ppd}px 100%`,
          backgroundPosition: `${monOffset * ppd}px 0, ${satOffset * ppd}px 0`,
        }
      : {};
  const months = monthBands(range);
  const ticks: { offset: number; label: string }[] = [];
  for (let i = 0; i < days; i++) {
    const iso = addDays(range.start, i);
    if (ppd >= 16 || (ppd >= 5 && weekday(iso) === 1)) ticks.push({ offset: i, label: String(Number(iso.slice(8))) });
  }

  const timeline = (children: React.ReactNode, rowClass: string) => (
    <div className={`relative shrink-0 ${rowClass}`} style={{ width, ...grid }}>
      {months.slice(1).map((m) => (
        <span key={m.key} aria-hidden className="absolute inset-y-0 w-px bg-slate-200" style={{ left: m.offset * ppd }} />
      ))}
      {showToday ? <span aria-hidden className="absolute inset-y-0 z-[1] w-0 border-l-2 border-dashed border-red-500/70" style={{ left: todayOffset * ppd + ppd / 2 }} /> : null}
      {children}
    </div>
  );

  const bar = (opts: { planned: Span | null; pct: number | null; tone: Tone; actual: Span | null; baseline?: Span | null; thick?: boolean; label: string; onClick?: () => void; title: string }) => {
    const p = opts.planned ? barDays(range, opts.planned.start, opts.planned.end) : null;
    const a = opts.actual ? barDays(range, opts.actual.start, opts.actual.end) : null;
    const b = opts.baseline ? barDays(range, opts.baseline.start, opts.baseline.end) : null;
    const tone = TONES[opts.tone];
    const h = opts.thick ? "h-4" : "h-3";
    const Bar = opts.onClick ? "button" : "div";
    return (
      <>
        {b ? (
          <span aria-hidden className="absolute top-1/2 -translate-y-[calc(50%+0.75rem)] h-1 rounded-full border border-dashed border-slate-400" style={{ left: b.offset * ppd, width: b.length * ppd }} />
        ) : null}
        {p ? (
          <Bar
            {...(opts.onClick ? { type: "button" as const, onClick: opts.onClick } : {})}
            title={opts.title}
            aria-label={opts.title}
            data-testid="gantt-bar"
            className={`absolute top-1/2 z-[2] -translate-y-1/2 overflow-hidden rounded-full ${h} ${tone.track} ${opts.onClick ? "cursor-pointer transition-[filter] hover:brightness-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-700" : ""}`}
            style={{ left: p.offset * ppd, width: Math.max(p.length * ppd, 6) }}
          >
            {opts.pct !== null && opts.pct > 0 ? <span className={`block h-full rounded-full ${tone.fill}`} style={{ width: `${Math.min(100, opts.pct)}%` }} /> : null}
          </Bar>
        ) : (
          <span className="absolute left-2 top-1/2 -translate-y-1/2 text-xs text-slate-400">No planned dates</span>
        )}
        {p ? (
          <span className="pointer-events-none absolute top-1/2 z-[2] -translate-y-1/2 pl-1.5 text-[11px] font-medium tabular-nums text-slate-600" style={{ left: (p.offset + p.length) * ppd }}>
            {opts.label}
          </span>
        ) : null}
        {a ? <span aria-hidden className="absolute z-[2] h-[3px] rounded-full bg-slate-900" style={{ left: a.offset * ppd, width: Math.max(a.length * ppd, 3), top: `calc(50% + ${opts.thick ? 0.75 : 0.625}rem)` }} /> : null}
      </>
    );
  };

  return (
    <div className="space-y-2" data-testid="gantt">
      <div className="flex justify-end">
        <div role="group" aria-label="Zoom" className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5 text-xs" data-testid="gantt-zoom">
          {ZOOMS.map((z) => (
            <button
              key={z.value}
              type="button"
              aria-pressed={zoom === z.value}
              onClick={() => setZoom(z.value)}
              className={`h-7 rounded-md px-2.5 font-medium transition-colors ${zoom === z.value ? "bg-slate-900 text-white" : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"}`}
            >
              {z.label}
            </button>
          ))}
        </div>
      </div>
      <div ref={scrollRef} className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-sm" role="region" aria-label="Progress Gantt chart" tabIndex={0}>
        <div className="min-w-full" style={{ width: "max-content", paddingRight: END_ROOM }}>
          {/* Header: months, then days (short projects) or Monday dates. */}
          <div className="flex border-b border-slate-200">
            <div ref={labelRef} className={`sticky left-0 z-20 flex shrink-0 items-end border-r border-slate-200 bg-white px-3 pb-1.5 text-xs font-medium text-slate-500 ${LABEL_COL}`}>
              Stage / task
            </div>
            <div className="relative h-12 shrink-0" style={{ width }}>
              {months.map((m) => (
                <span key={m.key} className="absolute top-0 h-6 truncate border-l border-slate-200 px-1.5 pt-1 text-xs font-medium text-slate-700 first:border-l-0" style={{ left: m.offset * ppd, width: m.length * ppd }}>
                  {m.length * ppd >= 64 ? m.label : m.length * ppd >= 26 ? m.label.split(" ")[0] : ""}
                </span>
              ))}
              {ticks.map((t) => (
                <span key={t.offset} className="absolute bottom-1 text-center text-[10px] tabular-nums text-slate-500" style={{ left: t.offset * ppd, width: ppd >= 16 ? ppd : undefined }}>
                  {t.label}
                </span>
              ))}
              {showToday ? (
                <span className="absolute bottom-0 z-[1] -translate-x-1/2 rounded-sm bg-red-600 px-1 text-[10px] font-medium leading-4 text-white" style={{ left: todayOffset * ppd + ppd / 2 }}>
                  Today
                </span>
              ) : null}
            </div>
          </div>

          {project.stages.map((s) => {
            const meta = stageMeta(s.key);
            const pct = stagePct(s);
            const open = !collapsed[s.key];
            const planned = s.plannedStart && s.plannedEnd ? { start: s.plannedStart, end: s.plannedEnd } : null;
            const baseline = s.baselineStart && s.baselineEnd && (s.baselineStart !== s.plannedStart || s.baselineEnd !== s.plannedEnd) ? { start: s.baselineStart, end: s.baselineEnd } : null;
            const actual = stageActual(s, updates, today);
            const tone: Tone = pct >= 99.999 ? "done" : stageBehind(s, today) ? "behind" : "normal";
            return (
              <div key={s.key} className={`border-b border-slate-100 last:border-b-0 ${s.notApplicable ? "opacity-50" : ""}`} data-testid={`gantt-stage-${s.key}`}>
                <div className="flex bg-slate-50/60">
                  <div className={`sticky left-0 z-20 shrink-0 border-r border-slate-200 bg-slate-50 ${LABEL_COL}`}>
                    <button
                      type="button"
                      onClick={() => setCollapsed((c) => ({ ...c, [s.key]: open }))}
                      aria-expanded={open}
                      disabled={!s.tasks.length}
                      className={`flex w-full items-center gap-1.5 px-2 text-left ${STAGE_ROW}`}
                    >
                      <Icon icon={ChevronDown} size={14} className={`shrink-0 text-slate-400 transition-transform ${open ? "" : "-rotate-90"} ${s.tasks.length ? "" : "invisible"}`} />
                      <Icon icon={STAGE_ICONS[s.key]} size={16} className="hidden shrink-0 text-slate-500 sm:block" />
                      <span className="line-clamp-2 min-w-0 flex-1 text-[13px] font-semibold leading-tight text-slate-900 sm:text-sm">{meta.label}</span>
                      <span className="shrink-0 text-xs font-semibold tabular-nums text-slate-700">{s.notApplicable ? "N/A" : pctText(pct)}</span>
                    </button>
                  </div>
                  {timeline(
                    s.notApplicable ? (
                      <span className="absolute left-2 top-1/2 -translate-y-1/2 text-xs text-slate-500">Not applicable</span>
                    ) : (
                      bar({
                        planned,
                        pct,
                        tone,
                        actual,
                        baseline,
                        thick: true,
                        label: pctText(pct),
                        title: `${meta.label}: ${pctText(pct)} done. Planned ${spanText(planned)}${baseline ? `, originally ${spanText(baseline)}` : ""}. Actual ${spanText(actual, "not started")}.`,
                      })
                    ),
                    STAGE_ROW,
                  )}
                </div>
                {open && !s.notApplicable
                  ? s.tasks.map((t) => {
                      const tp = taskPct(t);
                      const status = taskStatus(t);
                      const tPlanned = t.plannedStart && t.plannedEnd ? { start: t.plannedStart, end: t.plannedEnd } : null;
                      const tActual = taskActual(t, updates, today);
                      const tTone: Tone = status === "completed" ? "done" : status === "blocked" ? "blocked" : taskBehind(t, today) ? "behind" : "normal";
                      const open = () => onOpenTask(s, t);
                      const pctLabel = tp === null ? "Total not set" : pctText(tp);
                      return (
                        <div key={t.id} className="flex" data-testid="gantt-task">
                          <div className={`sticky left-0 z-20 shrink-0 border-r border-slate-200 bg-white ${LABEL_COL}`}>
                            <button type="button" onClick={open} className={`flex w-full items-center gap-2 pl-4 pr-2 text-left hover:bg-slate-50 sm:pl-9 ${TASK_ROW}`}>
                              <span className="line-clamp-2 min-w-0 flex-1 text-xs leading-tight text-slate-800 sm:text-sm">{t.name}</span>
                              <span className={`hidden shrink-0 text-[11px] tabular-nums sm:inline ${tTone === "behind" ? "font-semibold text-red-700" : tTone === "blocked" ? "font-semibold text-amber-700" : "text-slate-500"}`}>
                                {status === "blocked" ? "Blocked" : pctLabel}
                              </span>
                            </button>
                          </div>
                          {timeline(
                            bar({
                              planned: tPlanned,
                              pct: tp,
                              tone: tTone,
                              actual: tActual,
                              label: status === "blocked" ? "Blocked" : tTone === "behind" ? `${pctLabel} · behind` : pctLabel,
                              onClick: open,
                              title: `${t.name}: ${pctLabel}${status === "blocked" ? " (blocked)" : tTone === "behind" ? " (behind schedule)" : ""}. Planned ${spanText(tPlanned)}. Actual ${spanText(tActual, "not started")}.`,
                            }),
                            TASK_ROW,
                          )}
                        </div>
                      );
                    })
                  : null}
              </div>
            );
          })}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-slate-600">
        <span className="flex items-center gap-1.5">
          <span className="relative inline-block h-2.5 w-8 overflow-hidden rounded-full bg-slate-200">
            <span className="absolute inset-y-0 left-0 w-1/2 bg-red-700" />
          </span>
          Planned, filled to % done
        </span>
        <span className="flex items-center gap-1.5">
          <span className="inline-block h-2.5 w-5 rounded-full bg-emerald-600" /> Done
        </span>
        <span className="flex items-center gap-1.5">
          <span className="inline-block h-2.5 w-5 rounded-full bg-red-100 ring-1 ring-inset ring-red-300" /> Behind
        </span>
        <span className="flex items-center gap-1.5">
          <span className="inline-block h-2.5 w-5 rounded-full bg-amber-100 ring-1 ring-inset ring-amber-300" /> Blocked
        </span>
        <span className="flex items-center gap-1.5">
          <span className="inline-block h-[3px] w-6 rounded-full bg-slate-900" /> Actual work
        </span>
        <span className="flex items-center gap-1.5">
          <span className="inline-block h-1.5 w-6 rounded-full border border-dashed border-slate-400" /> Original plan
        </span>
        <span className="flex items-center gap-1.5">
          <span className="inline-block h-3 w-0 border-l-2 border-dashed border-red-500/70" /> Today
        </span>
      </div>
    </div>
  );
}
