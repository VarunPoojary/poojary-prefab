import { roleHasPage } from "@/lib/auth/roles";
import { CrmNotFoundError, ValidationError, type Client } from "@/lib/crm/types";
import type { Actor, LocalInventoryRepository } from "@/lib/inventory/local-repo";
import { balances, storeQty } from "@/lib/inventory/rules";
import type { Place } from "@/lib/inventory/types";
import { memberText } from "@/lib/members/register";
import type { MemberView } from "@/lib/members/types";
import { todayIso } from "@/lib/projects/rules";
import { ProjectForbiddenError, type Project } from "@/lib/projects/types";
import { appStorage, type KeyValueStorage } from "@/lib/storage";
import type { ChallanRepository } from "./repository";
import { CHALLAN_TITLE, defaultsFromProject, formatChallanCode, matchesChallan, normaliseChallan, stockLines, validateChallan } from "./rules";
import type { ChallanAccess, ChallanFilters, ChallanInput, ChallanPrefill, ChallanProjectOption, ChallanStockItem, DeliveryChallan } from "./types";

export const CHALLANS_KEY = "pppl.challans.v1";
export const CHALLAN_COUNTERS_KEY = "pppl.challan-counters.v1";

/** Also read by the browser member store, which works out what was dispatched. */
export function readChallans(storage: KeyValueStorage): DeliveryChallan[] {
  try {
    const v = JSON.parse(storage.getItem(CHALLANS_KEY) ?? "[]");
    return Array.isArray(v) ? (v as DeliveryChallan[]).map(normaliseChallan) : [];
  } catch {
    return [];
  }
}

const clone = <T,>(v: T): T => JSON.parse(JSON.stringify(v)) as T;
const newId = () => `dc_${typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : Math.random().toString(36).slice(2)}`;

/** The member register, for piece-mark lines. */
export interface ChallanPieces {
  options(projectId: string): MemberView[];
  /** Problems with the piece marks of a challan before it is saved. */
  checkChallan(challan: ChallanInput, saved: DeliveryChallan | null): string[];
  hasReceipt(challanId: string): boolean;
  /** What was dispatched changed. */
  changed(projectId: string, by: string): void;
}

export interface LocalChallanOptions {
  storage?: () => KeyValueStorage;
  inventory: Pick<LocalInventoryRepository, "challanIssue" | "reviseChallanIssue" | "voidChallanIssue" | "readAllTxns" | "readAllItems">;
  projects: () => Project[];
  clients: () => Client[];
  pieces?: ChallanPieces;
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
    return readChallans(this.storage());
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

  /** Checks the input and returns it cleaned up. `saved`: the challan being changed; its own project may have closed since. */
  private clean(input: ChallanInput, saved: DeliveryChallan | null = null): ChallanInput {
    const keepProject = saved?.projectId;
    const c: ChallanInput = clone(input);
    if (c.kind !== "returnable") c.kind = "delivery";
    if (c.kind === "delivery") {
      c.from = null;
      c.expectedReturn = null;
    } else c.expectedReturn = c.expectedReturn || null;
    c.groups = c.groups.map((g) => ({
      ...g,
      heading: g.heading.trim(),
      hsn: g.hsn.trim(),
      unit: g.unit.trim(),
      qty: g.qty === null || Number.isNaN(Number(g.qty)) ? null : Number(g.qty),
      rate: g.rate === null || Number.isNaN(Number(g.rate)) ? null : Number(g.rate),
      items: g.items.map(({ memberId, replacement, ...l }) => ({
        ...l,
        description: l.description.trim(),
        unit: l.unit.trim(),
        itemId: l.kind === "stock" ? l.itemId : null,
        qty: l.qty === null || Number.isNaN(Number(l.qty)) ? null : Number(l.qty),
        ...(l.kind === "piece" ? { memberId, replacement: !!replacement } : {}),
      })),
    }));
    // Piece marks are printed as the register has them.
    if (c.groups.some((g) => g.items.some((l) => l.kind === "piece"))) {
      const marks = new Map((c.projectId ? (this.o.pieces?.options(c.projectId) ?? []) : []).map((m) => [m.id, m]));
      for (const l of c.groups.flatMap((g) => g.items)) {
        const m = l.kind === "piece" && marks.get(l.memberId ?? "");
        if (m) l.description = `${memberText(m)}${l.replacement ? " (replacement)" : ""}`;
      }
    }
    const issues = validateChallan(c, todayIso(this.now()));
    if (c.projectId) {
      const p = this.o.projects().find((x) => x.id === c.projectId);
      if (!p) issues.push("Choose the project.");
      else if (p.status !== "active" && p.status !== "on_hold" && p.id !== keepProject) issues.push(`${p.name} is completed or cancelled; material can't be sent to it.`);
    }
    if (!issues.length) issues.push(...(this.o.pieces?.checkChallan(c, saved) ?? []));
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
      .filter((i) => !i.archived)
      .map((i) => {
        const at: Record<string, number> = {};
        for (const [k, q] of b) if (k.startsWith(`${i.id}|`) && q > 1e-9) at[k.slice(i.id.length + 1)] = q;
        return { id: i.id, code: i.code, name: i.name, spec: i.spec, unit: i.unit, kind: i.kind, inStore: storeQty(b, i.id), at };
      })
      .sort((a, b) => a.name.localeCompare(b.name));
  }

  async pieceOptions(projectId: string): Promise<MemberView[]> {
    await this.editor();
    return this.o.pieces?.options(projectId) ?? [];
  }

  async create(input: ChallanInput): Promise<DeliveryChallan> {
    const a = await this.editor();
    const c = this.clean(input);
    const year = Number(c.date.slice(0, 4)) || new Date(this.now()).getFullYear();
    const counters = this.counters();
    // Each kind has its own numbers (delivery challans keep the plain year key they started with).
    const key = c.kind === "returnable" ? `RC-${year}` : String(year);
    const n = (counters[key] ?? 0) + 1;
    const at = this.iso();
    const ch: DeliveryChallan = { ...c, id: newId(), code: formatChallanCode(c.kind, year, n), txnId: null, createdAt: at, createdBy: a.id, updatedAt: at, updatedBy: a.id };
    const lines = stockLines(ch);
    // The stock entry first: if the stock is short, nothing is saved and the number isn't used up.
    if (lines.length) ch.txnId = this.o.inventory.challanIssue(a, this.entry(ch, lines)).id;
    this.storage().setItem(CHALLAN_COUNTERS_KEY, JSON.stringify({ ...counters, [key]: n }));
    this.save([...this.all(), ch]);
    this.o.pieces?.changed(ch.projectId, a.id);
    return clone(ch);
  }

  async update(id: string, input: ChallanInput): Promise<DeliveryChallan> {
    const a = await this.editor();
    const cur = this.find(id);
    // The kind is fixed once saved: it decides the number and the kind of stock entry.
    const c = this.clean({ ...input, kind: cur.kind }, cur);
    const next: DeliveryChallan = { ...cur, ...c, updatedAt: this.iso(), updatedBy: a.id };
    const lines = stockLines(next);
    const txn = cur.txnId ? this.o.inventory.readAllTxns().find((t) => t.id === cur.txnId && !t.cancelled) : undefined;
    const issue = this.entry(next, lines);
    if (txn && lines.length) this.o.inventory.reviseChallanIssue(a, txn.id, issue);
    else if (txn) {
      this.o.inventory.voidChallanIssue(a, txn.id, `No stock items left on ${CHALLAN_TITLE[cur.kind].toLowerCase()} ${cur.code}`);
      next.txnId = null;
    } else if (lines.length) next.txnId = this.o.inventory.challanIssue(a, issue).id;
    else next.txnId = null;
    this.save(this.all().map((x) => (x.id === id ? next : x)));
    for (const p of new Set([cur.projectId, next.projectId])) this.o.pieces?.changed(p, a.id);
    return clone(next);
  }

  async remove(id: string): Promise<void> {
    const a = await this.actor();
    if (a.role !== "admin") throw new ProjectForbiddenError("Only admins can delete a challan.");
    const cur = this.find(id);
    if (this.o.pieces?.hasReceipt(id)) throw new ValidationError([`${cur.code} was already received at site. Delete the site receipt first (project → Site work → Deliveries).`]);
    if (cur.txnId) this.o.inventory.voidChallanIssue(a, cur.txnId, `${CHALLAN_TITLE[cur.kind]} ${cur.code} deleted`);
    this.save(this.all().filter((x) => x.id !== id));
    this.o.pieces?.changed(cur.projectId, a.id);
  }

  /** The inventory entry for a challan: an issue from the store, or (returnable) a move of tools to the site. */
  private entry(c: DeliveryChallan, lines: ReturnType<typeof stockLines>) {
    const title = CHALLAN_TITLE[c.kind].replace(/^(w)(.*)$/, (_, f: string, r: string) => f + r.toLowerCase());
    const move = c.kind === "returnable" ? { from: (c.from ?? { kind: "factory" }) as Place, expectedReturn: c.expectedReturn } : undefined;
    return { challanId: c.id, code: c.code, title, date: c.date, projectId: c.projectId, lines, move };
  }

  readAllChallans() {
    return this.all();
  }
}
