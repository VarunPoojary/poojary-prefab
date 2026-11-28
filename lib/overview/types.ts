import type { DelayBreakdown, FactoryBoard, SiteBoard } from "@/lib/dashboards/types";
import type { DeclineReason, EnquiryStatus, LeadSource } from "@/lib/crm/types";
import type { Paise } from "@/lib/paise";
import type { Holding, InventoryItem } from "@/lib/inventory/types";
import type { ProjectStatus, StageKey } from "@/lib/projects/types";
import type { Period } from "./periods";

/* What the Overview shows. Money is in paise; every money field is null in the Company overview (no money). */

export type Tone = "bad" | "warn" | "info";

export interface AttentionItem {
  key: string;
  tone: Tone;
  count: number;
  title: string;
  detail: string;
  href: string;
}

export interface Kpi {
  key: "booked" | "collected" | "owed" | "orderBook" | "spent" | "salaries" | "steel" | "people";
  label: string;
  /** Money in paise, MT, or a count (see `unit`). */
  value: number;
  unit: "paise" | "mt" | "count";
  /** Same figure for the previous period (flow figures only). */
  previous: number | null;
  /** Target for the period (when set in Settings → Targets). */
  target: number | null;
  /** Small line under the value. */
  note: string;
  /** Part of the value to show in red (e.g. overdue part of what is owed). */
  alert?: { value: number; label: string };
  href: string;
}

export interface CashMonth {
  month: string;
  label: string;
  inPaise: Paise;
  outPaise: Paise;
  netPaise: Paise;
}

export interface AgeingBucket {
  key: "not_due" | "d30" | "d60" | "d90" | "d90plus";
  label: string;
  paise: Paise;
}

export interface ProfitRow {
  projectId: string;
  code: string;
  name: string;
  status: ProjectStatus;
  valuePaise: Paise;
  receivedPaise: Paise;
  pctBilled: number;
  pctComplete: number;
  /** Work is more than 15 points ahead of the money received. */
  billingLag: boolean;
  spentPaise: Paise;
  budgetPaise: Paise;
  pctBudgetUsed: number | null;
  overBudget: boolean;
  /** Revised basic value − spend so far. */
  marginPaise: Paise;
  plannedMarginPct: number | null;
  currentMarginPct: number | null;
  overduePaise: Paise;
}

export interface MoneySection {
  cash: CashMonth[];
  ageing: AgeingBucket[];
  topOverdue: { projectId: string; code: string; name: string; paise: Paise; days: number }[];
  profit: ProfitRow[];
  /** Completed projects of the current financial year. */
  closed: ProfitRow[];
}

export interface ProjectRow {
  projectId: string;
  code: string;
  name: string;
  clientName: string;
  projectManagerId: string;
  status: ProjectStatus;
  stage: StageKey | null;
  pct: number;
  plannedPct: number | null;
  plannedCompletion: string;
  forecast: string | null;
  /** Days past the planned completion (unfinished). */
  daysLate: number;
  /** Active projects: days the forecast at the current pace runs past the planned completion. */
  slipDays: number;
  behind: boolean;
  latestDelay: string;
}

export interface UpcomingItem {
  date: string;
  kind: "milestone" | "dispatch" | "handover";
  projectId: string;
  code: string;
  text: string;
  /** Milestones: amount still due (null in the no-money view). */
  paise: Paise | null;
}

export interface ProjectsSection {
  byStage: { stage: StageKey; count: number }[];
  onHold: number;
  active: number;
  rows: ProjectRow[];
  upcoming: UpcomingItem[];
  delays: DelayBreakdown[];
}

export interface SalesSection {
  pipeline: { key: "enquiry" | "quoted" | "revision" | "on_hold"; label: string; count: number; paise: Paise | null }[];
  received: number;
  won: { count: number; paise: Paise | null };
  lost: { count: number; paise: Paise | null };
  /** won ÷ (won + lost) in the period, %. */
  winRate: number | null;
  avgDaysToOrder: number | null;
  lostReasons: { reason: DeclineReason; count: number }[];
  sources: { source: LeadSource; enquiries: number; won: number; wonPaise: Paise | null }[];
  followUpsDue: number;
  waitingForQuote: number;
  statusCounts: Partial<Record<EnquiryStatus, number>>;
}

export interface PeopleSection {
  today: { present: number; half: number; absent: number; holiday: number; notLogged: number; casual: number };
  byPlace: { key: string; label: string; href: string; employees: number; casual: number }[];
  trend: { date: string; pct: number | null }[];
  payroll: { thisMonthNetPaise: Paise; lastMonthNetPaise: Paise; lastMonthPaidPaise: Paise; lastMonthBalancePaise: Paise; advancesOutstandingPaise: Paise } | null;
  headcount: number;
  byDepartment: { department: string; count: number }[];
  joined: number;
  left: number;
}

export interface StoresSection {
  low: { item: InventoryItem; qty: number }[];
  tools: (Holding & { itemName: string; unit: string; projectCode: string; projectName: string })[];
}

export interface Overview {
  today: string;
  period: Period;
  money: boolean;
  attention: AttentionItem[];
  kpis: Kpi[];
  moneySection: MoneySection | null;
  projects: ProjectsSection;
  factory: Pick<FactoryBoard, "summary" | "weekly" | "requiredMtPerWeek" | "processes">;
  sites: SiteBoard["summary"] & { unexplained: number };
  sales: SalesSection;
  people: PeopleSection;
  stores: StoresSection | null;
}
