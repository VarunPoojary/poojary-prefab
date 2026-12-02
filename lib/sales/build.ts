/*
 * The Sales dashboard: enquiries, quotations, orders won and lost, clients and the team, from the CRM's own
 * records. Pure (no storage), unit-tested. Values are rupees before GST (the accepted quotation for orders, the
 * latest revision otherwise), so they match project order values.
 *
 * Who gets the credit: enquiries received, the pipeline and the reminders follow the current owner; quotations
 * sent and orders won or lost go to whoever owned the enquiry on that day (from its owner-change log).
 */
import { BUILDING_TYPES, DECLINE_REASONS, LEAD_SOURCES, SCOPES, isClosed } from "@/lib/crm/config";
import { followUpState, ownerAt, receivedAt, responseHours, statusDates, statusReachedOn } from "@/lib/crm/rules";
import type { BuildingType, Client, Enquiry, EnquiryStatus, LeadSource, SalesQuote, Scope } from "@/lib/crm/types";
import { formatDate } from "@/lib/format";
import { inRange, lastTwelveMonths, periodRange } from "@/lib/overview/periods";
import { addDays, daysBetween } from "@/lib/projects/rules";
import type {
  AttentionGroup,
  ClosedRow,
  EnquiryRef,
  MixRow,
  PipelineStage,
  SalesBoard,
  SalesFilter,
  SalesInput,
  SourceRow,
  TeamRow,
  Tile,
} from "./types";

type Range = { from: string; to: string };

const SENT: EnquiryStatus[] = ["quotation_sent", "revision_sent"];
/** Days in one pipeline stage before an enquiry counts as stuck. */
export const STUCK_DAYS = 30;
/** Days with status Enquiry before it shows as waiting for a quotation. */
export const QUOTE_WAIT_DAYS = 3;
/** Days after sending with no answer before it shows as "no reply". */
export const NO_REPLY_DAYS = 7;
/** Hours without a first contact before a new enquiry is flagged. */
export const CONTACT_HOURS = 24;
const SQFT_PER_M2 = 10.7639;

const avg = (xs: number[]) => (xs.length ? Math.round((xs.reduce((a, b) => a + b, 0) / xs.length) * 10) / 10 : null);
const rate = (won: number, lost: number) => (won + lost ? Math.round((won / (won + lost)) * 100) : null);
const sum = (xs: (number | null)[]) => xs.reduce<number>((a, b) => a + (b ?? 0), 0);

export function buildSalesBoard(input: SalesInput, filter: SalesFilter): SalesBoard {
  const { today, now, money, enquiries } = input;
  const period = periodRange(filter.period, today);
  const prev = period.previous;
  const clients = new Map(input.clients.map((c) => [c.id, c]));
  const names = new Map(input.people.map((p) => [p.id, p.name]));
  const nameOf = (id: string) => (id ? (names.get(id) ?? "Former employee") : "Unassigned");
  const m = (v: number | null) => (money ? v : null);

  /* ---------- per-enquiry facts ---------- */
  const quotesBy = new Map<string, SalesQuote[]>();
  for (const q of input.quotes) quotesBy.set(q.enquiryId, [...(quotesBy.get(q.enquiryId) ?? []), q]);
  for (const list of quotesBy.values()) list.sort((a, b) => a.enquiryRevision - b.enquiryRevision);
  const latestFinal = (e: Enquiry) => [...(quotesBy.get(e.id) ?? [])].reverse().find((q) => q.status === "final");
  /** Before GST: the accepted quotation once won, otherwise the latest revision. */
  const valueOf = (e: Enquiry): number | null => {
    const list = quotesBy.get(e.id) ?? [];
    const accepted = e.finalised ? list.find((q) => q.id === e.finalised!.quotationId) : undefined;
    return (accepted ?? list.at(-1))?.basic ?? null;
  };
  const wonOn = (e: Enquiry) => (e.status === "finalised" ? statusReachedOn(e, "finalised") || e.finalised?.poDate || "" : "");
  const lostOn = (e: Enquiry) => (e.status === "declined" ? statusReachedOn(e, "declined") : "");
  const sentOn = (e: Enquiry) => statusDates(e, SENT);
  const source = (e: Enquiry): LeadSource => e.leadSource || clients.get(e.clientId)?.leadSource || "other";
  const matches = (owner: string, id: string) => owner === "" || (owner === "unassigned" ? id === "" : id === owner);
  const ref = (e: Enquiry, detail: string): EnquiryRef => ({
    id: e.id,
    number: e.number,
    clientName: clients.get(e.clientId)?.name ?? "",
    projectName: e.projectName,
    owner: e.assignedTo,
    detail,
  });
  const openNow = enquiries.filter((e) => !isClosed(e.status));

  /** The figures for one owner ("" = everyone) over a date range. */
  const calc = (owner: string, r: Range) => {
    const received = enquiries.filter((e) => inRange(e.enquiryDate, r) && matches(owner, e.assignedTo));
    const sentEvents = enquiries.flatMap((e) => sentOn(e).filter((d) => inRange(d, r) && matches(owner, ownerAt(e, d))).map((d) => ({ e, d })));
    const won = enquiries.filter((e) => inRange(wonOn(e), r) && matches(owner, ownerAt(e, wonOn(e))));
    const lost = enquiries.filter((e) => inRange(lostOn(e), r) && matches(owner, ownerAt(e, lostOn(e))));
    const responses = received.map(responseHours).filter((h): h is number => h !== null);
    const firstQuoted = enquiries.filter((e) => {
      const first = sentOn(e)[0];
      return !!first && inRange(first, r) && matches(owner, ownerAt(e, first));
    });
    const newClients = input.clients.filter((c) => inRange(c.createdAt.slice(0, 10), r) && (owner === "" || c.createdBy === owner));
    return {
      received,
      sent: sentEvents.length,
      sentEnquiries: new Set(sentEvents.map((s) => s.e.id)).size,
      won,
      wonValue: sum(won.map(valueOf)),
      lost,
      lostValue: sum(lost.map(valueOf)),
      winRate: rate(won.length, lost.length),
      avgResponseHours: avg(responses),
      contacted: responses.length,
      avgDaysToOrder: avg(won.map((e) => daysBetween(e.enquiryDate, wonOn(e))).filter((d) => d >= 0)),
      avgDaysToQuote: avg(firstQuoted.map((e) => daysBetween(e.enquiryDate, sentOn(e)[0])).filter((d) => d >= 0)),
      newClients,
    };
  };
  const owner = filter.owner;
  const cur = calc(owner, period);
  const old = calc(owner, prev);
  const mine = openNow.filter((e) => matches(owner, e.assignedTo));

  /* ---------- tiles ---------- */
  const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;
  const enquiriesHref = (extra = "") => `/enquiries${owner && owner !== "unassigned" ? `?assignedTo=${owner}${extra ? `&${extra}` : ""}` : extra ? `?${extra}` : ""}`;
  const tiles: Tile[] = [
    { key: "received", label: "Enquiries received", value: cur.received.length, unit: "count", previous: old.received.length, note: `${plural(cur.received.filter((e) => sentOn(e).length || e.status === "finalised").length, "quotation")} sent so far`, href: enquiriesHref() },
    { key: "sent", label: "Quotations sent", value: cur.sent, unit: "count", previous: old.sent, note: `for ${cur.sentEnquiries} ${cur.sentEnquiries === 1 ? "enquiry" : "enquiries"}`, href: enquiriesHref(`status=${SENT.join(",")}`) },
    money
      ? { key: "won", label: "Orders won", value: cur.wonValue, unit: "rupees", previous: old.wonValue, note: plural(cur.won.length, "order"), target: input.ordersPerMonth ? input.ordersPerMonth * period.months : null, href: enquiriesHref("status=finalised") }
      : { key: "won", label: "Orders won", value: cur.won.length, unit: "count", previous: old.won.length, note: "", href: enquiriesHref("status=finalised") },
    { key: "lost", label: "Lost", value: cur.lost.length, unit: "count", previous: old.lost.length, lowerIsBetter: true, note: money && cur.lost.length ? `₹ value ${formatShort(cur.lostValue)}` : "", href: enquiriesHref("status=declined") },
    { key: "winRate", label: "Win rate", value: cur.winRate, unit: "pct", previous: old.winRate, note: `${cur.won.length} won of ${cur.won.length + cur.lost.length} decided`, href: enquiriesHref("status=finalised,declined") },
    { key: "pipeline", label: "Open pipeline", value: mine.length, unit: "count", previous: null, note: money ? `${formatShort(sum(mine.map(valueOf)))} quoted · right now` : "right now", href: enquiriesHref(`status=${openNow.length ? [...new Set(openNow.map((e) => e.status))].join(",") : ""}`) },
    { key: "response", label: "Avg first response", value: cur.avgResponseHours, unit: "hours", previous: old.avgResponseHours, lowerIsBetter: true, note: `${cur.contacted} of ${cur.received.length} with times recorded`, href: enquiriesHref() },
    { key: "clients", label: "New clients", value: cur.newClients.length, unit: "count", previous: old.newClients.length, note: owner ? "added by this person" : "added", href: "/clients" },
  ];

  /* ---------- needs attention (open enquiries, current owner) ---------- */
  const hoursSince = (localIso: string) => (now - new Date(localIso).getTime()) / 3_600_000;
  const lastStatusDay = (e: Enquiry) => [...e.history].reverse().find((h) => h.type === "status" || h.type === "reopened")?.at.slice(0, 10) ?? e.createdAt.slice(0, 10);
  const soon = addDays(today, 7);
  const groups: AttentionGroup[] = [
    {
      key: "not_contacted",
      tone: "bad",
      title: "New enquiries not contacted",
      hint: `No first call or reply recorded within ${CONTACT_HOURS} hours`,
      items: mine
        // Only enquiries saved with a received time: older records never had the first-contact field.
        .filter((e) => e.status === "enquiry" && e.receivedTime && !e.firstContactAt && hoursSince(receivedAt(e)) >= CONTACT_HOURS)
        .map((e) => {
          const days = Math.floor(hoursSince(receivedAt(e)) / 24);
          return ref(e, days < 1 ? "came in yesterday" : `came in ${days} day${days === 1 ? "" : "s"} ago`);
        }),
    },
    {
      key: "expiring",
      tone: "bad",
      title: "Quotations expired or expiring",
      hint: "The client's offer runs out within 7 days; re-quote or follow up",
      items: mine
        .map((e) => ({ e, q: latestFinal(e) }))
        .filter(({ e, q }) => q?.validUntil && q.validUntil <= soon && e.status !== "enquiry")
        .sort((a, b) => a.q!.validUntil!.localeCompare(b.q!.validUntil!))
        .map(({ e, q }) => ref(e, q!.validUntil! < today ? `expired ${formatDate(q!.validUntil)}` : q!.validUntil === today ? "expires today" : `expires ${formatDate(q!.validUntil)}`)),
    },
    {
      key: "followups",
      tone: "warn",
      title: "Follow-ups due",
      hint: "No update for a week, or the on-hold follow-up date has come",
      items: mine.map((e) => ({ e, f: followUpState(e, now) })).filter((x) => x.f.due).map(({ e, f }) => ref(e, f.reason)),
    },
    {
      key: "waiting_quote",
      tone: "warn",
      title: "Waiting for a quotation",
      hint: `${QUOTE_WAIT_DAYS}+ days since the enquiry, no quotation yet`,
      items: mine
        .filter((e) => e.status === "enquiry" && daysBetween(e.enquiryDate, today) >= QUOTE_WAIT_DAYS)
        .sort((a, b) => a.enquiryDate.localeCompare(b.enquiryDate))
        .map((e) => ref(e, `${daysBetween(e.enquiryDate, today)} days`)),
    },
    {
      key: "no_reply",
      tone: "warn",
      title: "Quotation sent, no reply",
      hint: `Sent ${NO_REPLY_DAYS}+ days ago and still waiting`,
      items: mine
        .filter((e) => SENT.includes(e.status) && daysBetween(lastStatusDay(e), today) >= NO_REPLY_DAYS)
        .sort((a, b) => lastStatusDay(a).localeCompare(lastStatusDay(b)))
        .map((e) => ref(e, `sent ${daysBetween(lastStatusDay(e), today)} days ago`)),
    },
    {
      key: "decision_passed",
      tone: "warn",
      title: "Decision date passed",
      hint: "The client's expected decision date has gone by",
      items: mine.filter((e) => e.expectedDecisionDate && e.expectedDecisionDate < today).map((e) => ref(e, `expected ${formatDate(e.expectedDecisionDate)}`)),
    },
    {
      key: "unassigned",
      tone: "info",
      title: "Unassigned enquiries",
      hint: "Nobody gets the reminders for these",
      items: owner === "" || owner === "unassigned" ? openNow.filter((e) => !e.assignedTo).map((e) => ref(e, e.status === "enquiry" ? "new" : "")) : [],
    },
  ];
  const attention = groups.filter((g) => g.items.length);

  /* ---------- funnel (enquiries received in the period) ---------- */
  const quoted = cur.received.filter((e) => sentOn(e).length || e.status === "finalised");
  const funnel = {
    received: cur.received.length,
    quoted: quoted.length,
    won: cur.received.filter((e) => e.status === "finalised").length,
    lost: cur.received.filter((e) => e.status === "declined").length,
    open: cur.received.filter((e) => !isClosed(e.status)).length,
    receivedValue: m(sum(quoted.map(valueOf))),
    wonValue: m(sum(cur.received.filter((e) => e.status === "finalised").map(valueOf))),
    avgDaysToOrder: cur.avgDaysToOrder,
    avgDaysToQuote: cur.avgDaysToQuote,
  };

  /* ---------- pipeline (right now) ---------- */
  const stageDefs: Pick<PipelineStage, "key" | "label" | "statuses">[] = [
    { key: "enquiry", label: "New enquiry", statuses: ["enquiry"] },
    { key: "ready", label: "Quotation ready", statuses: ["quotation_created", "revision_created"] },
    { key: "sent", label: "Quotation sent", statuses: SENT },
    { key: "revision", label: "Revision asked", statuses: ["revision_requested"] },
    { key: "on_hold", label: "On hold", statuses: ["on_hold"] },
  ];
  const pipeline: PipelineStage[] = stageDefs.map((s) => {
    const list = mine.filter((e) => s.statuses.includes(e.status));
    return { ...s, count: list.length, value: m(sum(list.map(valueOf))), stuck: list.filter((e) => daysBetween(lastStatusDay(e), today) >= STUCK_DAYS).length };
  });

  /* ---------- 12-month trend ---------- */
  const trend = lastTwelveMonths(today).map(({ month, label }) => {
    const r = { from: `${month}-01`, to: `${month}-31` };
    const c = calc(owner, r);
    return { month, label, received: c.received.length, won: c.won.length, wonValue: m(c.wonValue) };
  });

  /* ---------- team ---------- */
  const owners = new Set<string>();
  for (const e of enquiries) {
    owners.add(e.assignedTo);
    for (const d of [wonOn(e), lostOn(e), ...sentOn(e)]) if (inRange(d, period)) owners.add(ownerAt(e, d));
  }
  const team: TeamRow[] = [...owners]
    .map((id) => {
      const c = calc(id || "unassigned", period);
      const open = openNow.filter((e) => e.assignedTo === id);
      return {
        owner: id,
        name: nameOf(id),
        open: open.length,
        received: c.received.length,
        sent: c.sent,
        won: c.won.length,
        wonValue: m(c.wonValue),
        lost: c.lost.length,
        winRate: c.winRate,
        followUpsDue: open.filter((e) => followUpState(e, now).due).length,
        avgResponseHours: c.avgResponseHours,
        avgDaysToQuote: c.avgDaysToQuote,
      };
    })
    .filter((r) => r.open || r.received || r.sent || r.won || r.lost)
    // People first (by orders won, then open work); "Unassigned" last.
    .sort((a, b) => Number(!a.owner) - Number(!b.owner) || b.won - a.won || b.open - a.open || a.name.localeCompare(b.name));

  /* ---------- sources, lost reasons, what we sell ---------- */
  const sources: SourceRow[] = LEAD_SOURCES.map(({ value }) => {
    const won = cur.won.filter((e) => source(e) === value);
    const lost = cur.lost.filter((e) => source(e) === value);
    return { source: value, received: cur.received.filter((e) => source(e) === value).length, won: won.length, lost: lost.length, winRate: rate(won.length, lost.length), wonValue: m(sum(won.map(valueOf))) };
  })
    .filter((s) => s.received || s.won || s.lost)
    .sort((a, b) => b.received - a.received || b.won - a.won);

  const lostReasons = DECLINE_REASONS.map(({ value }) => {
    const list = cur.lost.filter((e) => e.declined?.reason === value);
    return { reason: value, count: list.length, value: m(sum(list.map(valueOf))) };
  })
    .filter((r) => r.count)
    .sort((a, b) => b.count - a.count);
  const comp = new Map<string, { name: string; count: number }>();
  for (const e of cur.lost) {
    const name = e.declined?.competitor.trim();
    if (!name) continue;
    const k = name.toLowerCase();
    comp.set(k, { name: comp.get(k)?.name ?? name, count: (comp.get(k)?.count ?? 0) + 1 });
  }
  const competitors = [...comp.values()].sort((a, b) => b.count - a.count).slice(0, 5);

  const mix = <K extends string>(all: { value: K }[], key: (e: Enquiry) => K | ""): MixRow<K>[] =>
    [...all.map((x): K | "" => x.value), "" as const]
      .map((k): MixRow<K> => {
        const won = cur.won.filter((e) => key(e) === k);
        return { key: k, received: cur.received.filter((e) => key(e) === k).length, won: won.length, wonValue: m(sum(won.map(valueOf))) };
      })
      .filter((r) => r.received || r.won)
      .sort((a, b) => b.received + b.won - (a.received + a.won));
  const areaOf = (e: Enquiry) => e.size.areaSqft ?? (e.size.length && e.size.width ? Math.round(e.size.length * e.size.width * SQFT_PER_M2) : 0);

  /* ---------- clients ---------- */
  const repeat = cur.won.filter((e) => enquiries.some((x) => x.id !== e.id && x.clientId === e.clientId && wonOn(x) && wonOn(x) < wonOn(e)));
  const byClient = new Map<string, { orders: number; value: number }>();
  for (const e of cur.won) {
    const v = byClient.get(e.clientId) ?? { orders: 0, value: 0 };
    byClient.set(e.clientId, { orders: v.orders + 1, value: v.value + (valueOf(e) ?? 0) });
  }
  const topClients = money
    ? [...byClient]
        .map(([id, v]) => ({ id, name: clients.get(id)?.name ?? "", ...v }))
        .sort((a, b) => b.value - a.value)
        .slice(0, 5)
    : [];

  /* ---------- recent wins and losses ---------- */
  const recent: ClosedRow[] = enquiries
    .map((e) => ({ e, d: wonOn(e) || lostOn(e) }))
    .filter(({ e, d }) => d && matches(owner, ownerAt(e, d)))
    .sort((a, b) => b.d.localeCompare(a.d))
    .slice(0, 10)
    .map(({ e, d }) => ({
      ...ref(e, ""),
      outcome: e.status === "finalised" ? ("won" as const) : ("lost" as const),
      date: d,
      value: m(valueOf(e)),
      extra: e.status === "finalised" ? (e.finalised?.poNumber ?? "") : (e.declined?.reason ?? ""),
    }));

  return {
    today,
    period,
    money,
    owner,
    attention,
    tiles: tiles.map((t) => (t.unit === "rupees" && !money ? { ...t, value: null, previous: null } : t)),
    funnel,
    pipeline,
    trend,
    team,
    sources,
    lostReasons,
    competitors,
    buildingTypes: mix<BuildingType>(BUILDING_TYPES, (e) => e.buildingType),
    scopes: mix<Scope>(SCOPES, (e) => e.scope),
    areaWonSqft: cur.won.reduce((a, e) => a + areaOf(e), 0),
    newClients: cur.newClients
      .map((c: Client) => ({ id: c.id, name: c.name, city: c.city, createdAt: c.createdAt, createdBy: c.createdBy, enquiries: enquiries.filter((e) => e.clientId === c.id).length }))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    ordersFromNew: cur.won.length - repeat.length,
    ordersFromRepeat: repeat.length,
    topClients,
    recent,
  };
}

/** "₹1.2 Cr", "₹45.6 L", "₹12,000": compact rupees for notes and bars. */
export function formatShort(rupees: number): string {
  const r = Math.round(rupees);
  if (Math.abs(r) >= 1e7) return `₹${(r / 1e7).toFixed(2).replace(/\.?0+$/, "")} Cr`;
  if (Math.abs(r) >= 1e5) return `₹${(r / 1e5).toFixed(1).replace(/\.0$/, "")} L`;
  return `₹${r.toLocaleString("en-IN")}`;
}
