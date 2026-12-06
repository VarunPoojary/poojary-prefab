import { roleHasPage } from "@/lib/auth/roles";
import { CrmNotFoundError, ValidationError, type Client } from "@/lib/crm/types";
import type { Actor, LocalInventoryRepository } from "@/lib/inventory/local-repo";
import { balances, storeQty } from "@/lib/inventory/rules";
import { todayIso } from "@/lib/projects/rules";
import { ProjectForbiddenError, type Project } from "@/lib/projects/types";
import { appStorage, type KeyValueStorage } from "@/lib/storage";
import type { ChallanRepository } from "./repository";
import { defaultsFromProject, formatChallanCode, matchesChallan, stockLines, validateChallan } from "./rules";
import type { ChallanAccess, ChallanFilters, ChallanInput, ChallanPrefill, ChallanProjectOption, ChallanStockItem, DeliveryChallan } from "./types";

export const CHALLANS_KEY = "pppl.challans.v1";
export const CHALLAN_COUNTERS_KEY = "pppl.challan-counters.v1";

const clone = <T,>(v: T): T => JSON.parse(JSON.stringify(v)) as T;
const newId = () => `dc_${typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : Math.random().toString(36).slice(2)}`;

export interface LocalChallanOptions {
  storage?: () => KeyValueStorage;
  inventory: Pick<LocalInventoryRepository, "challanIssue" | "reviseChallanIssue" | "voidChallanIssue" | "readAllTxns" | "readAllItems">;
  projects: () => Project[];
  clients: () => Client[];
  getActor: () => Promise<Actor | null>;
  latencyMs?: number;
  now?: () => number;
}

/** Can make and edit challans: Admin, and roles with the Delivery challans or Inventory page. */
export const canUseChallans = (role: string) => roleHasPage(role, "challans") || roleHasPage(role, "inventory");

/**
 * Delivery challans in lib/storage (Supabase when configured, otherwise this browser). Each challan's stock lines
 * are one "issue" entry in the inventory ledger, kept in step on every save; deleting (Admin) cancels it.
 */
export class LocalChallanRepository implements ChallanRepository {
  readonly label = "This browser (temporary)";
  private readonly storage: () => KeyValueStorage;
  private readonly latencyMs: number;
  private readonly now: () => number;

  constructor(private readonly o: LocalChallanOptions) {
    this.storage = o.storage ?? appStorage;
    this.latencyMs = o.latencyMs ?? 100;
    this.now = o.now ?? (() => Date.now());
  }

  private async delay() {
    if (this.latencyMs > 0) await new Promise((r) => setTimeout(r, this.latencyMs));
  }
  private iso() {
    return new Date(this.now()).toISOString();
  }
  private all(): DeliveryChallan[] {
    try {
      const v = JSON.parse(this.storage().getItem(CHALLANS_KEY) ?? "[]");
      return Array.isArray(v) ? (v as DeliveryChallan[]) : [];
    } catch {
      return [];
    }
  }
  private save(list: DeliveryChallan[]) {
    this.storage().setItem(CHALLANS_KEY, JSON.stringify(list));
  }
  private counters(): Record<string, number> {
    try {
      return JSON.parse(this.storage().getItem(CHALLAN_COUNTERS_KEY) ?? "{}") ?? {};
    } catch {
      return {};
    }
  }
  private async actor(): Promise<Actor> {
    await this.delay();
    const a = await this.o.getActor();
    if (!a) throw new ProjectForbiddenError("Please sign in again.");
    return a;
  }
  private async editor(): Promise<Actor> {
    const a = await this.actor();
    if (!canUseChallans(a.role)) throw new ProjectForbiddenError("Your role doesn't include Delivery challans.");
    return a;
  }
  private find(id: string) {
    const c = this.all().find((x) => x.id === id);
    if (!c) throw new CrmNotFoundError("Delivery challan", id);
    return c;
  }
  private projectLabel(id: string) {
    const p = this.o.projects().find((x) => x.id === id);
    return p ? `${p.code} ${p.name}` : "";
  }

  /** Checks the input and returns it cleaned up. `keepProject`: the challan's own project may have closed since. */
  private clean(input: ChallanInput, keepProject?: string): ChallanInput {
    const c: ChallanInput = clone(input);
    c.groups = c.groups.map((g) => ({
      ...g,
      heading: g.heading.trim(),
      hsn: g.hsn.trim(),
      unit: g.unit.trim(),
      qty: g.qty === null || Number.isNaN(Number(g.qty)) ? null : Number(g.qty),
      rate: g.rate === null || Number.isNaN(Number(g.rate)) ? null : Number(g.rate),
      items: g.items.map((l) => ({ ...l, description: l.description.trim(), unit: l.unit.trim(), itemId: l.kind === "stock" ? l.itemId : null, qty: l.qty === null || Number.isNaN(Number(l.qty)) ? null : Number(l.qty) })),
    }));
    const issues = validateChallan(c, todayIso(this.now()));
    if (c.projectId) {
      const p = this.o.projects().find((x) => x.id === c.projectId);
      if (!p) issues.push("Choose the project.");
      else if (p.status !== "active" && p.status !== "on_hold" && p.id !== keepProject) issues.push(`${p.name} is completed or cancelled; material can't be sent to it.`);
    }
    if (issues.length) throw new ValidationError(issues);
    return c;
  }

  async access(): Promise<ChallanAccess> {
    const a = await this.actor();
    const ok = canUseChallans(a.role);
    return { canView: ok, canEdit: ok, canDelete: a.role === "admin" };
  }

  async list(f: ChallanFilters = {}): Promise<DeliveryChallan[]> {
    await this.editor();
    return clone(this.all().filter((c) => matchesChallan(c, f, (id) => this.projectLabel(id)))).sort((a, b) => b.date.localeCompare(a.date) || b.code.localeCompare(a.code));
  }

  async get(id: string): Promise<DeliveryChallan> {
    await this.editor();
    return clone(this.find(id));
  }

  async prefill(projectId: string): Promise<ChallanPrefill> {
    await this.editor();
    const p = this.o.projects().find((x) => x.id === projectId);
    if (!p) throw new CrmNotFoundError("Project", projectId);
    const client = this.o.clients().find((c) => c.id === p.clientId) ?? null;
    return defaultsFromProject(p, client);
  }

  async projectOptions(): Promise<ChallanProjectOption[]> {
    await this.editor();
    return this.o.projects().map((p) => ({ id: p.id, code: p.code, name: p.name, status: p.status }));
  }

  async stockItems(): Promise<ChallanStockItem[]> {
    await this.editor();
    const b = balances(this.o.inventory.readAllTxns());
    return this.o.inventory
      .readAllItems()
      .filter((i) => i.kind === "variable" && !i.archived)
      .map((i) => ({ id: i.id, code: i.code, name: i.name, spec: i.spec, unit: i.unit, inStore: storeQty(b, i.id) }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }

  async create(input: ChallanInput): Promise<DeliveryChallan> {
    const a = await this.editor();
    const c = this.clean(input);
    const year = Number(c.date.slice(0, 4)) || new Date(this.now()).getFullYear();
    const counters = this.counters();
    const n = (counters[String(year)] ?? 0) + 1;
    const at = this.iso();
    const ch: DeliveryChallan = { ...c, id: newId(), code: formatChallanCode(year, n), txnId: null, createdAt: at, createdBy: a.id, updatedAt: at, updatedBy: a.id };
    const lines = stockLines(ch);
    // The stock entry first: if the store is short, nothing is saved and the number isn't used up.
    if (lines.length) ch.txnId = this.o.inventory.challanIssue(a, { challanId: ch.id, code: ch.code, date: ch.date, projectId: ch.projectId, lines }).id;
    this.storage().setItem(CHALLAN_COUNTERS_KEY, JSON.stringify({ ...counters, [String(year)]: n }));
    this.save([...this.all(), ch]);
    return clone(ch);
  }

  async update(id: string, input: ChallanInput): Promise<DeliveryChallan> {
    const a = await this.editor();
    const cur = this.find(id);
    const c = this.clean(input, cur.projectId);
    const next: DeliveryChallan = { ...cur, ...c, updatedAt: this.iso(), updatedBy: a.id };
    const lines = stockLines(next);
    const txn = cur.txnId ? this.o.inventory.readAllTxns().find((t) => t.id === cur.txnId && !t.cancelled) : undefined;
    const issue = { challanId: cur.id, code: cur.code, date: next.date, projectId: next.projectId, lines };
    if (txn && lines.length) this.o.inventory.reviseChallanIssue(a, txn.id, issue);
    else if (txn) {
      this.o.inventory.voidChallanIssue(a, txn.id, `No stock items left on delivery challan ${cur.code}`);
      next.txnId = null;
    } else if (lines.length) next.txnId = this.o.inventory.challanIssue(a, issue).id;
    else next.txnId = null;
    this.save(this.all().map((x) => (x.id === id ? next : x)));
    return clone(next);
  }

  async remove(id: string): Promise<void> {
    const a = await this.actor();
    if (a.role !== "admin") throw new ProjectForbiddenError("Only admins can delete a delivery challan.");
    const cur = this.find(id);
    if (cur.txnId) this.o.inventory.voidChallanIssue(a, cur.txnId, `Delivery challan ${cur.code} deleted`);
    this.save(this.all().filter((x) => x.id !== id));
  }

  readAllChallans() {
    return this.all();
  }
}
