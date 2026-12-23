import { afterEach, describe, expect, it } from "vitest";
import { DEFAULT_ROLES, setRoleSource } from "@/lib/auth/roles";
import { SessionStorageCrmRepository } from "@/lib/crm/session-repo";
import type { Enquiry, EnquirySummary } from "@/lib/crm/types";
import { SessionStorageRepository } from "@/lib/data/session-repo";
import type { DirectoryEntry } from "@/lib/employees/types";
import { PeopleStore } from "@/lib/employees/store";
import type { Expense } from "@/lib/expenses/types";
import { homeFor } from "@/lib/navigation";
import { NotificationStore } from "@/lib/notifications/store";
import type { CompanySummary } from "@/lib/payroll/types";
import { LocalProjectRepository, type Actor } from "@/lib/projects/local-repo";
import type { Project, Stage, StageKey, Task } from "@/lib/projects/types";
import { SettingsStore } from "@/lib/settings/store";
import { memoryStorage } from "@/lib/storage";
import { buildOverview, type OverviewInput } from "./build";
import { periodRange } from "./periods";

const TODAY = "2026-11-25";

describe("periods", () => {
  it("uses the Indian financial year and FY quarters", () => {
    expect(periodRange("this_month", TODAY)).toMatchObject({ from: "2026-11-01", to: "2026-11-30", label: "Nov 2026", months: 1, previous: { from: "2026-10-01", to: "2026-10-31" } });
    expect(periodRange("last_month", "2026-01-10")).toMatchObject({ from: "2025-12-01", to: "2025-12-31", previous: { from: "2025-11-01" } });
    expect(periodRange("this_quarter", TODAY)).toMatchObject({ from: "2026-10-01", to: "2026-12-31", label: "Q3 FY 2026–27", months: 3, previous: { from: "2026-07-01", to: "2026-09-30" } });
    expect(periodRange("this_quarter", "2027-02-01")).toMatchObject({ from: "2027-01-01", to: "2027-03-31", label: "Q4 FY 2026–27" });
    expect(periodRange("this_fy", "2026-03-31")).toMatchObject({ from: "2025-04-01", to: "2026-03-31", label: "FY 2025–26", months: 12 });
    expect(periodRange("this_fy", "2026-04-01")).toMatchObject({ from: "2026-04-01", to: "2027-03-31" });
    expect(periodRange("last_fy", TODAY)).toMatchObject({ from: "2025-04-01", to: "2026-03-31", previous: { from: "2024-04-01", to: "2025-03-31" } });
  });
});

/* ---------- builder fixtures ---------- */

const task = (o: Partial<Task> = {}): Task => ({
  id: Math.random().toString(36).slice(2),
  name: "T",
  templateKey: null,
  measure: "quantity",
  unit: "MT",
  total: 10,
  completed: 0,
  weight: 1,
  plannedStart: "",
  plannedEnd: "",
  assignedTo: "",
  blocked: null,
  createdAt: "",
  createdBy: "",
  ...o,
});
const stage = (key: StageKey, o: Partial<Stage> = {}): Stage => ({ key, weight: key === "factory" ? 50 : 10, notApplicable: false, plannedStart: "", plannedEnd: "", baselineStart: "", baselineEnd: "", tasks: [], ...o });
const project = (id: string, o: Partial<Project> = {}): Project =>
  ({
    id,
    code: id.toUpperCase(),
    name: `Project ${id}`,
    status: "active",
    clientId: "c1",
    projectManagerId: "u_pm",
    team: [],
    enquiryId: null,
    startDate: "2026-09-01",
    plannedCompletion: "2027-01-31",
    poDate: "2026-11-05",
    createdAt: "2026-11-05T10:00:00.000Z",
    updatedAt: "2026-11-05T10:00:00.000Z",
    actualCompletion: "",
    documents: [],
    stages: [stage("design", { tasks: [task({ measure: "percent", unit: "%", total: 100, completed: 100 })] }), stage("factory", { tasks: [task({ id: `${id}-f`, completed: 5 })] })],
    money: {
      valueBasic: 1_000_000,
      gstRate: 18,
      valueWithGst: 1_180_000,
      variations: [],
      milestones: [
        { id: "m1", name: "Advance", pct: 30, amount: 354_000, expectedDate: "2026-10-01" },
        { id: "m2", name: "Dispatch", pct: 60, amount: 708_000, expectedDate: "2026-12-01" },
      ],
      payments: [{ id: "pay1", date: "2026-11-10", amount: 200_000, mode: "neft", reference: "", milestoneId: "m1", createdBy: "u_admin", createdAt: "" }],
      budget: { factory: 600_000, site: 200_000 },
    },
    ...o,
  }) as Project;

const summary = (net: number, paid: number): CompanySummary => ({ count: 3, salaryPaise: net, grossPaise: net, advancesPaise: 0, recoveryPaise: 0, netPaise: net, paidPaise: paid, balancePaise: net - paid });
const expense = (o: Partial<Expense>): Expense => ({ id: Math.random().toString(36), code: "E", projectId: "a", date: "2026-11-12", category: "factory", group: "factory", description: "", amountPaise: 0, gstPaise: null, paidTo: "", quantity: null, unit: "", stage: null, bill: null, billNumber: "", status: "paid", payment: null, requestedBy: "u", requestedAt: "2026-11-12T00:00:00Z", casual: null, history: [], updatedAt: "", ...o }) as Expense;
const enquiry = (id: string, o: Partial<Enquiry>): Enquiry => ({ id, number: id, clientId: "c1", enquiryDate: "2026-11-02", projectName: id, leadSource: "referral", status: "enquiry", history: [], finalised: null, declined: null, ...o }) as Enquiry;
const dir = (id: string, o: Partial<DirectoryEntry> = {}): DirectoryEntry => ({ id, code: id, name: id, designation: "", department: "Factory", mobile: "", dateOfJoining: "2025-01-01", leavingDate: "", active: true, assignable: true, ...o });

function input(o: Partial<OverviewInput> = {}): OverviewInput {
  return {
    today: TODAY,
    clock: "12:00",
    me: "u_admin",
    money: true,
    projects: [project("a"), project("b", { status: "on_hold", poDate: "2026-10-03", money: { ...project("x").money!, payments: [], milestones: [] } })],
    updates: [
      { id: "u1", projectId: "a", stageKey: "factory", taskId: "a-f", workDate: "2026-11-20", recordedAt: "", quantity: 3, runningTotal: 5, remarks: "", delayReason: "", photos: [], by: "u" },
      { id: "u2", projectId: "a", stageKey: "factory", taskId: "a-f", workDate: "2026-10-20", recordedAt: "", quantity: 2, runningTotal: 2, remarks: "", delayReason: "", photos: [], by: "u" },
    ],
    delays: [],
    clientNames: { c1: "Client One" },
    quality: {},
    expenses: [expense({ amountPaise: 50_000_00 }), expense({ amountPaise: 10_000_00, status: "requested", date: "2026-11-20" }), expense({ amountPaise: 7_000_00, date: "2026-10-15" })],
    payrollPaid: [{ date: "2026-11-05", amountPaise: 300_000_00, type: "salary" }],
    payroll: { thisMonth: summary(400_000_00, 0), lastMonth: summary(390_000_00, 300_000_00), advancesOutstandingPaise: 25_000_00 },
    enquiries: [
      enquiry("e1", { status: "quotation_sent" }),
      enquiry("e2", { status: "finalised", enquiryDate: "2026-10-01", history: [{ id: "h", at: "2026-11-11T10:00:00Z", userId: "u", type: "status", to: "finalised" }] as Enquiry["history"] }),
      enquiry("e3", { status: "declined", history: [{ id: "h", at: "2026-11-12T10:00:00Z", userId: "u", type: "status", to: "declined" }] as Enquiry["history"], declined: { reason: "price", competitor: "", other: "", note: "" } }),
    ],
    enquirySummaries: [{ id: "e1", latestValue: 500_000, leadSource: "referral", needsFollowUp: true } as EnquirySummary],
    attendance: {
      records: [
        { personKind: "employee", personId: "e_a", date: TODAY, status: "present", location: "factory", projectId: null },
        { personKind: "employee", personId: "e_b", date: TODAY, status: "absent", location: null, projectId: null },
        { personKind: "casual", personId: "c_1", date: TODAY, status: "present", location: "site", projectId: "a" },
      ],
      siteDays: [],
      holidays: [],
      reminderTime: "18:00",
    },
    directory: [dir("e_a"), dir("e_b"), dir("e_c"), dir("e_new", { dateOfJoining: "2026-11-15" }), dir("e_old", { active: false, leavingDate: "2026-11-02" })],
    inventory: null,
    targets: { ordersPerMonth: 2_000_000, collectionsPerMonth: null, steelMtPerMonth: 10 },
    docTypes: [{ value: "po", label: "PO", required: true }],
    unitLabel: (v) => v,
    ...o,
  };
}

const kpi = (o: ReturnType<typeof buildOverview>, k: string) => o.kpis.find((x) => x.key === k)!;

describe("owner overview", () => {
  it("works out the headline numbers, deltas and targets", () => {
    const o = buildOverview(input(), "this_month");
    expect(kpi(o, "booked")).toMatchObject({ value: 1_000_000_00, previous: 1_000_000_00, target: 2_000_000_00, note: "1 order · Nov 2026" });
    expect(kpi(o, "collected")).toMatchObject({ value: 200_000_00, previous: 0 });
    // Owed: a 1,180,000 − 200,000; b nothing received of 1,180,000. Overdue: m1 354,000 − 200,000.
    expect(kpi(o, "owed")).toMatchObject({ value: (980_000 + 1_180_000) * 100, alert: { value: 154_000_00 } });
    expect(kpi(o, "spent")).toMatchObject({ value: 50_000_00, previous: 7_000_00 });
    expect(kpi(o, "steel")).toMatchObject({ value: 3, previous: 2, target: 10 });
    expect(kpi(o, "people")).toMatchObject({ value: 2, note: "1 staff + 1 casual · 2 not logged" });
    expect(kpi(o, "salaries").alert?.value).toBe(90_000_00);
  });

  it("ages receivables, flags billing lag and works out margin so far", () => {
    const o = buildOverview(input(), "this_month");
    const m = o.moneySection!;
    expect(m.ageing.find((b) => b.key === "d60")!.paise).toBe(154_000_00); // m1, 55 days late
    expect(m.ageing.find((b) => b.key === "not_due")!.paise).toBe(708_000_00 + 0);
    const a = m.profit.find((r) => r.projectId === "a")!;
    expect(a).toMatchObject({ spentPaise: 50_000_00 + 7_000_00, budgetPaise: 800_000_00, marginPaise: 1_000_000_00 - 57_000_00, plannedMarginPct: 20 });
    expect(a.pctBilled).toBeCloseTo(16.95, 1);
    expect(a.billingLag).toBe(true); // ~64% done, 17% billed
    expect(m.cash.at(-1)).toMatchObject({ inPaise: 200_000_00, outPaise: 50_000_00 + 300_000_00 });
  });

  it("lists what needs attention, worst first, only when there is something", () => {
    const o = buildOverview(input(), "this_month");
    expect(o.attention.map((a) => a.key)).toEqual(expect.arrayContaining(["overdue", "salaries", "approvals", "followups", "documents"]));
    expect(o.attention[0].tone).toBe("bad");
    expect(o.attention.find((a) => a.key === "approvals")).toMatchObject({ count: 1, href: "/expenses" });
    // On-hold projects aren't "behind" and have no pace forecast.
    const held = o.projects.rows.find((r) => r.projectId === "b")!;
    expect(held).toMatchObject({ behind: false, forecast: null, slipDays: 0 });
    expect(o.projects.rows.at(-1)!.projectId).toBe("b");
    expect(o.moneySection!.profit.find((r) => r.projectId === "b")!.plannedMarginPct).toBe(20);
    const clear = buildOverview(input({ expenses: [], enquirySummaries: [], payroll: null, docTypes: [] }), "this_month");
    expect(clear.attention.some((a) => a.key === "approvals" || a.key === "followups" || a.key === "documents")).toBe(false);
  });

  it("covers sales and people", () => {
    const o = buildOverview(input(), "this_month");
    expect(o.sales.won.count).toBe(1);
    expect(o.sales.lost.count).toBe(1);
    expect(o.sales.winRate).toBe(50);
    expect(o.sales.avgDaysToOrder).toBe(41);
    expect(o.sales.lostReasons).toEqual([{ reason: "price", count: 1 }]);
    expect(o.sales.pipeline.find((p) => p.key === "quoted")).toMatchObject({ count: 1, paise: 500_000_00 });
    expect(o.people).toMatchObject({ headcount: 4, joined: 1, left: 1, today: { present: 1, absent: 1, casual: 1 } });
    expect(o.people.payroll).toMatchObject({ lastMonthBalancePaise: 90_000_00, advancesOutstandingPaise: 25_000_00 });
  });

  it("leaves every money figure out of the Company overview", () => {
    const o = buildOverview(input({ money: false, expenses: null, payroll: null, payrollPaid: null, projects: input().projects.map((p) => ({ ...p, money: null })) }), "this_month");
    expect(o.moneySection).toBeNull();
    expect(o.people.payroll).toBeNull();
    expect(o.kpis.every((k) => k.unit !== "paise")).toBe(true);
    expect(o.sales.won.paise).toBeNull();
    expect(o.sales.pipeline.every((p) => p.paise === null)).toBe(true);
    expect(o.attention.some((a) => a.key === "approvals" || a.key === "overdue" || a.key === "salaries")).toBe(false);
    expect(JSON.stringify(o)).not.toMatch(/"[a-zA-Z]*Paise":\s*[1-9]/);
  });
});

/* ---------- access ---------- */

describe("overview access", () => {
  afterEach(() => setRoleSource(() => undefined));

  function setup() {
    const data = memoryStorage();
    const actor: { current: Actor | null } = { current: { id: "u_admin", role: "admin" } };
    const quotes = new SessionStorageRepository(() => data, 0, true);
    const crm = new SessionStorageCrmRepository({ storage: () => data, quotes, getActor: async () => actor.current!.id, latencyMs: 0 });
    const projects = new LocalProjectRepository({
      storage: () => data,
      sources: { enquiries: () => crm.readAllEnquiries(), clients: () => crm.readAllClients(), quotations: () => quotes.readAllRecords() },
      people: new PeopleStore(() => data),
      settings: new SettingsStore(() => data),
      notifications: new NotificationStore(() => data),
      getActor: async () => actor.current,
      latencyMs: 0,
    });
    return { actor, projects };
  }

  it("gives Admin money, the Company overview role no money, and refuses others", async () => {
    const { actor, projects } = setup();
    const admin = await projects.overviewData();
    expect(admin.projects.some((p) => p.money !== null)).toBe(true);
    expect(admin.projects.some((p) => p.status === "completed")).toBe(true);
    actor.current = { id: "u_priya", role: "staff" };
    await expect(projects.overviewData()).rejects.toThrow(/Company overview/);
    setRoleSource(() => [...DEFAULT_ROLES, { id: "gm", name: "General manager", pages: ["overview"] }]);
    actor.current = { id: "u_priya", role: "gm" };
    const gm = await projects.overviewData();
    expect(gm.projects.length).toBe(admin.projects.length);
    expect(gm.projects.every((p) => p.money === null)).toBe(true);
    expect(homeFor({ role: "gm" })).toBe("/overview");
  });

  it("sends Admin to the overview after sign-in, others as before", () => {
    expect(homeFor({ role: "admin" })).toBe("/overview");
    expect(homeFor({ role: "staff" })).toBe("/quotations");
    expect(homeFor({ role: "accountant" })).toBe("/payroll");
  });
});
