import { roleHasPage } from "@/lib/auth/roles";
import type { Role } from "@/lib/auth/types";
import { buildGrid, MAX_SPACINGS } from "@/lib/building/grid";
import { isPlace, type Place } from "@/lib/building/place";
import { CrmNotFoundError, ValidationError } from "@/lib/crm/types";
import type { NotificationStore } from "@/lib/notifications/store";
import type { LocalProjectRepository } from "@/lib/projects/local-repo";
import { currentStage, isSiteManager, onTeam, todayIso } from "@/lib/projects/rules";
import { ProjectForbiddenError, type Project, type ProjectEvent } from "@/lib/projects/types";
import type { SettingsStore } from "@/lib/settings/store";
import { appStorage, type KeyValueStorage } from "@/lib/storage";
import { carryOver } from "./carry-over";
import { measure, mmPerUnit, pointsNeeded, type Calibration } from "./measure/measure";
import type { DrawingRepository } from "./repository";
import { onSheet } from "./view";
import { APPROVALS, buildDrawings, isApproved, makeSheets, MAX_DRAWING_PAGES } from "./rules";
import type {
  Approval, Drawing, DrawingAccess, DrawingRecord, DrawingSheet, EntryInput, ListedPin, Measurement, MeasurementInput, OpenDrawing, PinPlacement, PinSpot, PinView,
  ProjectDrawings, ProjectPhotos, SheetInput, SheetPoint, SheetScale, SiteContext, SiteGrid, SitePhoto, SitePin,
} from "./types";

export const DRAWINGS_KEY = "pppl.drawings.v1";
export const DRAWING_SHEETS_KEY = "pppl.drawing-sheets.v1";
export const DRAWING_SCALES_KEY = "pppl.drawing-scales.v1";
export const DRAWING_MEASUREMENTS_KEY = "pppl.drawing-measurements.v1";
export const SITE_PINS_KEY = "pppl.site-pins.v1";
export const PIN_PLACEMENTS_KEY = "pppl.pin-placements.v1";
export const BUILDING_GRIDS_KEY = "pppl.building-grids.v1";

const inRange = (n: number, min: number, max: number) => Number.isFinite(n) && n >= min && n <= max;

interface Actor {
  id: string;
  role: Role;
}

export interface LocalDrawingOptions {
  storage?: () => KeyValueStorage;
  projects: Pick<LocalProjectRepository, "readAllProjects" | "readAllUpdates" | "readNotes" | "readSiteWorkPhotos" | "appendEvents" | "addNote">;
  settings: SettingsStore;
  notifications: NotificationStore;
  getActor: () => Promise<Actor | null>;
  latencyMs?: number;
  now?: () => number;
}

/**
 * Approvals, sheets, scales, measurements and pins of drawings in lib/storage (Supabase when configured, otherwise this browser). The files and their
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

  /** The project, if the user may see its drawings, and what they may do there. Also used by the browser quality store. */
  async enter(projectId: string): Promise<{ a: Actor; p: Project; access: DrawingAccess }> {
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
        canPin: admin || (running && member),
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
    return { project: { id: p.id, code: p.code, name: p.name, status: p.status }, drawing, revision, sheets, scales, measurements, pins: access.onTeam ? this.sheetPins(p, docId) : [], site: this.site(p), access };
  }

  /* ---------- pins, photos and the building grid ---------- */

  /** Also used by the browser member store. */
  site(p: Project): SiteContext {
    const today = todayIso(this.now());
    return {
      projectId: p.id,
      grid: this.read<SiteGrid>(BUILDING_GRIDS_KEY).find((g) => g.id === p.id) ?? null,
      size: { length: p.size.length, width: p.size.width },
      stages: p.stages.filter((s) => !s.notApplicable).map((s) => s.key),
      stage: currentStage(p.stages),
      team: [...new Set([p.projectManagerId, ...p.team.map((m) => m.employeeId)])].filter((id) => onTeam(p, id, today)),
    };
  }

  private pins(p: Project): PinView[] {
    const notes = new Map<string, ProjectEvent[]>();
    for (const e of this.o.projects.readNotes(p.id)) if (e.pinId) notes.set(e.pinId, [...(notes.get(e.pinId) ?? []), e]);
    return this.read<SitePin>(SITE_PINS_KEY)
      .filter((x) => x.projectId === p.id && (notes.has(x.id) || x.snagId))
      .map((x) => ({ ...x, entries: notes.get(x.id) ?? [] }))
      .sort((x, y) => x.createdAt.localeCompare(y.createdAt));
  }

  private sheetPins(p: Project, docId: string) {
    const placed = new Map(this.read<PinPlacement>(PIN_PLACEMENTS_KEY).filter((x) => x.docId === docId).map((x) => [x.pinId, x]));
    return this.pins(p).flatMap((pin) => {
      const at = placed.get(pin.id);
      return at ? [{ ...pin, sheetId: at.sheetId, x: at.x, y: at.y, needsReview: at.needsReview }] : [];
    });
  }

  async photos(projectId: string): Promise<ProjectPhotos> {
    const { p, access } = await this.enter(projectId);
    if (!access.onTeam) throw new ProjectForbiddenError("You are not on this project's team.");
    const drawings = this.drawingsOf(p);
    const sheets = new Map(this.read<DrawingSheet>(DRAWING_SHEETS_KEY).filter((s) => s.projectId === projectId).map((s) => [s.id, s]));
    const placed = new Map<string, PinPlacement[]>();
    for (const x of this.read<PinPlacement>(PIN_PLACEMENTS_KEY)) if (x.projectId === projectId) placed.set(x.pinId, [...(placed.get(x.pinId) ?? []), x]);
    const spot = (pinId: string): PinSpot | null => {
      const mine = placed.get(pinId) ?? [];
      for (const d of drawings) {
        const revision = [...(d.current ? [d.current] : []), ...d.revisions].find((r) => mine.some((x) => x.docId === r.docId));
        const sheet = revision && sheets.get(mine.find((x) => x.docId === revision.docId)!.sheetId);
        if (revision && sheet) return { drawingId: d.id, title: d.title, docId: revision.docId, revision: revision.label, page: sheet.page, sheet: sheet.number || `Sheet ${sheet.page}` };
      }
      return null;
    };
    const pins: ListedPin[] = this.pins(p).map((pin) => ({ ...pin, spot: spot(pin.id) }));
    const byId = new Map(pins.map((x) => [x.id, x]));

    const day = (takenAt: string | null, added: string) => takenAt?.slice(0, 10) || todayIso(new Date(added).getTime());
    const isPhoto = (f: { type: string }) => f.type.startsWith("image/");
    const tasks = new Map(p.stages.flatMap((s) => s.tasks.map((t) => [t.id, t.name] as const)));
    const photos: SitePhoto[] = [
      ...this.o.projects.readSiteWorkPhotos(projectId).flatMap((e) => e.files.filter(isPhoto).map((photo) => ({ photo, source: e.source?.id === "erection" ? ("erection" as const) : ("receipt" as const), text: e.text, by: e.by, day: day(photo.takenAt, e.at), stageKey: e.source?.stageKey ?? null, pin: null }))),
      ...this.o.projects.readNotes(projectId).flatMap((e) => {
        const pin = (e.pinId && byId.get(e.pinId)) || null;
        const source = pin?.snagId ? ("snag" as const) : pin ? ("pin" as const) : ("note" as const);
        return e.files.filter(isPhoto).map((photo) => ({ photo, source, text: e.text, by: e.by, day: day(photo.takenAt, e.at), stageKey: e.source?.stageKey ?? null, pin }));
      }),
      ...this.o.projects
        .readAllUpdates()
        .filter((u) => u.projectId === projectId)
        .flatMap((u) =>
          u.photos.filter(isPhoto).map((photo) => ({
            photo, source: "update" as const, text: [tasks.get(u.taskId), u.remarks].filter(Boolean).join(": "), by: u.by, day: photo.takenAt ? day(photo.takenAt, "") : u.workDate, stageKey: u.stageKey, pin: null,
          })),
        ),
    ];
    const time = (x: SitePhoto) => `${x.day}${x.photo.takenAt?.slice(10) ?? ""}`;
    photos.sort((x, y) => time(y).localeCompare(time(x)));
    return { photos, pins: pins.reverse(), site: this.site(p), access };
  }

  private async enterToPin(projectId: string) {
    const entered = await this.enter(projectId);
    if (!entered.access.onTeam) throw new ProjectForbiddenError("Only the project team can add photos and notes.");
    if (!entered.access.canPin) throw new ProjectForbiddenError("Photos and notes can't be added once the project is closed.");
    return entered;
  }

  /** Also used by the browser quality store. */
  checkPlace(p: Project, place: Place | null) {
    if (!place) return;
    const { grid } = this.site(p);
    if (!grid) throw new ValidationError(["Set the building grid first."]);
    if (!isPlace(buildGrid(grid), place)) throw new ValidationError([`${place.ref} is not on this building's grid.`]);
  }

  /** Checks the point and that its sheet belongs to a drawing of this project. */
  private checkPoint(p: Project, at: SheetPoint | null) {
    if (!at) return null;
    if (!onSheet(at.point)) throw new ValidationError(["Tap a place on the sheet."]);
    const sheet = this.sheet(p, at.sheetId);
    this.find(p, sheet.docId);
    return sheet;
  }

  private pin(p: Project, pinId: string) {
    const pin = this.read<SitePin>(SITE_PINS_KEY).find((x) => x.id === pinId && x.projectId === p.id);
    if (!pin) throw new CrmNotFoundError("Pin", pinId);
    return pin;
  }

  private place(p: Project, pinId: string, at: SheetPoint, docId: string) {
    const next: PinPlacement = { id: `${docId}:${pinId}`, projectId: p.id, pinId, docId, sheetId: at.sheetId, x: at.point.x, y: at.point.y, needsReview: false };
    this.write(PIN_PLACEMENTS_KEY, [...this.read<PinPlacement>(PIN_PLACEMENTS_KEY).filter((x) => x.id !== next.id), next]);
  }

  private async note(p: Project, pinId: string, { text, photos, mentions, stageKey, repair }: EntryInput) {
    if (stageKey && !p.stages.some((s) => s.key === stageKey)) throw new ValidationError(["Choose a stage of this project."]);
    await this.o.projects.addNote(p.id, { text, tag: "", mentions, files: photos, pinId, ...(stageKey ? { stageKey } : {}), ...(repair ? { repair } : {}) });
  }

  async addPin(projectId: string, input: EntryInput & { place: Place | null; at: SheetPoint | null; snagId?: string }): Promise<string> {
    const { a, p } = await this.enterToPin(projectId);
    this.checkPlace(p, input.place);
    const sheet = this.checkPoint(p, input.at);
    const id = `pin_${crypto.randomUUID()}`;
    // The note first: it refuses an empty one and mentions of people off the team, and then nothing else is saved.
    await this.note(p, id, input);
    const pin: SitePin = { id, projectId, place: input.place, createdBy: a.id, createdAt: new Date(this.now()).toISOString(), ...(input.snagId ? { snagId: input.snagId } : {}) };
    this.write(SITE_PINS_KEY, [...this.read<SitePin>(SITE_PINS_KEY), pin]);
    if (sheet) this.place(p, id, input.at!, sheet.docId);
    return id;
  }

  async addToPin(projectId: string, pinId: string, input: EntryInput): Promise<void> {
    const { p } = await this.enterToPin(projectId);
    this.pin(p, pinId);
    await this.note(p, pinId, input);
  }

  /** Called by the browser quality store when a snag is raised at an existing pin, or deleted (null). A pin has one snag. */
  async setPinSnag(projectId: string, pinId: string, snagId: string | null): Promise<void> {
    const { p } = await this.enterToPin(projectId);
    const { snagId: old, ...pin } = this.pin(p, pinId);
    if (old && snagId) throw new ValidationError(["There is already a snag at this pin."]);
    const next: SitePin = snagId ? { ...pin, snagId } : pin;
    this.write(SITE_PINS_KEY, this.read<SitePin>(SITE_PINS_KEY).map((x) => (x.id === pinId ? next : x)));
  }

  async movePin(projectId: string, pinId: string, { place, at }: { place: Place | null; at: SheetPoint | null }): Promise<void> {
    const { a, p, access } = await this.enterToPin(projectId);
    const pin = this.pin(p, pinId);
    if (pin.createdBy !== a.id && !access.canEdit) throw new ProjectForbiddenError("Only the person who placed it, site engineers, the project manager and Admin can move this pin.");
    // A place saved before the grid was changed may stay as it is.
    if (JSON.stringify(place) !== JSON.stringify(pin.place)) this.checkPlace(p, place);
    const sheet = this.checkPoint(p, at);
    this.write(SITE_PINS_KEY, this.read<SitePin>(SITE_PINS_KEY).map((x) => (x.id === pinId ? { ...x, place } : x)));
    if (sheet) this.place(p, pinId, at!, sheet.docId);
  }

  async confirmPin(projectId: string, docId: string, pinId: string): Promise<void> {
    const { p } = await this.enterToPin(projectId);
    this.pin(p, pinId);
    this.write(PIN_PLACEMENTS_KEY, this.read<PinPlacement>(PIN_PLACEMENTS_KEY).map((x) => (x.id === `${docId}:${pinId}` ? { ...x, needsReview: false } : x)));
  }

  async setGrid(projectId: string, { bays, rows }: { bays: number[]; rows: number[] }): Promise<void> {
    const { a, access } = await this.enter(projectId);
    if (!access.canEdit) throw new ProjectForbiddenError("Only Admin, the project manager, site engineers on the team and the design team can set the building grid.");
    const ok = [bays, rows].every((list) => list.length > 0 && list.length <= MAX_SPACINGS && list.every((mm) => Number.isInteger(mm) && inRange(mm, 1, 1_000_000)));
    if (!ok) throw new ValidationError(["Enter the bay and column spacings."]);
    const grid: SiteGrid = { id: projectId, bays, rows, by: a.id, at: new Date(this.now()).toISOString() };
    this.write(BUILDING_GRIDS_KEY, [...this.read<SiteGrid>(BUILDING_GRIDS_KEY).filter((g) => g.id !== projectId), grid]);
  }

  /* ---------- sheets, scale and measurements ---------- */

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

  /** Brings scales, measurements and pins of the earlier revisions to this one. Safe to run again: only what is missing is added. */
  private carry(drawing: Drawing, docId: string) {
    const sheets = this.read<DrawingSheet>(DRAWING_SHEETS_KEY);
    const older = drawing.revisions.slice(drawing.revisions.findIndex((r) => r.docId === docId) + 1).map((r) => r.docId);
    const added = carryOver({ docId, older, sheets, scales: this.read<SheetScale>(DRAWING_SCALES_KEY), measurements: this.read<Measurement>(DRAWING_MEASUREMENTS_KEY), placements: this.read<PinPlacement>(PIN_PLACEMENTS_KEY) });
    if (added.scales.length) this.write(DRAWING_SCALES_KEY, [...this.read<SheetScale>(DRAWING_SCALES_KEY), ...added.scales]);
    if (added.measurements.length) this.write(DRAWING_MEASUREMENTS_KEY, [...this.read<Measurement>(DRAWING_MEASUREMENTS_KEY), ...added.measurements]);
    if (added.placements.length) this.write(PIN_PLACEMENTS_KEY, [...this.read<PinPlacement>(PIN_PLACEMENTS_KEY), ...added.placements]);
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
    // Anything measured or pinned on the earlier revision while this one was waiting comes along now.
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
    for (const k of [DRAWINGS_KEY, DRAWING_SHEETS_KEY, DRAWING_SCALES_KEY, DRAWING_MEASUREMENTS_KEY, SITE_PINS_KEY, PIN_PLACEMENTS_KEY, BUILDING_GRIDS_KEY]) this.storage().removeItem(k);
  }
}
