import { describe, expect, it } from "vitest";
import { SessionStorageCrmRepository } from "@/lib/crm/session-repo";
import { SessionStorageRepository } from "@/lib/data/session-repo";
import { PeopleStore } from "@/lib/employees/store";
import { LocalInventoryRepository, type Actor } from "@/lib/inventory/local-repo";
import { STORE, balances, projectUsage, storeQty } from "@/lib/inventory/rules";
import type { TxnInput } from "@/lib/inventory/types";
import { NotificationStore } from "@/lib/notifications/store";
import { LocalProjectRepository } from "@/lib/projects/local-repo";
import { addDays, todayIso } from "@/lib/projects/rules";
import { SettingsStore } from "@/lib/settings/store";
import { memoryStorage } from "@/lib/storage";
import { VendorStore } from "@/lib/vendors/store";
import { LocalChallanRepository } from "./local-repo";
import { challanTotals, defaultsFromProject, emptyChallan, newGroup, newLine, stateCode, stockLines } from "./rules";
import type { ChallanInput } from "./types";

function setup() {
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
  const inventory = new LocalInventoryRepository({ storage: () => data, people, settings, projects, notifications, vendors: new VendorStore(() => data), getActor: async () => actor.current, latencyMs: 0, seed: false });
  const repo = new LocalChallanRepository({
    storage: () => data,
    inventory,
    projects: () => projects.readAllProjects(),
    clients: () => crm.readAllClients(),
    getActor: async () => actor.current,
    latencyMs: 0,
  });
  const projectId = async (name: string) => (await projects.list({ statuses: [] })).find((p) => p.name.includes(name))!.id;
  return { actor, repo, inventory, projects, projectId };
}

const today = todayIso();

async function stock(inventory: LocalInventoryRepository) {
  const panel = await inventory.createItem({ kind: "variable", name: "PUF panel", category: "panels", unit: "sheets", spec: "50 mm", minStock: null });
  const pipe = await inventory.createItem({ kind: "variable", name: "MS pipe", category: "steel", unit: "mt", spec: "", minStock: null });
  const buy: TxnInput = {
    type: "purchase",
    date: today,
    lines: [
      { itemId: panel.id, qty: 50 },
      { itemId: pipe.id, qty: 10 },
    ],
    from: null,
    to: STORE,
    projectId: null,
    party: "",
    vendorId: "vn_seed_1",
    clientId: null,
    reference: "",
    reason: "",
    note: "",
    attachment: null,
    expectedReturn: null,
  };
  await inventory.record(buy);
  return { panel, pipe };
}

function challan(projectId: string, lines: { itemId?: string; qty: number; text?: string }[]): ChallanInput {
  const c = emptyChallan(today);
  c.projectId = projectId;
  c.shipTo.name = "Site";
  const g = newGroup();
  g.items = lines.map((l) => (l.itemId ? newLine("stock", { itemId: l.itemId, qty: l.qty, description: "Stock" }) : newLine("extra", { description: l.text ?? "Extra", qty: l.qty })));
  c.groups = [g];
  return c;
}

describe("delivery challans", () => {
  it("issues stock lines from the store; extra lines don't touch stock", async () => {
    const { repo, inventory, projects, projectId } = setup();
    const { panel, pipe } = await stock(inventory);
    const nagpur = await projectId("Nagpur");
    const ch = await repo.create(challan(nagpur, [{ itemId: panel.id, qty: 12 }, { itemId: pipe.id, qty: 3 }, { qty: 40, text: "Fasteners" }]));
    expect(ch.code).toBe(`DC-${today.slice(0, 4)}-0001`);
    const { txns } = await inventory.data();
    const b = balances(txns);
    expect(storeQty(b, panel.id)).toBe(38);
    expect(storeQty(b, pipe.id)).toBe(7);
    const t = txns.find((x) => x.id === ch.txnId)!;
    expect(t).toMatchObject({ type: "issue", challanId: ch.id, reference: ch.code, projectId: nagpur });
    expect(projectUsage(txns, nagpur)).toEqual(expect.arrayContaining([{ itemId: panel.id, received: 12, returned: 0, net: 12 }]));
    const ev = await projects.events(nagpur, {});
    expect(ev.items.some((e) => e.text.startsWith("Material issued from the store: PUF panel × 12"))).toBe(true);

    const extraOnly = await repo.create(challan(nagpur, [{ qty: 2, text: "Sealant" }]));
    expect(extraOnly.txnId).toBeNull();
    expect(extraOnly.code).toBe(`DC-${today.slice(0, 4)}-0002`);
  });

  it("keeps the stock entry in step on edits and refuses more than the store holds", async () => {
    const { repo, inventory, projectId } = setup();
    const { panel } = await stock(inventory);
    const nagpur = await projectId("Nagpur");
    const ch = await repo.create(challan(nagpur, [{ itemId: panel.id, qty: 20 }]));
    await expect(repo.update(ch.id, challan(nagpur, [{ itemId: panel.id, qty: 51 }]))).rejects.toThrow(/Not enough stock/);
    await repo.update(ch.id, challan(nagpur, [{ itemId: panel.id, qty: 5 }]));
    let txns = (await inventory.data()).txns;
    expect(storeQty(balances(txns), panel.id)).toBe(45);
    expect(txns.filter((t) => t.challanId === ch.id)).toHaveLength(1);
    // Only extra lines left: the stock entry is cancelled and the stock comes back.
    const after = await repo.update(ch.id, challan(nagpur, [{ qty: 1, text: "Paint" }]));
    expect(after.txnId).toBeNull();
    txns = (await inventory.data()).txns;
    expect(storeQty(balances(txns), panel.id)).toBe(50);
    // Stock lines again: a new entry.
    const again = await repo.update(ch.id, challan(nagpur, [{ itemId: panel.id, qty: 2 }]));
    expect(again.txnId).not.toBeNull();
    expect(storeQty(balances((await inventory.data()).txns), panel.id)).toBe(48);
  });

  it("refuses a shortfall on create without using up the number", async () => {
    const { repo, inventory, projectId } = setup();
    const { panel } = await stock(inventory);
    const nagpur = await projectId("Nagpur");
    await expect(repo.create(challan(nagpur, [{ itemId: panel.id, qty: 60 }]))).rejects.toThrow(/Not enough stock/);
    expect(await repo.list()).toHaveLength(0);
    expect((await repo.create(challan(nagpur, [{ itemId: panel.id, qty: 1 }]))).code).toMatch(/-0001$/);
  });

  it("only Admin deletes; deleting cancels the stock entry", async () => {
    const { actor, repo, inventory, projectId } = setup();
    const { panel } = await stock(inventory);
    const nagpur = await projectId("Nagpur");
    const ch = await repo.create(challan(nagpur, [{ itemId: panel.id, qty: 10 }]));
    // The ledger can't cancel a challan's entry on its own.
    await expect(inventory.cancel(ch.txnId!, "oops")).rejects.toThrow(/edit or delete the challan/);
    actor.current = { id: "u_staff", role: "staff" };
    await expect(repo.remove(ch.id)).rejects.toThrow(/Only admins/);
    actor.current = { id: "u_admin", role: "admin" };
    await repo.remove(ch.id);
    expect(await repo.list()).toHaveLength(0);
    const { txns } = await inventory.data();
    expect(txns.find((t) => t.id === ch.txnId)!.cancelled?.reason).toMatch(/deleted/);
    expect(storeQty(balances(txns), panel.id)).toBe(50);
  });

  it("refuses closed projects, missing details and roles without access", async () => {
    const { actor, repo, inventory, projectId } = setup();
    const { panel } = await stock(inventory);
    const closed = await projectId("Agartala");
    await expect(repo.create(challan(closed, [{ itemId: panel.id, qty: 1 }]))).rejects.toThrow(/completed or cancelled/);
    const bad = challan(await projectId("Nagpur"), [{ itemId: panel.id, qty: 0 }]);
    bad.shipTo.name = "";
    await expect(repo.create(bad)).rejects.toThrow(/consignee/);
    actor.current = { id: "u_acc", role: "accountant" };
    await expect(repo.list()).rejects.toThrow(/Delivery challans/);
  });
});

describe("returnable item challans", () => {
  async function tools(inventory: LocalInventoryRepository) {
    const drill = await inventory.createItem({ kind: "permanent", name: "Drill machine", category: "tools", unit: "nos", spec: "Bosch", minStock: null });
    await inventory.record({ ...addBase(), lines: [{ itemId: drill.id, qty: 6 }], to: STORE });
    return drill;
  }
  const addBase = (): TxnInput => ({ type: "add", date: today, lines: [], from: null, to: null, projectId: null, party: "", vendorId: null, clientId: null, reference: "", reason: "", note: "", attachment: null, expectedReturn: null });
  const returnable = (projectId: string, itemId: string, qty: number, expectedReturn: string | null = null): ChallanInput => ({ ...challan(projectId, [{ itemId, qty }]), kind: "returnable", from: STORE, expectedReturn });

  it("moves tools from the factory to the site with a return date, numbered on their own", async () => {
    const { repo, inventory, projects, projectId } = setup();
    const drill = await tools(inventory);
    const nagpur = await projectId("Nagpur");
    const back = addDays(today, 10);
    const rc = await repo.create(returnable(nagpur, drill.id, 2, back));
    const dc = await repo.create(challan(nagpur, [{ qty: 1, text: "Paint" }]));
    expect(rc.code).toBe(`RC-${today.slice(0, 4)}-0001`);
    expect(dc.code).toBe(`DC-${today.slice(0, 4)}-0001`);
    const { txns } = await inventory.data();
    const t = txns.find((x) => x.id === rc.txnId)!;
    expect(t).toMatchObject({ type: "move", from: STORE, to: { kind: "site", projectId: nagpur }, expectedReturn: back, challanId: rc.id, reference: rc.code });
    const b = balances(txns);
    expect(b.get(`${drill.id}|factory`)).toBe(4);
    expect(b.get(`${drill.id}|site:${nagpur}`)).toBe(2);
    const site = await inventory.projectInventory(nagpur);
    expect(site.tools).toEqual([expect.objectContaining({ itemId: drill.id, qty: 2, dueBack: back })]);
    const ev = await projects.events(nagpur, {});
    expect(ev.items.some((e) => e.text.startsWith("Tools sent to site: Drill machine × 2"))).toBe(true);
  });

  it("keeps the move in step on edits, refuses more than the place holds, and deleting brings the tools back", async () => {
    const { repo, inventory, projectId } = setup();
    const drill = await tools(inventory);
    const nagpur = await projectId("Nagpur");
    const rc = await repo.create(returnable(nagpur, drill.id, 2));
    await expect(repo.update(rc.id, returnable(nagpur, drill.id, 7))).rejects.toThrow(/Drill machine at Factory has 6/);
    // Variable items can't go on a returnable challan.
    const { panel } = await stock(inventory);
    await expect(repo.update(rc.id, returnable(nagpur, panel.id, 1))).rejects.toThrow(/variable item/);
    // The kind stays what it was saved as.
    const kept = await repo.update(rc.id, { ...returnable(nagpur, drill.id, 5), kind: "delivery" });
    expect(kept.kind).toBe("returnable");
    let b = balances((await inventory.data()).txns);
    expect(b.get(`${drill.id}|factory`)).toBe(1);
    await repo.remove(rc.id);
    b = balances((await inventory.data()).txns);
    expect(b.get(`${drill.id}|factory`)).toBe(6);
    expect(b.get(`${drill.id}|site:${nagpur}`) ?? 0).toBe(0);
  });

  it("refuses a return date before the challan date and a delivery challan with tools", async () => {
    const { repo, inventory, projectId } = setup();
    const drill = await tools(inventory);
    const nagpur = await projectId("Nagpur");
    await expect(repo.create(returnable(nagpur, drill.id, 1, addDays(today, -1)))).rejects.toThrow(/return date/);
    await expect(repo.create(challan(nagpur, [{ itemId: drill.id, qty: 1 }]))).rejects.toThrow(/permanent item/);
  });
});

describe("challan rules", () => {
  it("totals, merged stock lines, state codes and project defaults", () => {
    const g1 = { ...newGroup(), qty: 2, rate: 100, items: [newLine("stock", { itemId: "a", qty: 2 }), newLine("stock", { itemId: "a", qty: 3 }), newLine("extra", { description: "x", qty: 1 })] };
    const g2 = { ...newGroup(), qty: 1, rate: null, items: [] };
    expect(stockLines({ groups: [g1, g2] })).toEqual([{ itemId: "a", qty: 5 }]);
    expect(challanTotals({ groups: [g1, g2] })).toMatchObject({ qty: 3, amount: 200, unit: "Nos", hsn: [{ hsn: "940600", value: 200 }] });
    expect(challanTotals({ groups: [g2] }).amount).toBeNull();
    expect(stateCode("Maharashtra")).toBe("27");
    expect(stateCode("", "29ABCDE1234F1Z5")).toBe("29");
    const d = defaultsFromProject(
      { name: "Shed", siteLocation: "Panvel", siteAddress: "Bhokarpada, Panvel 410221", poNumber: "PO-7", poDate: "2026-11-01" },
      { name: "Kean Construction", address: "Dadar", city: "Mumbai", state: "Maharashtra", gstin: "27AAL" },
    );
    expect(d.shipTo).toMatchObject({ name: "Panvel", pin: "410221", stateCode: "27" });
    expect(d.billTo).toMatchObject({ name: "Kean Construction", address: "Dadar\nMumbai" });
    expect(d.refs).toEqual({ buyerOrderNo: "PO-7", buyerOrderDate: "2026-11-01", destination: "Panvel" });
  });
});
