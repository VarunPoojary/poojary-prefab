import { describe, expect, it } from "vitest";
import { SessionStorageRepository } from "@/lib/data/session-repo";
import { validUntil } from "@/lib/data/summary";
import { ownerAt, responseHours, statusReachedOn, validateEnquiry } from "@/lib/crm/rules";
import { SessionStorageCrmRepository } from "@/lib/crm/session-repo";
import type { Client, Enquiry, EnquiryEvent, EnquiryInput, EnquiryStatus, SalesQuote } from "@/lib/crm/types";
import { buildSalesBoard, formatShort } from "./build";
import type { SalesInput } from "./types";

/* ---------- fixtures: a small, fixed sales history around 15 Dec 2026 ---------- */

const TODAY = "2026-12-15";
const NOW = new Date("2026-12-15T12:00:00").getTime();
let evId = 0;
const ev = (at: string, o: Partial<EnquiryEvent>): EnquiryEvent => ({ id: `ev${evId++}`, at: `${at}T10:00:00.000Z`, userId: "u_admin", type: "status", ...o });
const status = (at: string, from: EnquiryStatus, to: EnquiryStatus) => ev(at, { type: "status", from, to });

function enquiry(id: string, o: Partial<Enquiry> & { events?: EnquiryEvent[] }): Enquiry {
  const { events = [], ...rest } = o;
  const enquiryDate = o.enquiryDate ?? "2026-12-01";
  const history = [ev(enquiryDate, { type: "created", to: "enquiry" }), ...events];
  return {
    id,
    number: `ENQ-${id}`,
    clientId: "c1",
    contactId: "ct1",
    enquiryDate,
    receivedTime: "10:00",
    firstContactAt: "",
    projectName: `Project ${id}`,
    siteLocation: "Pune",
    buildingType: "warehouse",
    buildingTypeOther: "",
    scope: "supply_erection",
    scopeOther: "",
    size: { length: null, width: null, height: null, areaSqft: null },
    description: "",
    leadSource: "",
    leadSourceOther: "",
    assignedTo: "u_priya",
    expectedDecisionDate: "",
    attachments: [],
    notes: "",
    status: (history.filter((h) => h.type === "status").at(-1)?.to as EnquiryStatus) ?? "enquiry",
    statusBeforeDecline: null,
    followUpDate: "",
    finalised: null,
    declined: null,
    nextRevision: 1,
    history,
    createdAt: `${enquiryDate}T10:00:00.000Z`,
    createdBy: "u_admin",
    updatedAt: history.at(-1)!.at,
    ...rest,
  };
}

const quote = (id: string, enquiryId: string, basic: number, o: Partial<SalesQuote> = {}): SalesQuote => ({
  id,
  enquiryId,
  enquiryRevision: 0,
  offerNo: id,
  revision: "00",
  status: "final",
  date: "2026-12-02",
  validUntil: "2027-01-31",
  basic,
  total: Math.round(basic * 1.18),
  sentAt: null,
  ...o,
});

const client = (id: string, createdAt: string, o: Partial<Client> = {}): Client => ({
  id,
  name: `Client ${id}`,
  contacts: [],
  leadSource: "referral",
  leadSourceOther: "",
  referredBy: "",
  address: "",
  city: "Pune",
  state: "Maharashtra",
  gstin: "",
  notes: "",
  active: true,
  createdAt: `${createdAt}T09:00:00.000Z`,
  createdBy: "u_priya",
  updatedAt: `${createdAt}T09:00:00.000Z`,
  ...o,
});

function fixture(): SalesInput {
  const enquiries: Enquiry[] = [
    // Won this month by Priya, then handed to Rahul: the order stays Priya's.
    enquiry("won", {
      enquiryDate: "2026-11-20",
      firstContactAt: "2026-11-20T12:30",
      events: [status("2026-11-22", "quotation_created", "quotation_sent"), status("2026-12-05", "quotation_sent", "finalised"), ev("2026-12-08", { type: "assigned", assignee: "u_rahul", previousAssignee: "u_priya" })],
      assignedTo: "u_rahul",
      finalised: { quotationId: "q_won", poNumber: "PO-1", poDate: "2026-12-05" },
      size: { length: 50, width: 20, height: null, areaSqft: null },
    }),
    // Lost this month on price to "ABC Sheds".
    enquiry("lost", {
      enquiryDate: "2026-12-02",
      firstContactAt: "2026-12-02T14:00",
      events: [status("2026-12-03", "quotation_created", "quotation_sent"), status("2026-12-10", "quotation_sent", "declined")],
      declined: { reason: "competitor", competitor: "ABC Sheds", other: "", note: "" },
    }),
    // Sent 10 days ago, no reply; its quotation expires within a week.
    enquiry("waiting", { enquiryDate: "2026-12-01", firstContactAt: "2026-12-01T11:00", events: [status("2026-12-05", "quotation_created", "quotation_sent")] }),
    // New today-ish, nobody has called yet; unassigned.
    enquiry("fresh", { enquiryDate: "2026-12-13", assignedTo: "", updatedAt: "2026-12-13T10:00:00.000Z" }),
    // Last month's enquiry, still open, no quotation for weeks.
    enquiry("old", { enquiryDate: "2026-11-01", firstContactAt: "2026-11-02T10:00", updatedAt: "2026-11-02T10:00:00.000Z" }),
    // Won last month (previous period).
    enquiry("won_prev", {
      enquiryDate: "2026-10-10",
      clientId: "c1",
      events: [status("2026-10-15", "quotation_created", "quotation_sent"), status("2026-11-10", "quotation_sent", "finalised")],
      finalised: { quotationId: "q_won_prev", poNumber: "PO-0", poDate: "2026-11-10" },
    }),
  ];
  return {
    today: TODAY,
    now: NOW,
    money: true,
    enquiries,
    clients: [client("c1", "2026-01-10"), client("c2", "2026-12-03", { createdBy: "u_rahul" })],
    quotes: [
      quote("q_won", "won", 1_000_000),
      quote("q_lost", "lost", 400_000),
      quote("q_wait", "waiting", 250_000, { validUntil: "2026-12-18" }),
      quote("q_won_prev", "won_prev", 600_000),
    ],
    people: [
      { id: "u_priya", name: "Priya" },
      { id: "u_rahul", name: "Rahul" },
    ],
    ordersPerMonth: 2_000_000,
  };
}

const board = (o: Partial<SalesInput> = {}, owner = "") => buildSalesBoard({ ...fixture(), ...o }, { period: "this_month", owner });
const tile = (b: ReturnType<typeof board>, key: string) => b.tiles.find((t) => t.key === key)!;

describe("Sales dashboard", () => {
  it("counts the period's enquiries, quotations, wins and losses against the previous month", () => {
    const b = board();
    expect(tile(b, "received")).toMatchObject({ value: 3, previous: 2 }); // lost, waiting, fresh vs won, old
    expect(tile(b, "sent")).toMatchObject({ value: 2, previous: 1 });
    expect(tile(b, "won")).toMatchObject({ value: 1_000_000, previous: 600_000, unit: "rupees", target: 2_000_000, note: "1 order" });
    expect(tile(b, "lost")).toMatchObject({ value: 1, previous: 0 });
    expect(tile(b, "winRate")).toMatchObject({ value: 50, previous: 100 });
    expect(tile(b, "pipeline").value).toBe(3);
    expect(tile(b, "clients")).toMatchObject({ value: 1, previous: 0 });
    expect(b.funnel).toMatchObject({ received: 3, quoted: 2, won: 0, lost: 1, open: 2 });
    expect(b.funnel.avgDaysToOrder).toBe(15);
  });

  it("uses values before GST from the accepted quotation, and hides money from other roles", () => {
    expect(board().recent[0]).toMatchObject({ id: "lost", value: 400_000 });
    const counts = board({ money: false });
    expect(tile(counts, "won")).toMatchObject({ value: 1, unit: "count" });
    expect(counts.pipeline.every((s) => s.value === null)).toBe(true);
    expect(counts.topClients).toEqual([]);
    expect(counts.recent.every((r) => r.value === null)).toBe(true);
  });

  it("credits an order to whoever owned the enquiry when it was won", () => {
    const priya = board({}, "u_priya");
    expect(tile(priya, "won").note).toBe("1 order");
    const rahul = board({}, "u_rahul");
    expect(tile(rahul, "won").note).toBe("0 orders");
    const row = board().team.find((r) => r.owner === "u_priya")!;
    expect(row).toMatchObject({ won: 1, lost: 1, winRate: 50, sent: 2 });
    expect(board().team.at(-1)!.name).toBe("Unassigned");
  });

  it("lists what needs chasing", () => {
    const b = board();
    const keys = Object.fromEntries(b.attention.map((g) => [g.key, g.items.map((i) => i.id)]));
    expect(keys.not_contacted).toEqual(["fresh"]);
    expect(keys.no_reply).toEqual(["waiting"]);
    expect(keys.expiring).toEqual(["waiting"]);
    expect(keys.waiting_quote).toEqual(["old"]); // "fresh" is only 2 days old
    expect(keys.unassigned).toEqual(["fresh"]);
    expect(b.attention[0].tone).toBe("bad");
    // Filtered to Rahul (owns nothing open): nothing to chase.
    expect(board({}, "u_rahul").attention).toEqual([]);
  });

  it("breaks the period down by source, lost reason, building type and client", () => {
    const b = board();
    expect(b.sources[0]).toMatchObject({ source: "referral", received: 3, won: 1, lost: 1, winRate: 50 });
    expect(b.lostReasons).toEqual([{ reason: "competitor", count: 1, value: 400_000 }]);
    expect(b.competitors).toEqual([{ name: "ABC Sheds", count: 1 }]);
    expect(b.buildingTypes[0]).toMatchObject({ key: "warehouse", received: 3, won: 1 });
    expect(b.areaWonSqft).toBe(Math.round(50 * 20 * 10.7639));
    expect(b.ordersFromRepeat).toBe(1); // c1 already ordered in November
    expect(b.newClients.map((c) => c.id)).toEqual(["c2"]);
    expect(b.topClients[0]).toMatchObject({ id: "c1", value: 1_000_000 });
    expect(b.pipeline.find((s) => s.key === "enquiry")!.stuck).toBe(1); // "old": 43 days
    expect(b.trend.at(-1)).toMatchObject({ received: 3, won: 1 });
  });

  it("averages the first-response time", () => {
    // lost: 4 h; waiting: 1 h; fresh: not contacted yet.
    expect(tile(board(), "response")).toMatchObject({ value: 2.5, note: "2 of 3 with times recorded" });
  });
});

describe("Sales reporting helpers", () => {
  it("reads status dates only from status changes", () => {
    const e = enquiry("x", { events: [ev("2026-12-02", { type: "reopened", from: "declined", to: "quotation_sent" }), status("2026-12-04", "quotation_created", "quotation_sent")] });
    expect(statusReachedOn(e, "quotation_sent")).toBe("2026-12-04");
  });

  it("knows the owner on any day from the owner-change log", () => {
    const e = enquiry("x", {
      assignedTo: "u_b",
      events: [ev("2026-12-01", { type: "assigned", assignee: "u_a", previousAssignee: "" }), ev("2026-12-09", { type: "assigned", assignee: "u_b", previousAssignee: "u_a" })],
    });
    expect(ownerAt(e, "2026-11-30")).toBe("");
    expect(ownerAt(e, "2026-12-05")).toBe("u_a");
    expect(ownerAt(e, "2026-12-09")).toBe("u_b");
    expect(ownerAt(enquiry("y", { assignedTo: "u_c" }), "2026-01-01")).toBe("u_c");
  });

  it("works out response time and quotation validity", () => {
    expect(responseHours({ enquiryDate: "2026-12-01", receivedTime: "09:30", firstContactAt: "2026-12-01T13:00" })).toBe(3.5);
    expect(responseHours({ enquiryDate: "2026-12-01", receivedTime: "", firstContactAt: "2026-12-01T13:00" })).toBeNull();
    expect(validUntil("2026-12-20", 20)).toBe("2027-01-09");
    expect(validUntil("2026-12-20", null)).toBeNull();
    expect(formatShort(12_345_678)).toBe("₹1.23 Cr");
    expect(formatShort(450_000)).toBe("₹4.5 L");
  });

  it("rejects a first contact before the enquiry came in", () => {
    const base = { ...enquiry("x", {}), firstContactAt: "2026-12-01T08:00" } as EnquiryInput;
    expect(validateEnquiry(base)).toContain("First contact can't be before the enquiry came in.");
  });
});

describe("owner-change log", () => {
  function setup() {
    const map = new Map<string, string>();
    const store = { getItem: (k: string) => map.get(k) ?? null, setItem: (k: string, v: string) => void map.set(k, v), removeItem: (k: string) => void map.delete(k) };
    const quotes = new SessionStorageRepository(() => store, 0, true);
    return new SessionStorageCrmRepository({ storage: () => store, quotes, getActor: async () => "u_admin", latencyMs: 0, seed: true });
  }

  it("records who an enquiry moved from and to, on reassign and on edit", async () => {
    const crm = setup();
    const [e] = (await crm.allEnquiries()).filter((x) => x.assignedTo === "u_priya");
    const after = await crm.reassign(e.id, "u_rahul", "Priya on leave");
    expect(after.history.at(-1)).toMatchObject({ type: "assigned", assignee: "u_rahul", previousAssignee: "u_priya", comment: "Priya on leave" });
    const { data } = { data: await crm.salesData() };
    expect(data.quotes.every((q) => q.basic <= q.total)).toBe(true);
    expect(data.clients.length).toBeGreaterThan(0);
  });
});
