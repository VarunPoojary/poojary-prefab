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
import type { NewProjectDocument } from "@/lib/projects/types";
import { LocalSettingsRepository } from "@/lib/settings/local-repo";
import { SETTINGS_KEY, SettingsStore } from "@/lib/settings/store";
import { memoryStorage } from "@/lib/storage";
import { collectionKind } from "@/lib/supabase/collections";
import { DRAWING_SHEETS_KEY, DRAWINGS_KEY, LocalDrawingRepository } from "./local-repo";
import { DrawingFileError, readPdfSheets } from "./read-drawing";
import { guessSheetNumber } from "./sheet-number";
import type { SheetInput } from "./types";
import { clampView, fitView, pinch, toScreen, toSheet, zoomAt } from "./view";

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
    expect((await repo.list(id)).access).toEqual({ canApprove: false, canEdit: true, onTeam: true });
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
    expect((await repo.list(id)).access).toEqual({ canApprove: false, canEdit: true, onTeam: false });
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
    for (const k of [DRAWINGS_KEY, DRAWING_SHEETS_KEY]) expect(collectionKind(k)).toEqual({ kind: "rows", idField: "id" });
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
