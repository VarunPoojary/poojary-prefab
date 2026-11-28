"use client";

import { ArrowRight, Banknote, Boxes, Factory, Layers, Truck, Users, Handshake } from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";
import { useUserName } from "@/components/crm/ui";
import { DelayList, HBars, PlanBar, WeekBars } from "@/components/dashboards/parts";
import { Card } from "@/components/ui/fields";
import { Icon, type LucideIcon } from "@/components/ui/icons";
import { DECLINE_REASONS, LEAD_SOURCES } from "@/lib/crm/config";
import { PROCESS_LABELS } from "@/lib/dashboards/factory";
import type { Overview, ProfitRow } from "@/lib/overview/types";
import { formatDate } from "@/lib/format";
import { fmtQty } from "@/lib/inventory/rules";
import { formatPaise } from "@/lib/paise";
import { stageMeta } from "@/lib/projects/config";
import { useList } from "@/lib/settings/hooks";
import { AgeingBar, CashBars, MiniBars, shortPaise } from "./charts";

const pctText = (n: number | null) => (n === null ? "–" : `${Math.round(n)}%`);
const shortDate = (iso: string) => {
  const [, m, d] = iso.split("-").map(Number);
  return `${d}/${m}`;
};

function SectionTitle({ icon, title, href, linkText }: { icon: LucideIcon; title: string; href?: string; linkText?: string }) {
  return (
    <div className="mb-3 flex items-center justify-between gap-2">
      <h2 className="flex items-center gap-2 text-lg font-medium text-slate-900">
        <Icon icon={icon} className="text-slate-500" />
        {title}
      </h2>
      {href ? (
        <Link href={href} className="inline-flex items-center gap-1 text-sm font-medium text-slate-600 hover:text-slate-900 print:hidden">
          {linkText}
          <Icon icon={ArrowRight} size={14} />
        </Link>
      ) : null}
    </div>
  );
}

function Mini({ label, value, tone, note }: { label: string; value: React.ReactNode; tone?: "bad" | "warn"; note?: string }) {
  return (
    <div className="min-w-0">
      <div className="text-xs text-slate-500">{label}</div>
      <div className={`text-lg font-medium tabular-nums ${tone === "bad" ? "text-red-700" : tone === "warn" ? "text-amber-700" : "text-slate-900"}`}>{value}</div>
      {note ? <div className="text-xs text-slate-500">{note}</div> : null}
    </div>
  );
}

/* ---------- money ---------- */

type SortKey = "margin" | "lag" | "budget" | "overdue" | "value";

function ProfitTable({ rows }: { rows: ProfitRow[] }) {
  const [sort, setSort] = useState<SortKey>("overdue");
  const sorted = useMemo(() => {
    const by: Record<SortKey, (r: ProfitRow) => number> = {
      margin: (r) => r.currentMarginPct ?? 999,
      lag: (r) => -(r.pctComplete - r.pctBilled),
      budget: (r) => -(r.pctBudgetUsed ?? 0),
      overdue: (r) => -r.overduePaise,
      value: (r) => -r.valuePaise,
    };
    return [...rows].sort((a, b) => by[sort](a) - by[sort](b));
  }, [rows, sort]);
  const tot = rows.reduce(
    (a, r) => ({ value: a.value + r.valuePaise, received: a.received + r.receivedPaise, spent: a.spent + r.spentPaise, budget: a.budget + r.budgetPaise, margin: a.margin + r.marginPaise, overdue: a.overdue + r.overduePaise }),
    { value: 0, received: 0, spent: 0, budget: 0, margin: 0, overdue: 0 },
  );
  const th = (k: SortKey, label: string) => (
    <th className="py-2 pr-3 text-right font-medium">
      <button type="button" onClick={() => setSort(k)} className={`hover:text-slate-900 ${sort === k ? "text-slate-900 underline underline-offset-2" : ""}`}>
        {label}
      </button>
    </th>
  );
  if (!rows.length) return <p className="text-sm text-slate-500">No projects.</p>;
  return (
    <div className="-mx-4 overflow-x-auto px-4">
      <table className="w-full min-w-[760px] text-sm" data-testid="profit-table">
        <thead>
          <tr className="text-left text-xs text-slate-500">
            <th className="py-2 pr-3 font-medium">Project</th>
            {th("value", "Value")}
            <th className="py-2 pr-3 text-right font-medium">Received</th>
            {th("lag", "Done / billed")}
            {th("overdue", "Overdue")}
            {th("budget", "Spent / budget")}
            {th("margin", "Margin so far")}
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {sorted.map((r) => (
            <tr key={r.projectId}>
              <td className="py-2 pr-3">
                <Link href={`/projects/${r.projectId}/details#money`} className="hover:underline">
                  <span className="ref-code block text-xs text-slate-500">{r.code}</span>
                  <span className="block max-w-56 truncate text-slate-900">{r.name}</span>
                </Link>
              </td>
              <td className="py-2 pr-3 text-right tabular-nums">{shortPaise(r.valuePaise)}</td>
              <td className="py-2 pr-3 text-right tabular-nums">{shortPaise(r.receivedPaise)}</td>
              <td className={`py-2 pr-3 text-right tabular-nums ${r.billingLag ? "text-amber-700" : ""}`} title={r.billingLag ? "Work is well ahead of the money received – raise a bill" : undefined}>
                {pctText(r.pctComplete)} / {pctText(r.pctBilled)}
                {r.billingLag ? <span className="block text-xs">bill now</span> : null}
              </td>
              <td className={`py-2 pr-3 text-right tabular-nums ${r.overduePaise ? "font-medium text-red-700" : "text-slate-400"}`}>{r.overduePaise ? shortPaise(r.overduePaise) : "–"}</td>
              <td className={`py-2 pr-3 text-right tabular-nums ${r.overBudget ? "text-red-700" : ""}`}>
                {shortPaise(r.spentPaise)} <span className="text-slate-400">/ {r.budgetPaise ? shortPaise(r.budgetPaise) : "–"}</span>
                {r.pctBudgetUsed !== null ? <span className="block text-xs">{pctText(r.pctBudgetUsed)} used</span> : null}
              </td>
              <td className="py-2 text-right tabular-nums">
                <span className={r.marginPaise < 0 ? "text-red-700" : "text-slate-900"}>{shortPaise(r.marginPaise)}</span>
                <span className="block text-xs text-slate-500">
                  {pctText(r.currentMarginPct)}
                  {r.plannedMarginPct !== null ? ` · plan ${pctText(r.plannedMarginPct)}` : ""}
                </span>
              </td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr className="border-t border-slate-300 font-medium">
            <td className="py-2 pr-3">Total ({rows.length})</td>
            <td className="py-2 pr-3 text-right tabular-nums">{shortPaise(tot.value)}</td>
            <td className="py-2 pr-3 text-right tabular-nums">{shortPaise(tot.received)}</td>
            <td />
            <td className="py-2 pr-3 text-right tabular-nums text-red-700">{tot.overdue ? shortPaise(tot.overdue) : "–"}</td>
            <td className="py-2 pr-3 text-right tabular-nums">
              {shortPaise(tot.spent)} <span className="font-normal text-slate-400">/ {shortPaise(tot.budget)}</span>
            </td>
            <td className="py-2 text-right tabular-nums">{shortPaise(tot.margin)}</td>
          </tr>
        </tfoot>
      </table>
    </div>
  );
}

export function MoneySectionView({ m }: { m: NonNullable<Overview["moneySection"]> }) {
  const [closed, setClosed] = useState(false);
  return (
    <section aria-label="Money" className="print:break-before-page">
      <SectionTitle icon={Banknote} title="Money" href="/expenses" linkText="Expenses" />
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <Card title="Cash in and out" description="Last 12 months. Money in = payments received from clients; out = paid project expenses and salaries / advances given.">
          <CashBars months={m.cash} />
        </Card>
        <Card title="What clients owe on milestones" description="Unpaid milestone amounts by how late they are.">
          <AgeingBar buckets={m.ageing} />
          {m.topOverdue.length ? (
            <ul className="mt-4 divide-y divide-slate-100 text-sm">
              {m.topOverdue.map((o) => (
                <li key={o.projectId} className="flex items-center justify-between gap-3 py-2">
                  <Link href={`/projects/${o.projectId}/details#money`} className="min-w-0 hover:underline">
                    <span className="ref-code text-xs text-slate-500">{o.code}</span> <span className="text-slate-900">{o.name}</span>
                  </Link>
                  <span className="shrink-0 text-right tabular-nums">
                    <span className="font-medium text-red-700">{formatPaise(o.paise)}</span>
                    <span className="block text-xs text-slate-500">up to {o.days} days late</span>
                  </span>
                </li>
              ))}
            </ul>
          ) : null}
        </Card>
      </div>
      <Card
        title="Projects: money and margin"
        description="Value incl. GST. Margin so far = value before GST − accepted / paid expenses. 'Done / billed' compares work done with money received."
        actions={
          m.closed.length ? (
            <label className="flex items-center gap-2 text-xs text-slate-600 print:hidden">
              <input type="checkbox" className="h-4 w-4 accent-red-700" checked={closed} onChange={(e) => setClosed(e.target.checked)} />
              Show {m.closed.length} completed this FY
            </label>
          ) : null
        }
      >
        <ProfitTable rows={closed ? [...m.profit, ...m.closed] : m.profit} />
      </Card>
    </section>
  );
}

/* ---------- projects ---------- */

export function ProjectsSectionView({ p, money, today }: { p: Overview["projects"]; money: boolean; today: string }) {
  const userName = useUserName();
  const reasons = useList("delayReasons");
  const [all, setAll] = useState(false);
  const rows = all ? p.rows : p.rows.slice(0, 8);
  const kindIcon = { milestone: Banknote, dispatch: Truck, handover: Handshake } as const;
  return (
    <section aria-label="Projects" className="space-y-4 print:break-before-page">
      <SectionTitle icon={Layers} title="Projects and delivery" href="/projects" linkText="All projects" />
      <div className="grid grid-cols-3 gap-2 sm:grid-cols-7" data-testid="stage-strip">
        {p.byStage.map((s) => (
          <div key={s.stage} className="rounded-lg border border-slate-200 bg-white px-3 py-2">
            <div className="text-xs text-slate-500">{stageMeta(s.stage).short}</div>
            <div className="text-lg font-medium tabular-nums text-slate-900">{s.count}</div>
          </div>
        ))}
        <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2">
          <div className="text-xs text-slate-500">On hold</div>
          <div className="text-lg font-medium tabular-nums text-slate-900">{p.onHold}</div>
        </div>
      </div>
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <Card title="Open projects, most late first" description="Done vs planned % for today (the tick). Finish: planned → forecast at the current pace.">
          {rows.length ? (
            <ul className="divide-y divide-slate-100" data-testid="overview-projects">
              {rows.map((r) => (
                <li key={r.projectId} className="py-3 print:break-inside-avoid">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <Link href={`/projects/${r.projectId}/progress`} className="min-w-0 hover:underline">
                      <span className="ref-code text-xs text-slate-500">{r.code}</span> <span className="font-medium text-slate-900">{r.name}</span>
                    </Link>
                    <span className={`text-xs font-medium ${r.behind ? "text-red-700" : r.status === "on_hold" ? "text-slate-500" : "text-emerald-700"}`}>
                      {r.status === "on_hold" ? "On hold" : r.daysLate ? `${r.daysLate} days late` : r.behind ? (r.slipDays ? `Behind · forecast ${r.slipDays} days late` : "Behind") : r.slipDays ? `Forecast ${r.slipDays} days late` : "On track"}
                    </span>
                  </div>
                  <div className="mt-1 flex items-center gap-2">
                    <PlanBar pct={r.pct} planned={r.plannedPct} tone={r.behind ? "bad" : undefined} />
                    <span className="w-20 shrink-0 text-right text-xs tabular-nums text-slate-600">
                      {Math.round(r.pct)}% / {pctText(r.plannedPct)}
                    </span>
                  </div>
                  <div className="mt-1 text-xs text-slate-500">
                    {[r.clientName, r.stage ? stageMeta(r.stage).short : "", r.projectManagerId ? `PM ${userName(r.projectManagerId)}` : "", r.plannedCompletion ? `finish ${formatDate(r.plannedCompletion)}${r.forecast && r.forecast > r.plannedCompletion ? ` → ${formatDate(r.forecast)}` : ""}` : "", r.latestDelay ? `last delay: ${reasons.label(r.latestDelay)}` : ""]
                      .filter(Boolean)
                      .join(" · ")}
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-slate-500">No open projects.</p>
          )}
          {p.rows.length > 8 ? (
            <button type="button" onClick={() => setAll(!all)} className="mt-2 text-sm font-medium text-slate-600 hover:text-slate-900 print:hidden">
              {all ? "Show fewer" : `Show all ${p.rows.length}`}
            </button>
          ) : null}
        </Card>
        <div className="space-y-4">
          <Card title="Next 14 days" description={money ? "Payments due, dispatches and handovers." : "Dispatches and handovers."}>
            {p.upcoming.length ? (
              <ul className="divide-y divide-slate-100 text-sm">
                {p.upcoming.map((u, i) => (
                  <li key={`${u.projectId}-${u.kind}-${i}`} className="flex items-center gap-3 py-2">
                    <span className="w-10 shrink-0 text-xs tabular-nums text-slate-500">{u.date === today ? "Today" : shortDate(u.date)}</span>
                    <Icon icon={kindIcon[u.kind]} size={14} className="shrink-0 text-slate-500" />
                    <Link href={`/projects/${u.projectId}/${u.kind === "milestone" ? "details#money" : "progress"}`} className="min-w-0 flex-1 truncate hover:underline">
                      <span className="ref-code text-xs text-slate-500">{u.code}</span> {u.text}
                    </Link>
                    {u.paise !== null ? <span className="shrink-0 tabular-nums text-slate-900">{shortPaise(u.paise)}</span> : null}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-slate-500">Nothing due in the next two weeks.</p>
            )}
          </Card>
          <Card title="Why we are late" description="Last 90 days, by days lost.">
            <DelayList items={p.delays} emptyText="No delays recorded in the last 90 days." />
          </Card>
        </div>
      </div>
    </section>
  );
}

/* ---------- factory & sites ---------- */

export function FactorySitesSection({ f, s }: { f: Overview["factory"]; s: Overview["sites"] }) {
  return (
    <section aria-label="Factory and sites" className="space-y-4 print:break-inside-avoid">
      <SectionTitle icon={Factory} title="Factory and sites" href="/factory" linkText="Factory dashboard" />
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <Card title="Steel finished per week" description="Last 6 weeks; dashed line = needed for every dispatch date.">
          <WeekBars weeks={f.weekly.map((w, i) => ({ label: shortDate(w.weekStart), value: w.mt, current: i === f.weekly.length - 1 }))} required={f.requiredMtPerWeek || null} unit="MT" />
        </Card>
        <Card title="Where factory work is piling up" description="Pending quantity per process.">
          {f.processes.length ? (
            <HBars
              items={f.processes.map((p) => ({
                key: `${p.key}-${p.unit}`,
                label: PROCESS_LABELS[p.key],
                value: p.pending / Math.max(1e-9, ...f.processes.filter((x) => x.unit === p.unit).map((x) => x.pending)),
                display: `${p.pending.toLocaleString("en-IN", { maximumFractionDigits: 1 })} ${p.unit}`,
                note: `${p.projects} project${p.projects === 1 ? "" : "s"}${p.behind ? ` · ${p.behind} behind` : ""}`,
              }))}
            />
          ) : (
            <p className="text-sm text-slate-500">Nothing pending.</p>
          )}
        </Card>
        <Card title="Sites today" actions={<Link href="/sites" className="text-sm font-medium text-slate-600 hover:text-slate-900 print:hidden">Site dashboard</Link>}>
          <div className="grid grid-cols-2 gap-4">
            <Mini label="Factory projects" value={f.summary.projects} note={`${f.summary.behind} behind or blocked`} tone={f.summary.behind ? "bad" : undefined} />
            <Mini label="Steel to finish" value={`${f.summary.pendingMt.toLocaleString("en-IN", { maximumFractionDigits: 1 })} MT`} note={`needs ${f.requiredMtPerWeek.toLocaleString("en-IN", { maximumFractionDigits: 1 })} MT / week`} />
            <Mini label="Active sites" value={s.active} note={`${s.behind} behind`} tone={s.behind ? "bad" : undefined} />
            <Mini label="Not updated today" value={s.notUpdatedToday} tone={s.notUpdatedToday ? "warn" : undefined} note="attendance or progress" />
            <Mini label="People on sites" value={s.workersToday} note="staff + casual" />
            <Mini label="Late, no reason" value={s.unexplained} tone={s.unexplained ? "warn" : undefined} note="stages past their end" />
          </div>
        </Card>
      </div>
    </section>
  );
}

/* ---------- sales ---------- */

export function SalesSectionView({ s, money, period }: { s: Overview["sales"]; money: boolean; period: string }) {
  const max = Math.max(1, ...s.pipeline.map((p) => p.count));
  const reason = (v: string) => DECLINE_REASONS.find((r) => r.value === v)?.label ?? v;
  const source = (v: string) => LEAD_SOURCES.find((r) => r.value === v)?.label ?? v;
  return (
    <section aria-label="Sales" className="space-y-4 print:break-before-page">
      <SectionTitle icon={Handshake} title="Sales pipeline" href="/enquiries" linkText="Enquiries" />
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <Card title="Open enquiries" description={money ? "Count and latest quoted value (incl. GST)." : "By stage."}>
          <ul className="space-y-3" data-testid="pipeline">
            {s.pipeline.map((p) => (
              <li key={p.key}>
                <div className="flex justify-between text-sm">
                  <span className="text-slate-700">{p.label}</span>
                  <span className="tabular-nums text-slate-900">
                    {p.count}
                    {p.paise !== null && p.paise > 0 ? <span className="ml-2 text-slate-500">{shortPaise(p.paise)}</span> : null}
                  </span>
                </div>
                <div className="mt-1 h-2 w-full rounded-full bg-slate-100">
                  <div className="h-full rounded-full bg-slate-500" style={{ width: `${(p.count / max) * 100}%` }} />
                </div>
              </li>
            ))}
          </ul>
          <p className="mt-3 text-xs text-slate-500">
            {s.followUpsDue ? <span className="text-amber-700">{s.followUpsDue} follow-ups due</span> : "No follow-ups due"}
            {s.waitingForQuote ? ` · ${s.waitingForQuote} waiting over a week for a quotation` : ""}
          </p>
        </Card>
        <Card title={`Won and lost · ${period}`}>
          <div className="grid grid-cols-2 gap-4">
            <Mini label="Won" value={s.won.count} note={s.won.paise !== null ? shortPaise(s.won.paise) : undefined} />
            <Mini label="Lost" value={s.lost.count} note={s.lost.paise !== null ? shortPaise(s.lost.paise) : undefined} />
            <Mini label="Win rate" value={s.winRate === null ? "–" : `${s.winRate}%`} note="won ÷ (won + lost)" />
            <Mini label="Enquiry to order" value={s.avgDaysToOrder === null ? "–" : `${s.avgDaysToOrder} days`} note="average" />
          </div>
          <h4 className="mb-1 mt-4 text-xs font-medium text-slate-500">Why we lost</h4>
          {s.lostReasons.length ? (
            <ul className="space-y-1 text-sm">
              {s.lostReasons.map((r) => (
                <li key={r.reason} className="flex justify-between">
                  <span className="text-slate-700">{reason(r.reason)}</span>
                  <span className="tabular-nums text-slate-900">{r.count}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-slate-500">Nothing lost in this period.</p>
          )}
        </Card>
        <Card title={`Where enquiries come from · ${period}`} description={`${s.received} new enquir${s.received === 1 ? "y" : "ies"}.`}>
          {s.sources.length ? (
            <ul className="divide-y divide-slate-100 text-sm">
              {s.sources.map((x) => (
                <li key={x.source} className="flex items-center justify-between gap-3 py-1.5">
                  <span className="text-slate-700">{source(x.source)}</span>
                  <span className="tabular-nums text-slate-900">
                    {x.enquiries}
                    <span className="ml-2 text-xs text-slate-500">
                      {x.won} won{x.wonPaise ? ` · ${shortPaise(x.wonPaise)}` : ""}
                    </span>
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-slate-500">No enquiries in this period.</p>
          )}
        </Card>
      </div>
    </section>
  );
}

/* ---------- people ---------- */

export function PeopleSectionView({ p }: { p: Overview["people"] }) {
  const t = p.today;
  return (
    <section aria-label="People" className="space-y-4 print:break-inside-avoid">
      <SectionTitle icon={Users} title="People" href="/attendance" linkText="Attendance" />
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <Card title="Attendance today">
          <div className="grid grid-cols-3 gap-3">
            <Mini label="Present" value={t.present} note={t.half ? `+ ${t.half} half day` : undefined} />
            <Mini label="Absent" value={t.absent} tone={t.absent ? "warn" : undefined} />
            <Mini label="Not logged" value={t.notLogged} tone={t.notLogged ? "warn" : undefined} />
            <Mini label="Holiday / leave" value={t.holiday} />
            <Mini label="Casual workers" value={t.casual} />
          </div>
          {p.byPlace.length ? (
            <ul className="mt-4 divide-y divide-slate-100 text-sm">
              {p.byPlace.map((x) => (
                <li key={x.key} className="flex items-center justify-between gap-3 py-1.5">
                  <Link href={x.href} className="min-w-0 truncate text-slate-700 hover:underline">
                    {x.label}
                  </Link>
                  <span className="shrink-0 tabular-nums text-slate-900">
                    {x.employees}
                    {x.casual ? <span className="ml-1 text-xs text-slate-500">+ {x.casual} casual</span> : null}
                  </span>
                </li>
              ))}
            </ul>
          ) : null}
        </Card>
        <Card title="Staff present, last 30 days" description="% of staff marked present (half day = ½); amber below 80%.">
          <MiniBars days={p.trend} label="Percent of staff present each day for the last 30 days" />
          <div className="mt-4 grid grid-cols-3 gap-3">
            <Mini label="Headcount" value={p.headcount} />
            <Mini label="Joined" value={p.joined} note="this period" />
            <Mini label="Left" value={p.left} note="this period" />
          </div>
          <p className="mt-3 text-xs text-slate-500">{p.byDepartment.map((d) => `${d.department} ${d.count}`).join(" · ")}</p>
        </Card>
        {p.payroll ? (
          <Card title="Payroll" actions={<Link href="/payroll" className="text-sm font-medium text-slate-600 hover:text-slate-900 print:hidden">Payroll</Link>}>
            <div className="grid grid-cols-2 gap-4">
              <Mini label="This month (estimate)" value={shortPaise(p.payroll.thisMonthNetPaise)} note="net payable" />
              <Mini label="Last month" value={shortPaise(p.payroll.lastMonthNetPaise)} note={`paid ${shortPaise(p.payroll.lastMonthPaidPaise)}`} />
              <Mini label="Last month still due" value={shortPaise(p.payroll.lastMonthBalancePaise)} tone={p.payroll.lastMonthBalancePaise > 0 ? "bad" : undefined} />
              <Mini label="Advances outstanding" value={shortPaise(p.payroll.advancesOutstandingPaise)} note="to recover" />
            </div>
          </Card>
        ) : null}
      </div>
    </section>
  );
}

/* ---------- stores ---------- */

export function StoresSectionView({ s }: { s: NonNullable<Overview["stores"]> }) {
  return (
    <section aria-label="Stores" className="space-y-4 print:break-inside-avoid">
      <SectionTitle icon={Boxes} title="Stores" href="/inventory" linkText="Inventory" />
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Card title="Material below minimum">
          {s.low.length ? (
            <ul className="divide-y divide-slate-100 text-sm">
              {s.low.map((l) => (
                <li key={l.item.id} className="flex items-center justify-between gap-3 py-1.5">
                  <Link href={`/inventory?tab=variable&item=${l.item.id}`} className="min-w-0 truncate text-slate-700 hover:underline">
                    {l.item.name}
                    {l.item.spec ? <span className="text-slate-500"> · {l.item.spec}</span> : null}
                  </Link>
                  <span className="shrink-0 tabular-nums text-red-700">
                    {fmtQty(l.qty)} <span className="text-slate-500">/ min {fmtQty(l.item.minStock ?? 0)}</span>
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-slate-500">Every material is above its minimum.</p>
          )}
        </Card>
        <Card title="Tools to bring back">
          {s.tools.length ? (
            <ul className="divide-y divide-slate-100 text-sm">
              {s.tools.map((h, i) => (
                <li key={`${h.itemId}-${i}`} className="flex items-center justify-between gap-3 py-1.5">
                  <span className="min-w-0 truncate text-slate-700">
                    {h.itemName} <span className="text-slate-500">at {h.projectCode}</span>
                  </span>
                  <span className="shrink-0 text-right text-xs tabular-nums text-red-700">
                    {fmtQty(h.qty)} {h.unit} · {h.closedSite ? "project closed" : `due ${h.dueBack ? formatDate(h.dueBack) : "–"}`}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-slate-500">No tools overdue.</p>
          )}
        </Card>
      </div>
    </section>
  );
}
