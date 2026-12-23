import { degrees, PDFDocument, StandardFonts } from "@cantoo/pdf-lib";
import * as pdfjs from "pdfjs-dist/legacy/build/pdf.mjs";
import { afterEach, describe, expect, it } from "vitest";
import { DEFAULT_ROLES, setRoleSource } from "@/lib/auth/roles";
import { SessionStorageCrmRepository } from "@/lib/crm/session-repo";
import { SessionStorageRepository } from "@/lib/data/session-repo";
import { PeopleStore } from "@/lib/employees/store";
import { canAccessPath } from "@/lib/navigation";
import { NotificationStore } from "@/lib/notifications/store";
import { DEFAULT_LISTS } from "@/lib/projects/config";
import { LocalProjectRepository, type Actor } from "@/lib/projects/local-repo";
import { todayIso } from "@/lib/projects/rules";
import type { NewProjectDocument } from "@/lib/projects/types";
import type { PhotoRef } from "@/lib/files/types";
import { LocalSettingsRepository } from "@/lib/settings/local-repo";
import { SETTINGS_KEY, SettingsStore } from "@/lib/settings/store";
import { memoryStorage } from "@/lib/storage";
import { collectionKind } from "@/lib/supabase/collections";
import { matchSheets, type SheetInfo } from "./carry-over";
import { BUILDING_GRIDS_KEY, DRAWING_MEASUREMENTS_KEY, DRAWING_SCALES_KEY, DRAWING_SHEETS_KEY, DRAWINGS_KEY, LocalDrawingRepository, PIN_PLACEMENTS_KEY, SITE_PINS_KEY } from "./local-repo";
import { DrawingFileError, readPdfSheets } from "./read-drawing";
import { guessSheetNumber } from "./sheet-number";
import type { EntryInput, SheetInput } from "./types";
import { clampView, fitView, pinch, reveal, toScreen, toSheet, zoomAt } from "./view";

const admin: Actor = { id: "u_admin", role: "admin" };
const pm: Actor = { id: "u_priya", role: "staff" };
const site: Actor = { id: "u_rahul", role: "staff" };
const outsider: Actor = { id: "u_sneha", role: "staff" };

async function setup() {
  const data = memoryStorage();
  const actor: { current: Actor | null } = { current: admin };
  const getActor = async () => actor.current;
  const quotes = new SessionStorageRepository(() => data, 0, true, async () => actor.current?.id ?? null);
  const crm = new SessionStorageCrmRepository({ storage: () => data, quotes, getActor: async () => actor.current!.id, isAdmin: async () => actor.current?.role === "admin", latencyMs: 0 });
  const settings = new SettingsStore(() => data);
  const notifications = new NotificationStore(() => data);
  const projects = new LocalProjectRepository({
    storage: () => data,
    sources: { enquiries: () => crm.readAllEnquiries(), clients: () => crm.readAllClients(), quotations: () => quotes.readAllRecords() },
    people: new PeopleStore(() => data),
    settings,
    notifications,
    getActor,
    latencyMs: 0,
  });
  const repo = new LocalDrawingRepository({ storage: () => data, projects, settings, notifications, getActor, latencyMs: 0 });
  const all = await projects.list({ statuses: [] });
  const id = all.find((p) => p.name.includes("Nagpur"))!.id;
  const closed = all.find((p) => p.name.includes("Agartala"))!.id;
  /** Uploads a file and returns its document id. */
  const upload = async (revision: string, replaces?: string, o: Partial<NewProjectDocument> = {}) =>
    (await projects.addDocument(id, { slot: "shop_drawings", fileId: `f-${Math.random()}`, name: "GA.pdf", type: "application/pdf", size: 1000, revision, ...o }, { replaces })).documents.at(-1)!.id;
  const drawing = async (docId: string) => (await repo.open(id, docId)).drawing;
  return { data, actor, projects, settings, notifications, repo, id, closed, upload, drawing };
}

const sheets = (...numbers: string[]): SheetInput[] => numbers.map((number, i) => ({ page: i + 1, number, width: 100, height: 50, hash: null }));

afterEach(() => setRoleSource(() => undefined));

describe("which revision to build from", () => {
  it("stays the approved one until the newer upload is approved", async () => {
    const { repo, id, upload, drawing } = await setup();
    const r0 = await upload("R0");
    expect((await drawing(r0)).current).toBeNull();
    expect((await drawing(r0)).revisions[0].status).toBe("unrecorded");

    await repo.setApproval(id, r0, "erection");
    const r1 = await upload("R1", r0, { name: "GA R1.pdf" });
    let d = await drawing(r1);
    expect(d.current?.label).toBe("R0");
    expect(d.title).toBe("GA");
    expect(d.revisions.map((r) => [r.label, r.status])).toEqual([["R1", "draft"], ["R0", "erection"]]);

    await repo.setApproval(id, r1, "fabrication");
    d = await drawing(r0);
    expect(d.current?.label).toBe("R1");
    expect(d.revisions.map((r) => r.status)).toEqual(["fabrication", "superseded"]);
    await expect(repo.setApproval(id, r0, "erection")).rejects.toThrow(/R1 is newer/);

    // Withdrawing brings the earlier approval back.
    await repo.setApproval(id, r1, null);
    expect((await drawing(r1)).current?.label).toBe("R0");
  });

  it("goes back to the older revision when Admin removes the newest file", async () => {
    const { repo, projects, id, upload, drawing } = await setup();
    const r0 = await upload("R0");
    await repo.setApproval(id, r0, "erection");
    const r1 = await upload("R1", r0);
    await repo.setApproval(id, r1, "erection");
    await projects.removeDocument(id, r1);
    expect((await drawing(r0)).current?.docId).toBe(r0);
  });

  it("lists only types ticked as drawings, and CAD files as download-only", async () => {
    const { repo, id, upload } = await setup();
    const dwg = await upload("", undefined, { name: "Frame.dwg" });
    const contract = await upload("", undefined, { slot: "contract" });
    const { drawings } = await repo.list(id);
    const revisions = drawings.flatMap((d) => d.revisions);
    expect(revisions.find((r) => r.docId === dwg)).toMatchObject({ opens: null, label: "Version 1" });
    expect(revisions.some((r) => r.docId === contract)).toBe(false);
  });
});

describe("who may do what", () => {
  it("lets Admin and the project manager approve, not site engineers or the design team", async () => {
    const { repo, actor, notifications, projects, id, upload } = await setup();
    const doc = await upload("R0");
    actor.current = site;
    expect((await repo.list(id)).access).toEqual({ canApprove: false, canEdit: true, canMeasure: true, canPin: true, onTeam: true });
    await expect(repo.setApproval(id, doc, "erection")).rejects.toThrow(/project manager/);
    actor.current = pm;
    await repo.setApproval(id, doc, "erection");
    const notices = (await notifications.list("u_rahul")).filter((n) => n.kind === "drawing_approved");
    expect(notices).toHaveLength(1);
    expect(notices[0].href).toBe(`/projects/${id}/drawings/${doc}`);
    expect((await notifications.list("u_priya")).some((n) => n.kind === "drawing_approved")).toBe(false);
    actor.current = admin;
    expect((await projects.events(id, {})).items.some((e) => e.text === "Drawing approved for erection: Shop drawings – GA.pdf (R0)")).toBe(true);
  });

  it("keeps people off the team out, except roles with the Design page on open projects", async () => {
    const { repo, actor, id, closed, upload } = await setup();
    const doc = await upload("R0");
    await repo.saveSheets(id, doc, sheets("GA-01"));
    actor.current = outsider;
    await expect(repo.list(id)).rejects.toThrow(/team/);
    await expect(repo.open(id, doc)).rejects.toThrow(/team/);
    await expect(repo.renameSheet(id, `${doc}:p1`, { number: "X", name: "" })).rejects.toThrow(/team/);

    setRoleSource(() => [...DEFAULT_ROLES, { id: "designer", name: "Design", pages: ["design"] }]);
    actor.current = { id: "u_sneha", role: "designer" };
    expect((await repo.list(id)).access).toEqual({ canApprove: false, canEdit: true, canMeasure: true, canPin: false, onTeam: false });
    await expect(repo.setApproval(id, doc, "erection")).rejects.toThrow(/approve/);
    await expect(repo.list(closed)).rejects.toThrow(/team/);
    expect(canAccessPath(actor.current, `/projects/${id}/drawings/${doc}`)).toBe(true);
    expect(canAccessPath(actor.current, `/projects/${id}/details`)).toBe(false);
  });
});

describe("sheets", () => {
  it("are saved once, and names typed by hand carry to the next revision", async () => {
    const { repo, data, id, upload } = await setup();
    const r0 = await upload("R0");
    await repo.saveSheets(id, r0, sheets("GA-01", ""));
    await repo.saveSheets(id, r0, sheets("OTHER"));
    expect((await repo.open(id, r0)).sheets.map((s) => s.number)).toEqual(["GA-01", ""]);
    await repo.renameSheet(id, `${r0}:p1`, { number: "GA-01", name: "Column layout" });
    await repo.renameSheet(id, `${r0}:p2`, { number: "GA-02", name: "Section" });

    const r1 = await upload("R1", r0);
    // Pages in another order: the sheet number decides. A sheet with a new number does not take an old name.
    await repo.saveSheets(id, r1, sheets("GA-02", "ga 01", "GA-03"));
    expect((await repo.open(id, r1)).sheets.map((s) => [s.number, s.name])).toEqual([["GA-02", "Section"], ["ga 01", "Column layout"], ["GA-03", ""]]);
    expect(JSON.parse(data.getItem(DRAWING_SHEETS_KEY)!)).toHaveLength(5);
  });

  it("refuses nonsense and stores one row per item", async () => {
    const { repo, id, upload } = await setup();
    const doc = await upload("R0");
    await expect(repo.saveSheets(id, doc, [])).rejects.toThrow(/could not be read/);
    await expect(repo.saveSheets(id, "other", sheets("A"))).rejects.toThrow();
    for (const k of [DRAWINGS_KEY, DRAWING_SHEETS_KEY, DRAWING_SCALES_KEY, DRAWING_MEASUREMENTS_KEY]) expect(collectionKind(k)).toEqual({ kind: "rows", idField: "id" });
  });
});

const line = [{ x: 0.1, y: 0.5 }, { x: 0.6, y: 0.5 }];
const bay = { method: "twoPoint" as const, a: line[0], b: line[1], realMm: 7500 };
const hashed = (hash: string | null, ...numbers: string[]) => sheets(...numbers).map((s) => ({ ...s, hash }));

describe("scale and measurements", () => {
  it("need a sensible scale, and are changed only by their owner, the project manager or Admin", async () => {
    const { repo, actor, id, upload } = await setup();
    const doc = await upload("R0", undefined, { name: "GA.pdf" });
    const photo = await upload("", undefined, { name: "Site.jpg" });
    await repo.saveSheets(id, doc, sheets("GA-01"));
    await repo.saveSheets(id, photo, sheets(""));
    const distance = { sheetId: `${doc}:p1`, kind: "distance" as const, points: line, label: " Bay 1 " };
    actor.current = site;
    await expect(repo.saveMeasurement(id, distance)).rejects.toThrow(/Set the scale/);
    await expect(repo.setScale(id, distance.sheetId, { ...bay, b: bay.a })).rejects.toThrow(/apart/);
    await expect(repo.setScale(id, distance.sheetId, { ...bay, realMm: 0 })).rejects.toThrow(/real length/);
    await expect(repo.setScale(id, distance.sheetId, { method: "scale", ratio: NaN })).rejects.toThrow(/1:5000/);
    await expect(repo.setScale(id, `${photo}:p1`, { method: "scale", ratio: 100 })).rejects.toThrow(/photo/);
    await repo.setScale(id, distance.sheetId, bay);

    actor.current = pm;
    const theirs = await repo.saveMeasurement(id, distance);
    expect(theirs).toMatchObject({ label: "Bay 1", createdBy: "u_priya", needsReview: false });
    await expect(repo.saveMeasurement(id, { ...distance, points: [line[0]] })).rejects.toThrow(/points/);
    await expect(repo.saveMeasurement(id, { ...distance, points: [line[0], { x: 2, y: 0 }] })).rejects.toThrow(/on the sheet/);

    actor.current = site;
    await expect(repo.deleteMeasurement(id, theirs.id)).rejects.toThrow(/Only the person/);
    const own = await repo.saveMeasurement(id, distance);
    actor.current = pm;
    await repo.saveMeasurement(id, { ...distance, id: own.id, label: "Bay 2" });
    await repo.deleteMeasurement(id, theirs.id);
    const open = await repo.open(id, doc);
    expect(open.measurements.map((m) => [m.label, m.createdBy])).toEqual([["Bay 2", "u_rahul"]]);
    expect(open.scales[0]).toMatchObject({ by: "u_rahul", needsReview: false });
    actor.current = outsider;
    await expect(repo.saveMeasurement(id, distance)).rejects.toThrow(/team/);
    await expect(repo.setScale(id, distance.sheetId, bay)).rejects.toThrow(/team/);
  });

  it("follow to the next revision once, marked for checking when the sheet changed", async () => {
    const { repo, data, id, upload } = await setup();
    const save = (doc: string, page: number, label: string) => repo.saveMeasurement(id, { sheetId: `${doc}:p${page}`, kind: "distance", points: line, label });
    const labels = async (doc: string) => (await repo.open(id, doc)).measurements.map((m) => [m.label, m.sheetId.split(":")[1], m.needsReview]);
    const r0 = await upload("R0");
    await repo.saveSheets(id, r0, [...hashed("same", "GA-01"), { ...hashed("old", "GA-02")[0], page: 2 }]);
    await repo.setScale(id, `${r0}:p1`, bay);
    await repo.setScale(id, `${r0}:p2`, bay);
    await save(r0, 1, "unchanged");
    await save(r0, 2, "changed");
    await repo.setApproval(id, r0, "erection");

    // The pages have changed places.
    const r1 = await upload("R1", r0);
    await repo.saveSheets(id, r1, [...hashed("new", "GA-02"), { ...hashed("same", "GA-01")[0], page: 2 }]);
    expect(await labels(r1)).toEqual([["unchanged", "p2", false], ["changed", "p1", true]]);
    expect((await repo.open(id, r1)).scales.map((s) => [s.id.split(":")[1], s.needsReview]).sort()).toEqual([["p1", true], ["p2", false]]);

    // Measured on R0 while R1 waits, and one copy deleted on R1.
    await save(r0, 1, "late");
    const [first, second] = (await repo.open(id, r1)).measurements;
    await repo.deleteMeasurement(id, first.id);
    await repo.confirmMeasurement(id, second.id);
    await repo.confirmScale(id, `${r1}:p1`);
    await repo.setApproval(id, r1, "fabrication");
    await repo.setApproval(id, r1, "erection");
    expect(await labels(r1)).toEqual([["changed", "p1", false], ["late", "p2", false]]);
    expect((await repo.open(id, r1)).scales.every((s) => !s.needsReview)).toBe(true);
    expect(await labels(r0)).toHaveLength(3);

    // What was deleted on R1 does not come back on R2 from R0. Two devices reading R2 at once make the same ids.
    const r2 = await upload("R2", r1);
    const before = data.getItem(DRAWING_MEASUREMENTS_KEY)!;
    await repo.saveSheets(id, r2, hashed("new", "GA-02", "GA-01"));
    expect((await labels(r2)).map((l) => l[0])).toEqual(["changed", "late"]);
    const ids = (await repo.open(id, r2)).measurements.map((m) => m.id);
    data.setItem(DRAWING_MEASUREMENTS_KEY, before);
    await repo.setApproval(id, r2, "erection");
    expect((await repo.open(id, r2)).measurements.map((m) => m.id)).toEqual(ids);
  });

  it("do not take the scale to another page size", async () => {
    const { repo, id, upload } = await setup();
    const r0 = await upload("R0");
    await repo.saveSheets(id, r0, sheets("GA-01"));
    await repo.setScale(id, `${r0}:p1`, bay);
    await repo.saveMeasurement(id, { sheetId: `${r0}:p1`, kind: "distance", points: line, label: "" });
    const r1 = await upload("R1", r0);
    await repo.saveSheets(id, r1, sheets("GA-01").map((s) => ({ ...s, width: 200 })));
    const open = await repo.open(id, r1);
    expect(open.scales).toEqual([]);
    expect(open.measurements).toHaveLength(1);
  });
});

describe("pins, photos and the building grid", () => {
  const photo = (fileId: string, takenAt: string | null = null): PhotoRef => ({ fileId, name: `${fileId}.jpg`, type: "image/jpeg", size: 10, takenAt, uploadedAt: "" });
  const entry = (text: string, o: Partial<EntryInput> = {}): EntryInput => ({ text, photos: [], mentions: [], stageKey: null, ...o });
  const sheet = (hash: string, ...numbers: string[]) => sheets(...numbers).map((s) => ({ ...s, hash }));
  const at = (docId: string, x = 0.5) => ({ sheetId: `${docId}:p1`, point: { x, y: 0.5 } });
  const grid = { bays: Array(8).fill(7500), rows: [15000, 15000] };

  it("keeps a pin's notes on the timeline, with one alert to people mentioned", async () => {
    const { repo, projects, notifications, actor, id, upload } = await setup();
    const doc = await upload("R0");
    await repo.saveSheets(id, doc, sheet("a", "GA-01"));
    await repo.setGrid(id, grid);
    actor.current = site;
    const pin = await repo.addPin(id, { ...entry("Bolt hole off by 5 mm", { photos: [photo("f1")], mentions: ["u_priya"], stageKey: "erection" }), place: { type: "grid", ref: "B-3" }, at: at(doc) });
    actor.current = pm;
    await repo.addToPin(id, pin, entry("Ream it to 22 mm"));
    const [shown] = (await repo.open(id, doc)).pins;
    expect(shown).toMatchObject({ id: pin, place: { type: "grid", ref: "B-3" }, x: 0.5, needsReview: false });
    expect(shown.entries.map((e) => [e.text, e.by])).toEqual([["Bolt hole off by 5 mm", "u_rahul"], ["Ream it to 22 mm", "u_priya"]]);
    const notes = (await projects.events(id, { types: ["note"] })).items.filter((e) => e.pinId === pin);
    expect(notes).toHaveLength(2);
    expect((await notifications.list("u_priya")).filter((n) => n.href === `/projects/${id}/photos?pin=${pin}`)).toHaveLength(1);

    // Deleted from the timeline: the pin goes with its last note.
    actor.current = admin;
    for (const e of shown.entries) await projects.deleteNote(id, e.id);
    expect((await repo.open(id, doc)).pins).toEqual([]);
    expect((await repo.photos(id)).pins).toEqual([]);
  });

  it("refuses empty notes, places off the grid and points off the sheet, and then saves nothing", async () => {
    const { repo, projects, data, id, upload } = await setup();
    const doc = await upload("R0");
    await repo.saveSheets(id, doc, sheet("a", "GA-01"));
    const before = (await projects.events(id, { limit: 500 })).items.length;
    const place = { type: "bay" as const, ref: "3-4" };
    await expect(repo.addPin(id, { ...entry("x"), place, at: null })).rejects.toThrow(/grid first/);
    await expect(repo.setGrid(id, { bays: [], rows: [1] })).rejects.toThrow();
    await repo.setGrid(id, grid);
    await expect(repo.addPin(id, { ...entry("x"), place: { type: "bay", ref: "3-9" }, at: null })).rejects.toThrow(/not on this building/);
    await expect(repo.addPin(id, { ...entry(" "), place, at: null })).rejects.toThrow(/Write a note/);
    await expect(repo.addPin(id, { ...entry("x", { mentions: ["u_sneha"] }), place, at: null })).rejects.toThrow(/mention/);
    await expect(repo.addPin(id, { ...entry("x"), place, at: { sheetId: `${doc}:p1`, point: { x: 1.2, y: 0 } } })).rejects.toThrow(/on the sheet/);
    expect((await projects.events(id, { limit: 500 })).items).toHaveLength(before);
    expect(data.getItem(SITE_PINS_KEY)).toBeNull();
    for (const k of [SITE_PINS_KEY, PIN_PLACEMENTS_KEY, BUILDING_GRIDS_KEY]) expect(collectionKind(k)).toEqual({ kind: "rows", idField: "id" });
  });

  it("lets the team add, but only its author or people who edit sheets move a pin", async () => {
    const { repo, projects, actor, id, closed, upload } = await setup();
    const doc = await upload("R0");
    await repo.saveSheets(id, doc, sheet("a", "GA-01"));
    const pin = await repo.addPin(id, { ...entry("mine"), place: null, at: at(doc) });
    const p = projects.readAllProjects().find((x) => x.id === id)!;
    const helper = p.team.find((m) => ![p.projectManagerId, "u_rahul", "u_admin"].includes(m.employeeId) && m.role !== "site")!.employeeId;
    actor.current = { id: helper, role: "staff" };
    await expect(repo.movePin(id, pin, { place: null, at: at(doc, 0.2) })).rejects.toThrow(/Only the person/);
    actor.current = site;
    await repo.movePin(id, pin, { place: null, at: at(doc, 0.2) });
    expect((await repo.open(id, doc)).pins[0].x).toBe(0.2);

    // The design team sees the drawing, but not the team's notes.
    actor.current = outsider;
    await expect(repo.photos(id)).rejects.toThrow(/team/);
    setRoleSource(() => [...DEFAULT_ROLES, { id: "designer", name: "Designer", pages: ["design"] }]);
    actor.current = { id: "u_sneha", role: "designer" };
    expect((await repo.open(id, doc)).pins).toEqual([]);
    await expect(repo.addToPin(id, pin, entry("hello"))).rejects.toThrow(/project team/);

    actor.current = admin;
    const done = projects.readAllProjects().find((x) => x.id === closed)!;
    actor.current = { id: done.projectManagerId, role: "staff" };
    await expect(repo.addPin(closed, { ...entry("late"), place: null, at: null })).rejects.toThrow();
  });

  it("copies pins to the next revision once, and opens them on the revision to build from", async () => {
    const { repo, id, upload } = await setup();
    const r0 = await upload("R0");
    await repo.saveSheets(id, r0, sheet("old", "GA-01"));
    await repo.setApproval(id, r0, "erection");
    const first = await repo.addPin(id, { ...entry("first"), place: null, at: at(r0) });
    const r1 = await upload("R1", r0);
    await repo.saveSheets(id, r1, sheet("new", "GA-01"));
    const onR1 = async () => (await repo.open(id, r1)).pins.map((x) => [x.entries[0].text, x.needsReview]);
    expect(await onR1()).toEqual([["first", true]]);
    expect((await repo.photos(id)).pins[0].spot).toMatchObject({ docId: r0, revision: "R0", sheet: "GA-01" });
    await repo.confirmPin(id, r1, first);
    // Pinned on R0 while R1 waited for approval.
    await repo.addPin(id, { ...entry("late"), place: null, at: at(r0) });
    await repo.setApproval(id, r1, "erection");
    await repo.setApproval(id, r1, "fabrication");
    expect(await onR1()).toEqual([["first", false], ["late", true]]);
    expect((await repo.photos(id)).pins.map((x) => x.spot?.docId)).toEqual([r1, r1]);
  });

  it("collects photos of notes and progress updates, newest day first", async () => {
    const { repo, projects, actor, id } = await setup();
    await repo.setGrid(id, grid);
    const p = projects.readAllProjects().find((x) => x.id === id)!;
    const count = (await repo.photos(id)).photos.length;
    await repo.addPin(id, { ...entry("Rafter", { photos: [photo("p1", "2020-01-02T09:00")], stageKey: "erection" }), place: { type: "bay", ref: "3-4" }, at: null });
    await projects.addNote(id, { text: "Plain note", tag: "general", mentions: [], files: [photo("p2"), { ...photo("doc"), type: "application/pdf" }] });
    const stage = p.stages.find((s) => s.tasks.some((t) => t.measure === "percent" && t.completed < 90 && !s.notApplicable))!;
    const task = stage.tasks.find((t) => t.measure === "percent" && t.completed < 90)!;
    actor.current = admin;
    await projects.addUpdate(id, task.id, { workDate: todayIso(), value: task.completed + 1, remarks: "going on", delayReason: "other", photos: [photo("p3")] });
    const { photos } = await repo.photos(id);
    expect(photos).toHaveLength(count + 3);
    expect(photos.at(-1)).toMatchObject({ day: "2020-01-02", stageKey: "erection", pin: { place: { type: "bay", ref: "3-4" } } });
    expect(photos.find((x) => x.photo.fileId === "p3")).toMatchObject({ stageKey: stage.key, day: todayIso(), pin: null, text: `${task.name}: going on` });
  });
});

describe("the Drawing tick in Settings", () => {
  it("is on for the app's drawing types in settings saved before it existed, and stays off once unticked", async () => {
    const { data, settings, actor } = await setup();
    const old = settings.read();
    old.lists.documentTypes = DEFAULT_LISTS.documentTypes.map((t) => ({ value: t.value, label: t.label }));
    data.setItem(SETTINGS_KEY, JSON.stringify(old));
    const ticked = () => settings.read().lists.documentTypes.filter((t) => t.drawing).map((t) => t.value);
    expect(ticked()).toEqual(["drawings", "shop_drawings", "anchor_plan"]);
    const repo = new LocalSettingsRepository(settings, async () => actor.current?.role ?? null);
    await repo.saveList("documentTypes", settings.read().lists.documentTypes.map((t) => (t.value === "shop_drawings" ? { ...t, drawing: false } : t)));
    expect(ticked()).toEqual(["drawings", "anchor_plan"]);
  });
});

/* The tests below come from PEBSetu. */

describe("matching sheets of two revisions", () => {
  const s = (id: string, page: number, number: string, hash: string | null = "same", width = 100): SheetInfo => ({ id, page, number, hash, width, height: 50 });
  const run = (a: SheetInfo[], b: SheetInfo[]) => matchSheets(a, b).map((m) => [m.from.id, m.to?.id ?? null, m.needsReview]);
  it("follows the sheet number when pages are reordered", () =>
    expect(run([s("a1", 1, "GA-01"), s("a2", 2, "GA-02")], [s("b1", 1, "GA-02"), s("b2", 2, "ga 01")])).toEqual([["a1", "b2", false], ["a2", "b1", false]]));
  it("uses the page when there is no number", () => expect(run([s("a", 1, "")], [s("b", 1, "GA-01")])).toEqual([["a", "b", false]]));
  it("does not match a different drawing", () => expect(run([s("a", 1, "GA-01")], [s("b", 1, "AB-01")])).toEqual([["a", null, true]]));
  it("asks for a review when the drawing changed, cannot be compared, or has another page size", () => {
    for (const next of [s("b", 1, "GA-01", "other"), s("b", 1, "GA-01", null), s("b", 1, "GA-01", "same", 200)])
      expect(run([s("a", 1, "GA-01")], [next])).toEqual([["a", "b", true]]);
    expect(run([s("a", 1, "GA-01", null)], [s("b", 1, "GA-01", null)])).toEqual([["a", "b", true]]);
  });
  it("does not trust a number that is used twice", () =>
    expect(run([s("a1", 1, "GA-01"), s("a2", 2, "GA-01")], [s("b1", 1, "GA-01"), s("b2", 2, "GA-01")])).toEqual([["a1", "b1", false], ["a2", "b2", false]]));
});

describe("view", () => {
  const sheet = { width: 2384, height: 1684 };
  const phone = { width: 390, height: 600 };
  const laptop = { width: 1100, height: 700 };
  it("gives the same sheet point back on any screen and zoom", () => {
    const p = { x: 0.2319, y: 0.7071 };
    for (const screen of [phone, laptop]) {
      let view = fitView(sheet, screen);
      for (const factor of [3, 5, 0.4, 7]) {
        view = zoomAt(view, { x: 100, y: 200 }, factor, sheet, screen);
        const back = toSheet(toScreen(p, view, sheet), view, sheet);
        expect(back.x).toBeCloseTo(p.x, 9);
        expect(back.y).toBeCloseTo(p.y, 9);
      }
    }
  });
  it("keeps the point under the cursor while zooming", () => {
    const at = { x: 500, y: 300 };
    const view = fitView(sheet, laptop);
    const before = toSheet(at, view, sheet);
    const after = toSheet(at, zoomAt(view, at, 4, sheet, laptop), sheet);
    expect(after.x).toBeCloseTo(before.x, 9);
    expect(after.y).toBeCloseTo(before.y, 9);
  });
  it("keeps both fingers on their points in a pinch", () => {
    const view = zoomAt(fitView(sheet, phone), { x: 195, y: 300 }, 3, sheet, phone);
    const [a, b, a2, b2] = [{ x: 150, y: 300 }, { x: 250, y: 300 }, { x: 120, y: 320 }, { x: 270, y: 320 }];
    const next = pinch(view, [a, b], [a2, b2], sheet, phone);
    expect(toSheet(a2, next, sheet).x).toBeCloseTo(toSheet(a, view, sheet).x, 6);
    expect(toSheet(b2, next, sheet).x).toBeCloseTo(toSheet(b, view, sheet).x, 6);
  });
  it("brings a hidden point back into sight, and leaves a visible one where it is", () => {
    const [sheet, screen] = [{ width: 1000, height: 500 }, { width: 375, height: 300 }];
    const view = zoomAt(fitView(sheet, screen), { x: 0, y: 0 }, 6, sheet, screen);
    const hidden = { x: 0.6, y: 0.6 };
    const at = toScreen(hidden, reveal(view, hidden, sheet, screen), sheet);
    expect([at.x, at.y].map(Math.round)).toEqual([188, 150]);
    const seen = toSheet({ x: 188, y: 150 }, view, sheet);
    expect(reveal(view, seen, sheet, screen)).toBe(view);
  });
  it("never lets the sheet leave the screen", () => {
    const view = clampView({ scale: 1, x: 99_999, y: -99_999 }, sheet, phone);
    expect(view.x).toBeLessThan(phone.width);
    expect(view.y + sheet.height).toBeGreaterThan(0);
  });
});

describe("sheet number", () => {
  const at = (text: string, x = 0.93, y = 0.95) => ({ text, x, y });
  it.each(["GA-01", "AB-02", "ED/101", "S 12", "PEB-GA-01"])("finds %s in the title block", (n) => expect(guessSheetNumber([at("SCALE"), at(n)])).toBe(n));
  it("ignores paper size, revision, bolts, grid labels and steel grades", () =>
    expect(guessSheetNumber(["A1", "R2", "REV 0", "M24", "E250", "3"].map((s) => at(s)))).toBeNull());
  it("ignores text elsewhere on the sheet", () => expect(guessSheetNumber([at("BP1", 0.3, 0.4)])).toBeNull());
});

describe("reading a drawing file", () => {
  const problem = (p: Promise<unknown>) => p.then(() => "none", (e) => (e as DrawingFileError).problem);
  const read = (data: Uint8Array) => readPdfSheets(pdfjs, new Uint8Array(data), { standardFontDataUrl: "node_modules/pdfjs-dist/standard_fonts/" });
  const pdf = async (draw: (page: ReturnType<PDFDocument["addPage"]>, doc: PDFDocument) => unknown) => {
    const doc = await PDFDocument.create();
    await draw(doc.addPage([600, 400]), doc);
    return doc.save();
  };

  it("reads size and sheet number, and swaps the sides of a rotated page", async () => {
    const file = await pdf(async (p, d) => p.drawText("GA-07", { x: 540, y: 15, size: 10, font: await d.embedFont(StandardFonts.Helvetica) }));
    expect((await read(file))[0]).toMatchObject({ page: 1, number: "GA-07", width: 600, height: 400 });
    expect((await read(await pdf((p) => p.setRotation(degrees(90)))))[0]).toMatchObject({ width: 400, height: 600 });
  });
  it("notices a line that moved by 1 point although all text is the same", async () => {
    const at = async (x: number) => (await read(await pdf((p) => { p.drawText("7500", { x: 20, y: 20 }); p.drawLine({ start: { x, y: 0 }, end: { x, y: 300 } }); })))[0].hash;
    expect(await at(100)).toMatch(/^[0-9a-f]{64}$/);
    expect(await at(100)).toBe(await at(100));
    expect(await at(100)).not.toBe(await at(101));
  });
  it("gives a scanned page no fingerprint", async () => {
    const png = Uint8Array.from(atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=="), (c) => c.charCodeAt(0));
    const file = await pdf(async (p, d) => p.drawImage(await d.embedPng(png), { x: 0, y: 0, width: 600, height: 400 }));
    expect((await read(file))[0].hash).toBeNull();
  });
  it("explains a damaged or password-protected file", async () => {
    expect(await problem(read(new TextEncoder().encode("%PDF-1.7 nothing here")))).toBe("damaged");
    const doc = await PDFDocument.create();
    doc.addPage([600, 400]);
    doc.encrypt({ userPassword: "secret", ownerPassword: "owner" });
    expect(await problem(read(await doc.save()))).toBe("password");
  });
});
