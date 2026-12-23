import type { Role } from "@/lib/auth/types";
import type { Place } from "@/lib/building/place";
import { CrmNotFoundError, ValidationError } from "@/lib/crm/types";
import type { LocalDrawingRepository } from "@/lib/drawings/local-repo";
import type { PhotoRef } from "@/lib/files/types";
import type { NotificationStore } from "@/lib/notifications/store";
import type { EventInput, LocalProjectRepository } from "@/lib/projects/local-repo";
import { isSiteManager, onTeam, todayIso } from "@/lib/projects/rules";
import { ProjectForbiddenError, type Project } from "@/lib/projects/types";
import type { SettingsStore } from "@/lib/settings/store";
import { appStorage, type KeyValueStorage } from "@/lib/storage";
import type { QualityRepository } from "./repository";
import { ANSWERS, checklistView, compareSnags, gateState, isOverdue, labelOf, PRIORITIES, readQuality, SNAG_STATUSES } from "./rules";
import {
  CHECKLIST_ANSWERS_KEY, CHECKLISTS_KEY, QUALITY_GATES_KEY, SNAGS_KEY, type Answer, type Assignee, type Checklist, type ChecklistAnswer, type MySnag, type NewSnag, type ProjectQuality,
  type QualityGate, type Snag, type SnagFields, type SnagStatus,
} from "./types";

const MAX_QUESTIONS = 100;

interface Actor {
  id: string;
  role: Role;
}
export interface LocalQualityOptions {
  storage?: () => KeyValueStorage;
  projects: Pick<LocalProjectRepository, "readAllProjects" | "appendEvents">;
  /** Keeps the pins of the snags, and knows who may open the project. */
  site: Pick<LocalDrawingRepository, "enter" | "photos" | "checkPlace" | "addPin" | "addToPin" | "setPinSnag">;
  settings: SettingsStore;
  notifications: NotificationStore;
  getActor: () => Promise<Actor | null>;
  now?: () => number;
}

const running = (p: Project) => p.status === "active" || p.status === "on_hold";
const sameAssignee = (a: Assignee | null, b: Assignee | null) => a?.type === b?.type && a?.id === b?.id;

/** Snags, checklists and handover gates in lib/storage (Supabase when configured, otherwise this browser). */
export class LocalQualityRepository implements QualityRepository {
  readonly label = "This browser (temporary)";
  private readonly storage: () => KeyValueStorage;
  private readonly now: () => number;

  constructor(private readonly o: LocalQualityOptions) {
    this.storage = o.storage ?? appStorage;
    this.now = o.now ?? (() => Date.now());
  }

  private records() {
    return readQuality(this.storage());
  }
  /** Adds the record, or replaces the one with its id. */
  private put<T extends { id: string }>(key: string, list: T[], record: T) {
    this.storage().setItem(key, JSON.stringify(list.some((x) => x.id === record.id) ? list.map((x) => (x.id === record.id ? record : x)) : [...list, record]));
  }
  private iso() {
    return new Date(this.now()).toISOString();
  }
  private today() {
    return todayIso(this.now());
  }
  private templates() {
    return this.o.settings.read().checklists;
  }

  private async enter(projectId: string) {
    const { a, p, access } = await this.o.site.enter(projectId);
    if (!access.onTeam) throw new ProjectForbiddenError("You are not on this project's team.");
    return {
      a,
      p,
      access: {
        canWrite: access.canPin,
        canManage: a.role === "admin" || (running(p) && isSiteManager(p, a.id, this.today())),
        canGate: a.role === "admin" && running(p),
        canEditGrid: access.canEdit,
      },
    };
  }
  private async enterToWrite(projectId: string) {
    const entered = await this.enter(projectId);
    if (!entered.access.canWrite) throw new ProjectForbiddenError("Snags and checklists can't be changed once the project is closed.");
    return entered;
  }
  private async enterToGate(projectId: string) {
    const entered = await this.enter(projectId);
    if (entered.a.role !== "admin") throw new ProjectForbiddenError("Only admins can change the handover gate.");
    if (!entered.access.canGate) throw new ValidationError(["This project is closed; reopen it to change the handover gate."]);
    return entered;
  }
  private log(projectId: string, by: string, text: string, source: EventInput["source"]) {
    this.o.projects.appendEvents([{ projectId, by, event: { type: "task", text, source } }]);
  }

  async open(projectId: string): Promise<ProjectQuality> {
    const { p, access } = await this.enter(projectId);
    const { pins, site } = await this.o.site.photos(projectId);
    const r = this.records();
    const today = this.today();
    const templates = this.templates();
    const byId = new Map(pins.map((x) => [x.id, x]));
    return {
      snags: r.snags
        .filter((s) => s.projectId === projectId && !s.deletedAt)
        .sort((x, y) => compareSnags(x, y, today))
        .map((s) => ({ ...s, overdue: isOverdue(s, today), pin: byId.get(s.pinId) ?? null })),
      checklists: r.checklists
        .filter((c) => c.projectId === projectId && !c.deletedAt)
        .sort((x, y) => y.createdAt.localeCompare(x.createdAt))
        .map((c) => checklistView(c, r.answers)),
      gate: gateState(projectId, r, templates),
      templates,
      parties: p.externalParties.map((x) => ({ id: x.id, name: x.company })),
      site,
      access,
    };
  }

  async mySnags(): Promise<MySnag[]> {
    const a = await this.o.getActor();
    if (!a) throw new ProjectForbiddenError("Please sign in again.");
    const today = this.today();
    const projects = new Map(this.o.projects.readAllProjects().filter((p) => running(p) && (a.role === "admin" || onTeam(p, a.id, today))).map((p) => [p.id, p]));
    return this.records()
      .snags.filter((s) => !s.deletedAt && s.status !== "closed" && s.assignee?.type === "member" && s.assignee.id === a.id && projects.has(s.projectId))
      .sort((x, y) => compareSnags(x, y, today))
      .map((snag) => ({ snag, projectCode: projects.get(snag.projectId)!.code, projectName: projects.get(snag.projectId)!.name, overdue: isOverdue(snag, today) }));
  }

  /* ---------- snags ---------- */

  private snag(projectId: string, id: string) {
    const s = this.records().snags.find((x) => x.id === id && x.projectId === projectId && !x.deletedAt);
    if (!s) throw new CrmNotFoundError("Snag", id);
    return s;
  }
  private saveSnag(s: Snag) {
    this.put(SNAGS_KEY, this.records().snags, s);
  }

  /** Cleans what was typed. old: what the snag had, which may stay although that person has left the project. */
  private fields(p: Project, input: SnagFields, old: Snag | null): SnagFields {
    const issues: string[] = [];
    const title = input.title.trim().replace(/\s+/g, " ").slice(0, 160);
    if (!title) issues.push("Say what is wrong.");
    if (!PRIORITIES.some((x) => x.value === input.priority)) issues.push("Choose the priority.");
    if (input.dueDate && !/^\d{4}-\d{2}-\d{2}$/.test(input.dueDate)) issues.push("Enter a valid due date.");
    let assignee = input.assignee;
    if (assignee && !sameAssignee(assignee, old?.assignee ?? null)) {
      const { type, id } = assignee;
      if (type === "member") {
        if (!onTeam(p, id, this.today())) issues.push("Snags can only be given to current team members or external parties of the project.");
        assignee = { type, id };
      } else {
        const party = p.externalParties.find((x) => x.id === id);
        if (!party) issues.push("This external party is no longer on the project.");
        else assignee = { type, id, name: party.company };
      }
    }
    if (issues.length) throw new ValidationError(issues);
    return { title, description: input.description.trim().slice(0, 2000), priority: input.priority, assignee, dueDate: input.dueDate };
  }

  private tell(p: Project, s: Snag, users: (string | null | undefined)[], title: string, key: string, except: string) {
    const today = this.today();
    this.o.notifications.push(
      [...new Set(users)]
        .filter((u): u is string => !!u && u !== except && onTeam(p, u, today))
        .map((userId) => ({ userId, kind: "snag" as const, title: `${p.code}: ${title}`, body: s.title, href: `/projects/${p.id}/quality?snag=${s.id}`, key })),
    );
  }
  private tellAssignee(p: Project, s: Snag, by: string) {
    if (s.assignee?.type === "member") this.tell(p, s, [s.assignee.id], `snag ${s.number} is yours`, `snag:${s.id}:assigned:${s.assignee.id}:${this.iso()}`, by);
  }

  async raiseSnag(projectId: string, input: NewSnag): Promise<string> {
    const { a, p } = await this.enterToWrite(projectId);
    const fields = this.fields(p, input, null);
    const id = `snag_${crypto.randomUUID()}`;
    const entry = { text: [fields.title, fields.description].filter(Boolean).join("\n"), photos: input.photos, mentions: [], stageKey: null };
    // The pin first: it refuses a wrong place, and then no snag is saved.
    let pinId = input.pinId;
    if (pinId) {
      await this.o.site.setPinSnag(projectId, pinId, id);
      await this.o.site.addToPin(projectId, pinId, entry);
    } else pinId = await this.o.site.addPin(projectId, { ...entry, place: input.place, at: input.at, snagId: id });
    const { snags } = this.records();
    // Deleted ones count too, so a number is never used again.
    const number = Math.max(0, ...snags.filter((s) => s.projectId === projectId).map((s) => s.number)) + 1;
    const snag: Snag = { ...fields, id, projectId, number, pinId, status: "open", closedAt: null, closedBy: null, createdBy: a.id, createdAt: this.iso(), deletedAt: null };
    this.saveSnag(snag);
    this.log(projectId, a.id, `Snag ${number} raised (${labelOf(PRIORITIES, snag.priority).toLowerCase()} priority): ${snag.title}`, { kind: "snag", id });
    this.tellAssignee(p, snag, a.id);
    return id;
  }

  async editSnag(projectId: string, id: string, input: SnagFields): Promise<void> {
    const { a, p, access } = await this.enterToWrite(projectId);
    const old = this.snag(projectId, id);
    if (old.createdBy !== a.id && !access.canManage) throw new ProjectForbiddenError("Only the person who raised it, site engineers, the project manager and Admin can change this snag.");
    const next = { ...old, ...this.fields(p, input, old) };
    this.saveSnag(next);
    // The priority decides whether the snag holds up the handover, so a change is on record.
    if (next.priority !== old.priority)
      this.log(projectId, a.id, `Snag ${old.number} priority changed from ${labelOf(PRIORITIES, old.priority).toLowerCase()} to ${labelOf(PRIORITIES, next.priority).toLowerCase()}`, { kind: "snag", id });
    if (!sameAssignee(old.assignee, next.assignee)) this.tellAssignee(p, next, a.id);
  }

  async setSnagStatus(projectId: string, id: string, status: SnagStatus, note: { text: string; photos: PhotoRef[] } = { text: "", photos: [] }): Promise<void> {
    const { a, p } = await this.enterToWrite(projectId);
    const old = this.snag(projectId, id);
    if (!SNAG_STATUSES.some((x) => x.value === status)) throw new ValidationError(["Choose the status."]);
    if (old.status === status) return;
    const reopened = old.status === "closed";
    const text = note.text.trim();
    if (reopened && !text) throw new ValidationError(["Say why the snag is open again."]);
    if (text || note.photos.length) await this.o.site.addToPin(projectId, old.pinId, { text, photos: note.photos, mentions: [], stageKey: null, repair: !reopened && note.photos.length > 0 });
    const closed = status === "closed";
    const at = this.iso();
    const next = { ...old, status, closedAt: closed ? at : null, closedBy: closed ? a.id : null };
    this.saveSnag(next);
    const what = closed ? "closed" : reopened ? "opened again" : status === "in_progress" ? "in progress" : "back to open";
    this.log(projectId, a.id, `Snag ${old.number} ${what}: ${old.title}`, { kind: "snag", id });
    if (closed || reopened) this.tell(p, next, [old.createdBy, old.assignee?.type === "member" ? old.assignee.id : null], `snag ${old.number} ${what}`, `snag:${id}:${status}:${at}`, a.id);
  }

  async deleteSnag(projectId: string, id: string): Promise<void> {
    const { a, access } = await this.enterToWrite(projectId);
    const s = this.snag(projectId, id);
    if (s.createdBy !== a.id && !access.canManage) throw new ProjectForbiddenError("Only the person who raised it, site engineers, the project manager and Admin can delete this snag.");
    this.saveSnag({ ...s, deletedAt: this.iso() });
    // Its photos and notes stay, as an ordinary pin.
    await this.o.site.setPinSnag(projectId, s.pinId, null);
    this.log(projectId, a.id, `Snag ${s.number} deleted: ${s.title}`, null);
  }

  /* ---------- checklists ---------- */

  private checklist(projectId: string, id: string) {
    const r = this.records();
    const c = r.checklists.find((x) => x.id === id && x.projectId === projectId && !x.deletedAt);
    if (!c) throw new CrmNotFoundError("Checklist", id);
    return { c, answers: r.answers, view: checklistView(c, r.answers) };
  }

  async startChecklist(projectId: string, templateKey: string, place: Place | null): Promise<string> {
    const { a, p } = await this.enterToWrite(projectId);
    const t = this.templates().find((x) => x.key === templateKey);
    if (!t) throw new ValidationError(["Choose a checklist."]);
    this.o.site.checkPlace(p, place);
    const c: Checklist = {
      id: `chk_${crypto.randomUUID()}`, projectId, templateKey, name: t.name, place,
      questions: t.questions.map((text, i) => ({ id: `q${i + 1}`, text })),
      createdBy: a.id, createdAt: this.iso(), deletedAt: null,
    };
    this.put(CHECKLISTS_KEY, this.records().checklists, c);
    this.log(projectId, a.id, `Checklist started: ${t.name}`, { kind: "checklist", id: c.id });
    return c.id;
  }

  async answer(projectId: string, checklistId: string, questionId: string, input: { result?: Answer | null; remark?: string }): Promise<void> {
    const { a } = await this.enterToWrite(projectId);
    const { answers, view } = this.checklist(projectId, checklistId);
    if (!view.rows.some((r) => r.questionId === questionId)) throw new CrmNotFoundError("Question", questionId);
    if (input.result && !ANSWERS.some((x) => x.value === input.result)) throw new ValidationError(["Choose OK, Not OK or N/A."]);
    const id = `${checklistId}:${questionId}`;
    const old = answers.find((x) => x.id === id);
    const next: ChecklistAnswer = { id, projectId, checklistId, questionId, added: null, result: null, remark: "", by: null, at: null, ...old };
    if (input.result !== undefined) Object.assign(next, { result: input.result, by: input.result ? a.id : null, at: input.result ? this.iso() : null });
    if (input.remark !== undefined) next.remark = input.remark.trim().slice(0, 500);
    this.put(CHECKLIST_ANSWERS_KEY, answers, next);
    const { view: after } = this.checklist(projectId, checklistId);
    const finished = (n: { answered: number; rows: unknown[] }) => n.answered === n.rows.length;
    if (!finished(view) && finished(after))
      this.log(projectId, a.id, `Checklist finished: ${view.name}${after.notOk ? ` (${after.notOk} not OK)` : ""}`, { kind: "checklist", id: checklistId });
  }

  async addQuestion(projectId: string, checklistId: string, text: string): Promise<void> {
    await this.enterToWrite(projectId);
    const { answers, view } = this.checklist(projectId, checklistId);
    const question = text.trim().replace(/\s+/g, " ").slice(0, 300);
    if (!question) throw new ValidationError(["Write the question."]);
    if (view.rows.length >= MAX_QUESTIONS) throw new ValidationError([`A checklist can have ${MAX_QUESTIONS} questions.`]);
    const questionId = `x_${crypto.randomUUID()}`;
    this.put<ChecklistAnswer>(CHECKLIST_ANSWERS_KEY, answers, {
      id: `${checklistId}:${questionId}`, projectId, checklistId, questionId, added: { text: question, at: this.iso() }, result: null, remark: "", by: null, at: null,
    });
  }

  async deleteChecklist(projectId: string, checklistId: string): Promise<void> {
    const { a, access } = await this.enterToWrite(projectId);
    const { c } = this.checklist(projectId, checklistId);
    if (c.createdBy !== a.id && !access.canManage) throw new ProjectForbiddenError("Only the person who started it, site engineers, the project manager and Admin can delete this checklist.");
    this.put(CHECKLISTS_KEY, this.records().checklists, { ...c, deletedAt: this.iso() });
    this.log(projectId, a.id, `Checklist deleted: ${c.name}`, null);
  }

  /* ---------- handover gate ---------- */

  async setGate(projectId: string, { on, required }: { on: boolean; required: string[] }): Promise<void> {
    const { a } = await this.enterToGate(projectId);
    const { gates } = this.records();
    const old = gates.find((g) => g.id === projectId);
    const known = this.templates().map((t) => t.key).filter((k) => required.includes(k));
    const gate: QualityGate = { id: projectId, on, required: known, override: on ? (old?.override ?? null) : null, by: a.id, at: this.iso() };
    this.put(QUALITY_GATES_KEY, gates, gate);
    if (!!old?.on !== on) this.log(projectId, a.id, `Quality gate before handover switched ${on ? "on" : "off"}`, { kind: "quality", id: "handover" });
  }

  async overrideGate(projectId: string, reason: string | null): Promise<void> {
    const { a } = await this.enterToGate(projectId);
    const r = this.records();
    const gate = r.gates.find((g) => g.id === projectId);
    const state = gateState(projectId, r, this.templates());
    if (!gate?.on) throw new ValidationError(["The quality gate is off."]);
    if (reason === null) {
      if (!gate.override) return;
      this.put(QUALITY_GATES_KEY, r.gates, { ...gate, override: null });
      this.log(projectId, a.id, "Permission to hand over with open quality points withdrawn", { kind: "quality", id: "handover" });
      return;
    }
    if (!reason.trim()) throw new ValidationError(["Give the reason for allowing the handover."]);
    if (!state.blockers.length) throw new ValidationError(["Nothing is blocking the handover."]);
    this.put(QUALITY_GATES_KEY, r.gates, { ...gate, override: { reason: reason.trim(), at: this.iso(), by: a.id, covers: state.blockers.map((b) => b.id) } });
    this.log(projectId, a.id, `Handover allowed with ${state.blockers.length} open quality ${state.blockers.length === 1 ? "point" : "points"}: ${reason.trim()}`, { kind: "quality", id: "handover" });
  }

  /* ---------- reminders ---------- */

  async reconcileReminders(): Promise<void> {
    const today = this.today();
    const late = this.records().snags.filter((s) => !s.deletedAt && isOverdue(s, today));
    if (!late.length) return;
    const projects = new Map(this.o.projects.readAllProjects().filter((p) => p.status === "active").map((p) => [p.id, p]));
    for (const s of late) {
      const p = projects.get(s.projectId);
      if (!p) continue;
      // Someone outside the app cannot be reminded, so whoever raised it and the project manager are.
      const member = s.assignee?.type === "member" && onTeam(p, s.assignee.id, today) ? s.assignee.id : null;
      this.tell(p, s, member ? [member] : [s.createdBy, p.projectManagerId], `snag ${s.number} is overdue`, `snag:${s.id}:overdue:${s.dueDate}`, "");
    }
  }

  async resetDemoData() {
    for (const k of [SNAGS_KEY, CHECKLISTS_KEY, CHECKLIST_ANSWERS_KEY, QUALITY_GATES_KEY]) this.storage().removeItem(k);
  }
}
