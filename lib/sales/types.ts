import type { BuildingType, Client, DeclineReason, Enquiry, EnquiryStatus, LeadSource, SalesQuote, Scope } from "@/lib/crm/types";
import type { Period, PeriodKind } from "@/lib/overview/periods";

/* Sales dashboard view model. Money is in rupees before GST; null wherever the viewer may not see money. */

export interface SalesPerson {
  id: string;
  name: string;
}

export interface SalesInput {
  /** yyyy-mm-dd, local. */
  today: string;
  /** Epoch ms (follow-up rules work on it). */
  now: number;
  /** Admin: money figures. */
  money: boolean;
  enquiries: Enquiry[];
  clients: Client[];
  quotes: SalesQuote[];
  people: SalesPerson[];
  /** Company order target per month (rupees before GST), from Settings → Targets. */
  ordersPerMonth: number | null;
}

export interface SalesFilter {
  period: PeriodKind;
  /** "" = whole team, "unassigned", or an employee id. */
  owner: string;
}

export type TileUnit = "count" | "rupees" | "pct" | "hours";

export interface Tile {
  key: "received" | "sent" | "won" | "lost" | "winRate" | "pipeline" | "response" | "clients";
  label: string;
  value: number | null;
  unit: TileUnit;
  /** Same figure for the previous period (null: not comparable, e.g. "right now" tiles). */
  previous: number | null;
  /** Lower is better (response time, lost). */
  lowerIsBetter?: boolean;
  /** Second line, e.g. "₹1.2 Cr" under a count. */
  note: string;
  /** Target for the period (won value only). */
  target?: number | null;
  href: string;
}

export interface EnquiryRef {
  id: string;
  number: string;
  clientName: string;
  projectName: string;
  owner: string;
  detail: string;
}

export interface AttentionGroup {
  key: "not_contacted" | "followups" | "waiting_quote" | "no_reply" | "expiring" | "decision_passed" | "unassigned";
  tone: "bad" | "warn" | "info";
  title: string;
  hint: string;
  items: EnquiryRef[];
}

export interface Funnel {
  received: number;
  quoted: number;
  won: number;
  lost: number;
  open: number;
  /** Values of each step (null without money). */
  receivedValue: number | null;
  wonValue: number | null;
  /** Average days from enquiry to order, for orders won in the period. */
  avgDaysToOrder: number | null;
  /** Average days from enquiry to the first quotation sent, for enquiries first quoted in the period. */
  avgDaysToQuote: number | null;
}

export interface PipelineStage {
  key: "enquiry" | "ready" | "sent" | "revision" | "on_hold";
  label: string;
  statuses: EnquiryStatus[];
  count: number;
  value: number | null;
  /** In this stage for 30 days or more. */
  stuck: number;
}

export interface TrendMonth {
  month: string;
  label: string;
  received: number;
  won: number;
  wonValue: number | null;
}

export interface TeamRow {
  owner: string;
  name: string;
  open: number;
  received: number;
  sent: number;
  won: number;
  wonValue: number | null;
  lost: number;
  winRate: number | null;
  followUpsDue: number;
  avgResponseHours: number | null;
  avgDaysToQuote: number | null;
}

export interface SourceRow {
  source: LeadSource;
  received: number;
  won: number;
  lost: number;
  winRate: number | null;
  wonValue: number | null;
}

export interface LostReasonRow {
  reason: DeclineReason;
  count: number;
  value: number | null;
}

export interface MixRow<K extends string> {
  key: K | "";
  received: number;
  won: number;
  wonValue: number | null;
}

export interface NewClientRow {
  id: string;
  name: string;
  city: string;
  createdAt: string;
  createdBy: string;
  enquiries: number;
}

export interface TopClientRow {
  id: string;
  name: string;
  orders: number;
  value: number;
}

export interface ClosedRow extends EnquiryRef {
  outcome: "won" | "lost";
  date: string;
  value: number | null;
  /** Lost: the reason label key; won: the PO number. */
  extra: string;
}

export interface SalesBoard {
  today: string;
  period: Period;
  money: boolean;
  owner: string;
  attention: AttentionGroup[];
  tiles: Tile[];
  funnel: Funnel;
  pipeline: PipelineStage[];
  trend: TrendMonth[];
  team: TeamRow[];
  sources: SourceRow[];
  lostReasons: LostReasonRow[];
  competitors: { name: string; count: number }[];
  buildingTypes: MixRow<BuildingType>[];
  scopes: MixRow<Scope>[];
  /** Total area (sq ft) of orders won in the period, from the enquiry sizes. */
  areaWonSqft: number;
  newClients: NewClientRow[];
  ordersFromNew: number;
  ordersFromRepeat: number;
  /** Admin only (empty without money). */
  topClients: TopClientRow[];
  recent: ClosedRow[];
}
