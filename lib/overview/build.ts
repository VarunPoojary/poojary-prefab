/*
 * The Overview: the whole company on one page, from the modules' own records. Pure (no storage), unit-tested.
 * Money is worked in paise (projects keep rupees; expenses and payroll keep paise). With money = false (Company
 * overview for managers) every money figure is left out.
 */
import type { DashboardAttendance } from "@/lib/attendance/types";
import type { Enquiry, EnquirySummary } from "@/lib/crm/types";
import { DECLINE_REASONS } from "@/lib/crm/config";
import { currentDocSlots, delayBreakdown, projectPlannedPct, round1 } from "@/lib/dashboards/common";
import { buildFactoryBoard } from "@/lib/dashboards/factory";
import { buildSiteBoard } from "@/lib/dashboards/site";
import type { DirectoryEntry } from "@/lib/employees/types";
import { isSpend } from "@/lib/expenses/config";
import type { Expense } from "@/lib/expenses/types";
import { holdings, lowStock, storeQty, balances } from "@/lib/inventory/rules";
import type { InventoryData } from "@/lib/inventory/types";
import { rupeesToPaise, type Paise } from "@/lib/paise";
import type { CompanySummary, PayrollPayment } from "@/lib/payroll/types";
import { STAGES } from "@/lib/projects/config";
import { addDays, currentStage, daysBetween, daysLate, forecastCompletion, moneyTotals, normaliseBudget, projectBehind, projectPct, stagePct } from "@/lib/projects/rules";
import type { Delay, ListItem, ProgressUpdate, Project, StageKey, Task } from "@/lib/projects/types";
import type { QualitySummary } from "@/lib/quality/types";
import type { TargetSettings } from "@/lib/settings/types";
import { fyStart, inRange, lastTwelveMonths, monthOf, periodRange, type PeriodKind } from "./periods";
import type { AgeingBucket, AttentionItem, Kpi, MoneySection, Overview, PeopleSection, ProfitRow, ProjectRow, ProjectsSection, SalesSection, StoresSection, UpcomingItem } from "./types";

export interface OverviewInput {
  today: string;
  /** "HH:MM" now (site reminders). */
  clock: string;
  me: string;
  /** Admin: money figures. */
  money: boolean;
  projects: Project[];
  updates: ProgressUpdate[];
  delays: Delay[];
  clientNames: Record<string, string>;
  quality: Record<string, QualitySummary>;
  /** Admin only (null in the no-money view). */
  expenses: Expense[] | null;
  payrollPaid: Pick<PayrollPayment, "date" | "amountPaise" | "type">[] | null;
  payroll: { thisMonth: CompanySummary; lastMonth: CompanySummary; advancesOutstandingPaise: Paise } | null;
  enquiries: Enquiry[];
  enquirySummaries: EnquirySummary[];
  attendance: DashboardAttendance;
  directory: DirectoryEntry[];
  inventory: InventoryData | null;
  targets: TargetSettings;
  docTypes: ListItem[];
  /** Inventory unit / category labels. */
  unitLabel: (v: string) => string;
}

/** Work more than this many points ahead of the money received is flagged as a billing lag. */
export const BILLING_LAG_PTS = 15;
const DONE = 99.999;
const open = (p: Project) => p.status === "active" || p.status === "on_hold";
const isMt = (t: Task) => t.measure === "quantity" && t.unit.trim().toLowerCase() === "mt";
const pct = (a: number, b: number) => (b > 0 ? (a / b) * 100 : 0);
/** The date an order was booked: PO date, else the day the project was created. */
const orderDate = (p: Project) => p.poDate || p.createdAt.slice(0, 10);

/** Steel finished: MT through the factory processes, averaged over them (as on the Factory dashboard). */
function steelBetween(projects: Project[], updates: ProgressUpdate[], r: { from: string; to: string }) {
  const share = new Map<string, number>();
  for (const p of projects)
    for (const s of p.stages) {
      if (s.key !== "factory") continue;
      const mt = s.tasks.filter((t) => isMt(t) && t.total !== null);
      for (const t of mt) share.set(t.id, 1 / mt.length);
    }
  let mt = 0;
  for (const u of updates) if (u.stageKey === "factory" && inRange(u.workDate, r)) mt += u.quantity * (share.get(u.taskId) ?? 0);
  return round1(mt);
}

/** When an enquiry moved to a status (its last move there), from its history. */
function statusDate(e: Enquiry, status: "finalised" | "declined") {
  const ev = [...e.history].reverse().find((h) => h.to === status);
  return ev ? ev.at.slice(0, 10) : status === "finalised" && e.finalised?.poDate ? e.finalised.poDate : "";
}

const employedOnDay = (d: DirectoryEntry, date: string) => (!d.dateOfJoining || d.dateOfJoining <= date) && (!d.leavingDate || d.leavingDate >= date);

export function buildOverview(input: OverviewInput, kind: PeriodKind): Overview {
  const { today, money } = input;
  const period = periodRange(kind, today);
  const prev = period.previous;
  const projects = input.projects.filter((p) => p.status !== "cancelled");
  const live = projects.filter(open);
  const expenses = money ? (input.expenses ?? []) : [];
  const totals = new Map(projects.filter((p) => money && p.money).map((p) => [p.id, moneyTotals(p.money!, today)]));

  /* ---------- KPIs ---------- */
  const booked = (r: { from: string; to: string }) => projects.filter((p) => inRange(orderDate(p), r));
  const bookedPaise = (r: { from: string; to: string }) => booked(r).reduce((a, p) => a + (p.money ? rupeesToPaise(p.money.valueBasic) : 0), 0);
  const collected = (r: { from: string; to: string }) => projects.reduce((a, p) => a + (p.money?.payments ?? []).filter((x) => inRange(x.date, r)).reduce((s, x) => s + rupeesToPaise(x.amount), 0), 0);
  const spent = (r: { from: string; to: string }) => expenses.filter((e) => isSpend(e.status) && inRange(e.date, r)).reduce((a, e) => a + e.amountPaise, 0);
  let owed = 0;
  let overdue = 0;
  for (const [id, t] of totals) {
    const p = projects.find((x) => x.id === id)!;
    if (p.status === "cancelled") continue;
    owed += rupeesToPaise(Math.max(0, t.outstanding));
    for (const m of t.overdue) overdue += rupeesToPaise(Math.max(0, m.amount - (t.milestoneReceived[m.id] ?? 0)));
  }
  const pctOf = (p: Project) => projectPct(p.stages);
  const orderBook = live.reduce((a, p) => a + (p.money ? rupeesToPaise(((totals.get(p.id)?.revisedBasic ?? p.money.valueBasic) * (100 - pctOf(p))) / 100) : 0), 0);

  // People today
  const todays = input.attendance.records.filter((r) => r.date === today);
  const emp = todays.filter((r) => r.personKind === "employee");
  const working = emp.filter((r) => r.status === "present" || r.status === "half");
  const casualToday = todays.filter((r) => r.personKind === "casual" && (r.status === "present" || r.status === "half")).length;
  const staffToday = input.directory.filter((d) => d.active && employedOnDay(d, today));
  const notLogged = staffToday.filter((d) => !emp.some((r) => r.personId === d.id)).length;
  const t = input.targets;
  const target = (monthly: number | null, toUnit: (v: number) => number) => (monthly ? toUnit(monthly) * period.months : null);

  const kpis: Kpi[] = [];
  const steelNow = steelBetween(projects, input.updates, period);
  if (money) {
    const b = booked(period);
    kpis.push(
      { key: "booked", label: "Orders booked", value: bookedPaise(period), unit: "paise", previous: bookedPaise(prev), target: target(t.ordersPerMonth, rupeesToPaise), note: `${b.length} order${b.length === 1 ? "" : "s"} · ${period.label}`, href: "/projects" },
      { key: "collected", label: "Collected", value: collected(period), unit: "paise", previous: collected(prev), target: target(t.collectionsPerMonth, rupeesToPaise), note: period.label, href: "/projects" },
      { key: "owed", label: "Owed to us", value: owed, unit: "paise", previous: null, target: null, note: "today, all open projects", alert: overdue ? { value: overdue, label: "overdue" } : undefined, href: "/projects" },
      { key: "orderBook", label: "Order book", value: orderBook, unit: "paise", previous: null, target: null, note: `work still to do · ${live.length} projects`, href: "/projects" },
      { key: "spent", label: "Spent on projects", value: spent(period), unit: "paise", previous: spent(prev), target: null, note: `accepted + paid · ${period.label}`, href: "/expenses" },
    );
    if (input.payroll)
      kpis.push({
        key: "salaries",
        label: "Salaries this month",
        value: input.payroll.thisMonth.netPaise,
        unit: "paise",
        previous: input.payroll.lastMonth.netPaise,
        target: null,
        note: `last month ${input.payroll.lastMonth.balancePaise > 0 ? "has a balance due" : "fully paid"}`,
        alert: input.payroll.lastMonth.balancePaise > 0 ? { value: input.payroll.lastMonth.balancePaise, label: "last month unpaid" } : undefined,
        href: "/payroll",
      });
  } else {
    const b = booked(period);
    kpis.push(
      { key: "booked", label: "Orders booked", value: b.length, unit: "count", previous: booked(prev).length, target: null, note: period.label, href: "/projects" },
      { key: "orderBook", label: "Projects in hand", value: live.length, unit: "count", previous: null, target: null, note: `${live.filter((p) => p.status === "on_hold").length} on hold`, href: "/projects" },
    );
  }
  kpis.push(
    { key: "steel", label: "Steel finished", value: steelNow, unit: "mt", previous: steelBetween(projects, input.updates, prev), target: target(t.steelMtPerMonth, (v) => v), note: `MT through the factory · ${period.label}`, href: "/factory" },
    {
      key: "people",
      label: "People at work today",
      value: working.length + casualToday,
      unit: "count",
      previous: null,
      target: null,
      note: `${working.length} staff + ${casualToday} casual${notLogged ? ` · ${notLogged} not logged` : ""}`,
      href: "/attendance",
    },
  );

  /* ---------- boards reused from the dashboards ---------- */
  const factoryWorkers = working.filter((r) => r.location === "factory").length;
  const factoryBoard = buildFactoryBoard({ projects: live, updates: input.updates, delays: input.delays, clientNames: input.clientNames, factoryWorkersToday: factoryWorkers, today });
  const siteBoard = buildSiteBoard({ projects: live, updates: input.updates, delays: input.delays, clientNames: input.clientNames, quality: input.quality, attendance: input.attendance, today, clock: input.clock, me: input.me });

  /* ---------- projects ---------- */
  const latestDelay = (projectId: string) => input.delays.filter((d) => d.projectId === projectId).sort((a, b) => b.recordedAt.localeCompare(a.recordedAt))[0]?.reason ?? "";
  const rows: ProjectRow[] = live.map((p) => {
    const done = pctOf(p);
    const isActive = p.status === "active";
    // A forecast at the current pace means nothing while a project is on hold.
    const forecast = isActive ? forecastCompletion(p.startDate, done, today) : null;
    return {
      projectId: p.id,
      code: p.code,
      name: p.name,
      clientName: input.clientNames[p.clientId] ?? "",
      projectManagerId: p.projectManagerId,
      status: p.status,
      stage: currentStage(p.stages),
      pct: done,
      plannedPct: projectPlannedPct(p, today),
      plannedCompletion: p.plannedCompletion,
      forecast,
      daysLate: daysLate(p.plannedCompletion, done, today),
      slipDays: p.plannedCompletion && forecast && forecast > p.plannedCompletion ? daysBetween(p.plannedCompletion, forecast) : 0,
      behind: isActive && projectBehind(p, today),
      latestDelay: latestDelay(p.id),
    };
  });
  // Active first; then behind, most late (past the date, then forecast slip); on hold last.
  rows.sort((a, b) => Number(a.status === "on_hold") - Number(b.status === "on_hold") || Number(b.behind) - Number(a.behind) || b.daysLate - a.daysLate || b.slipDays - a.slipDays || a.code.localeCompare(b.code));
  const active = live.filter((p) => p.status === "active");
  const byStage = STAGES.map((s) => ({ stage: s.key as StageKey, count: active.filter((p) => currentStage(p.stages) === s.key).length }));

  const soon = addDays(today, 14);
  const upcoming: UpcomingItem[] = [];
  for (const p of live) {
    const tot = totals.get(p.id);
    if (money && p.money && tot)
      for (const m of p.money.milestones) {
        const due = m.amount - (tot.milestoneReceived[m.id] ?? 0);
        if (m.expectedDate && m.expectedDate >= today && m.expectedDate <= soon && due > 0)
          upcoming.push({ date: m.expectedDate, kind: "milestone", projectId: p.id, code: p.code, text: `${m.name} due from ${input.clientNames[p.clientId] ?? p.name}`, paise: rupeesToPaise(due) });
      }
    const tr = p.stages.find((s) => s.key === "transport");
    if (tr && !tr.notApplicable && tr.plannedStart >= today && tr.plannedStart <= soon && stagePct(tr) < DONE) upcoming.push({ date: tr.plannedStart, kind: "dispatch", projectId: p.id, code: p.code, text: `Dispatch starts – ${p.name}`, paise: null });
    const ho = p.stages.find((s) => s.key === "handover");
    const hoDate = (ho && !ho.notApplicable && ho.plannedEnd) || p.plannedCompletion;
    if (hoDate && hoDate >= today && hoDate <= soon && pctOf(p) < DONE) upcoming.push({ date: hoDate, kind: "handover", projectId: p.id, code: p.code, text: `Handover – ${p.name}`, paise: null });
  }
  upcoming.sort((a, b) => a.date.localeCompare(b.date));
  const projectsSection: ProjectsSection = {
    byStage,
    onHold: live.filter((p) => p.status === "on_hold").length,
    active: active.length,
    rows,
    upcoming,
    delays: delayBreakdown(live, input.delays, input.updates, STAGES.map((s) => s.key), addDays(today, -90), today),
  };

  /* ---------- money ---------- */
  let moneySection: MoneySection | null = null;
  if (money) {
    const months = lastTwelveMonths(today);
    const cash = months.map(({ month, label }) => {
      const inP = projects.reduce((a, p) => a + (p.money?.payments ?? []).filter((x) => monthOf(x.date) === month).reduce((s, x) => s + rupeesToPaise(x.amount), 0), 0);
      const outExp = expenses.filter((e) => e.status === "paid" && monthOf(e.payment?.date || e.date) === month).reduce((a, e) => a + e.amountPaise, 0);
      const outPay = (input.payrollPaid ?? []).filter((x) => monthOf(x.date) === month).reduce((a, x) => a + x.amountPaise, 0);
      return { month, label, inPaise: inP, outPaise: outExp + outPay, netPaise: inP - outExp - outPay };
    });
    const ageing: AgeingBucket[] = [
      { key: "not_due", label: "Not due yet", paise: 0 },
      { key: "d30", label: "1–30 days", paise: 0 },
      { key: "d60", label: "31–60 days", paise: 0 },
      { key: "d90", label: "61–90 days", paise: 0 },
      { key: "d90plus", label: "Over 90 days", paise: 0 },
    ];
    const overdueBy = new Map<string, { paise: number; days: number }>();
    for (const p of projects) {
      const tot = totals.get(p.id);
      if (!p.money || !tot) continue;
      for (const m of p.money.milestones) {
        const due = rupeesToPaise(Math.max(0, m.amount - (tot.milestoneReceived[m.id] ?? 0)));
        if (!due) continue;
        const days = m.expectedDate && m.expectedDate < today ? daysBetween(m.expectedDate, today) : 0;
        const b = days === 0 ? 0 : days <= 30 ? 1 : days <= 60 ? 2 : days <= 90 ? 3 : 4;
        ageing[b].paise += due;
        if (days > 0) {
          const o = overdueBy.get(p.id) ?? { paise: 0, days: 0 };
          overdueBy.set(p.id, { paise: o.paise + due, days: Math.max(o.days, days) });
        }
      }
    }
    const topOverdue = [...overdueBy]
      .map(([id, o]) => {
        const p = projects.find((x) => x.id === id)!;
        return { projectId: id, code: p.code, name: p.name, ...o };
      })
      .sort((a, b) => b.paise - a.paise)
      .slice(0, 5);
    const spendBy = new Map<string, number>();
    for (const e of expenses) if (isSpend(e.status)) spendBy.set(e.projectId, (spendBy.get(e.projectId) ?? 0) + e.amountPaise);
    const profitRow = (p: Project): ProfitRow | null => {
      const tot = totals.get(p.id);
      if (!p.money || !tot) return null;
      const value = rupeesToPaise(tot.revisedWithGst);
      const received = rupeesToPaise(tot.received);
      const spentP = spendBy.get(p.id) ?? 0;
      const budget = rupeesToPaise(Object.values(normaliseBudget(p.money.budget)).reduce((a, v) => a + (v ?? 0), 0));
      const basic = rupeesToPaise(tot.revisedBasic);
      const done = pctOf(p);
      const billed = pct(received, value);
      return {
        projectId: p.id,
        code: p.code,
        name: p.name,
        status: p.status,
        valuePaise: value,
        receivedPaise: received,
        pctBilled: billed,
        pctComplete: done,
        billingLag: done - billed > BILLING_LAG_PTS,
        spentPaise: spentP,
        budgetPaise: budget,
        pctBudgetUsed: budget ? pct(spentP, budget) : null,
        overBudget: budget > 0 && spentP > budget,
        marginPaise: basic - spentP,
        // No budget entered: no planned margin to compare with.
        plannedMarginPct: basic && budget ? pct(basic - budget, basic) : null,
        currentMarginPct: basic ? pct(basic - spentP, basic) : null,
        overduePaise: overdueBy.get(p.id)?.paise ?? 0,
      };
    };
    const fy = `${fyStart(...(today.split("-").map(Number) as [number, number]))}-04-01`;
    moneySection = {
      cash,
      ageing,
      topOverdue,
      profit: live.map(profitRow).filter((x): x is ProfitRow => !!x),
      closed: projects
        .filter((p) => p.status === "completed" && (p.actualCompletion || p.updatedAt.slice(0, 10)) >= fy)
        .map(profitRow)
        .filter((x): x is ProfitRow => !!x),
    };
  }

  /* ---------- sales ---------- */
  const summaries = new Map(input.enquirySummaries.map((s) => [s.id, s]));
  const valueOf = (id: string) => (money ? rupeesToPaise(summaries.get(id)?.latestValue ?? 0) : 0);
  const groups: SalesSection["pipeline"] = [
    { key: "enquiry", label: "New enquiry", count: 0, paise: money ? 0 : null },
    { key: "quoted", label: "Quotation sent", count: 0, paise: money ? 0 : null },
    { key: "revision", label: "Revision", count: 0, paise: money ? 0 : null },
    { key: "on_hold", label: "On hold", count: 0, paise: money ? 0 : null },
  ];
  const groupOf = (s: string) =>
    s === "enquiry" || s === "quotation_created" ? 0 : s === "quotation_sent" ? 1 : s === "revision_requested" || s === "revision_created" || s === "revision_sent" ? 2 : s === "on_hold" ? 3 : -1;
  const statusCounts: SalesSection["statusCounts"] = {};
  for (const e of input.enquiries) {
    statusCounts[e.status] = (statusCounts[e.status] ?? 0) + 1;
    const g = groupOf(e.status);
    if (g < 0) continue;
    groups[g].count += 1;
    if (money) groups[g].paise! += valueOf(e.id);
  }
  const wonList = input.enquiries.filter((e) => e.status === "finalised" && inRange(statusDate(e, "finalised"), period));
  const lostList = input.enquiries.filter((e) => e.status === "declined" && inRange(statusDate(e, "declined"), period));
  const projectByEnquiry = new Map(projects.filter((p) => p.enquiryId).map((p) => [p.enquiryId!, p]));
  const wonValue = (e: Enquiry) => {
    const p = projectByEnquiry.get(e.id);
    return p?.money ? rupeesToPaise(p.money.valueBasic) : valueOf(e.id);
  };
  const decided = wonList.length + lostList.length;
  const days = wonList.map((e) => daysBetween(e.enquiryDate, statusDate(e, "finalised"))).filter((d) => d >= 0);
  const reasons = new Map<string, number>();
  for (const e of lostList) if (e.declined) reasons.set(e.declined.reason, (reasons.get(e.declined.reason) ?? 0) + 1);
  const received = input.enquiries.filter((e) => inRange(e.enquiryDate, period));
  const sourceMap = new Map<string, { enquiries: number; won: number; wonPaise: number }>();
  for (const e of received) {
    const src = summaries.get(e.id)?.leadSource ?? e.leadSource;
    const v = sourceMap.get(src) ?? { enquiries: 0, won: 0, wonPaise: 0 };
    v.enquiries += 1;
    sourceMap.set(src, v);
  }
  for (const e of wonList) {
    const src = summaries.get(e.id)?.leadSource ?? e.leadSource;
    const v = sourceMap.get(src) ?? { enquiries: 0, won: 0, wonPaise: 0 };
    v.won += 1;
    v.wonPaise += wonValue(e);
    sourceMap.set(src, v);
  }
  const sales: SalesSection = {
    pipeline: groups,
    received: received.length,
    won: { count: wonList.length, paise: money ? wonList.reduce((a, e) => a + wonValue(e), 0) : null },
    lost: { count: lostList.length, paise: money ? lostList.reduce((a, e) => a + valueOf(e.id), 0) : null },
    winRate: decided ? Math.round((wonList.length / decided) * 100) : null,
    avgDaysToOrder: days.length ? Math.round(days.reduce((a, d) => a + d, 0) / days.length) : null,
    lostReasons: DECLINE_REASONS.map((r) => ({ reason: r.value, count: reasons.get(r.value) ?? 0 })).filter((r) => r.count),
    sources: [...sourceMap].map(([source, v]) => ({ source: source as SalesSection["sources"][number]["source"], ...v, wonPaise: money ? v.wonPaise : null })).sort((a, b) => b.enquiries - a.enquiries),
    followUpsDue: input.enquirySummaries.filter((s) => s.needsFollowUp).length,
    waitingForQuote: input.enquiries.filter((e) => e.status === "enquiry" && daysBetween(e.enquiryDate, today) > 7).length,
    statusCounts,
  };

  /* ---------- people ---------- */
  const places = new Map<string, { key: string; label: string; href: string; employees: number; casual: number }>();
  const placeOf = (r: (typeof todays)[number]) => {
    if (r.location === "site" && r.projectId) {
      const p = input.projects.find((x) => x.id === r.projectId);
      return { key: `site:${r.projectId}`, label: p ? `${p.code} · ${p.name}` : "Site", href: `/projects/${r.projectId}/attendance` };
    }
    return r.location === "factory" ? { key: "factory", label: "Factory", href: "/attendance" } : { key: "office", label: "Office", href: "/attendance" };
  };
  for (const r of todays) {
    if (r.status !== "present" && r.status !== "half") continue;
    if (!r.location) continue;
    const pl = placeOf(r);
    const v = places.get(pl.key) ?? { ...pl, employees: 0, casual: 0 };
    if (r.personKind === "employee") v.employees += 1;
    else v.casual += 1;
    places.set(pl.key, v);
  }
  const trend = Array.from({ length: 30 }, (_, i) => {
    const date = addDays(today, i - 29);
    const recs = input.attendance.records.filter((r) => r.date === date && r.personKind === "employee" && r.status !== "holiday");
    const p = recs.reduce((a, r) => a + (r.status === "present" ? 1 : r.status === "half" ? 0.5 : 0), 0);
    return { date, pct: recs.length ? Math.round((p / recs.length) * 100) : null };
  });
  const activeStaff = input.directory.filter((d) => d.active);
  const depts = new Map<string, number>();
  for (const d of activeStaff) depts.set(d.department || "Other", (depts.get(d.department || "Other") ?? 0) + 1);
  const people: PeopleSection = {
    today: {
      present: emp.filter((r) => r.status === "present").length,
      half: emp.filter((r) => r.status === "half").length,
      absent: emp.filter((r) => r.status === "absent").length,
      holiday: emp.filter((r) => r.status === "holiday").length,
      notLogged,
      casual: casualToday,
    },
    byPlace: [...places.values()].sort((a, b) => (a.key === "factory" ? -1 : b.key === "factory" ? 1 : a.key === "office" ? -1 : b.key === "office" ? 1 : a.label.localeCompare(b.label))),
    trend,
    payroll:
      money && input.payroll
        ? {
            thisMonthNetPaise: input.payroll.thisMonth.netPaise,
            lastMonthNetPaise: input.payroll.lastMonth.netPaise,
            lastMonthPaidPaise: input.payroll.lastMonth.paidPaise,
            lastMonthBalancePaise: input.payroll.lastMonth.balancePaise,
            advancesOutstandingPaise: input.payroll.advancesOutstandingPaise,
          }
        : null,
    headcount: activeStaff.length,
    byDepartment: [...depts].map(([department, count]) => ({ department, count })).sort((a, b) => b.count - a.count),
    joined: input.directory.filter((d) => inRange(d.dateOfJoining, period)).length,
    left: input.directory.filter((d) => inRange(d.leavingDate, period)).length,
  };

  /* ---------- stores ---------- */
  let stores: StoresSection | null = null;
  if (input.inventory) {
    const inv = input.inventory;
    const bal = balances(inv.txns);
    const status = new Map(inv.projects.map((p) => [p.id, p]));
    stores = {
      low: lowStock(inv.items, inv.txns).map((item) => ({ item, qty: storeQty(bal, item.id) })),
      tools: holdings(inv.txns, (id) => status.get(id)?.status, today)
        .filter((h) => h.place.kind === "site" && (h.overdue || h.closedSite))
        .map((h) => {
          const it = inv.items.find((i) => i.id === h.itemId);
          const p = h.place.kind === "site" ? status.get(h.place.projectId) : undefined;
          return { ...h, itemName: it?.name ?? "Item", unit: it ? input.unitLabel(it.unit) : "", projectCode: p?.code ?? "", projectName: p?.name ?? "" };
        }),
    };
  }

  /* ---------- needs attention ---------- */
  const attention: AttentionItem[] = [];
  const add = (a: AttentionItem) => a.count > 0 && attention.push(a);
  const fmt = (p: number) => `₹${Math.round(p / 100).toLocaleString("en-IN")}`;
  if (money) {
    const pend = expenses.filter((e) => e.status === "requested");
    const oldest = pend.map((e) => e.requestedAt).sort()[0];
    add({ key: "approvals", tone: "warn", count: pend.length, title: `Expense approval${pend.length === 1 ? "" : "s"} waiting`, detail: `${fmt(pend.reduce((a, e) => a + e.amountPaise, 0))}${oldest ? ` · oldest ${daysBetween(oldest.slice(0, 10), today)} days` : ""}`, href: "/expenses" });
    const od = moneySection?.topOverdue ?? [];
    const allOd = [...totals.values()].reduce((a, tt) => a + tt.overdue.length, 0);
    add({ key: "overdue", tone: "bad", count: allOd, title: `Payment milestone${allOd === 1 ? "" : "s"} overdue`, detail: `${fmt(overdue)}${od[0] ? ` · worst ${od[0].code}, ${od[0].days} days` : ""}`, href: od[0] ? `/projects/${od[0].projectId}/details#money` : "/projects" });
    if (input.payroll && input.payroll.lastMonth.balancePaise > 0 && Number(today.slice(8, 10)) >= 3)
      add({ key: "salaries", tone: "bad", count: 1, title: "Last month's salaries not fully paid", detail: `${fmt(input.payroll.lastMonth.balancePaise)} still due`, href: "/payroll" });
  }
  const behind = rows.filter((r) => r.behind);
  add({ key: "behind", tone: "bad", count: behind.length, title: `Project${behind.length === 1 ? "" : "s"} behind schedule`, detail: behind[0] ? `worst ${behind[0].code}${behind[0].daysLate ? `, ${behind[0].daysLate} days past its finish date` : behind[0].slipDays ? `, forecast ${behind[0].slipDays} days late` : ""}` : "", href: "/sites" });
  const blocked = live.flatMap((p) => p.stages.flatMap((s) => s.tasks.filter((tk) => tk.blocked && (tk.measure === "percent" ? tk.completed < 100 : tk.total === null || tk.completed < tk.total)).map((tk) => ({ p, s, tk }))));
  add({ key: "blocked", tone: "bad", count: blocked.length, title: `Blocked task${blocked.length === 1 ? "" : "s"}`, detail: blocked[0] ? `${blocked[0].p.code}: ${blocked[0].tk.name} – ${blocked[0].tk.blocked!.reason}` : "", href: blocked.every((b) => b.s.key === "factory") ? "/factory?tab=tasks" : "/sites" });
  add({ key: "unexplained", tone: "warn", count: siteBoard.unexplained.length, title: "Late stages without a delay reason", detail: siteBoard.unexplained.slice(0, 2).map((u) => `${u.code} ${u.stageKey}`).join(", "), href: "/sites" });
  // One project opens directly (Admin only: others may not be on its team), several open the Site dashboard.
  const quality = live.map((p) => ({ p, q: input.quality[p.id] })).filter((x) => x.q);
  const qualityHref = (list: { p: Project }[], view: string) => (money && list.length === 1 ? `/projects/${list[0].p.id}/quality${view}` : "/sites");
  const codes = (list: { p: Project }[]) => list.slice(0, 3).map((x) => x.p.code).join(", ");
  const urgent = quality.filter((x) => x.q.high);
  const highSnags = urgent.reduce((n, x) => n + x.q.high, 0);
  add({ key: "snags", tone: "bad", count: highSnags, title: `High-priority snag${highSnags === 1 ? "" : "s"} open`, detail: codes(urgent), href: qualityHref(urgent, "") });
  const held = quality.filter((x) => x.q.blocking);
  add({ key: "gate", tone: "warn", count: held.length, title: `Handover${held.length === 1 ? "" : "s"} blocked by the quality gate`, detail: codes(held), href: qualityHref(held, "?view=handover") });
  add({ key: "not_updated", tone: "warn", count: siteBoard.summary.notUpdatedToday, title: "Sites not updated today", detail: "attendance or progress missing", href: "/sites" });
  add({ key: "followups", tone: "warn", count: sales.followUpsDue, title: `Enquiry follow-up${sales.followUpsDue === 1 ? "" : "s"} due`, detail: sales.waitingForQuote ? `${sales.waitingForQuote} waiting over a week for a quotation` : "", href: "/enquiries?followUp=1" });
  if (stores) {
    add({ key: "low_stock", tone: "warn", count: stores.low.length, title: "Material below minimum", detail: stores.low.slice(0, 3).map((l) => l.item.name).join(", "), href: "/inventory?tab=variable" });
    add({ key: "tools", tone: "warn", count: stores.tools.length, title: "Tools overdue at sites", detail: stores.tools.slice(0, 2).map((h) => `${h.itemName} at ${h.projectCode}`).join(", "), href: "/inventory?tab=permanent" });
  }
  const required = input.docTypes.filter((d) => d.required && !d.archived);
  const missingDocs = live.filter((p) => required.some((r) => !currentDocSlots(p).includes(r.value)));
  add({ key: "documents", tone: "info", count: missingDocs.length, title: `Project${missingDocs.length === 1 ? "" : "s"} missing required documents`, detail: missingDocs.slice(0, 3).map((p) => p.code).join(", "), href: "/design" });
  const order: Record<string, number> = { bad: 0, warn: 1, info: 2 };
  attention.sort((a, b) => order[a.tone] - order[b.tone]);

  return {
    today,
    period,
    money,
    attention,
    kpis,
    moneySection,
    projects: projectsSection,
    factory: { summary: factoryBoard.summary, weekly: factoryBoard.weekly, requiredMtPerWeek: factoryBoard.requiredMtPerWeek, processes: factoryBoard.processes },
    sites: { ...siteBoard.summary, unexplained: siteBoard.unexplained.length },
    sales,
    people,
    stores,
  };
}
