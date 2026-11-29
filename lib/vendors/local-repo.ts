import { roleHasPage } from "@/lib/auth/roles";
import type { Role } from "@/lib/auth/types";
import { normalizePhone } from "@/lib/crm/rules";
import { CrmNotFoundError, ValidationError } from "@/lib/crm/types";
import { isSpend } from "@/lib/expenses/config";
import type { Expense } from "@/lib/expenses/types";
import type { InventoryItem, InventoryTxn } from "@/lib/inventory/types";
import { fyStart } from "@/lib/overview/periods";
import { todayIso } from "@/lib/projects/rules";
import { ProjectForbiddenError, type Project } from "@/lib/projects/types";
import type { SettingsStore } from "@/lib/settings/store";
import type { VendorActivity, VendorProject, VendorPurchase, VendorRepository } from "./repository";
import { findVendorDuplicates, groupNames, matchesVendor, validateQuickVendor, validateVendor, vendorDueDate } from "./rules";
import type { VendorStore } from "./store";
import type { ImportChoice, ImportGroup, PastName, QuickVendorInput, Vendor, VendorAccess, VendorDocument, VendorDuplicate, VendorInput, VendorListItem, VendorListParams, VendorStats } from "./types";

const clone = <T,>(v: T): T => JSON.parse(JSON.stringify(v)) as T;
const newId = (p: string) => `${p}_${typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : Math.random().toString(36).slice(2)}`;
const fmtQty = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(2).replace(/0+$/, ""));

export interface Actor {
  id: string;
  role: Role;
}

/** What the vendor pages read from (and link in) inventory and expenses. */
export interface VendorSources {
  inventory: {
    readAllTxns(): InventoryTxn[];
    readAllItems(): InventoryItem[];
    /** Sets vendorId on unlinked purchases / returns-to-vendor typed with one of these names. */
    linkVendorNames(names: string[], vendor: { id: string; name: string }, by: string): number;
  };
  expenses: {
    readAllExpenses(): Expense[];
    linkVendorNames(names: string[], vendor: { id: string; name: string }, by: string): number;
  };
  projects: { readAllProjects(): Project[] };
}

export interface LocalVendorOptions {
  store: VendorStore;
  settings: SettingsStore;
  sources: VendorSources;
  getActor: () => Promise<Actor | null>;
  latencyMs?: number;
  now?: () => number;
}

/** Entries that count as bought from / returned to a vendor. */
export const isVendorTxn = (t: InventoryTxn) => t.type === "purchase" || (t.type === "adjust" && t.reason === "returned_vendor");
/** Expenses that are real bills (not rejected or deleted). */
const liveExpense = (e: Expense) => e.status !== "rejected" && e.status !== "deleted";

/**
 * Vendors in lib/storage (Supabase when configured, otherwise this browser).
 * Vendors / Inventory / Expenses roles see and pick vendors; the Vendors page edits them; Expenses roles (who pay) see
 * PAN, bank details and money; only Admin imports names from past entries.
 */
export class LocalVendorRepository implements VendorRepository {
  readonly label = "This browser (temporary)";
  private readonly latencyMs: number;
  private readonly now: () => number;

  constructor(private readonly o: LocalVendorOptions) {
    this.latencyMs = o.latencyMs ?? 100;
    this.now = o.now ?? (() => Date.now());
  }

  private async delay() {
    if (this.latencyMs > 0) await new Promise((r) => setTimeout(r, this.latencyMs));
  }
  private iso() {
    return new Date(this.now()).toISOString();
  }
  private today() {
    return todayIso(this.now());
  }
  private categories() {
    return this.o.settings.read().lists.vendorCategories.filter((c) => !c.archived).map((c) => c.value);
  }

  /* ---------- access ---------- */

  private accessOf(a: Actor): VendorAccess {
    const page = roleHasPage(a.role, "vendors");
    const money = roleHasPage(a.role, "expenses");
    const picker = page || roleHasPage(a.role, "inventory") || money;
    return { canView: picker, canQuickAdd: picker, canEdit: page, canSeeMoney: money, isAdmin: a.role === "admin" };
  }
  private async actor(): Promise<{ a: Actor; x: VendorAccess }> {
    await this.delay();
    const a = await this.o.getActor();
    if (!a) throw new ProjectForbiddenError("Please sign in again.");
    return { a, x: this.accessOf(a) };
  }
  private async viewer() {
    const r = await this.actor();
    if (!r.x.canView) throw new ProjectForbiddenError("Your role doesn't include Vendors.");
    return r;
  }
  private async editor() {
    const r = await this.actor();
    if (!r.x.canEdit) throw new ProjectForbiddenError("Your role doesn't include the Vendors page.");
    return r;
  }
  private async admin() {
    const r = await this.actor();
    if (!r.x.isAdmin) throw new ProjectForbiddenError("Only admins can import vendors.");
    return r;
  }
  /** PAN and bank details only for people who pay vendors. */
  private shown(v: Vendor, x: VendorAccess): Vendor {
    const c = clone(v);
    return x.canSeeMoney ? c : { ...c, pan: "", bank: null };
  }
  private find(list: Vendor[], id: string) {
    const v = list.find((x) => x.id === id);
    if (!v) throw new CrmNotFoundError("Vendor", id);
    return v;
  }

  async access(): Promise<VendorAccess> {
    return (await this.actor()).x;
  }

  /* ---------- figures ---------- */

  private fyFrom() {
    const [y, m] = this.today().split("-").map(Number);
    return `${fyStart(y, m)}-04-01`;
  }

  private statsFor(v: Vendor, txns: InventoryTxn[], expenses: Expense[], money: boolean): VendorStats {
    const mine = txns.filter((t) => t.vendorId === v.id && !t.cancelled && t.type === "purchase");
    const bills = expenses.filter((e) => e.vendorId === v.id && liveExpense(e));
    const today = this.today();
    const from = this.fyFrom();
    const unpaid = bills.filter((e) => e.status === "accepted");
    return {
      vendorId: v.id,
      purchases: mine.length,
      lastPurchase: mine.map((t) => t.date).sort().pop() ?? null,
      expenses: bills.length,
      spentFyPaise: money ? bills.filter((e) => isSpend(e.status) && e.date >= from).reduce((s, e) => s + e.amountPaise, 0) : null,
      unpaidPaise: money ? unpaid.reduce((s, e) => s + e.amountPaise, 0) : null,
      overduePaise: money ? unpaid.filter((e) => vendorDueDate(e.date, v.creditDays) < today).reduce((s, e) => s + e.amountPaise, 0) : null,
    };
  }

  async list(p: VendorListParams): Promise<VendorListItem[]> {
    const { x } = await this.viewer();
    const status = p.status ?? "active";
    const txns = this.o.sources.inventory.readAllTxns();
    const expenses = x.canSeeMoney ? this.o.sources.expenses.readAllExpenses() : this.o.sources.expenses.readAllExpenses().map((e) => ({ ...e, amountPaise: 0 }));
    return this.o.store
      .all()
      .filter((v) => (status === "all" ? true : status === "active" ? v.active : !v.active))
      .filter((v) => !p.category || v.categories.includes(p.category))
      .filter((v) => !p.city || v.city.trim().toLowerCase() === p.city.trim().toLowerCase())
      .filter((v) => !p.minRating || (v.rating ?? 0) >= p.minRating)
      .filter((v) => matchesVendor(v, p.search ?? ""))
      .sort((a, b) => Number(b.active) - Number(a.active) || a.name.localeCompare(b.name))
      .map((v) => ({ ...this.shown(v, x), stats: this.statsFor(v, txns, expenses, x.canSeeMoney) }));
  }

  async search(query: string, limit = 8, includeInactive = false): Promise<Vendor[]> {
    const { x } = await this.viewer();
    return this.o.store
      .all()
      .filter((v) => (includeInactive || v.active) && matchesVendor(v, query))
      .sort((a, b) => a.name.localeCompare(b.name))
      .slice(0, limit)
      .map((v) => this.shown(v, x));
  }

  async get(id: string): Promise<Vendor> {
    const { x } = await this.viewer();
    return this.shown(this.find(this.o.store.all(), id), x);
  }

  async activity(id: string): Promise<VendorActivity> {
    const { x } = await this.viewer();
    const v = this.find(this.o.store.all(), id);
    const txns = this.o.sources.inventory.readAllTxns();
    const items = new Map(this.o.sources.inventory.readAllItems().map((i) => [i.id, i]));
    const projects = new Map(this.o.sources.projects.readAllProjects().map((p) => [p.id, p]));
    const unit = (u: string) => this.o.settings.label("inventoryUnits", u);
    const all = this.o.sources.expenses.readAllExpenses();
    const bills = all.filter((e) => e.vendorId === id && liveExpense(e));
    const today = this.today();

    const purchases: VendorPurchase[] = txns
      .filter((t) => t.vendorId === id && isVendorTxn(t))
      .sort((a, b) => b.date.localeCompare(a.date) || b.at.localeCompare(a.at))
      .map((t) => {
        const p = t.projectId ? projects.get(t.projectId) : undefined;
        return {
          id: t.id,
          code: t.code,
          date: t.date,
          type: t.type === "purchase" ? "purchase" : "adjust",
          items: t.lines.map((l) => `${items.get(l.itemId)?.name ?? "item"} × ${fmtQty(Math.abs(l.qty))} ${unit(items.get(l.itemId)?.unit ?? "")}`.trim()).join(", "),
          where: t.type === "adjust" ? "Returned from the store" : p ? `${p.code} · ${p.name}` : "Into the store",
          projectId: t.projectId,
          reference: t.reference,
          cancelled: !!t.cancelled,
        };
      });

    const byProject = new Map<string, VendorProject>();
    const touch = (pid: string) => {
      const p = projects.get(pid);
      if (!p) return null;
      if (!byProject.has(pid)) byProject.set(pid, { projectId: pid, code: p.code, name: p.name, purchases: 0, expenses: 0, spentPaise: x.canSeeMoney ? 0 : null });
      return byProject.get(pid)!;
    };
    for (const t of txns) if (t.vendorId === id && t.type === "purchase" && !t.cancelled && t.projectId) touch(t.projectId)!.purchases++;
    for (const e of bills) {
      const r = touch(e.projectId);
      if (!r) continue;
      r.expenses++;
      if (r.spentPaise !== null && isSpend(e.status)) r.spentPaise += e.amountPaise;
    }

    return {
      stats: this.statsFor(v, txns, x.canSeeMoney ? all : all.map((e) => ({ ...e, amountPaise: 0 })), x.canSeeMoney),
      purchases,
      expenses: x.canSeeMoney
        ? clone(bills)
            .sort((a, b) => b.date.localeCompare(a.date))
            .map((e) => {
              const dueDate = vendorDueDate(e.date, v.creditDays);
              return { ...e, dueDate, overdue: e.status === "accepted" && dueDate < today };
            })
        : null,
      projects: [...byProject.values()].sort((a, b) => (b.spentPaise ?? 0) - (a.spentPaise ?? 0) || b.purchases + b.expenses - (a.purchases + a.expenses)),
    };
  }

  /* ---------- changes ---------- */

  async checkDuplicates(input: { name: string; gstin: string; phones: string[] }, excludeId?: string): Promise<VendorDuplicate[]> {
    await this.viewer();
    return findVendorDuplicates(input, this.o.store.all(), excludeId);
  }

  private clean(input: VendorInput, withMoney: boolean, cur?: Vendor): VendorInput {
    const contacts = input.contacts
      .filter((c) => c.name.trim() || c.phone.trim() || c.email.trim())
      .map((c) => ({ ...c, id: c.id || newId("vc"), name: c.name.trim(), phone: normalizePhone(c.phone) || c.phone.trim(), email: c.email.trim().toLowerCase() }));
    if (contacts.length && !contacts.some((c) => c.primary)) contacts[0].primary = true;
    let seenPrimary = false;
    for (const c of contacts) {
      if (c.primary && seenPrimary) c.primary = false;
      if (c.primary) seenPrimary = true;
    }
    const bank = input.bank && (input.bank.accountNumber.trim() || input.bank.ifsc.trim() || input.bank.accountName.trim())
      ? { accountName: input.bank.accountName.trim(), accountNumber: input.bank.accountNumber.replace(/\s/g, ""), ifsc: input.bank.ifsc.trim().toUpperCase(), bankName: input.bank.bankName.trim() }
      : null;
    const out: VendorInput = {
      name: input.name.trim().replace(/\s+/g, " "),
      categories: [...new Set(input.categories)],
      supplies: input.supplies.trim(),
      contacts,
      address: input.address.trim(),
      city: input.city.trim(),
      state: input.state.trim(),
      gstin: input.gstin.trim().toUpperCase(),
      // Without money access these fields aren't shown, so keep what is stored.
      pan: withMoney ? input.pan.trim().toUpperCase() : cur?.pan ?? "",
      bank: withMoney ? bank : cur?.bank ?? null,
      creditDays: input.creditDays,
      rating: input.rating,
      ratingNote: input.ratingNote.trim(),
      notes: input.notes.trim(),
    };
    const issues = validateVendor(out, { categories: this.categories(), withMoney });
    if (issues.length) throw new ValidationError(issues);
    return out;
  }

  /** The same GSTIN as another vendor is refused (phone / name matches are warnings on the form). */
  private uniqueGstin(gstin: string, list: Vendor[], excludeId?: string) {
    const dup = gstin && list.find((v) => v.id !== excludeId && v.gstin === gstin);
    if (dup) throw new ValidationError([`${dup.name} (${dup.code}) already has this GSTIN.`]);
  }

  async create(input: VendorInput): Promise<Vendor> {
    const { a, x } = await this.editor();
    const list = this.o.store.all();
    const c = this.clean(input, x.canSeeMoney);
    this.uniqueGstin(c.gstin, list);
    const v: Vendor = { ...c, id: newId("vn"), code: this.o.store.nextCode(), documents: [], active: true, createdAt: this.iso(), createdBy: a.id, updatedAt: this.iso() };
    this.o.store.save([...list, v]);
    return this.shown(v, x);
  }

  async quickCreate(input: QuickVendorInput): Promise<Vendor> {
    const { a, x } = await this.viewer();
    const issues = validateQuickVendor(input, this.categories());
    if (issues.length) throw new ValidationError(issues);
    const list = this.o.store.all();
    const gstin = input.gstin.trim().toUpperCase();
    this.uniqueGstin(gstin, list);
    const v: Vendor = {
      id: newId("vn"),
      code: this.o.store.nextCode(),
      name: input.name.trim().replace(/\s+/g, " "),
      categories: [...new Set(input.categories)],
      supplies: "",
      contacts: input.phone.trim() ? [{ id: newId("vc"), name: input.name.trim(), role: "sales", phone: normalizePhone(input.phone) || input.phone.trim(), email: "", primary: true }] : [],
      address: "",
      city: input.city.trim(),
      state: "",
      gstin,
      pan: "",
      bank: null,
      creditDays: null,
      rating: null,
      ratingNote: "",
      notes: "",
      documents: [],
      active: true,
      createdAt: this.iso(),
      createdBy: a.id,
      updatedAt: this.iso(),
    };
    this.o.store.save([...list, v]);
    return this.shown(v, x);
  }

  async update(id: string, input: VendorInput): Promise<Vendor> {
    const { x } = await this.editor();
    const list = this.o.store.all();
    const cur = this.find(list, id);
    const c = this.clean(input, x.canSeeMoney, cur);
    this.uniqueGstin(c.gstin, list, id);
    const next: Vendor = { ...cur, ...c, updatedAt: this.iso() };
    this.o.store.save(list.map((v) => (v.id === id ? next : v)));
    return this.shown(next, x);
  }

  async setActive(id: string, active: boolean): Promise<Vendor> {
    const { x } = await this.editor();
    const list = this.o.store.all();
    const next = { ...this.find(list, id), active, updatedAt: this.iso() };
    this.o.store.save(list.map((v) => (v.id === id ? next : v)));
    return this.shown(next, x);
  }

  async remove(id: string): Promise<void> {
    await this.editor();
    const list = this.o.store.all();
    const v = this.find(list, id);
    const used = this.o.sources.inventory.readAllTxns().some((t) => t.vendorId === id) || this.o.sources.expenses.readAllExpenses().some((e) => e.vendorId === id);
    if (used) throw new ValidationError([`${v.name} has purchases or expenses, so it can't be deleted. Mark it inactive instead.`]);
    this.o.store.save(list.filter((x) => x.id !== id));
  }

  async addDocument(id: string, doc: Omit<VendorDocument, "id" | "uploadedAt" | "uploadedBy">): Promise<Vendor> {
    const { a, x } = await this.editor();
    const kinds = this.o.settings.read().lists.vendorDocTypes.map((k) => k.value);
    if (!kinds.includes(doc.kind)) throw new ValidationError(["Choose the document type."]);
    const list = this.o.store.all();
    const cur = this.find(list, id);
    const next: Vendor = { ...cur, documents: [...cur.documents, { ...doc, id: newId("vd"), uploadedAt: this.iso(), uploadedBy: a.id }], updatedAt: this.iso() };
    this.o.store.save(list.map((v) => (v.id === id ? next : v)));
    return this.shown(next, x);
  }

  async removeDocument(id: string, docId: string): Promise<Vendor> {
    const { x } = await this.editor();
    const list = this.o.store.all();
    const cur = this.find(list, id);
    const next: Vendor = { ...cur, documents: cur.documents.filter((d) => d.id !== docId), updatedAt: this.iso() };
    this.o.store.save(list.map((v) => (v.id === id ? next : v)));
    return this.shown(next, x);
  }

  /* ---------- import from past entries ---------- */

  private pastNameCounts(): PastName[] {
    const m = new Map<string, PastName>();
    const key = (s: string) => s.trim().replace(/\s+/g, " ").toLowerCase();
    const add = (name: string, kind: "purchases" | "expenses") => {
      if (!name.trim()) return;
      const k = key(name);
      const cur = m.get(k) ?? { name: name.trim().replace(/\s+/g, " "), purchases: 0, expenses: 0 };
      cur[kind]++;
      m.set(k, cur);
    };
    for (const t of this.o.sources.inventory.readAllTxns()) if (!t.vendorId && isVendorTxn(t) && !t.cancelled) add(t.party, "purchases");
    // Casual labour is paid to the workers, not a vendor.
    for (const e of this.o.sources.expenses.readAllExpenses()) if (!e.vendorId && !e.casual && liveExpense(e)) add(e.paidTo, "expenses");
    return [...m.values()];
  }

  async pastNames(): Promise<ImportGroup[]> {
    await this.admin();
    return groupNames(this.pastNameCounts(), this.o.store.all().filter((v) => v.active));
  }

  async importNames(choices: ImportChoice[]): Promise<{ created: number; linked: number }> {
    const { a } = await this.admin();
    let created = 0;
    let linked = 0;
    const defaultCategory = this.categories().includes("other") ? "other" : this.categories()[0];
    for (const c of choices) {
      if (!c.names.length) continue;
      let list = this.o.store.all();
      let v = c.vendorId ? this.find(list, c.vendorId) : undefined;
      if (!v) {
        const name = c.name.trim().replace(/\s+/g, " ");
        if (!name) throw new ValidationError(["Every vendor to create needs a name."]);
        v = { ...emptyVendor(name, defaultCategory), id: newId("vn"), code: this.o.store.nextCode(), createdAt: this.iso(), createdBy: a.id, updatedAt: this.iso() };
        list = this.o.store.all();
        this.o.store.save([...list, v]);
        created++;
      }
      linked += this.o.sources.inventory.linkVendorNames(c.names, { id: v.id, name: v.name }, a.id);
      linked += this.o.sources.expenses.linkVendorNames(c.names, { id: v.id, name: v.name }, a.id);
    }
    return { created, linked };
  }

  async resetDemoData() {
    this.o.store.clear();
  }
}

function emptyVendor(name: string, category: string): Omit<Vendor, "id" | "code" | "createdAt" | "createdBy" | "updatedAt"> {
  return { name, categories: category ? [category] : [], supplies: "", contacts: [], address: "", city: "", state: "", gstin: "", pan: "", bank: null, creditDays: null, rating: null, ratingNote: "", notes: "", documents: [], active: true };
}
