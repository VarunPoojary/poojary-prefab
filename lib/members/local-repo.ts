import type { Role } from "@/lib/auth/types";
import type { ChallanPieces } from "@/lib/challans/local-repo";
import type { ChallanInput, DeliveryChallan } from "@/lib/challans/types";
import { CrmNotFoundError, ValidationError } from "@/lib/crm/types";
import type { LocalDrawingRepository } from "@/lib/drawings/local-repo";
import type { SiteGrid } from "@/lib/drawings/types";
import { BUILDING_GRIDS_KEY } from "@/lib/drawings/local-repo";
import type { NotificationStore } from "@/lib/notifications/store";
import type { AutoTasks, EventInput, LocalProjectRepository } from "@/lib/projects/local-repo";
import { isSiteManager, todayIso } from "@/lib/projects/rules";
import { ProjectForbiddenError, type Project } from "@/lib/projects/types";
import { appStorage, type KeyValueStorage } from "@/lib/storage";
import type { MemberRepository } from "./repository";
import { MAX_MEMBERS, memberId, sortMembers, validateMember, weightKg } from "./register";
import {
  AUTO_TASKS, autoHistory, autoRows, autoTasks, bayId, checkPieces, conflicts, countPieces, deliveriesOf, historyUpdates, isReplacedBy, lineResult, memberViews, readMembers, sheetingCells,
  sheetingPct, totalFromRegister, type AutoSource,
} from "./rules";
import {
  AUTO_PROGRESS_KEY, BAY_PROGRESS_KEY, ERECTIONS_KEY, MEMBERS_KEY, RECEIPTS_KEY, type AutoKey, type AutoProgress, type BayProgress, type Delivery, type ErectionEntry, type ErectionInput,
  type ImportResult, type Member, type MemberFields, type MemberView, type ReceiptInput, type SheetingArea, type SiteReceipt, type SiteWork,
} from "./types";

interface Actor {
  id: string;
  role: Role;
}
export interface LocalMemberOptions {
  storage?: () => KeyValueStorage;
  projects: LocalProjectRepository;
  /** Knows who may open the project, and its building grid. */
  site: Pick<LocalDrawingRepository, "enter" | "site">;
  challans: () => DeliveryChallan[];
  notifications: NotificationStore;
  getActor: () => Promise<Actor | null>;
  now?: () => number;
}

const running = (p: Pick<Project, "status">) => p.status === "active" || p.status === "on_hold";
const isDay = (d: string) => /^\d{4}-\d{2}-\d{2}$/.test(d);
const pieces = (n: number) => `${n} piece${n === 1 ? "" : "s"}`;
const receiptId = (challanId: string) => `rec_${challanId}`;

/** Member register, site receipts, erection and sheeting in lib/storage (Supabase when configured, otherwise this browser). */
export class LocalMemberRepository implements MemberRepository, ChallanPieces, AutoTasks {
  readonly label = "This browser (temporary)";
  private readonly storage: () => KeyValueStorage;
  private readonly now: () => number;

  constructor(private readonly o: LocalMemberOptions) {
    this.storage = o.storage ?? appStorage;
    this.now = o.now ?? (() => Date.now());
    o.projects.autoTasks = this;
  }

  /* ---------- storage ---------- */

  private all<T>(key: string): T[] {
    try {
      const v = JSON.parse(this.storage().getItem(key) ?? "[]");
      return Array.isArray(v) ? v : [];
    } catch {
      return [];
    }
  }
  /** Adds these records, or replaces those with the same ids. */
  private put<T extends { id: string }>(key: string, records: T[]) {
    const next = new Map(records.map((r) => [r.id, r]));
    const kept = this.all<T>(key).map((x) => {
      const r = next.get(x.id);
      next.delete(x.id);
      return r ?? x;
    });
    this.storage().setItem(key, JSON.stringify([...kept, ...next.values()]));
  }
  private drop(key: string, ids: string[]) {
    const gone = new Set(ids);
    this.storage().setItem(key, JSON.stringify(this.all<{ id: string }>(key).filter((x) => !gone.has(x.id))));
  }
  private iso() {
    return new Date(this.now()).toISOString();
  }
  private today() {
    return todayIso(this.now());
  }
  private log(projectId: string, by: string, view: string, event: Omit<EventInput, "source">, stageKey?: "transport" | "erection") {
    this.o.projects.appendEvents([{ projectId, by, event: { ...event, source: { kind: "sitework", id: view, ...(stageKey ? { stageKey } : {}) } } }]);
  }

  private source(projectId: string): AutoSource {
    const r = readMembers(this.storage(), projectId);
    const challans = this.o.challans().filter((c) => c.projectId === projectId && c.kind === "delivery");
    return {
      ...r,
      deliveries: deliveriesOf(challans, r.members, r.receipts),
      trucks: challans.map((c) => ({ id: c.id, date: c.date, vehicleNo: c.refs.vehicleNo })),
      grid: this.all<SiteGrid>(BUILDING_GRIDS_KEY).find((g) => g.id === projectId) ?? null,
    };
  }
  private views(src: Pick<AutoSource, "members" | "deliveries" | "erections">): MemberView[] {
    return sortMembers(memberViews(src.members, countPieces(src.deliveries, src.erections)));
  }

  /* ---------- access ---------- */

  private async enter(projectId: string) {
    const { a, p, access } = await this.o.site.enter(projectId);
    const live = running(p);
    return {
      a,
      p,
      access: {
        canWrite: live && access.canPin,
        canManage: live && access.canEdit,
        canAuto: live && (a.role === "admin" || p.projectManagerId === a.id),
      },
    };
  }
  private closed(p: Project) {
    if (!running(p)) throw new ValidationError(["This project is closed; reopen it to make changes."]);
  }
  private async enterToWrite(projectId: string) {
    const entered = await this.enter(projectId);
    this.closed(entered.p);
    if (!entered.access.canWrite) throw new ProjectForbiddenError("Only the project team can add site records.");
    return entered;
  }
  private async enterToManage(projectId: string) {
    const entered = await this.enter(projectId);
    this.closed(entered.p);
    if (!entered.access.canManage) throw new ProjectForbiddenError("Only Admin, the project manager, site engineers on the team and the design team can change the member register.");
    return entered;
  }
  private mayUndo(a: Actor, p: Project, by: string) {
    if (a.role !== "admin" && a.id !== by && !isSiteManager(p, a.id, this.today())) throw new ProjectForbiddenError("Only the person who added this, site engineers, the project manager and Admin can delete it.");
  }
  private checkDay(date: string, what: string) {
    if (!isDay(date)) throw new ValidationError([`Enter the ${what} date.`]);
    if (date > this.today()) throw new ValidationError([`The ${what} date can't be in the future.`]);
  }

  async open(projectId: string): Promise<SiteWork> {
    const { p, access } = await this.enter(projectId);
    const src = this.source(projectId);
    const setting = src.auto[0] ?? null;
    const rows = autoRows(p, src);
    const covered = this.covered(p, src);
    return {
      members: this.views(src),
      deliveries: src.deliveries,
      erections: [...src.erections].sort((x, y) => y.date.localeCompare(x.date) || y.createdAt.localeCompare(x.createdAt)),
      sheeting: { roof: sheetingCells(src.grid, src.bays, "roof"), wall: sheetingCells(src.grid, src.bays, "wall") },
      site: this.o.site.site(p),
      auto: {
        setting,
        rows,
        taskIds: covered.map((c) => c.task.id),
        stale: running(p) && covered.some(({ task, result }) => task.completed !== result.completed || task.total !== result.total),
      },
      access,
    };
  }
  /* ---------- member register ---------- */

  private member(projectId: string, a: Actor, f: MemberFields, old: Member | undefined): Member {
    const at = this.iso();
    return {
      id: memberId(projectId, f.mark),
      projectId,
      mark: old?.mark ?? f.mark.trim().replace(/\s+/g, " "),
      category: f.category,
      section: f.section.trim(),
      lengthMm: f.lengthMm,
      qty: f.qty,
      unitWeightKg: f.unitWeightKg,
      lot: f.lot.trim(),
      createdAt: old?.createdAt ?? at,
      createdBy: old?.createdBy ?? a.id,
      updatedAt: at,
      updatedBy: a.id,
    };
  }

  async importMembers(projectId: string, input: MemberFields[]): Promise<ImportResult> {
    const { a } = await this.enterToManage(projectId);
    const src = this.source(projectId);
    const now = new Map(this.views(src).map((m) => [m.id, m]));
    if (!input.length) throw new ValidationError(["The list has no members."]);
    const issues: string[] = [];
    const seen = new Set<string>();
    for (const f of input) {
      const id = memberId(projectId, f.mark);
      if (seen.has(id)) issues.push(`${f.mark} is in the list twice.`);
      seen.add(id);
      issues.push(...validateMember(f).map((x) => `${f.mark || "A row without a mark"}: ${x}`));
      const old = now.get(id);
      if (old && f.qty < old.dispatched) issues.push(`${old.mark}: ${old.dispatched} were already sent, so the quantity can't be ${f.qty}.`);
    }
    const added = input.filter((f) => !now.has(memberId(projectId, f.mark))).length;
    if (now.size + added > MAX_MEMBERS) issues.push(`A register can have up to ${MAX_MEMBERS.toLocaleString("en-IN")} marks.`);
    if (issues.length) throw new ValidationError(issues.length > 10 ? [...issues.slice(0, 10), `And ${issues.length - 10} more.`] : issues);
    const next = input.map((f) => {
      const old = now.get(memberId(projectId, f.mark));
      // A type or lot set here by hand is not lost to a newer list; the type is only guessed from the file.
      return this.member(projectId, a, { ...f, category: old && old.category !== "other" ? old.category : f.category, lot: f.lot || old?.lot || "" }, old);
    });
    this.put(MEMBERS_KEY, next);
    const updated = next.length - added;
    this.log(projectId, a.id, "", { type: "task", text: `Member register imported: ${added} mark${added === 1 ? "" : "s"} added, ${updated} updated. Now ${(weightKg(this.source(projectId).members) / 1000).toFixed(2)} MT` });
    this.changed(projectId, a.id);
    return { added, updated, untouched: now.size - updated };
  }

  async saveMember(projectId: string, input: MemberFields, isNew: boolean): Promise<void> {
    const { a } = await this.enterToManage(projectId);
    const old = this.views(this.source(projectId)).find((m) => m.id === memberId(projectId, input.mark));
    const issues = validateMember(input);
    if (isNew && old) issues.push(`${old.mark} is already in the register.`);
    if (!isNew && !old) throw new CrmNotFoundError("Member", input.mark);
    if (old && input.qty < old.dispatched) issues.push(`${old.dispatched} were already sent, so the quantity can't be lower.`);
    if (issues.length) throw new ValidationError(issues);
    const m = this.member(projectId, a, input, old);
    this.put(MEMBERS_KEY, [m]);
    this.log(projectId, a.id, "", { type: "task", text: `Member ${m.mark} ${old ? "changed" : "added"}: ${pieces(m.qty)} of ${m.unitWeightKg} kg` });
    this.changed(projectId, a.id);
  }

  async removeMembers(projectId: string, ids: string[]): Promise<void> {
    const { a } = await this.enterToManage(projectId);
    const src = this.source(projectId);
    const used = new Set([...src.deliveries, ...src.erections].flatMap((d) => d.lines.map((l) => l.memberId)));
    const gone = src.members.filter((m) => ids.includes(m.id));
    const blocked = gone.filter((m) => used.has(m.id));
    if (blocked.length) throw new ValidationError([`${blocked.slice(0, 5).map((m) => m.mark).join(", ")}${blocked.length > 5 ? " and others are" : blocked.length > 1 ? " are" : " is"} on a challan and can't be removed.`]);
    if (!gone.length) return;
    this.drop(MEMBERS_KEY, gone.map((m) => m.id));
    this.log(projectId, a.id, "", { type: "task", text: gone.length === 1 ? `Member ${gone[0].mark} removed from the register` : `${gone.length} members removed from the register` });
    this.changed(projectId, a.id);
  }

  /* ---------- receipts ---------- */

  private delivery(src: AutoSource, challanId: string): Delivery {
    const d = src.deliveries.find((x) => x.challanId === challanId);
    if (!d) throw new CrmNotFoundError("Delivery challan", challanId);
    return d;
  }
  /** Refuses a receipt that does not fit with what was erected or replaced since. */
  private checkReceipt(src: AutoSource, challanId: string, receipt: SiteReceipt | null) {
    const ids = new Set(this.delivery(src, challanId).lines.map((l) => l.memberId));
    const issues = conflicts(this.views({ ...src, deliveries: src.deliveries.map((d) => (d.challanId === challanId ? { ...d, receipt } : d)) }).filter((m) => ids.has(m.id)));
    if (issues.length) throw new ValidationError(issues);
  }

  async saveReceipt(projectId: string, challanId: string, input: ReceiptInput): Promise<void> {
    const { a, p } = await this.enterToWrite(projectId);
    const src = this.source(projectId);
    const d = this.delivery(src, challanId);
    this.checkDay(input.date, "receipt");
    const issues: string[] = [];
    if (input.date < d.date) issues.push("The material can't arrive before the date of the challan.");
    const lines = d.lines.map((l) => {
      const r = input.lines.find((x) => x.lineId === l.lineId);
      const ok = r && [r.received, r.damaged].every((n) => Number.isInteger(n) && n >= 0);
      if (!ok) issues.push(`${l.mark}: enter how many pieces arrived.`);
      else if (r.received > l.qty) issues.push(`${l.mark}: only ${l.qty} ${l.qty === 1 ? "is" : "are"} on the challan.`);
      else if (r.damaged > r.received) issues.push(`${l.mark}: more damaged than received.`);
      return { lineId: l.lineId, memberId: l.memberId, received: r?.received ?? 0, damaged: r?.damaged ?? 0 };
    });
    if (issues.length) throw new ValidationError(issues);
    const at = this.iso();
    const old = d.receipt;
    const receipt: SiteReceipt = {
      id: receiptId(challanId), projectId, challanId, date: input.date, lines, remarks: input.remarks.trim(), photos: input.photos,
      createdAt: old?.createdAt ?? at, createdBy: old?.createdBy ?? a.id, updatedAt: at, updatedBy: a.id,
    };
    this.checkReceipt(src, challanId, receipt);
    this.put(RECEIPTS_KEY, [receipt]);

    const total = d.lines.reduce((n, l) => n + l.qty, 0);
    const problems = d.lines.flatMap((l, i) => {
      const { short, damaged } = lineResult(l.qty, lines[i])!;
      return [short && `${l.mark} ${short} short`, damaged && `${l.mark} ${damaged} damaged`].filter((x): x is string => !!x);
    });
    const got = lines.reduce((n, l) => n + l.received, 0);
    const text = `${d.code} ${old ? "site receipt changed" : "received at site"}: ${got} of ${pieces(total)}${problems.length ? ` — ${problems.join(", ")}` : ""}${receipt.remarks ? ` — ${receipt.remarks}` : ""}`;
    this.log(projectId, a.id, "deliveries", { type: "task", text, files: input.photos.filter((f) => !old?.photos.some((x) => x.fileId === f.fileId)) }, "transport");
    if (problems.length)
      this.o.notifications.push(
        this.managers(p, a.id).map((userId) => ({
          userId, kind: "delivery_problem", title: `${p.code}: ${d.code} arrived short or damaged`, body: problems.join(", "), href: `/projects/${projectId}/site?view=deliveries`,
          key: `delivery:${receipt.id}:${problems.join("|")}`,
        })),
      );
    this.changed(projectId, a.id);
  }
  /** Admins and the project manager, except who did it. */
  private managers(p: Project, except: string) {
    return [...new Set([...this.o.projects.adminIds(), p.projectManagerId])].filter((id) => id && id !== except);
  }

  async deleteReceipt(projectId: string, challanId: string): Promise<void> {
    const { a, p } = await this.enterToWrite(projectId);
    const src = this.source(projectId);
    const d = this.delivery(src, challanId);
    if (!d.receipt) return;
    this.mayUndo(a, p, d.receipt.createdBy);
    this.checkReceipt(src, challanId, null);
    this.drop(RECEIPTS_KEY, [d.receipt.id]);
    this.log(projectId, a.id, "deliveries", { type: "task", text: `${d.code} site receipt deleted` }, "transport");
    this.changed(projectId, a.id);
  }

  /* ---------- erection and sheeting ---------- */

  async addErection(projectId: string, input: ErectionInput): Promise<void> {
    const { a } = await this.enterToWrite(projectId);
    this.checkDay(input.date, "erection");
    const views = new Map(this.views(this.source(projectId)).map((m) => [m.id, m]));
    const issues: string[] = [];
    if (!input.lines.length) issues.push("Enter how many pieces were erected.");
    if (new Set(input.lines.map((l) => l.memberId)).size !== input.lines.length) issues.push("A mark is listed twice.");
    for (const l of input.lines) {
      const m = views.get(l.memberId);
      if (!m) issues.push("A mark is no longer in the register.");
      else if (!(Number.isInteger(l.qty) && l.qty > 0)) issues.push(`${m.mark}: enter whole pieces.`);
      else if (l.qty > m.received - m.erected) issues.push(`${m.mark}: only ${Math.max(0, m.received - m.erected)} received and not erected yet.`);
    }
    if (issues.length) throw new ValidationError(issues);
    const entry: ErectionEntry = { id: `ere_${crypto.randomUUID()}`, projectId, date: input.date, lines: input.lines.map(({ memberId, qty }) => ({ memberId, qty })), remarks: input.remarks.trim(), photos: input.photos, createdAt: this.iso(), createdBy: a.id };
    this.put(ERECTIONS_KEY, [entry]);
    const what = entry.lines.slice(0, 8).map((l) => `${views.get(l.memberId)!.mark} × ${l.qty}`).join(", ") + (entry.lines.length > 8 ? ` and ${entry.lines.length - 8} more marks` : "");
    this.log(projectId, a.id, "erection", { type: "task", text: `Erected: ${what}${entry.remarks ? ` — ${entry.remarks}` : ""}`, files: input.photos }, "erection");
    this.changed(projectId, a.id);
  }

  async deleteErection(projectId: string, id: string): Promise<void> {
    const { a, p } = await this.enterToWrite(projectId);
    const src = this.source(projectId);
    const entry = src.erections.find((e) => e.id === id);
    if (!entry) throw new CrmNotFoundError("Erection entry", id);
    this.mayUndo(a, p, entry.createdBy);
    this.drop(ERECTIONS_KEY, [id]);
    this.log(projectId, a.id, "erection", { type: "task", text: `Erection entry of ${entry.date} deleted (${pieces(entry.lines.reduce((n, l) => n + l.qty, 0))})` }, "erection");
    this.changed(projectId, a.id);
  }

  async saveSheeting(projectId: string, area: SheetingArea, changes: { bay: string; percent: number }[]): Promise<void> {
    const { a } = await this.enterToWrite(projectId);
    const src = this.source(projectId);
    if (!src.grid) throw new ValidationError(["Set the building grid first."]);
    const cells = sheetingCells(src.grid, src.bays, area);
    if (!changes.length || changes.some((c) => !cells.some((x) => x.bay === c.bay) || !Number.isInteger(c.percent) || c.percent < 0 || c.percent > 100)) throw new ValidationError(["Choose bays of this building and 0 to 100%."]);
    const date = this.today();
    const next = changes.map((c): BayProgress => {
      const id = bayId(projectId, area, c.bay);
      const steps = src.bays.find((b) => b.id === id)?.steps ?? [];
      return { id, projectId, area, bay: c.bay, steps: [...steps.filter((s) => s.date < date), { date, percent: c.percent, by: a.id }] };
    });
    const before = sheetingPct(cells);
    this.put(BAY_PROGRESS_KEY, next);
    const after = sheetingPct(sheetingCells(src.grid, this.source(projectId).bays, area));
    this.log(projectId, a.id, "sheeting", { type: "task", text: `${area === "roof" ? "Roof sheeting" : "Wall cladding"} by bay: ${Math.round(before)}% → ${Math.round(after)}%` }, "erection");
    this.changed(projectId, a.id);
  }

  /* ---------- automatic progress ---------- */

  /** The tasks that are worked out now, with their results. A task whose records are missing can be entered by hand. */
  private covered(p: Project, src: AutoSource) {
    const results = new Map(autoRows(p, src).map((r) => [r.taskId, r.result]));
    return autoTasks(p, src.auto[0]).flatMap((t) => {
      const result = results.get(t.task.id);
      return result ? [{ ...t, result }] : [];
    });
  }
  private project(projectId: string) {
    return this.o.projects.readAllProjects().find((p) => p.id === projectId);
  }

  covers(projectId: string, taskId: string) {
    if (!this.all<AutoProgress>(AUTO_PROGRESS_KEY).some((x) => x.id === projectId)) return null;
    const p = this.project(projectId);
    const found = p && this.covered(p, this.source(projectId)).find((c) => c.task.id === taskId);
    return found ? { totalFixed: totalFromRegister(found.key), scales: found.key === "roof_sheeting" || found.key === "wall_cladding" } : null;
  }

  /** Works the automatic tasks out again. Does nothing when it is off or nothing changed. */
  changed(projectId: string, by: string) {
    const src = this.source(projectId);
    const setting = src.auto[0];
    const p = setting && this.project(projectId);
    if (!p || !running(p)) return;
    const existing = this.o.projects.readAllUpdates().filter((u) => u.projectId === projectId);
    this.o.projects.applyAuto(
      projectId,
      by,
      this.covered(p, src).map(({ key, task, stage, result }) => {
        const start = setting.starts[task.id] ?? "";
        const withTotal = { ...task, total: result.total };
        return {
          taskId: task.id,
          ...result,
          updates: historyUpdates({
            task: withTotal, stage, projectId, start, since: setting.at, existing, by, now: this.iso(), history: autoHistory(key, withTotal, src, start),
            remarks: `Worked out: ${AUTO_TASKS.find((t) => t.key === key)!.from.toLowerCase()}`,
          }),
          replaces: (u) => isReplacedBy(u, task.id, start),
        };
      }),
    );
  }

  async setAuto(projectId: string, keys: AutoKey[]): Promise<void> {
    const { a, p, access } = await this.enter(projectId);
    this.closed(p);
    if (!access.canAuto) throw new ProjectForbiddenError("Only the project manager and Admin can switch automatic progress on or off.");
    const src = this.source(projectId);
    const old = src.auto[0];
    if (!keys.length) {
      if (!old) return;
      this.drop(AUTO_PROGRESS_KEY, [projectId]);
      this.log(projectId, a.id, "", { type: "stage", text: "Automatic progress switched off; these tasks are entered by hand again" });
      return;
    }
    const rows = autoRows(p, src);
    const bad = keys.filter((k) => !rows.some((r) => r.key === k && r.result));
    if (bad.length) throw new ValidationError([rows.find((r) => r.key === bad[0])?.reason || "The project has no such task."]);
    const today = this.today();
    const updates = this.o.projects.readAllUpdates();
    const was = new Set(old ? this.covered(p, src).map((c) => c.task.id) : []);
    const starts = Object.fromEntries(rows.filter((r) => keys.includes(r.key)).map((r) => [r.taskId, was.has(r.taskId) ? (old!.starts[r.taskId] ?? "") : updates.some((u) => u.projectId === projectId && u.taskId === r.taskId) ? today : ""]));
    this.put<AutoProgress>(AUTO_PROGRESS_KEY, [{ id: projectId, keys: AUTO_TASKS.map((t) => t.key).filter((k) => keys.includes(k)), starts, at: this.iso(), by: a.id }]);
    const names = p.stages.flatMap((s) => s.tasks).filter((t) => t.id in starts).map((t) => t.name);
    this.log(projectId, a.id, "", { type: "stage", text: `Automatic progress switched on for: ${names.join(", ")}` });
    this.changed(projectId, a.id);
  }

  async recalculate(projectId: string): Promise<void> {
    const { a } = await this.enterToWrite(projectId);
    this.changed(projectId, a.id);
  }

  /* ---------- used by the browser challan store ---------- */

  options(projectId: string) {
    return this.views(this.source(projectId));
  }
  checkChallan(challan: ChallanInput, saved: DeliveryChallan | null): string[] {
    const src = this.source(challan.projectId);
    const receipt = saved && this.all<SiteReceipt>(RECEIPTS_KEY).find((r) => r.challanId === saved.id);
    if (receipt && saved.projectId !== challan.projectId) return [`${saved.code} was already received at site. Delete the site receipt before moving it to another project.`];
    return checkPieces(challan, src.deliveries.find((d) => d.challanId === saved?.id) ?? null, this.views(src));
  }
  hasReceipt(challanId: string) {
    return this.all<SiteReceipt>(RECEIPTS_KEY).some((r) => r.challanId === challanId);
  }

  async resetDemoData() {
    for (const k of [MEMBERS_KEY, RECEIPTS_KEY, ERECTIONS_KEY, BAY_PROGRESS_KEY, AUTO_PROGRESS_KEY]) this.storage().removeItem(k);
  }
}

