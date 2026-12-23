import { afterEach, describe, expect, it } from "vitest";
import { setRoleSource } from "@/lib/auth/roles";
import { LocalChallanRepository, readChallans } from "@/lib/challans/local-repo";
import { emptyChallan, newGroup, newLine } from "@/lib/challans/rules";
import type { ChallanInput, ChallanLine } from "@/lib/challans/types";
import { SessionStorageCrmRepository } from "@/lib/crm/session-repo";
import { SessionStorageRepository } from "@/lib/data/session-repo";
import { LocalDrawingRepository } from "@/lib/drawings/local-repo";
import { PeopleStore } from "@/lib/employees/store";
import type { PhotoRef } from "@/lib/files/types";
import { LocalInventoryRepository } from "@/lib/inventory/local-repo";
import { NotificationStore } from "@/lib/notifications/store";
import { LocalProjectRepository, PROJECTS_KEY, type Actor } from "@/lib/projects/local-repo";
import { addDays, sCurve, todayIso } from "@/lib/projects/rules";
import type { Project } from "@/lib/projects/types";
import { SettingsStore } from "@/lib/settings/store";
import { memoryStorage } from "@/lib/storage";
import { collectionKind } from "@/lib/supabase/collections";
import { VendorStore } from "@/lib/vendors/store";
import { LocalMemberRepository } from "./local-repo";
import { memberId } from "./register";
import { AUTO_PROGRESS_KEY, BAY_PROGRESS_KEY, ERECTIONS_KEY, MEMBERS_KEY, RECEIPTS_KEY, type AutoKey, type MemberFields } from "./types";

const admin: Actor = { id: "u_admin", role: "admin" };
const pm: Actor = { id: "u_priya", role: "staff" };
const site: Actor = { id: "u_rahul", role: "staff" };
const outsider: Actor = { id: "u_sneha", role: "staff" };
const today = todayIso();
const day = (n: number) => addDays(today, n);

async function setup() {
  const data = memoryStorage();
  const actor: { current: Actor } = { current: admin };
  const getActor = async () => actor.current;
  const storage = () => data;
  const quotes = new SessionStorageRepository(storage, 0, true, async () => actor.current.id);
  const crm = new SessionStorageCrmRepository({ storage, quotes, getActor: async () => actor.current.id, isAdmin: async () => actor.current.role === "admin", latencyMs: 0 });
  const settings = new SettingsStore(storage);
  const people = new PeopleStore(storage);
  const notifications = new NotificationStore(storage);
  const projects = new LocalProjectRepository({
    storage, people, settings, notifications, getActor, latencyMs: 0,
    sources: { enquiries: () => crm.readAllEnquiries(), clients: () => crm.readAllClients(), quotations: () => quotes.readAllRecords() },
  });
  const drawings = new LocalDrawingRepository({ storage, projects, settings, notifications, getActor, latencyMs: 0 });
  const repo = new LocalMemberRepository({ storage, projects, site: drawings, challans: () => readChallans(data), notifications, getActor });
  const inventory = new LocalInventoryRepository({ storage, people, settings, projects, notifications, vendors: new VendorStore(storage), getActor, latencyMs: 0, seed: false });
  const challans = new LocalChallanRepository({ storage, inventory, projects: () => projects.readAllProjects(), clients: () => crm.readAllClients(), pieces: repo, getActor, latencyMs: 0 });
  const all = await projects.list({ statuses: [] });
  const id = all.find((p) => p.name.includes("Nagpur"))!.id;
  const other = all.find((p) => p.status === "active" && p.id !== id)!.id;
  const patch = (change: (p: Project) => void, projectId = id) => {
    const list = JSON.parse(data.getItem(PROJECTS_KEY)!) as Project[];
    change(list.find((p) => p.id === projectId)!);
    data.setItem(PROJECTS_KEY, JSON.stringify(list));
  };
  const as = (who: Actor) => (actor.current = who);
  const mark = async (m: string) => (await repo.open(id)).members.find((x) => x.mark === m)!;
  const task = async (key: string) => (await projects.get(id)).stages.flatMap((s) => s.tasks).find((t) => t.templateKey === key)!;
  const piece = (m: string, qty: number, o: Partial<ChallanLine> = {}) => newLine("piece", { memberId: memberId(id, m), description: m, qty, ...o });
  const challan = (items: ChallanLine[], o: Partial<ChallanInput> = {}): ChallanInput => ({ ...emptyChallan(today), projectId: id, shipTo: { ...emptyChallan(today).shipTo, name: "Site" }, groups: [{ ...newGroup(), items }], ...o });
  const register = () => repo.importMembers(id, [m("MC1", "column", 4, 500), m("RF1", "rafter", 4, 700), m("P1", "purlin", 20, 50), m("G1", "girt", 10, 40)]);
  const receive = async (challanId: string, off: Record<string, { short?: number; damaged?: number }> = {}, date = today, photos: PhotoRef[] = []) => {
    const d = (await repo.open(id)).deliveries.find((x) => x.challanId === challanId)!;
    return repo.saveReceipt(id, challanId, { date, remarks: "", photos, lines: d.lines.map((l) => ({ lineId: l.lineId, memberId: l.memberId, received: l.qty - (off[l.mark]?.short ?? 0), damaged: off[l.mark]?.damaged ?? 0 })) });
  };
  const erect = (lines: Record<string, number>, date = today) => repo.addErection(id, { date, remarks: "", photos: [], lines: Object.entries(lines).map(([k, qty]) => ({ memberId: memberId(id, k), qty })) });
  const texts = async () => (await projects.events(id, { limit: 100 })).items.map((e) => e.text);
  return { data, as, repo, challans, inventory, projects, drawings, notifications, id, other, patch, mark, task, piece, challan, register, receive, erect, texts };
}
const m = (mark: string, category: MemberFields["category"], qty: number, unitWeightKg: number): MemberFields => ({ mark, category, section: "ISMB", lengthMm: 6000, qty, unitWeightKg, lot: "" });
const STEEL: AutoKey[] = ["dispatched_mt", "trucks", "received_site", "columns", "rafters", "purlins_fixed"];
/** The task starts fresh, as on a new project. */
const clear = (s: Awaited<ReturnType<typeof setup>>, keys: string[]) => {
  s.patch((p) => p.stages.forEach((x) => { x.notApplicable = false; x.tasks.forEach((t) => { if (keys.includes(t.templateKey ?? "")) t.completed = 0; }); }));
  const all = s.projects.readAllUpdates();
  const p = s.projects.readAllProjects().find((x) => x.id === s.id)!;
  const ids = p.stages.flatMap((x) => x.tasks).filter((t) => keys.includes(t.templateKey ?? "")).map((t) => t.id);
  s.data.setItem("pppl.project-updates.v1", JSON.stringify(all.filter((u) => !ids.includes(u.taskId))));
};

afterEach(() => setRoleSource(() => undefined));

describe("member register", () => {
  it("adds, updates and keeps marks, with one row per mark however often a list is imported", async () => {
    const { repo, id, register, mark, data } = await setup();
    expect(await register()).toEqual({ added: 4, updated: 0, untouched: 0 });
    expect(await register()).toEqual({ added: 0, updated: 4, untouched: 0 });
    expect(await repo.importMembers(id, [m("mc1", "other", 6, 510), m("BR1", "bracing", 8, 12)])).toEqual({ added: 1, updated: 1, untouched: 3 });
    expect(await mark("MC1")).toMatchObject({ qty: 6, unitWeightKg: 510, category: "column" });
    expect(JSON.parse(data.getItem(MEMBERS_KEY)!)).toHaveLength(5);
    await expect(repo.saveMember(id, m("MC1", "column", 1, 1), true)).rejects.toThrow(/already in the register/);
    await expect(repo.importMembers(id, [m("X", "other", 1.5, 0)])).rejects.toMatchObject({ issues: expect.arrayContaining([expect.stringMatching(/number of pieces/), expect.stringMatching(/weight/)]) });
  });

  it("is changed by site managers and Admin, and read by the team", async () => {
    const { repo, id, as, register, projects, patch } = await setup();
    await register();
    const p = await projects.get(id);
    expect(p.projectManagerId).toBe(pm.id);
    as(outsider);
    await expect(repo.open(id)).rejects.toThrow(/team/);
    patch((x) => x.team.push({ ...x.team[0], id: "tm_x", employeeId: outsider.id, role: "store", from: "", to: "" } as Project["team"][number]));
    expect((await repo.open(id)).access).toEqual({ canWrite: true, canManage: false, canAuto: false });
    await expect(repo.saveMember(id, m("Z", "other", 1, 1), true)).rejects.toThrow(/register/);
    as(pm);
    expect((await repo.open(id)).access).toEqual({ canWrite: true, canManage: true, canAuto: true });
    patch((x) => (x.status = "completed"));
    as(admin);
    expect((await repo.open(id)).access).toEqual({ canWrite: false, canManage: false, canAuto: false });
    await expect(repo.saveMember(id, m("Z", "other", 1, 1), true)).rejects.toThrow(/closed/);
  });

  it("does not lose pieces that were sent", async () => {
    const { repo, id, register, challans, challan, piece } = await setup();
    await register();
    await challans.create(challan([piece("MC1", 3)]));
    await expect(repo.importMembers(id, [m("MC1", "column", 2, 500)])).rejects.toMatchObject({ issues: [expect.stringMatching(/3 were already sent/)] });
    await expect(repo.removeMembers(id, [memberId(id, "MC1")])).rejects.toMatchObject({ issues: [expect.stringMatching(/on a challan/)] });
    await repo.removeMembers(id, [memberId(id, "RF1")]);
    expect((await repo.open(id)).members.map((x) => x.mark)).toEqual(["MC1", "P1", "G1"]);
  });
});

describe("challans and receipts", () => {
  it("sends pieces without touching the stock, and never more than the register has", async () => {
    const { repo, register, challans, inventory, challan, piece, mark, id, other } = await setup();
    await register();
    const c = await challans.create(challan([piece("MC1", 3)]));
    expect(c.txnId).toBeNull();
    expect(inventory.readAllTxns()).toEqual([]);
    expect(c.groups[0].items[0]).toMatchObject({ kind: "piece", description: "MC1 – ISMB, 6000 mm", replacement: false });
    expect(await mark("MC1")).toMatchObject({ dispatched: 3, onWay: 3, received: 0 });
    await expect(challans.create(challan([piece("MC1", 2)]))).rejects.toMatchObject({ issues: [expect.stringMatching(/only 1 of 4 is left/)] });
    // Editing counts its own pieces as free again.
    await challans.update(c.id, challan([{ ...c.groups[0].items[0], qty: 4 }]));
    expect((await mark("MC1")).dispatched).toBe(4);
    await expect(challans.create(challan([piece("MC1", 1, { replacement: true })]))).rejects.toMatchObject({ issues: [expect.stringMatching(/none came short/)] });
    await expect(challans.create(challan([piece("MC1", 1)], { projectId: other }))).rejects.toMatchObject({ issues: [expect.stringMatching(/not in this project's/)] });
    await expect(challans.create({ ...challan([piece("P1", 1)]), kind: "returnable", from: { kind: "factory" } })).rejects.toMatchObject({ issues: [expect.stringMatching(/returnable/)] });
    await expect(challans.create(challan([piece("P1", 1.5)]))).rejects.toMatchObject({ issues: [expect.stringMatching(/number of pieces/)] });
    await challans.remove(c.id);
    expect((await repo.open(id)).deliveries).toEqual([]);
  });

  it("counts a replacement once", async () => {
    const { register, challans, challan, piece, receive, mark, erect, repo, id, notifications } = await setup();
    await register();
    const c = await challans.create(challan([piece("MC1", 4)]));
    await receive(c.id, { MC1: { short: 1, damaged: 1 } });
    expect(await mark("MC1")).toMatchObject({ dispatched: 4, received: 2, onWay: 0, toReplace: 2 });
    expect((await notifications.list(pm.id)).filter((n) => n.kind === "delivery_problem")).toMatchObject([{ body: "MC1 1 short, MC1 1 damaged" }]);
    await expect(challans.create(challan([piece("MC1", 1)]))).rejects.toMatchObject({ issues: [expect.stringMatching(/only 0 of 4/)] });
    const r = await challans.create(challan([piece("MC1", 2, { replacement: true })]));
    expect(r.groups[0].items[0].description).toMatch(/\(replacement\)$/);
    expect(await mark("MC1")).toMatchObject({ dispatched: 4, replaced: 2, onWay: 2, toReplace: 0 });
    await receive(r.id);
    expect(await mark("MC1")).toMatchObject({ dispatched: 4, received: 4 });
    // The first receipt can't be corrected to "all fine" now: the replacement would count twice.
    await expect(receive(c.id)).rejects.toMatchObject({ issues: [expect.stringMatching(/replacement was already sent/)] });
    await erect({ MC1: 4 });
    await expect(repo.deleteReceipt(id, r.id)).rejects.toMatchObject({ issues: [expect.stringMatching(/already erected/)] });
  });

  it("keeps a challan as it was received", async () => {
    const { register, challans, challan, piece, receive, repo, id, other } = await setup();
    await register();
    const line = piece("P1", 10);
    const c = await challans.create(challan([line], { date: day(-3) }));
    await expect(receive(c.id, {}, day(-4))).rejects.toMatchObject({ issues: [expect.stringMatching(/before the date/)] });
    await expect(receive(c.id, {}, day(1))).rejects.toMatchObject({ issues: [expect.stringMatching(/future/)] });
    await receive(c.id, {}, day(-2));
    await expect(challans.update(c.id, challan([{ ...line, qty: 9 }], { date: day(-3) }))).rejects.toMatchObject({ issues: [expect.stringMatching(/already received/)] });
    await expect(challans.update(c.id, challan([line]))).rejects.toMatchObject({ issues: [expect.stringMatching(/dated after/)] });
    await expect(challans.update(c.id, challan([line], { projectId: other, date: day(-3) }))).rejects.toMatchObject({ issues: [expect.stringMatching(/another project|not in this project/)] });
    await expect(challans.remove(c.id)).rejects.toMatchObject({ issues: [expect.stringMatching(/receipt first/)] });
    await repo.deleteReceipt(id, c.id);
    await challans.remove(c.id);
  });
});

describe("erection", () => {
  it("takes only pieces that arrived, and can be undone by its author or a site manager", async () => {
    const { register, challans, challan, piece, receive, erect, mark, repo, id, as, drawings, patch } = await setup();
    await register();
    const c = await challans.create(challan([piece("MC1", 4), piece("RF1", 2)]));
    await expect(erect({ MC1: 1 })).rejects.toMatchObject({ issues: [expect.stringMatching(/only 0 received/)] });
    const photo: PhotoRef = { fileId: "f1", name: "truck.jpg", type: "image/jpeg", size: 1, takenAt: null, uploadedAt: "2026-12-01T10:00:00.000Z" };
    await receive(c.id, {}, today, [photo]);
    expect((await drawings.photos(id)).photos.map((x) => x.photo.name)).toContain("truck.jpg");
    as(site);
    await erect({ MC1: 3, RF1: 1 });
    expect(await mark("MC1")).toMatchObject({ received: 4, erected: 3 });
    await expect(erect({ MC1: 2 })).rejects.toMatchObject({ issues: [expect.stringMatching(/only 1 received/)] });
    const [entry] = (await repo.open(id)).erections;
    patch((x) => x.team.push({ ...x.team[0], id: "tm_x", employeeId: outsider.id, role: "store", from: "", to: "" } as Project["team"][number]));
    as(outsider);
    await expect(repo.deleteErection(id, entry.id)).rejects.toThrow(/Only the person/);
    as(pm);
    await repo.deleteErection(id, entry.id);
    expect((await mark("MC1")).erected).toBe(0);
  });
});

describe("automatic progress", () => {
  it("is off until chosen, then sets totals exactly and closes the tasks to manual entries", async () => {
    const s = await setup();
    const { register, challans, challan, piece, receive, erect, repo, id, task, projects, as, texts } = s;
    clear(s, STEEL);
    await register();
    await challans.create(challan([piece("P1", 3)], { date: day(-5), refs: { ...emptyChallan(today).refs, vehicleNo: "MH 31 AB 1234" } }));
    const c = await challans.create(challan([piece("MC1", 4), piece("G1", 1)], { date: day(-5), refs: { ...emptyChallan(today).refs, vehicleNo: "MH-31-ab-1234" } }));
    expect(await task("dispatched_mt")).toMatchObject({ completed: 0 });
    const rows = (await repo.open(id)).auto.rows;
    expect(rows.find((r) => r.key === "dispatched_mt")!.result).toEqual({ completed: 2.19, total: 6.2 });
    expect(rows.find((r) => r.key === "trucks")!.result!.completed).toBe(1);
    expect(rows.find((r) => r.key === "roof_sheeting")!.reason).toMatch(/grid/);
    expect(rows.find((r) => r.key === "bracing")!.reason).toMatch(/no such members/);
    await expect(repo.setAuto(id, ["bracing"])).rejects.toMatchObject({ issues: [expect.stringMatching(/no such/)] });
    as(site);
    await expect(repo.setAuto(id, STEEL)).rejects.toThrow(/project manager and Admin/);
    as(pm);
    await repo.setAuto(id, STEEL);
    expect(await task("dispatched_mt")).toMatchObject({ completed: 2.19, total: 6.2 });
    expect(await task("columns")).toMatchObject({ completed: 0, total: 4 });

    // Someone off the team makes the next challan, and the task is late: neither may stop it.
    s.patch((p) => p.stages.forEach((x) => x.tasks.forEach((t) => (t.plannedEnd = day(-30)))));
    as({ id: "u_sneha", role: "admin" });
    await challans.create(challan([piece("RF1", 1)]));
    expect((await task("dispatched_mt")).completed).toBe(2.89);
    as(pm);
    await receive(c.id, {}, day(-2));
    await erect({ MC1: 4 }, day(-1));
    expect(await task("received_site")).toMatchObject({ completed: 2.04, total: 6.2 });
    expect(await task("columns")).toMatchObject({ completed: 4, total: 4 });
    const columns = await task("columns");
    await expect(projects.addUpdate(id, columns.id, { workDate: today, value: 1, remarks: "", delayReason: "", photos: [] })).rejects.toMatchObject({ issues: [expect.stringMatching(/Site work/)] });
    await expect(projects.updateTask(id, columns.id, { ...columns, measure: "quantity", total: 9 })).rejects.toMatchObject({ issues: [expect.stringMatching(/member register/)] });
    await projects.updateTask(id, columns.id, { ...columns, measure: "quantity", name: "All columns" });
    expect((await projects.myTasks()).every((t) => typeof t.auto === "boolean")).toBe(true);
    expect(await texts()).toEqual(expect.arrayContaining([expect.stringMatching(/^Worked out from site records: Columns erected 0 → 4 of 4 Nos/)]));

    // A correction by staff goes down again, and switching off opens the task.
    await repo.deleteErection(id, (await repo.open(id)).erections[0].id);
    expect((await task("columns")).completed).toBe(0);
    await repo.setAuto(id, []);
    expect((await repo.open(id)).auto).toMatchObject({ setting: null, taskIds: [], stale: false });
    await projects.addUpdate(id, columns.id, { workDate: today, value: 1, remarks: "", delayReason: "transport", photos: [] });
  });

  it("puts progress on the day it happened, once, on the curve", async () => {
    const s = await setup();
    clear(s, STEEL);
    await s.register();
    const c = await s.challans.create(s.challan([s.piece("MC1", 4)], { date: day(-20) }));
    await s.receive(c.id, {}, day(-19));
    await s.erect({ MC1: 1 }, day(-10));
    await s.erect({ MC1: 1 }, day(-4));
    await s.repo.setAuto(s.id, STEEL);
    const t = await s.task("columns");
    const history = async () => (await s.projects.listUpdates(s.id, t.id)).map((u) => [u.workDate, u.quantity, u.runningTotal]);
    expect(await history()).toEqual([[day(-4), 1, 2], [day(-10), 1, 1]]);
    // One forgotten entry in between: the later total moves along, and nothing is written twice.
    await s.erect({ MC1: 2 }, day(-7));
    expect(await history()).toEqual([[day(-4), 1, 4], [day(-7), 2, 3], [day(-10), 1, 1]]);
    const before = s.data.getItem("pppl.project-updates.v1");
    await s.repo.recalculate(s.id);
    s.repo.changed(s.id, "u_rahul");
    expect(s.data.getItem("pppl.project-updates.v1")).toBe(before);
    const curve = sCurve({ ...(await s.projects.get(s.id)), startDate: day(-40) }, await s.projects.listUpdates(s.id), today);
    const at = (d: string) => curve.filter((x) => x.date <= d).at(-1)!.actual!;
    expect(at(today)).toBeGreaterThan(at(day(-12)));
  });

  it("keeps the history that was entered by hand", async () => {
    const s = await setup();
    clear(s, ["columns"]);
    await s.register();
    s.patch((p) => p.stages.flatMap((x) => x.tasks).forEach((t) => { if (t.templateKey === "columns") Object.assign(t, { total: 10, plannedEnd: "" }); }));
    const t = await s.task("columns");
    const post = (value: number, workDate: string) => s.projects.addUpdate(s.id, t.id, { workDate, value, remarks: "", delayReason: "", photos: [] });
    await post(3, day(-6));
    await post(2, today);
    const c = await s.challans.create(s.challan([s.piece("MC1", 4)], { date: day(-9) }));
    await s.receive(c.id, {}, day(-9));
    await s.erect({ MC1: 2 }, day(-8));
    await s.repo.setAuto(s.id, ["columns"]);
    const rows = (await s.projects.listUpdates(s.id, t.id)).sort((a, b) => a.workDate.localeCompare(b.workDate) || a.recordedAt.localeCompare(b.recordedAt));
    expect(rows.map((u) => [u.workDate, u.runningTotal])).toEqual([[day(-6), 3], [today, 5], [today, 2]]);
    expect(await s.task("columns")).toMatchObject({ completed: 2, total: 4 });
    // Off, by hand, and on again.
    await s.repo.setAuto(s.id, []);
    await post(1, today);
    await s.repo.setAuto(s.id, ["columns"]);
    expect((await s.task("columns")).completed).toBe(2);
    expect((await s.repo.open(s.id)).auto.stale).toBe(false);
  });

  it("gives sheeting by bay, with the end walls by their width", async () => {
    const s = await setup();
    clear(s, ["roof_sheeting", "wall_cladding"]);
    s.patch((p) => p.stages.flatMap((x) => x.tasks).forEach((t) => { if (t.templateKey === "roof_sheeting" || t.templateKey === "wall_cladding") t.total = 1000; }));
    await expect(s.repo.saveSheeting(s.id, "roof", [{ bay: "1-2", percent: 50 }])).rejects.toMatchObject({ issues: [expect.stringMatching(/grid/)] });
    await s.drawings.setGrid(s.id, { bays: [6000, 6000, 8000], rows: [10000] });
    await s.repo.setAuto(s.id, ["roof_sheeting", "wall_cladding"]);
    await s.repo.saveSheeting(s.id, "roof", [{ bay: "1-2", percent: 100 }, { bay: "3-4", percent: 50 }]);
    expect((await s.task("roof_sheeting")).completed).toBe(500);
    await s.repo.saveSheeting(s.id, "wall", [{ bay: "end-1", percent: 100 }, { bay: "1-2", percent: 100 }]);
    expect((await s.task("wall_cladding")).completed).toBe(366.7);
    await expect(s.repo.saveSheeting(s.id, "roof", [{ bay: "end-1", percent: 50 }])).rejects.toThrow();
    await expect(s.repo.saveSheeting(s.id, "roof", [{ bay: "1-2", percent: 101 }])).rejects.toThrow();
    // A larger total scales what is done; the grid is changed elsewhere, so that shows as out of date.
    const roof = await s.task("roof_sheeting");
    await s.projects.updateTask(s.id, roof.id, { ...roof, measure: "quantity", total: 400 });
    expect(await s.task("roof_sheeting")).toMatchObject({ completed: 200, total: 400 });
    await s.drawings.setGrid(s.id, { bays: [6000, 6000], rows: [10000] });
    expect((await s.repo.open(s.id)).auto.stale).toBe(true);
    await s.repo.recalculate(s.id);
    expect((await s.repo.open(s.id)).auto.stale).toBe(false);
  });

  it("stores each record as its own row", () => {
    for (const key of [MEMBERS_KEY, RECEIPTS_KEY, ERECTIONS_KEY, BAY_PROGRESS_KEY, AUTO_PROGRESS_KEY]) expect(collectionKind(key)).toEqual({ kind: "rows", idField: "id" });
  });
});
