import { afterEach, describe, expect, it } from "vitest";
import { VendorStore } from "@/lib/vendors/store";
import { DEFAULT_ROLES, setRoleSource } from "@/lib/auth/roles";
import { SessionStorageCrmRepository } from "@/lib/crm/session-repo";
import { SessionStorageRepository } from "@/lib/data/session-repo";
import { PeopleStore } from "@/lib/employees/store";
import { NotificationStore } from "@/lib/notifications/store";
import { LocalProjectRepository } from "@/lib/projects/local-repo";
import { addDays, todayIso } from "@/lib/projects/rules";
import { SettingsStore } from "@/lib/settings/store";
import { memoryStorage } from "@/lib/storage";
import { LocalInventoryRepository, type Actor } from "./local-repo";
import { STORE, balances, firstShortfall, holdings, projectUsage, storeQty } from "./rules";
import type { InventoryTxn, TxnInput } from "./types";

function setup(seed = true) {
  const data = memoryStorage();
  const actor: { current: Actor | null } = { current: { id: "u_admin", role: "admin" } };
  const quotes = new SessionStorageRepository(() => data, 0, true, async () => actor.current?.id ?? null);
  const crm = new SessionStorageCrmRepository({ storage: () => data, quotes, getActor: async () => actor.current!.id, isAdmin: async () => actor.current?.role === "admin", latencyMs: 0 });
  const people = new PeopleStore(() => data);
  const settings = new SettingsStore(() => data);
  const notifications = new NotificationStore(() => data);
  const projects = new LocalProjectRepository({
    storage: () => data,
    sources: { enquiries: () => crm.readAllEnquiries(), clients: () => crm.readAllClients(), quotations: () => quotes.readAllRecords() },
    people,
    settings,
    notifications,
    getActor: async () => actor.current,
    latencyMs: 0,
  });
  const repo = new LocalInventoryRepository({ storage: () => data, people, settings, projects, notifications, vendors: new VendorStore(() => data), getActor: async () => actor.current, latencyMs: 0, seed });
  const projectId = async (name: string) => (await projects.list({ statuses: [] })).find((p) => p.name.includes(name))!.id;
  return { actor, repo, projects, notifications, projectId };
}

const today = todayIso();
const base = (o: Partial<TxnInput>): TxnInput => ({
  type: "purchase",
  date: today,
  lines: [],
  from: null,
  to: null,
  projectId: null,
  party: "",
  // A demo vendor (JSW Steel Ltd.); purchases must name one from the Vendors list.
  vendorId: "vn_seed_1",
  clientId: null,
  reference: "",
  reason: "",
  note: "",
  attachment: null,
  expectedReturn: null,
  ...o,
});

async function items(repo: LocalInventoryRepository) {
  const panel = await repo.createItem({ kind: "variable", name: "PUF panel", category: "panels", unit: "sheets", spec: "50 mm", minStock: 20 });
  const steel = await repo.createItem({ kind: "variable", name: "MS pipe", category: "steel", unit: "mt", spec: "", minStock: null });
  const vest = await repo.createItem({ kind: "permanent", name: "Safety vest", category: "safety", unit: "nos", spec: "", minStock: 5 });
  return { panel, steel, vest };
}

describe("inventory ledger", () => {
  it("adds up purchases, issues, returns and sales; a purchase straight to a project leaves the store alone", async () => {
    const { repo, projectId, projects } = setup(false);
    const { panel, steel } = await items(repo);
    const nagpur = await projectId("Nagpur");
    await repo.record(base({ lines: [{ itemId: panel.id, qty: 100 }, { itemId: steel.id, qty: 4 }], to: STORE, party: "Lloyd" }));
    await repo.record(base({ type: "issue", lines: [{ itemId: panel.id, qty: 40 }], projectId: nagpur, reason: "Roofing" }));
    await repo.record(base({ type: "return", lines: [{ itemId: panel.id, qty: 5 }], projectId: nagpur }));
    await repo.record(base({ type: "sale", lines: [{ itemId: panel.id, qty: 10 }], party: "Walk-in buyer" }));
    await repo.record(base({ lines: [{ itemId: steel.id, qty: 2 }], to: { kind: "site", projectId: nagpur }, vendorId: "vn_seed_4", party: "typed text is replaced" }));
    const { txns } = await repo.data();
    const b = balances(txns);
    expect(storeQty(b, panel.id)).toBe(55);
    expect(storeQty(b, steel.id)).toBe(4);
    expect(projectUsage(txns, nagpur)).toEqual(
      expect.arrayContaining([
        { itemId: panel.id, received: 40, returned: 5, net: 35 },
        { itemId: steel.id, received: 2, returned: 0, net: 2 },
      ]),
    );
    const ev = await projects.events(nagpur, {});
    expect(ev.items.some((e) => e.text.startsWith("Material issued from the store: PUF panel × 40 Sheets"))).toBe(true);
    expect(ev.items.some((e) => e.text.startsWith("Material bought for this project from Mahalaxmi Steels: MS pipe × 2 MT"))).toBe(true);
  });

  it("refuses negative stock, missing details, future dates and closed projects", async () => {
    const { repo, projectId } = setup(false);
    const { panel, vest } = await items(repo);
    const nagpur = await projectId("Nagpur");
    const closed = await projectId("Agartala");
    await expect(repo.record(base({ type: "sale", lines: [{ itemId: panel.id, qty: 1 }], party: "X" }))).rejects.toThrow(/Not enough stock: PUF panel at the store has 0/);
    await expect(repo.record(base({ lines: [{ itemId: panel.id, qty: 5 }], to: STORE, vendorId: null }))).rejects.toThrow(/Choose the vendor/);
    await expect(repo.record(base({ lines: [{ itemId: panel.id, qty: 5 }], to: STORE, vendorId: "vn_missing" }))).rejects.toThrow(/Choose the vendor/);
    await expect(repo.record(base({ type: "sale", lines: [{ itemId: panel.id, qty: 1 }] }))).rejects.toThrow(/buyer/);
    await expect(repo.record(base({ date: addDays(today, 1), lines: [{ itemId: panel.id, qty: 5 }], to: STORE, party: "V" }))).rejects.toThrow(/future/);
    await expect(repo.record(base({ type: "issue", lines: [{ itemId: panel.id, qty: 1 }], projectId: closed }))).rejects.toThrow(/completed or cancelled/);
    await expect(repo.record(base({ type: "adjust", lines: [{ itemId: panel.id, qty: -1 }] }))).rejects.toThrow(/reason/);
    await expect(repo.record(base({ lines: [{ itemId: vest.id, qty: 5 }], to: STORE, party: "V" }))).rejects.toThrow(/permanent item/);
    await expect(repo.record(base({ type: "move", lines: [{ itemId: vest.id, qty: 1 }], from: STORE, to: STORE }))).rejects.toThrow(/same place/);
    await expect(repo.record(base({ type: "move", lines: [{ itemId: vest.id, qty: 1 }], from: STORE, to: { kind: "site", projectId: nagpur }, expectedReturn: addDays(today, -1) }))).rejects.toThrow(/before the move/);
    // A backdated sale can't take stock that only arrived later.
    await repo.record(base({ lines: [{ itemId: panel.id, qty: 10 }], to: STORE, party: "V" }));
    await expect(repo.record(base({ type: "sale", date: addDays(today, -3), lines: [{ itemId: panel.id, qty: 2 }], party: "X" }))).rejects.toThrow(/Not enough stock/);
  });

  it("tracks tools at sites: due back, overdue, closed sites, write-offs and the trip home", async () => {
    const { repo, projectId, notifications } = setup(false);
    const { vest } = await items(repo);
    const nagpur = await projectId("Nagpur"); // PM Priya
    await repo.record(base({ type: "add", date: addDays(today, -20), lines: [{ itemId: vest.id, qty: 30 }], to: STORE }));
    await repo.record(base({ type: "move", date: addDays(today, -10), lines: [{ itemId: vest.id, qty: 30 }], from: STORE, to: { kind: "site", projectId: nagpur }, expectedReturn: addDays(today, -2) }));
    await repo.record(base({ type: "write_off", lines: [{ itemId: vest.id, qty: 2 }], from: { kind: "site", projectId: nagpur }, reason: "lost" }));
    const { txns } = await repo.data();
    const h = holdings(txns, () => "active", today).find((x) => x.place.kind === "site")!;
    expect(h).toMatchObject({ qty: 28, dueBack: addDays(today, -2), overdue: true, closedSite: false });
    expect(holdings(txns, () => "completed", today).find((x) => x.place.kind === "site")!.closedSite).toBe(true);

    await repo.reconcileReminders();
    await repo.reconcileReminders();
    const priya = (await notifications.list("u_priya")).filter((n) => n.kind === "tool_overdue");
    expect(priya).toHaveLength(1);
    expect(priya[0].body).toMatch(/^28 Nos at /);
    expect((await notifications.list("u_admin")).filter((n) => n.kind === "tool_overdue")).toHaveLength(1);

    await repo.record(base({ type: "move", lines: [{ itemId: vest.id, qty: 28 }], from: { kind: "site", projectId: nagpur }, to: STORE }));
    const after = await repo.data();
    expect(holdings(after.txns, () => "active", today).map((x) => [x.place.kind, x.qty])).toEqual([["factory", 28]]);
    const pi = await repo.projectInventory(nagpur);
    expect(pi.tools).toEqual([]);
    expect(pi.txns).toHaveLength(3);

    // No return date: allowed, and never flagged overdue.
    await repo.record(base({ type: "move", lines: [{ itemId: vest.id, qty: 3 }], from: STORE, to: { kind: "site", projectId: nagpur } }));
    const open = holdings((await repo.data()).txns, () => "active", today).find((x) => x.place.kind === "site")!;
    expect(open).toMatchObject({ qty: 3, dueBack: null, overdue: false });
  });

  it("notifies once when stock drops below its minimum", async () => {
    const { repo, notifications } = setup(false);
    const { panel } = await items(repo); // minimum 20
    await repo.record(base({ lines: [{ itemId: panel.id, qty: 30 }], to: STORE, party: "V" }));
    await repo.record(base({ type: "sale", lines: [{ itemId: panel.id, qty: 5 }], party: "A" })); // 25
    expect((await notifications.list("u_admin")).filter((n) => n.kind === "low_stock")).toHaveLength(0);
    await repo.record(base({ type: "sale", lines: [{ itemId: panel.id, qty: 10 }], party: "B" })); // 15, crosses
    await repo.record(base({ type: "sale", lines: [{ itemId: panel.id, qty: 1 }], party: "C" })); // still below
    const low = (await notifications.list("u_admin")).filter((n) => n.kind === "low_stock");
    expect(low).toHaveLength(1);
    expect(low[0].body).toBe("15 Sheets left in the store (minimum 20)");
  });

  it("cancels (Admin only), restoring balances, unless that would leave a shortfall", async () => {
    const { actor, repo } = setup(false);
    const { panel } = await items(repo);
    const buy = await repo.record(base({ lines: [{ itemId: panel.id, qty: 10 }], to: STORE, party: "V" }));
    const sale = await repo.record(base({ type: "sale", lines: [{ itemId: panel.id, qty: 8 }], party: "A" }));
    await expect(repo.cancel(buy.id, "Wrong bill")).rejects.toThrow(/Cancelling it would leave/);
    await expect(repo.cancel(sale.id, "  ")).rejects.toThrow(/reason/);
    const c = await repo.cancel(sale.id, "Order cancelled");
    expect(c.cancelled?.reason).toBe("Order cancelled");
    expect(storeQty(balances((await repo.data()).txns), panel.id)).toBe(10);
    actor.current = { id: "u_priya", role: "staff" };
    await expect(repo.cancel(buy.id, "x")).rejects.toThrow(/admins/);
  });
});

describe("inventory access", () => {
  afterEach(() => setRoleSource(() => undefined));

  it("needs the Inventory page; the project team can read its tab", async () => {
    const { actor, repo, projectId } = setup();
    const nagpur = await projectId("Nagpur");
    actor.current = { id: "u_priya", role: "staff" }; // PM of Nagpur, no Inventory page
    await expect(repo.data()).rejects.toThrow(/Inventory/);
    const pi = await repo.projectInventory(nagpur);
    expect(pi.canEdit).toBe(false);
    expect(pi.tools.length).toBeGreaterThan(0);
    expect(pi.materials.length).toBeGreaterThan(0);
    actor.current = { id: "u_sneha", role: "staff" }; // not on Nagpur's team
    await expect(repo.projectInventory(nagpur)).rejects.toThrow(/team/);

    setRoleSource(() => [...DEFAULT_ROLES, { id: "store", name: "Store keeper", pages: ["inventory"] }]);
    actor.current = { id: "u_sneha", role: "store" };
    expect((await repo.data()).items.length).toBeGreaterThan(0);
    expect((await repo.projectInventory(nagpur)).canEdit).toBe(true);
  });

  it("seeds a consistent demo ledger", async () => {
    const { repo } = setup();
    const { txns, items } = await repo.data();
    expect(firstShortfall(txns as InventoryTxn[])).toBeNull();
    expect(items.filter((i) => i.kind === "permanent").length).toBe(6);
    expect(items.filter((i) => i.kind === "variable").length).toBe(8);
    const h = holdings(txns, () => "active", today);
    expect(h.some((x) => x.overdue)).toBe(true);
  });
});
