import { describe, expect, it } from "vitest";
import { LocalAttendanceRepository } from "@/lib/attendance/local-repo";
import { SessionStorageCrmRepository } from "@/lib/crm/session-repo";
import { SessionStorageRepository } from "@/lib/data/session-repo";
import { PeopleStore } from "@/lib/employees/store";
import { LocalExpenseRepository } from "@/lib/expenses/local-repo";
import { findDuplicates } from "@/lib/expenses/rules";
import type { Expense, ExpenseInput } from "@/lib/expenses/types";
import { LocalInventoryRepository } from "@/lib/inventory/local-repo";
import { STORE } from "@/lib/inventory/rules";
import type { TxnInput } from "@/lib/inventory/types";
import { NotificationStore } from "@/lib/notifications/store";
import { LocalProjectRepository, type Actor } from "@/lib/projects/local-repo";
import { addDays, todayIso } from "@/lib/projects/rules";
import { SettingsStore } from "@/lib/settings/store";
import { memoryStorage } from "@/lib/storage";
import { LocalVendorRepository } from "./local-repo";
import { findVendorDuplicates, groupNames, isValidIfsc, isValidPan, panOfGstin, validateVendor, vendorDueDate } from "./rules";
import { VendorStore } from "./store";
import type { Vendor, VendorInput } from "./types";

function setup() {
  const data = memoryStorage();
  const base = new Date();
  base.setHours(12, 0, 0, 0);
  const clock = { now: base.getTime() };
  const actor: { current: Actor | null } = { current: { id: "u_admin", role: "admin" } };
  const getActor = async () => actor.current;
  const quotes = new SessionStorageRepository(() => data, 0, true);
  const crm = new SessionStorageCrmRepository({ storage: () => data, quotes, getActor: async () => actor.current!.id, latencyMs: 0 });
  const people = new PeopleStore(() => data);
  const settings = new SettingsStore(() => data);
  const notifications = new NotificationStore(() => data, () => clock.now);
  const projects = new LocalProjectRepository({
    storage: () => data,
    sources: { enquiries: () => crm.readAllEnquiries(), clients: () => crm.readAllClients(), quotations: () => quotes.readAllRecords() },
    people,
    settings,
    notifications,
    getActor,
    latencyMs: 0,
    now: () => clock.now,
  });
  const store = new VendorStore(() => data, true, () => clock.now);
  const attendance = new LocalAttendanceRepository({ storage: () => data, people, settings, projects, notifications, getActor, latencyMs: 0, now: () => clock.now });
  const expenses = new LocalExpenseRepository({ storage: () => data, people, settings, projects, attendance, notifications, vendors: store, getActor, latencyMs: 0, now: () => clock.now });
  const inventory = new LocalInventoryRepository({ storage: () => data, people, settings, projects, notifications, vendors: store, getActor, latencyMs: 0, now: () => clock.now });
  const repo = new LocalVendorRepository({ store, settings, sources: { inventory, expenses, projects }, getActor, latencyMs: 0, now: () => clock.now });
  const today = todayIso(clock.now);
  const poly = async () => (await projects.list({ statuses: [] })).find((p) => p.name.includes("Poly houses"))!;
  return { actor, repo, store, inventory, expenses, today, poly };
}

const vendorInput = (o: Partial<VendorInput> = {}): VendorInput => ({
  name: "Shree Building Materials",
  categories: ["boards"],
  supplies: "Cement boards, primer",
  contacts: [{ id: "", name: "Manoj", role: "sales", phone: "98220 33445", email: "", primary: true }],
  address: "",
  city: "Pune",
  state: "Maharashtra",
  gstin: "27AAQFS1234K1Z9",
  pan: "AAQFS1234K",
  bank: { accountName: "Shree Building Materials", accountNumber: "1234 5678 9012", ifsc: "sbin0001234", bankName: "SBI" },
  creditDays: 30,
  rating: 4,
  ratingNote: "",
  notes: "",
  ...o,
});

const expenseInput = (today: string, o: Partial<ExpenseInput> = {}): ExpenseInput => ({
  date: today,
  category: "site",
  group: "",
  description: "Crane hire",
  amountPaise: 4_200_000,
  gstPaise: null,
  paidTo: "",
  quantity: null,
  unit: "",
  stage: "",
  bill: null,
  billNumber: "",
  ...o,
});

describe("vendor rules", () => {
  it("validates PAN, IFSC, GSTIN and checks the PAN against the GSTIN", () => {
    expect(isValidPan("aabcp1234f")).toBe(true);
    expect(isValidPan("AABC1234F")).toBe(false);
    expect(isValidIfsc("HDFC0001234")).toBe(true);
    expect(isValidIfsc("HDFC1001234")).toBe(false);
    expect(panOfGstin("27AAQFS1234K1Z9")).toBe("AAQFS1234K");
    const cats = { categories: ["boards"], withMoney: true };
    expect(validateVendor(vendorInput(), cats)).toEqual([]);
    expect(validateVendor(vendorInput({ pan: "AABCP1234F" }), cats).join()).toMatch(/doesn't match the PAN inside the GSTIN/);
    expect(validateVendor(vendorInput({ gstin: "27AAQ" }), cats).join()).toMatch(/GSTIN/);
    expect(validateVendor(vendorInput({ bank: { accountName: "", accountNumber: "12", ifsc: "X", bankName: "" } }), cats)).toHaveLength(3);
    expect(validateVendor(vendorInput({ categories: [] }), cats).join()).toMatch(/category/);
    expect(validateVendor(vendorInput({ creditDays: 400, rating: 6 }), cats)).toHaveLength(2);
    // Without money access PAN and bank aren't checked (they aren't on the form).
    expect(validateVendor(vendorInput({ pan: "bad" }), { ...cats, withMoney: false })).toEqual([]);
  });

  it("finds duplicates by GSTIN, phone or a similar name, and works out due dates", () => {
    const v = { id: "a", code: "VN-0001", name: "JSW Steel Ltd.", gstin: "27AAACJ4323N1ZK", contacts: [{ phone: "9822011122" }] } as Vendor;
    expect(findVendorDuplicates({ name: "X", gstin: "27aaacj4323n1zk", phones: [] }, [v])[0]).toMatchObject({ why: "gstin", hard: true });
    expect(findVendorDuplicates({ name: "X", gstin: "", phones: ["+91 98220 11122"] }, [v])[0]).toMatchObject({ why: "phone", hard: true });
    expect(findVendorDuplicates({ name: "JSW Steel", gstin: "", phones: [] }, [v])[0]).toMatchObject({ why: "name", hard: false });
    expect(findVendorDuplicates({ name: "JSW Steel", gstin: "", phones: [] }, [v], "a")).toEqual([]);
    expect(vendorDueDate("2026-11-01", 30)).toBe("2026-12-01");
    expect(vendorDueDate("2026-11-01", null)).toBe("2026-11-01");
  });

  it("groups past spellings of the same vendor and matches existing vendors", () => {
    const g = groupNames(
      [
        { name: "JSW steel", purchases: 0, expenses: 1 },
        { name: "JSW Steel Ltd.", purchases: 1, expenses: 3 },
        { name: "Jindal Steel", purchases: 0, expenses: 1 },
      ],
      [{ id: "v1", name: "JSW Steel Limited" }],
    );
    expect(g).toHaveLength(2);
    expect(g[0]).toMatchObject({ name: "JSW Steel Ltd.", existingId: "v1" });
    expect(g[0].spellings.map((s) => s.name)).toEqual(["JSW Steel Ltd.", "JSW steel"]);
    expect(g[1]).toMatchObject({ name: "Jindal Steel", existingId: null });
  });
});

describe("LocalVendorRepository", () => {
  it("seeds demo vendors linked to demo purchases and expenses, with spend and unpaid bills", async () => {
    const { repo } = setup();
    const list = await repo.list({});
    const jsw = list.find((v) => v.name === "JSW Steel Ltd.")!;
    expect(jsw.code).toBe("VN-0001");
    expect(jsw.stats.expenses).toBeGreaterThan(0);
    expect(jsw.stats.unpaidPaise).toBeGreaterThan(0); // Talegaon steel bill is accepted, not paid
    const lloyd = list.find((v) => v.name === "Lloyd Insulations")!;
    expect(lloyd.stats.purchases).toBe(1);
    const act = await repo.activity(jsw.id);
    expect(act.projects.length).toBeGreaterThan(0);
    expect(act.expenses!.every((e) => e.vendorId === jsw.id)).toBe(true);
  });

  it("adds, edits and protects vendors by role; bank details only for people who pay", async () => {
    const { repo, actor } = setup();
    const v = await repo.create(vendorInput());
    expect(v).toMatchObject({ code: "VN-0009", pan: "AAQFS1234K", bank: { accountNumber: "123456789012", ifsc: "SBIN0001234" } });
    await expect(repo.create(vendorInput({ name: "Other name" }))).rejects.toThrow(/already has this GSTIN/);

    // Staff (Vendors page, no Expenses): sees the vendor without PAN / bank, and editing keeps them.
    actor.current = { id: "u_staff", role: "staff" };
    const seen = await repo.get(v.id);
    expect(seen).toMatchObject({ pan: "", bank: null });
    expect((await repo.list({ search: "shree building" }))[0].stats.spentFyPaise).toBeNull();
    await repo.update(v.id, { ...vendorInput({ pan: "", bank: null }), city: "Chakan" });
    actor.current = { id: "u_admin", role: "admin" };
    expect(await repo.get(v.id)).toMatchObject({ city: "Chakan", pan: "AAQFS1234K", bank: { ifsc: "SBIN0001234" } });

    // Accountant (Expenses, no Vendors page): can see and quick-add, not edit.
    actor.current = { id: "e_meera", role: "accountant" };
    const acc = await repo.access();
    expect(acc).toMatchObject({ canView: true, canQuickAdd: true, canSeeMoney: true });
    // A role without Vendors / Inventory / Expenses sees nothing.
    actor.current = { id: "u_x", role: "nobody" };
    await expect(repo.list({})).rejects.toThrow(/Vendors/);
  });

  it("quick-adds from a purchase, hides inactive vendors from pickers and refuses to delete used ones", async () => {
    const { repo, inventory, today } = setup();
    const v = await repo.quickCreate({ name: "Om Sai Hardware", categories: ["hardware"], phone: "9876501234", gstin: "", city: "Chakan" });
    expect(v.contacts[0]).toMatchObject({ phone: "9876501234", primary: true });
    expect((await repo.search("om sai")).map((x) => x.id)).toEqual([v.id]);
    const { items } = await inventory.data();
    const screws = items.find((i) => i.name === "Self-drilling screws")!;
    const purchase = (o: Partial<TxnInput>): TxnInput => ({ type: "purchase", date: today, lines: [{ itemId: screws.id, qty: 5 }], from: null, to: STORE, projectId: null, party: "", clientId: null, reference: "", reason: "", note: "", attachment: null, expectedReturn: null, ...o });
    const t = await inventory.record(purchase({ vendorId: v.id, party: "typed" }));
    expect(t).toMatchObject({ vendorId: v.id, party: "Om Sai Hardware" });
    await expect(repo.remove(v.id)).rejects.toThrow(/can't be deleted/);
    await repo.setActive(v.id, false);
    expect(await repo.search("om sai")).toEqual([]);
    await expect(inventory.record(purchase({ vendorId: v.id }))).rejects.toThrow(/inactive/);
    // Returned to the vendor: the vendor is required.
    const adjust = { ...purchase({}), type: "adjust" as const, to: null, reason: "returned_vendor", lines: [{ itemId: screws.id, qty: -2 }] };
    await expect(inventory.record({ ...adjust, vendorId: null })).rejects.toThrow(/went back to/);
    await inventory.record({ ...adjust, vendorId: "vn_seed_8" });
    const unbrako = await repo.activity("vn_seed_8");
    expect(unbrako.purchases[0]).toMatchObject({ type: "adjust", items: expect.stringContaining("Self-drilling screws × 2") });
    // An unused vendor can be deleted.
    const spare = await repo.quickCreate({ name: "Spare Co", categories: ["other"], phone: "", gstin: "", city: "" });
    await repo.remove(spare.id);
    expect(await repo.search("spare")).toEqual([]);
  });

  it("links expenses to a vendor (or a typed one-off payee) and flags overdue unpaid bills", async () => {
    const { repo, expenses, poly, today } = setup();
    const p = await poly();
    const crane = (await repo.search("sai krupa"))[0];
    const e = await expenses.create(p.id, expenseInput(addDays(today, -10), { vendorId: crane.id, paidTo: "whatever" }), { status: "accepted" });
    expect(e).toMatchObject({ vendorId: crane.id, paidTo: "Sai Krupa Cranes" });
    const oneOff = await expenses.create(p.id, expenseInput(today, { paidTo: "Local tea stall" }), { status: "accepted" });
    expect(oneOff.vendorId).toBeNull();
    const act = await repo.activity(crane.id);
    const mine = act.expenses!.find((x) => x.id === e.id)!;
    expect(mine).toMatchObject({ dueDate: addDays(today, -3), overdue: true }); // 7 days credit
    expect(act.stats.overduePaise).toBeGreaterThanOrEqual(4_200_000);
    // Duplicate check matches the same vendor whatever the typed name.
    const dup = findDuplicates({ billNumber: "", paidTo: "S K Cranes", vendorId: crane.id, amountPaise: 4_200_000, date: addDays(today, -10) }, [e as Expense]);
    expect(dup).toHaveLength(1);
    // Search by vendor.
    expect((await expenses.list({ vendorId: crane.id })).items.some((x) => x.id === e.id)).toBe(true);
  });

  it("imports names typed in past entries: groups them, creates vendors and links the entries", async () => {
    const { repo, actor, expenses } = setup();
    actor.current = { id: "u_staff", role: "staff" };
    await expect(repo.pastNames()).rejects.toThrow(/Only admins/);
    actor.current = { id: "u_admin", role: "admin" };
    const groups = await repo.pastNames();
    const names = groups.flatMap((g) => g.spellings.map((s) => s.name));
    expect(names).toEqual(expect.arrayContaining(["Shree Building Materials", "Jindal Steel"]));
    expect(names).not.toContain("JSW Steel Ltd."); // already linked
    expect(names.some((n) => /casual/i.test(n))).toBe(false);
    const jindal = groups.find((g) => g.name === "Jindal Steel")!;
    const r = await repo.importNames([{ names: jindal.spellings.map((s) => s.name), vendorId: null, name: "Jindal Steel & Power" }]);
    expect(r).toEqual({ created: 1, linked: 1 });
    const v = (await repo.search("jindal"))[0];
    expect(v).toMatchObject({ name: "Jindal Steel & Power", categories: ["other"] });
    const linked = (await expenses.list({ vendorId: v.id })).items;
    expect(linked).toHaveLength(1);
    expect(linked[0].paidTo).toBe("Jindal Steel"); // the bill keeps the name it was entered with
    expect((await repo.pastNames()).some((g) => g.name === "Jindal Steel")).toBe(false);
  });
});
