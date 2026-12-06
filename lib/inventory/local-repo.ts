import { roleHasPage } from "@/lib/auth/roles";
import type { Role } from "@/lib/auth/types";
import { CrmNotFoundError, ValidationError } from "@/lib/crm/types";
import { formatDate } from "@/lib/format";
import type { PeopleStore } from "@/lib/employees/store";
import type { NotificationStore } from "@/lib/notifications/store";
import type { NewNotification } from "@/lib/notifications/types";
import type { EventInput, LocalProjectRepository } from "@/lib/projects/local-repo";
import { onTeam, todayIso } from "@/lib/projects/rules";
import { ProjectForbiddenError, type Project } from "@/lib/projects/types";
import type { SettingsStore } from "@/lib/settings/store";
import { appStorage, type KeyValueStorage } from "@/lib/storage";
import { sameTypedName } from "@/lib/vendors/rules";
import type { VendorStore } from "@/lib/vendors/store";
import type { InventoryRepository } from "./repository";
import { STORE, TXN_KIND, balances, firstShortfall, fmtQty, formatItemCode, formatTxnCode, holdings, matchesTxn, placeFromKey, placeLabel, projectUsage, storeQty, validateTxn } from "./rules";
import { seedInventory } from "./seed";
import type { InventoryAccess, InventoryData, InventoryItem, InventoryTxn, ItemInput, Place, ProjectInventory, TxnFilters, TxnInput, TxnLine } from "./types";

export const INVENTORY_ITEMS_KEY = "pppl.inventory-items.v1";
export const INVENTORY_TXNS_KEY = "pppl.inventory-txns.v1";
export const INVENTORY_COUNTERS_KEY = "pppl.inventory-counters.v1";

const clone = <T,>(v: T): T => JSON.parse(JSON.stringify(v)) as T;
const newId = (p: string) => `${p}_${typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : Math.random().toString(36).slice(2)}`;

export interface Actor {
  id: string;
  role: Role;
}

export interface ChallanIssueInput {
  challanId: string;
  code: string;
  /** "Delivery challan" / "Returnable item challan", for the entry's purpose and the project timeline. */
  title?: string;
  date: string;
  projectId: string;
  lines: TxnLine[];
  /** Returnable challans: company tools move from this place to the project's site (an inventory "move"). */
  move?: { from: Place; expectedReturn: string | null };
}

export interface LocalInventoryOptions {
  storage?: () => KeyValueStorage;
  people: PeopleStore;
  settings: SettingsStore;
  projects: Pick<LocalProjectRepository, "readAllProjects" | "appendEvents">;
  notifications: NotificationStore;
  /** Purchases and returns to vendor are linked to a vendor from the Vendors list. */
  vendors: VendorStore;
  getActor: () => Promise<Actor | null>;
  latencyMs?: number;
  seed?: boolean;
  now?: () => number;
}

/**
 * Inventory in lib/storage (Supabase when configured, otherwise this browser). Admin and roles with the Inventory page
 * record everything; only Admin cancels an entry. A project's team can read its Inventory tab.
 */
export class LocalInventoryRepository implements InventoryRepository {
  readonly label = "This browser (temporary)";
  private readonly storage: () => KeyValueStorage;
  private readonly latencyMs: number;
  private readonly now: () => number;

  constructor(private readonly o: LocalInventoryOptions) {
    this.storage = o.storage ?? appStorage;
    this.latencyMs = o.latencyMs ?? 100;
    this.now = o.now ?? (() => Date.now());
  }

  /* ---------- storage ---------- */

  private async delay() {
    if (this.latencyMs > 0) await new Promise((r) => setTimeout(r, this.latencyMs));
  }
  private iso() {
    return new Date(this.now()).toISOString();
  }
  private today() {
    return todayIso(this.now());
  }
  private ensure() {
    if (this.storage().getItem(INVENTORY_ITEMS_KEY) !== null) return;
    if (this.o.seed === false) {
      this.storage().setItem(INVENTORY_ITEMS_KEY, "[]");
      this.storage().setItem(INVENTORY_TXNS_KEY, "[]");
      return;
    }
    const s = seedInventory({ now: this.now(), projects: this.o.projects.readAllProjects() });
    this.storage().setItem(INVENTORY_ITEMS_KEY, JSON.stringify(s.items));
    this.storage().setItem(INVENTORY_TXNS_KEY, JSON.stringify(s.txns));
    this.storage().setItem(INVENTORY_COUNTERS_KEY, JSON.stringify(s.counters));
  }
  private read<T>(key: string): T[] {
    this.ensure();
    try {
      const v = JSON.parse(this.storage().getItem(key) ?? "[]");
      return Array.isArray(v) ? (v as T[]) : [];
    } catch {
      return [];
    }
  }
  private items() {
    return this.read<InventoryItem>(INVENTORY_ITEMS_KEY);
  }
  private txns() {
    return this.read<InventoryTxn>(INVENTORY_TXNS_KEY);
  }
  private saveItems(list: InventoryItem[]) {
    this.storage().setItem(INVENTORY_ITEMS_KEY, JSON.stringify(list));
  }
  private saveTxns(list: InventoryTxn[]) {
    this.storage().setItem(INVENTORY_TXNS_KEY, JSON.stringify(list));
  }
  private next(counter: string) {
    let c: Record<string, number> = {};
    try {
      c = JSON.parse(this.storage().getItem(INVENTORY_COUNTERS_KEY) ?? "{}") ?? {};
    } catch {
      c = {};
    }
    const n = (c[counter] ?? 0) + 1;
    this.storage().setItem(INVENTORY_COUNTERS_KEY, JSON.stringify({ ...c, [counter]: n }));
    return n;
  }

  /* ---------- access ---------- */

  private async actor(): Promise<Actor> {
    await this.delay();
    const a = await this.o.getActor();
    if (!a) throw new ProjectForbiddenError("Please sign in again.");
    return a;
  }
  private async editor(): Promise<Actor> {
    const a = await this.actor();
    if (!roleHasPage(a.role, "inventory")) throw new ProjectForbiddenError("Your role doesn't include Inventory.");
    return a;
  }
  private projects() {
    return this.o.projects.readAllProjects();
  }
  private project(id: string): Project {
    const p = this.projects().find((x) => x.id === id);
    if (!p) throw new CrmNotFoundError("Project", id);
    return p;
  }
  private projectName(id: string) {
    const p = this.projects().find((x) => x.id === id);
    return p ? p.name : "a project";
  }
  private reasons() {
    return this.o.settings.read().lists.inventoryReasons.filter((r) => !r.archived).map((r) => r.value);
  }
  /** Enabled logins whose role has the Inventory page (Admins included), of active employees. */
  private inventoryPeople() {
    const active = new Set(this.o.people.employees().filter((e) => e.status === "active").map((e) => e.id));
    return this.o.people
      .logins()
      .filter((l) => l.enabled && active.has(l.employeeId) && roleHasPage(l.role, "inventory"))
      .map((l) => l.employeeId);
  }

  async access(): Promise<InventoryAccess> {
    const a = await this.actor();
    const ok = roleHasPage(a.role, "inventory");
    return { canView: ok, canEdit: ok, isAdmin: a.role === "admin" };
  }

  async data(): Promise<InventoryData> {
    // Read-only for the Company overview as well.
    const a = await this.actor();
    if (!roleHasPage(a.role, "inventory") && !roleHasPage(a.role, "overview")) throw new ProjectForbiddenError("Your role doesn't include Inventory.");
    return {
      items: clone(this.items()),
      txns: clone(this.txns()),
      projects: this.projects().map((p) => ({ id: p.id, code: p.code, name: p.name, status: p.status })),
    };
  }

  async listTxns(f: TxnFilters): Promise<InventoryTxn[]> {
    await this.editor();
    return clone(this.txns().filter((t) => matchesTxn(t, f))).sort((a, b) => b.date.localeCompare(a.date) || b.at.localeCompare(a.at));
  }

  /* ---------- items ---------- */

  private checkItem(input: ItemInput, others: InventoryItem[]) {
    const issues: string[] = [];
    const lists = this.o.settings.read().lists;
    if (!input.name.trim()) issues.push("Enter the item name.");
    if (!lists.inventoryCategories.some((c) => c.value === input.category)) issues.push("Choose the category.");
    if (!lists.inventoryUnits.some((u) => u.value === input.unit)) issues.push("Choose the unit.");
    if (input.minStock !== null && (!Number.isFinite(input.minStock) || input.minStock < 0)) issues.push("The minimum stock can't be negative.");
    const dup = others.find((i) => i.kind === input.kind && !i.archived && i.name.trim().toLowerCase() === input.name.trim().toLowerCase() && i.spec.trim().toLowerCase() === input.spec.trim().toLowerCase());
    if (dup) issues.push(`${dup.name} (${dup.code}) already exists.`);
    if (issues.length) throw new ValidationError(issues);
  }

  async createItem(input: ItemInput): Promise<InventoryItem> {
    const a = await this.editor();
    const list = this.items();
    this.checkItem(input, list);
    const item: InventoryItem = {
      id: newId("inv"),
      code: formatItemCode(input.kind, this.next(input.kind)),
      kind: input.kind,
      name: input.name.trim(),
      category: input.category,
      unit: input.unit,
      spec: input.spec.trim(),
      minStock: input.kind === "variable" ? input.minStock : null,
      archived: false,
      createdAt: this.iso(),
      createdBy: a.id,
    };
    this.saveItems([...list, item]);
    return clone(item);
  }

  async updateItem(id: string, patch: Partial<Omit<ItemInput, "kind">> & { archived?: boolean }): Promise<InventoryItem> {
    await this.editor();
    const list = this.items();
    const cur = list.find((i) => i.id === id);
    if (!cur) throw new CrmNotFoundError("Item", id);
    const next: InventoryItem = { ...cur, ...patch, name: (patch.name ?? cur.name).trim(), spec: (patch.spec ?? cur.spec).trim() };
    if (next.kind === "permanent") next.minStock = null;
    if (!next.archived) this.checkItem(next, list.filter((i) => i.id !== id));
    this.saveItems(list.map((i) => (i.id === id ? next : i)));
    return clone(next);
  }

  /* ---------- transactions ---------- */

  async record(input: TxnInput): Promise<InventoryTxn> {
    const a = await this.editor();
    return this.commit(input, a);
  }

  private commit(input: TxnInput, a: Actor): InventoryTxn {
    const items = this.items();
    const t: TxnInput = {
      ...input,
      party: input.party.trim(),
      reference: input.reference.trim(),
      reason: input.reason.trim(),
      note: input.note.trim(),
      lines: input.lines.map((l) => ({ itemId: l.itemId, qty: Number(l.qty) })),
    };
    // Each type has fixed places; set them here so the screens can't get them wrong.
    if (t.type === "sale" || t.type === "issue" || t.type === "adjust") t.from = STORE;
    if (t.type === "return") {
      t.from = t.projectId ? { kind: "site", projectId: t.projectId } : null;
      t.to = STORE;
    }
    if (t.type === "issue") t.to = t.projectId ? { kind: "site", projectId: t.projectId } : null;
    if (t.type === "purchase" && t.to?.kind === "site") t.projectId = t.to.projectId;
    if (t.type === "purchase" && t.to?.kind === "factory") t.projectId = null;
    if (t.type === "move" || t.type === "add" || t.type === "write_off") {
      const site = [t.to, t.from].find((p) => p?.kind === "site");
      t.projectId = site && site.kind === "site" ? site.projectId : null;
    }
    if (t.type !== "move" || t.to?.kind !== "site") t.expectedReturn = null;
    if (t.type !== "sale") t.clientId = null;
    // Purchases and returns to the vendor name the vendor from the list; the name is kept as it is today.
    const needsVendor = t.type === "purchase" || (t.type === "adjust" && t.reason === "returned_vendor");
    if (needsVendor) {
      const v = this.o.vendors.find(t.vendorId);
      if (!v) throw new ValidationError([t.type === "purchase" ? "Choose the vendor (or add a new one)." : "Choose the vendor the material went back to."]);
      if (!v.active) throw new ValidationError([`${v.name} is marked inactive; choose another vendor or make it active again.`]);
      t.party = v.name;
      t.vendorId = v.id;
    } else t.vendorId = null;

    const open = (id: string) => {
      const p = this.projects().find((x) => x.id === id);
      return !!p && (p.status === "active" || p.status === "on_hold");
    };
    // A move back from a closed site is allowed: that's how tools come home.
    const openOrReturning = (id: string) => open(id) || (t.type === "move" && t.from?.kind === "site" && t.from.projectId === id && t.to?.kind !== "site") || (t.type === "write_off" && t.from?.kind === "site");
    const issues = validateTxn(t, { items, today: this.today(), openProject: openOrReturning, reasons: this.reasons() });
    if (issues.length) throw new ValidationError(issues);

    const all = this.txns();
    const txn: InventoryTxn = { ...t, id: newId("itx"), code: formatTxnCode(new Date(this.now()).getFullYear(), this.next(`txn-${new Date(this.now()).getFullYear()}`)), by: a.id, at: this.iso(), cancelled: null };
    const after = [...all, txn];
    this.checkShortfall(after, items);
    this.saveTxns(after);
    this.projectEvent(txn, items, a.id);
    this.lowStockNotices(all, after, items, txn);
    return clone(txn);
  }

  async cancel(id: string, reason: string): Promise<InventoryTxn> {
    const a = await this.actor();
    if (a.role !== "admin") throw new ProjectForbiddenError("Only admins can cancel an inventory entry.");
    if (!reason.trim()) throw new ValidationError(["Give the reason for cancelling."]);
    const all = this.txns();
    const cur = all.find((t) => t.id === id);
    if (!cur) throw new CrmNotFoundError("Inventory entry", id);
    if (cur.cancelled) throw new ValidationError(["This entry is already cancelled."]);
    if (cur.challanId) throw new ValidationError([`This entry belongs to challan ${cur.reference}: edit or delete the challan instead.`]);
    const next = { ...cur, cancelled: { by: a.id, at: this.iso(), reason: reason.trim() } };
    const after = all.map((t) => (t.id === id ? next : t));
    this.checkShortfall(after, this.items(), "Cancelling it would leave");
    this.saveTxns(after);
    if (cur.projectId) this.o.projects.appendEvents([{ projectId: cur.projectId, by: a.id, event: { type: "detail", text: `Inventory entry ${cur.code} cancelled: ${reason.trim()}`, source: { kind: "section", id: "inventory" } } }]);
    return clone(next);
  }

  /* ---------- delivery challans (the challan module checks access) ---------- */

  /** Records a challan's stock: a store issue (delivery challan) or a move of tools to the site (returnable challan). */
  challanIssue(a: Actor, c: ChallanIssueInput): InventoryTxn {
    return this.commit(
      {
        type: c.move ? "move" : "issue",
        date: c.date,
        lines: c.lines,
        from: c.move ? c.move.from : STORE,
        to: { kind: "site", projectId: c.projectId },
        projectId: c.projectId,
        party: "",
        vendorId: null,
        clientId: null,
        reference: c.code,
        reason: `${c.title ?? "Delivery challan"} ${c.code}`,
        note: "",
        attachment: null,
        expectedReturn: c.move ? c.move.expectedReturn : null,
        challanId: c.challanId,
      },
      a,
    );
  }

  /** Changes a challan's entry in place (same entry code): new date, project, lines, and for moves the place and return date. */
  reviseChallanIssue(a: Actor, txnId: string, c: ChallanIssueInput): InventoryTxn {
    const all = this.txns();
    const cur = all.find((t) => t.id === txnId);
    if (!cur) throw new CrmNotFoundError("Inventory entry", txnId);
    if (cur.cancelled) throw new ValidationError(["The stock entry of this challan was cancelled."]);
    const items = this.items();
    const next: InventoryTxn = {
      ...cur,
      date: c.date,
      projectId: c.projectId,
      to: { kind: "site", projectId: c.projectId },
      lines: c.lines.map((l) => ({ itemId: l.itemId, qty: Number(l.qty) })),
      reference: c.code,
      reason: `${c.title ?? "Delivery challan"} ${c.code}`,
      ...(cur.type === "move" && c.move ? { from: c.move.from, expectedReturn: c.move.expectedReturn } : {}),
    };
    const open = (id: string) => {
      const p = this.projects().find((x) => x.id === id);
      return !!p && (p.status === "active" || p.status === "on_hold");
    };
    // The challan's own project may have closed since it was made; edits to it stay allowed.
    const issues = validateTxn(next, { items, today: this.today(), openProject: (id) => open(id) || id === cur.projectId, reasons: this.reasons() });
    if (issues.length) throw new ValidationError(issues);
    const after = all.map((t) => (t.id === txnId ? next : t));
    this.checkShortfall(after, items);
    this.saveTxns(after);
    if (next.projectId)
      this.o.projects.appendEvents([
        { projectId: next.projectId, by: a.id, event: { type: "detail", text: `${c.title ?? "Delivery challan"} ${c.code} updated: ${this.linesText(next, items)} (${next.code})`, source: { kind: "section", id: "inventory" } } },
      ]);
    this.lowStockNotices(all, after, items, next);
    return clone(next);
  }

  /** Cancels a challan's issue (challan deleted, or no stock lines left): the stock goes back to the store. */
  voidChallanIssue(a: Actor, txnId: string, reason: string): void {
    const all = this.txns();
    const cur = all.find((t) => t.id === txnId);
    if (!cur || cur.cancelled) return;
    const after = all.map((t) => (t.id === txnId ? { ...t, cancelled: { by: a.id, at: this.iso(), reason } } : t));
    this.checkShortfall(after, this.items(), "Cancelling it would leave");
    this.saveTxns(after);
    if (cur.projectId)
      this.o.projects.appendEvents([{ projectId: cur.projectId, by: a.id, event: { type: "detail", text: `Inventory entry ${cur.code} cancelled: ${reason}`, source: { kind: "section", id: "inventory" } } }]);
  }

  private checkShortfall(txns: InventoryTxn[], items: InventoryItem[], lead = "Not enough stock:") {
    const s = firstShortfall(txns);
    if (!s) return;
    const it = items.find((i) => i.id === s.itemId);
    const unit = it ? this.o.settings.label("inventoryUnits", it.unit) : "";
    const where = placeLabel(placeFromKey(s.place), (id) => this.projectName(id));
    throw new ValidationError([
      `${lead} ${it?.name ?? "an item"} at ${where === "Factory" && it?.kind === "variable" ? "the store" : where} has ${fmtQty(Math.max(0, s.qty))} ${unit} on ${formatDate(s.date)}${lead === "Not enough stock:" ? "" : " short"}.`,
    ]);
  }

  private linesText(txn: InventoryTxn, items: InventoryItem[]) {
    return txn.lines
      .map((l) => {
        const it = items.find((i) => i.id === l.itemId);
        return `${it?.name ?? "item"} × ${fmtQty(l.qty)} ${it ? this.o.settings.label("inventoryUnits", it.unit) : ""}`.trim();
      })
      .join(", ");
  }

  private projectEvent(txn: InventoryTxn, items: InventoryItem[], by: string) {
    if (!txn.projectId) return;
    const what = this.linesText(txn, items);
    const text =
      txn.type === "purchase"
        ? `Material bought for this project from ${txn.party}: ${what}`
        : txn.type === "issue"
          ? `Material issued from the store: ${what}`
          : txn.type === "return"
            ? `Material returned to the store: ${what}`
            : txn.type === "move" && txn.to?.kind === "site" && txn.to.projectId === txn.projectId
              ? `Tools sent to site: ${what}${txn.expectedReturn ? ` (due back ${txn.expectedReturn})` : ""}`
              : txn.type === "move"
                ? `Tools taken back from site: ${what}`
                : txn.type === "write_off"
                  ? `Tools written off at site (${this.o.settings.label("inventoryReasons", txn.reason)}): ${what}`
                  : "";
    if (!text) return;
    this.o.projects.appendEvents([{ projectId: txn.projectId, by, event: { type: "detail", text: `${text} (${txn.code})`, source: { kind: "section", id: "inventory" } } satisfies EventInput }]);
  }

  /** One notice per item that this entry took below its minimum (not again until it recovers and drops again). */
  private lowStockNotices(before: InventoryTxn[], after: InventoryTxn[], items: InventoryItem[], txn: InventoryTxn) {
    if (TXN_KIND[txn.type] !== "variable") return;
    const b0 = balances(before);
    const b1 = balances(after);
    const crossed = items.filter((i) => i.minStock !== null && txn.lines.some((l) => l.itemId === i.id) && storeQty(b0, i.id) >= i.minStock && storeQty(b1, i.id) < i.minStock);
    if (!crossed.length) return;
    const to = this.inventoryPeople();
    const notes: NewNotification[] = [];
    for (const i of crossed)
      for (const userId of to)
        notes.push({
          userId,
          kind: "low_stock",
          title: `Low stock: ${i.name}`,
          body: `${fmtQty(storeQty(b1, i.id))} ${this.o.settings.label("inventoryUnits", i.unit)} left in the store (minimum ${fmtQty(i.minStock!)})`,
          href: `/inventory?tab=variable&item=${i.id}`,
          key: `low:${i.id}:${txn.id}`,
        });
    this.o.notifications.push(notes);
  }

  /* ---------- project tab ---------- */

  async projectInventory(projectId: string): Promise<ProjectInventory> {
    const a = await this.actor();
    const p = this.project(projectId);
    const canEdit = roleHasPage(a.role, "inventory");
    if (!canEdit && a.role !== "admin" && !onTeam(p, a.id, this.today())) throw new ProjectForbiddenError("You are not on this project's team.");
    const txns = this.txns();
    const statusOf = (id: string) => this.projects().find((x) => x.id === id)?.status;
    const tools = holdings(txns, statusOf, this.today()).filter((h) => h.place.kind === "site" && h.place.projectId === projectId);
    const mine = txns.filter((t) => t.projectId === projectId).sort((x, y) => y.date.localeCompare(x.date) || y.at.localeCompare(x.at));
    const ids = new Set([...tools.map((t) => t.itemId), ...mine.flatMap((t) => t.lines.map((l) => l.itemId))]);
    return { canEdit, tools, materials: projectUsage(txns, projectId), txns: clone(mine), items: clone(this.items().filter((i) => ids.has(i.id))) };
  }

  /* ---------- reminders ---------- */

  /** Tools past their return date, or still at a completed / cancelled project's site: Inventory people and the PM. */
  async reconcileReminders(): Promise<void> {
    const txns = this.txns();
    if (!txns.length) return;
    const projects = this.projects();
    const byId = new Map(projects.map((p) => [p.id, p]));
    const late = holdings(txns, (id) => byId.get(id)?.status, this.today()).filter((h) => h.place.kind === "site" && (h.overdue || h.closedSite));
    if (!late.length) return;
    const items = this.items();
    const team = this.inventoryPeople();
    const notes: NewNotification[] = [];
    for (const h of late) {
      if (h.place.kind !== "site") continue;
      const p = byId.get(h.place.projectId);
      const it = items.find((i) => i.id === h.itemId);
      if (!p || !it) continue;
      const to = [...new Set([...team, p.projectManagerId].filter(Boolean))];
      const unit = this.o.settings.label("inventoryUnits", it.unit);
      for (const userId of to)
        notes.push({
          userId,
          kind: "tool_overdue",
          title: h.closedSite ? `${p.code} is closed: bring back ${it.name}` : `${p.code}: ${it.name} overdue`,
          body: `${fmtQty(h.qty)} ${unit} at ${p.name}${h.dueBack ? `, due back ${h.dueBack}` : ""}`,
          href: `/projects/${p.id}/inventory`,
          key: `tool:${it.id}:${p.id}:${h.closedSite ? `closed:${p.status}` : h.dueBack}`,
        });
    }
    this.o.notifications.push(notes);
  }

  /* ---------- demo / other modules ---------- */

  readAllItems() {
    return this.items();
  }
  readAllTxns() {
    return this.txns();
  }
  /** Vendors import: links unlinked purchases / returns to vendor typed with one of these names. */
  linkVendorNames(names: string[], vendor: { id: string; name: string }, by: string): number {
    void by;
    let n = 0;
    const list = this.txns().map((t) => {
      const vendorTxn = t.type === "purchase" || (t.type === "adjust" && t.reason === "returned_vendor");
      if (!vendorTxn || t.vendorId || !names.some((x) => sameTypedName(x, t.party))) return t;
      n++;
      return { ...t, vendorId: vendor.id };
    });
    if (n) this.saveTxns(list);
    return n;
  }

  async resetDemoData() {
    this.storage().removeItem(INVENTORY_ITEMS_KEY);
    this.storage().removeItem(INVENTORY_TXNS_KEY);
    this.storage().removeItem(INVENTORY_COUNTERS_KEY);
    this.ensure();
  }
}

