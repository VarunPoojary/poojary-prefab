import { roleHasPage } from "@/lib/auth/roles";
import type { Role } from "@/lib/auth/types";
import { CrmNotFoundError, ValidationError } from "@/lib/crm/types";
import type { NotificationStore } from "@/lib/notifications/store";
import type { LocalProjectRepository } from "@/lib/projects/local-repo";
import { isSiteManager, onTeam, todayIso } from "@/lib/projects/rules";
import { ProjectForbiddenError, type Project } from "@/lib/projects/types";
import type { SettingsStore } from "@/lib/settings/store";
import { appStorage, type KeyValueStorage } from "@/lib/storage";
import { carryOver } from "./carry-over";
import { measure, mmPerUnit, pointsNeeded, type Calibration } from "./measure/measure";
import type { DrawingRepository } from "./repository";
import { onSheet } from "./view";
import { APPROVALS, buildDrawings, isApproved, makeSheets, MAX_DRAWING_PAGES } from "./rules";
import type { Approval, Drawing, DrawingAccess, DrawingRecord, DrawingSheet, Measurement, MeasurementInput, OpenDrawing, ProjectDrawings, SheetInput, SheetScale } from "./types";

export const DRAWINGS_KEY = "pppl.drawings.v1";
export const DRAWING_SHEETS_KEY = "pppl.drawing-sheets.v1";
export const DRAWING_SCALES_KEY = "pppl.drawing-scales.v1";
export const DRAWING_MEASUREMENTS_KEY = "pppl.drawing-measurements.v1";

const inRange = (n: number, min: number, max: number) => Number.isFinite(n) && n >= min && n <= max;

interface Actor {
  id: string;
  role: Role;
}

export interface LocalDrawingOptions {
  storage?: () => KeyValueStorage;
  projects: Pick<LocalProjectRepository, "readAllProjects" | "appendEvents">;
  settings: SettingsStore;
  notifications: NotificationStore;
  getActor: () => Promise<Actor | null>;
  latencyMs?: number;
  now?: () => number;
}

/**
 * Approvals, sheets, scales and measurements of drawings in lib/storage (Supabase when configured, otherwise this browser). The files and their
 * order stay on the project (E. Documents); these records only point at them by document id.
 */
export class LocalDrawingRepository implements DrawingRepository {
  readonly label = "This browser (temporary)";
  private readonly storage: () => KeyValueStorage;
  private readonly latencyMs: number;
  private readonly now: () => number;

  constructor(private readonly o: LocalDrawingOptions) {
    this.storage = o.storage ?? appStorage;
    this.latencyMs = o.latencyMs ?? 100;
    this.now = o.now ?? (() => Date.now());
  }

  private read<T>(key: string): T[] {
    const raw = this.storage().getItem(key);
    if (!raw) return [];
    try {
      const v = JSON.parse(raw);
      return Array.isArray(v) ? (v as T[]) : [];
    } catch {
      return [];
    }
  }
  private write(key: string, list: unknown[]) {
    this.storage().setItem(key, JSON.stringify(list));
  }

  /** The project, if the user may see its drawings, and what they may do there. */
  private async enter(projectId: string): Promise<{ a: Actor; p: Project; access: DrawingAccess }> {
    if (this.latencyMs > 0) await new Promise((r) => setTimeout(r, this.latencyMs));
    const a = await this.o.getActor();
    if (!a) throw new ProjectForbiddenError("Please sign in again.");
    const p = this.o.projects.readAllProjects().find((x) => x.id === projectId);
    if (!p) throw new CrmNotFoundError("Project", projectId);
    const today = todayIso(this.now());
    const admin = a.role === "admin";
    const running = p.status === "active" || p.status === "on_hold";
    const design = running && roleHasPage(a.role, "design");
    const member = admin || onTeam(p, a.id, today);
    if (!member && !design) throw new ProjectForbiddenError("You are not on this project's team.");
    return {
      a,
      p,
      access: {
        canApprove: admin || (running && p.projectManagerId === a.id),
        canEdit: admin || design || (running && isSiteManager(p, a.id, today)),
        canMeasure: admin || design || (running && member),
        onTeam: member,
      },
    };
  }

  private drawingsOf(p: Project) {
    return buildDrawings(p.documents ?? [], this.read<DrawingRecord>(DRAWINGS_KEY), this.o.settings.read().lists.documentTypes);
  }

  private find(p: Project, docId: string) {
    for (const drawing of this.drawingsOf(p)) {
      const revision = drawing.revisions.find((r) => r.docId === docId);
      if (revision) return { drawing, revision };
    }
    throw new CrmNotFoundError("Drawing", docId);
  }

  async list(projectId: string): Promise<ProjectDrawings> {
    const { p, access } = await this.enter(projectId);
    return { drawings: this.drawingsOf(p), access };
  }

  async open(projectId: string, docId: string): Promise<OpenDrawing> {
    const { p, access } = await this.enter(projectId);
    const { drawing, revision } = this.find(p, docId);
    const sheets = this.read<DrawingSheet>(DRAWING_SHEETS_KEY)
      .filter((s) => s.docId === docId)
      .sort((a, b) => a.page - b.page);
    const scales = this.read<SheetScale>(DRAWING_SCALES_KEY).filter((s) => s.docId === docId);
    const measurements = this.read<Measurement>(DRAWING_MEASUREMENTS_KEY)
      .filter((m) => m.docId === docId && !m.deletedAt)
      .sort((x, y) => x.createdAt.localeCompare(y.createdAt));
    return { project: { id: p.id, code: p.code, name: p.name, status: p.status }, drawing, revision, sheets, scales, measurements, access };
  }

  async saveSheets(projectId: string, docId: string, sheets: SheetInput[]): Promise<void> {
    const { p } = await this.enter(projectId);
    const { drawing } = this.find(p, docId);
    const ok = sheets.length > 0 && sheets.length <= MAX_DRAWING_PAGES && sheets.every((s, i) => s.page === i + 1 && s.width > 0 && s.height > 0);
    if (!ok) throw new ValidationError(["The sheets of this drawing could not be read."]);
    const all = this.read<DrawingSheet>(DRAWING_SHEETS_KEY);
    if (all.some((s) => s.docId === docId)) return;
    // Names come from the nearest older revision that has been read.
    const at = drawing.revisions.findIndex((r) => r.docId === docId);
    const older = drawing.revisions.slice(at + 1).find((r) => all.some((s) => s.docId === r.docId));
    this.write(DRAWING_SHEETS_KEY, [...all, ...makeSheets(projectId, docId, sheets, older ? all.filter((s) => s.docId === older.docId) : [])]);
    this.carry(drawing, docId);
  }

  /** Brings scales and measurements of the earlier revisions to this one. Safe to run again: only what is missing is added. */
  private carry(drawing: Drawing, docId: string) {
    const sheets = this.read<DrawingSheet>(DRAWING_SHEETS_KEY);
    const older = drawing.revisions.slice(drawing.revisions.findIndex((r) => r.docId === docId) + 1).map((r) => r.docId);
    const added = carryOver({ docId, older, sheets, scales: this.read<SheetScale>(DRAWING_SCALES_KEY), measurements: this.read<Measurement>(DRAWING_MEASUREMENTS_KEY) });
    if (added.scales.length) this.write(DRAWING_SCALES_KEY, [...this.read<SheetScale>(DRAWING_SCALES_KEY), ...added.scales]);
    if (added.measurements.length) this.write(DRAWING_MEASUREMENTS_KEY, [...this.read<Measurement>(DRAWING_MEASUREMENTS_KEY), ...added.measurements]);
  }

  private sheet(p: Project, sheetId: string) {
    const sheet = this.read<DrawingSheet>(DRAWING_SHEETS_KEY).find((s) => s.id === sheetId && s.projectId === p.id);
    if (!sheet) throw new CrmNotFoundError("Sheet", sheetId);
    return sheet;
  }

  async setScale(projectId: string, sheetId: string, calibration: Calibration): Promise<void> {
    const { a, p, access } = await this.enter(projectId);
    if (!access.canEdit) throw new ProjectForbiddenError("Only Admin, the project manager, site engineers on the team and the design team can set the scale.");
    const sheet = this.sheet(p, sheetId);
    const { revision } = this.find(p, sheet.docId);
    if (calibration.method === "scale") {
      // A photo has no paper size, so a printed scale means nothing on it.
      if (revision.opens !== "pdf") throw new ValidationError(["Set the scale of a photo from a known dimension."]);
      if (!inRange(calibration.ratio, 1, 5000)) throw new ValidationError(["Enter a scale from 1:1 to 1:5000."]);
    } else {
      if (!onSheet(calibration.a) || !onSheet(calibration.b)) throw new ValidationError(["Place both points on the sheet."]);
      if (!inRange(calibration.realMm, 1, 2_000_000)) throw new ValidationError(["Enter the real length in mm, from 1 to 20,00,000."]);
    }
    if (!mmPerUnit(calibration, sheet)) throw new ValidationError(["Place the two points apart from each other."]);
    const scale: SheetScale = { id: sheetId, projectId, docId: sheet.docId, calibration, needsReview: false, by: a.id, at: new Date(this.now()).toISOString() };
    this.write(DRAWING_SCALES_KEY, [...this.read<SheetScale>(DRAWING_SCALES_KEY).filter((s) => s.id !== sheetId), scale]);
  }

  async confirmScale(projectId: string, sheetId: string): Promise<void> {
    const { p, access } = await this.enter(projectId);
    if (!access.canEdit) throw new ProjectForbiddenError("Only Admin, the project manager, site engineers on the team and the design team can confirm the scale.");
    this.sheet(p, sheetId);
    this.write(DRAWING_SCALES_KEY, this.read<SheetScale>(DRAWING_SCALES_KEY).map((s) => (s.id === sheetId ? { ...s, needsReview: false } : s)));
  }

  private measurement(p: Project, id: string) {
    const m = this.read<Measurement>(DRAWING_MEASUREMENTS_KEY).find((x) => x.id === id && x.projectId === p.id && !x.deletedAt);
    if (!m) throw new CrmNotFoundError("Measurement", id);
    return m;
  }
  private put(m: Measurement) {
    this.write(DRAWING_MEASUREMENTS_KEY, [...this.read<Measurement>(DRAWING_MEASUREMENTS_KEY).filter((x) => x.id !== m.id), m]);
    return m;
  }
  private async enterToMeasure(projectId: string) {
    const entered = await this.enter(projectId);
    if (!entered.access.canMeasure) throw new ProjectForbiddenError("Measurements can't be changed once the project is closed.");
    return entered;
  }
  private checkOwner(m: Measurement, a: Actor, access: DrawingAccess) {
    if (m.createdBy !== a.id && !access.canApprove) throw new ProjectForbiddenError("Only the person who saved it, the project manager and Admin can change this measurement.");
  }

  async saveMeasurement(projectId: string, input: MeasurementInput): Promise<Measurement> {
    const { a, p, access } = await this.enterToMeasure(projectId);
    const sheet = this.sheet(p, input.sheetId);
    const { kind, points } = input;
    const label = input.label.trim().slice(0, 80);
    const need = pointsNeeded[kind];
    if (!need || points.length < need.min || points.length > need.max || !points.every(onSheet)) throw new ValidationError(["Place all the points on the sheet first."]);
    const scale = this.read<SheetScale>(DRAWING_SCALES_KEY).find((s) => s.id === sheet.id);
    const result = measure(kind, points, sheet, scale?.calibration ?? null);
    if (result === "noScale") throw new ValidationError(["Set the scale of this sheet first."]);
    if (result === "crossed") throw new ValidationError(["The outline crosses itself. Move a corner."]);
    if (result === "points") throw new ValidationError(["Place the points apart from each other."]);
    if (input.id) {
      const old = this.measurement(p, input.id);
      if (old.sheetId !== sheet.id || old.kind !== kind) throw new CrmNotFoundError("Measurement", input.id);
      this.checkOwner(old, a, access);
      const moved = JSON.stringify(old.points) !== JSON.stringify(points);
      return this.put({ ...old, points, label, needsReview: old.needsReview && !moved });
    }
    const id = `msr_${crypto.randomUUID()}`;
    return this.put({
      id, projectId, docId: sheet.docId, sheetId: sheet.id, kind, points, label,
      createdBy: a.id, createdAt: new Date(this.now()).toISOString(), needsReview: false, root: id, deletedAt: null,
    });
  }

  /** Anyone who measures may confirm that a copied measurement is still right. */
  async confirmMeasurement(projectId: string, id: string): Promise<void> {
    const { p } = await this.enterToMeasure(projectId);
    this.put({ ...this.measurement(p, id), needsReview: false });
  }

  async deleteMeasurement(projectId: string, id: string): Promise<void> {
    const { a, p, access } = await this.enterToMeasure(projectId);
    const m = this.measurement(p, id);
    this.checkOwner(m, a, access);
    this.put({ ...m, deletedAt: new Date(this.now()).toISOString() });
  }

  async renameSheet(projectId: string, sheetId: string, input: { number: string; name: string }): Promise<DrawingSheet> {
    const { p, access } = await this.enter(projectId);
    if (!access.canEdit) throw new ProjectForbiddenError("Only Admin, the project manager, site engineers on the team and the design team can name sheets.");
    const all = this.read<DrawingSheet>(DRAWING_SHEETS_KEY);
    const s = all.find((x) => x.id === sheetId && x.projectId === p.id);
    if (!s) throw new CrmNotFoundError("Sheet", sheetId);
    const next = { ...s, number: input.number.trim().slice(0, 40), name: input.name.trim().slice(0, 120) };
    this.write(DRAWING_SHEETS_KEY, all.map((x) => (x.id === sheetId ? next : x)));
    return next;
  }

  async setApproval(projectId: string, docId: string, approval: Approval | null): Promise<void> {
    const { a, p, access } = await this.enter(projectId);
    if (!access.canApprove) throw new ProjectForbiddenError("Only Admin and the project manager can approve drawings.");
    if (approval !== null && !APPROVALS.some((x) => x.value === approval)) throw new ValidationError(["Choose what the drawing is approved for."]);
    const { drawing, revision } = this.find(p, docId);
    if (revision.status === "superseded") throw new ValidationError([`${drawing.current!.label} is newer and already approved. Withdraw its approval first.`]);
    if (approval === null && !isApproved(revision.status)) return;
    if (approval === revision.status) return;

    const at = new Date(this.now()).toISOString();
    const record: DrawingRecord = { id: docId, projectId, approval, at, by: a.id };
    this.write(DRAWINGS_KEY, [...this.read<DrawingRecord>(DRAWINGS_KEY).filter((r) => r.id !== docId), record]);
    // Anything measured on the earlier revision while this one was waiting comes along now.
    if (approval) this.carry(drawing, docId);

    const what = `${this.o.settings.label("documentTypes", drawing.slot)} – ${revision.fileName} (${revision.label})`;
    this.o.projects.appendEvents([
      {
        projectId,
        by: a.id,
        event: { type: "detail", text: approval ? `Drawing approved for ${approval}: ${what}` : `Drawing approval withdrawn: ${what}`, source: { kind: "section", id: "documents" } },
      },
    ]);
    const today = todayIso(this.now());
    const to = new Set([p.projectManagerId, revision.uploadedBy, ...p.team.filter((m) => m.role === "site" && isSiteManager(p, m.employeeId, today)).map((m) => m.employeeId)]);
    to.delete(a.id);
    to.delete("");
    this.o.notifications.push(
      [...to].map((userId) => ({
        userId,
        kind: "drawing_approved" as const,
        title: `${approval ? `Drawing approved for ${approval}` : "Drawing approval withdrawn"} · ${p.code}`,
        body: what,
        href: `/projects/${projectId}/drawings/${docId}`,
        key: `drawing:${docId}:${at}`,
      })),
    );
  }

  async resetDemoData() {
    for (const k of [DRAWINGS_KEY, DRAWING_SHEETS_KEY, DRAWING_SCALES_KEY, DRAWING_MEASUREMENTS_KEY]) this.storage().removeItem(k);
  }
}
