import { afterEach, describe, expect, it } from "vitest";
import { setRoleSource } from "@/lib/auth/roles";
import { SessionStorageCrmRepository } from "@/lib/crm/session-repo";
import { SessionStorageRepository } from "@/lib/data/session-repo";
import { LocalDrawingRepository } from "@/lib/drawings/local-repo";
import { PeopleStore } from "@/lib/employees/store";
import type { PhotoRef } from "@/lib/files/types";
import { NotificationStore } from "@/lib/notifications/store";
import { LocalProjectRepository, PROJECTS_KEY, type Actor } from "@/lib/projects/local-repo";
import type { Project } from "@/lib/projects/types";
import { LocalSettingsRepository } from "@/lib/settings/local-repo";
import { SETTINGS_KEY, SettingsStore } from "@/lib/settings/store";
import { memoryStorage } from "@/lib/storage";
import { collectionKind } from "@/lib/supabase/collections";
import { LocalQualityRepository } from "./local-repo";
import { DEFAULT_CHECKLISTS } from "./templates";
import { CHECKLIST_ANSWERS_KEY, CHECKLISTS_KEY, QUALITY_GATES_KEY, SNAGS_KEY, type NewSnag } from "./types";

const admin: Actor = { id: "u_admin", role: "admin" };
const pm: Actor = { id: "u_priya", role: "staff" };
const site: Actor = { id: "u_rahul", role: "staff" };
const outsider: Actor = { id: "u_sneha", role: "staff" };
const DAY = 86_400_000;

async function setup() {
  const data = memoryStorage();
  const actor: { current: Actor } = { current: admin };
  const clock = { ms: Date.now() };
  const now = () => clock.ms;
  const getActor = async () => actor.current;
  const storage = () => data;
  const quotes = new SessionStorageRepository(storage, 0, true, async () => actor.current.id);
  const crm = new SessionStorageCrmRepository({ storage, quotes, getActor: async () => actor.current.id, isAdmin: async () => actor.current.role === "admin", latencyMs: 0 });
  const settings = new SettingsStore(storage);
  const notifications = new NotificationStore(storage, now);
  const projects = new LocalProjectRepository({
    storage, people: new PeopleStore(storage), settings, notifications, getActor, latencyMs: 0, now,
    sources: { enquiries: () => crm.readAllEnquiries(), clients: () => crm.readAllClients(), quotations: () => quotes.readAllRecords() },
  });
  const drawings = new LocalDrawingRepository({ storage, projects, settings, notifications, getActor, latencyMs: 0, now });
  const repo = new LocalQualityRepository({ storage, projects, site: drawings, settings, notifications, getActor, now });
  const all = await projects.list({ statuses: [] });
  const id = all.find((p) => p.name.includes("Nagpur"))!.id;
  const closed = all.find((p) => p.name.includes("Agartala"))!.id;
  /** Changes the stored project, as if it had been edited. */
  const patch = (change: (p: Project) => void) => {
    const list = JSON.parse(data.getItem(PROJECTS_KEY)!) as Project[];
    change(list.find((p) => p.id === id)!);
    data.setItem(PROJECTS_KEY, JSON.stringify(list));
  };
  const as = (who: Actor) => (actor.current = who);
  const snag = async (snagId: string) => (await repo.open(id)).snags.find((s) => s.id === snagId)!;
  const texts = async () => (await projects.events(id, { limit: 100 })).items.map((e) => e.text);
  const bell = async (who: string) => (await notifications.list(who)).filter((n) => n.kind === "snag");
  return { data, as, clock, projects, drawings, settings, notifications, repo, id, closed, patch, snag, texts, bell };
}
const photo = (name: string): PhotoRef => ({ fileId: `f-${name}`, name, type: "image/jpeg", size: 1000, takenAt: null, uploadedAt: "2026-12-01T10:00:00.000Z" });
const input = (o: Partial<NewSnag> = {}): NewSnag => ({ title: "Bolt missing", description: "", priority: "medium", assignee: null, dueDate: "", photos: [], place: null, at: null, ...o });

afterEach(() => setRoleSource(() => undefined));

describe("snags", () => {
  it("keeps the place, the before and the after photos on a pin of the timeline", async () => {
    const { repo, drawings, id, snag, as, texts } = await setup();
    await drawings.setGrid(id, { bays: [7500, 7500], rows: [6000] });
    as(site);
    const s = await repo.raiseSnag(id, input({ photos: [photo("before")], place: { type: "grid", ref: "B-2" }, description: "At the splice" }));
    let v = await snag(s);
    expect(v).toMatchObject({ number: 1, status: "open", createdBy: "u_rahul", pin: { snagId: s, place: { type: "grid", ref: "B-2" } } });
    expect(v.pin!.entries).toHaveLength(1);
    expect(v.pin!.entries[0]).toMatchObject({ text: "Bolt missing\nAt the splice", files: [{ name: "before" }] });
    expect(v.pin!.entries[0].repair).toBeUndefined();

    await repo.setSnagStatus(id, s, "in_progress");
    await repo.setSnagStatus(id, s, "closed", { text: "Bolt fitted", photos: [photo("after")] });
    v = await snag(s);
    expect(v).toMatchObject({ status: "closed", closedBy: "u_rahul" });
    expect(v.pin!.entries[1]).toMatchObject({ text: "Bolt fitted", repair: true, files: [{ name: "after" }] });
    expect((await drawings.photos(id)).photos.map((x) => x.photo.name)).toEqual(expect.arrayContaining(["before", "after"]));
    expect(await texts()).toEqual(expect.arrayContaining(["Snag 1 raised (medium priority): Bolt missing", "Snag 1 in progress: Bolt missing", "Snag 1 closed: Bolt missing"]));
  });

  it("saves nothing when something is wrong", async () => {
    const { repo, id, data } = await setup();
    await expect(repo.raiseSnag(id, input({ title: " " }))).rejects.toThrow(/what is wrong/);
    await expect(repo.raiseSnag(id, input({ place: { type: "bay", ref: "1-2" } }))).rejects.toThrow(/building grid/);
    await expect(repo.raiseSnag(id, input({ assignee: { type: "member", id: "u_sneha" } }))).rejects.toThrow(/team members/);
    await expect(repo.raiseSnag(id, input({ assignee: { type: "party", id: "nobody", name: "X" } }))).rejects.toThrow(/no longer on the project/);
    await expect(repo.raiseSnag(id, input({ dueDate: "tomorrow" }))).rejects.toThrow(/due date/);
    expect(data.getItem(SNAGS_KEY)).toBeNull();
    expect(data.getItem("pppl.site-pins.v1")).toBeNull();
  });

  it("never uses a number twice, and leaves an ordinary pin behind when deleted", async () => {
    const { repo, drawings, id, snag, projects } = await setup();
    const a = await repo.raiseSnag(id, input());
    const { pinId } = await snag(a);
    await repo.deleteSnag(id, a);
    expect((await repo.open(id)).snags).toEqual([]);
    expect((await drawings.photos(id)).pins.find((p) => p.id === pinId)!.snagId).toBeUndefined();
    const b = await repo.raiseSnag(id, input({ pinId }));
    expect(await snag(b)).toMatchObject({ number: 2, pinId });
    expect((await snag(b)).pin!.entries).toHaveLength(2);
    await expect(repo.raiseSnag(id, input({ pinId }))).rejects.toThrow(/already a snag/);
    // Without its notes the pin stays, because the snag needs its place.
    for (const e of (await snag(b)).pin!.entries) await projects.deleteNote(id, e.id);
    expect((await snag(b)).pin!.entries).toEqual([]);
  });

  it("lets the team raise and close, but change only their own unless they manage the site", async () => {
    const { repo, id, closed, as, patch, snag, texts } = await setup();
    // Rahul as an ordinary member.
    patch((p) => p.team.forEach((m) => m.employeeId === "u_rahul" && (m.role = "other")));
    const theirs = await repo.raiseSnag(id, input({ priority: "high" }));
    as(site);
    expect((await repo.open(id)).access).toMatchObject({ canWrite: true, canManage: false, canGate: false });
    await expect(repo.editSnag(id, theirs, input({ priority: "low" }))).rejects.toThrow(/raised it/);
    await expect(repo.deleteSnag(id, theirs)).rejects.toThrow(/raised it/);
    await repo.setSnagStatus(id, theirs, "in_progress");
    const own = await repo.raiseSnag(id, input());
    await repo.editSnag(id, own, input({ title: "Two bolts missing" }));
    expect((await snag(own)).title).toBe("Two bolts missing");
    as(pm);
    await repo.editSnag(id, theirs, input({ priority: "low" }));
    expect(await texts()).toContain("Snag 1 priority changed from high to low");
    as(outsider);
    await expect(repo.open(id)).rejects.toThrow(/team/);
    await expect(repo.raiseSnag(id, input())).rejects.toThrow(/team/);
    as(pm);
    await expect(repo.raiseSnag(closed, input())).rejects.toThrow(/closed|team/);
  });

  it("tells the person it is given to, and whoever raised it when it is closed or open again", async () => {
    const { repo, id, as, bell } = await setup();
    as(pm);
    const s = await repo.raiseSnag(id, input({ assignee: { type: "member", id: "u_rahul" }, priority: "high" }));
    expect(await bell("u_rahul")).toMatchObject([{ title: expect.stringMatching(/snag 1 is yours/), href: `/projects/${id}/quality?snag=${s}` }]);
    expect(await bell("u_priya")).toEqual([]);
    as(site);
    expect(await repo.mySnags()).toMatchObject([{ snag: { id: s }, overdue: false }]);
    await repo.setSnagStatus(id, s, "closed");
    expect(await repo.mySnags()).toEqual([]);
    expect(await bell("u_priya")).toHaveLength(1);
    as(pm);
    await expect(repo.setSnagStatus(id, s, "open")).rejects.toThrow(/why/);
    await repo.setSnagStatus(id, s, "open", { text: "Still loose", photos: [photo("loose")] });
    expect((await bell("u_rahul")).map((n) => n.title.split(": ")[1]).sort()).toEqual(["snag 1 is yours", "snag 1 opened again"]);
    // A photo of what is still wrong is not a photo of the repair.
    expect((await repo.open(id)).snags[0].pin!.entries.at(-1)!.repair).toBeUndefined();
  });

  it("reminds once about an overdue snag: the member, or for an outside company who raised it and the project manager", async () => {
    const { repo, id, as, clock, patch, bell } = await setup();
    patch((p) => (p.externalParties = [{ id: "x1", type: "erection_sub", company: "Shakti Erectors", person: "", phone: "", email: "" }]));
    const due = new Date(clock.ms + DAY).toISOString().slice(0, 10);
    as(pm);
    await repo.raiseSnag(id, input({ assignee: { type: "member", id: "u_rahul" }, dueDate: due }));
    as(site);
    await repo.raiseSnag(id, input({ assignee: { type: "party", id: "x1", name: "typed" }, dueDate: due }));
    await repo.reconcileReminders();
    const late = async (who: string) => (await bell(who)).filter((n) => n.title.includes("overdue")).map((n) => n.title.split(": ")[1]);
    expect(await late("u_rahul")).toEqual([]);
    clock.ms += 3 * DAY;
    await repo.reconcileReminders();
    await repo.reconcileReminders();
    expect((await late("u_rahul")).sort()).toEqual(["snag 1 is overdue", "snag 2 is overdue"]);
    expect(await late("u_priya")).toEqual(["snag 2 is overdue"]);
    // The company's name is kept when it leaves the project, and the snag can still be edited.
    patch((p) => (p.externalParties = []));
    const second = (await repo.open(id)).snags.find((s) => s.number === 2)!;
    expect(second).toMatchObject({ overdue: true, assignee: { name: "Shakti Erectors" } });
    await repo.editSnag(id, second.id, { ...second, priority: "high" });
    // Overdue ones by priority.
    expect((await repo.open(id)).snags.map((s) => s.number)).toEqual([2, 1]);
  });
});

describe("checklists", () => {
  it("keeps the questions it started with, one record per answer", async () => {
    const { repo, data, settings, id, as } = await setup();
    const c = await repo.startChecklist(id, "gutters", null);
    await new LocalSettingsRepository(settings, async () => "admin").saveChecklists([{ key: "gutters", name: "Gutters", questions: ["Only one"] }]);
    await repo.answer(id, c, "q1", { result: "ok" });
    as(site);
    await repo.answer(id, c, "q2", { result: "not_ok", remark: " Wrong slope " });
    await repo.addQuestion(id, c, "Bird mesh fitted");
    const [v] = (await repo.open(id)).checklists;
    expect(v).toMatchObject({ name: "Gutters and downpipes", answered: 2, notOk: 1, passed: false });
    expect(v.rows).toHaveLength(7);
    expect(v.rows[1]).toMatchObject({ result: "not_ok", remark: "Wrong slope", by: "u_rahul" });
    expect(v.rows[6].text).toBe("Bird mesh fitted");
    expect(JSON.parse(data.getItem(CHECKLIST_ANSWERS_KEY)!)).toHaveLength(3);

    // Clearing an answer keeps the remark, and an added question keeps its text.
    await repo.answer(id, c, "q2", { result: null });
    await repo.answer(id, c, v.rows[6].questionId, { result: "na" });
    const [w] = (await repo.open(id)).checklists;
    expect(w.rows[1]).toMatchObject({ result: null, by: null, remark: "Wrong slope" });
    expect(w.rows[6]).toMatchObject({ text: "Bird mesh fitted", result: "na" });
    await expect(repo.answer(id, c, "q99", { result: "ok" })).rejects.toThrow();
  });

  it("are changed in Settings by Admin only, and reach settings saved before they existed", async () => {
    const { data, settings } = await setup();
    settings.write(settings.read());
    const saved = JSON.parse(data.getItem(SETTINGS_KEY)!);
    delete saved.checklists;
    data.setItem(SETTINGS_KEY, JSON.stringify(saved));
    expect(settings.read().checklists).toEqual(DEFAULT_CHECKLISTS);
    const by = (role: string) => new LocalSettingsRepository(settings, async () => role);
    await expect(by("staff").saveChecklists([])).rejects.toThrow(/admins/);
    await expect(by("admin").saveChecklists([{ key: "", name: "Paint", questions: [" "] }])).rejects.toThrow(/no questions/);
    const next = await by("admin").saveChecklists([...DEFAULT_CHECKLISTS, { key: "", name: "Paint touch-up", questions: ["Colour matches", ""] }]);
    expect(next.checklists.at(-1)).toEqual({ key: "paint_touch_up", name: "Paint touch-up", questions: ["Colour matches"] });
  });
});

describe("the gate before handover", () => {
  /** Posts progress on the first handover task. */
  const handOver = async ({ projects, id }: Awaited<ReturnType<typeof setup>>, value = 10) => {
    const task = (await projects.get(id)).stages.find((s) => s.key === "handover")!.tasks.find((t) => t.measure === "percent")!;
    const today = new Date().toISOString().slice(0, 10);
    return projects.addUpdate(id, task.id, { workDate: today, value, remarks: "Correction", delayReason: "other", photos: [] });
  };
  const pass = async ({ repo, id }: Awaited<ReturnType<typeof setup>>, checklist: string) => {
    for (const r of (await repo.open(id)).checklists.find((c) => c.id === checklist)!.rows) await repo.answer(id, checklist, r.questionId, { result: "ok" });
  };

  it("is off until an admin switches it on for the project", async () => {
    const s = await setup();
    await s.repo.raiseSnag(s.id, input({ priority: "high" }));
    await handOver(s);
    s.as(pm);
    await expect(s.repo.setGate(s.id, { on: true, required: [] })).rejects.toThrow(/admins/);
    s.as(admin);
    await s.repo.setGate(s.id, { on: true, required: [] });
    await expect(handOver(s, 20)).rejects.toThrow(/quality gate/);
  });

  it("holds the handover for high-priority snags and for required checklists until all of them pass", async () => {
    const s = await setup();
    const { repo, id } = s;
    await repo.raiseSnag(id, input({ priority: "low" }));
    const high = await repo.raiseSnag(id, input({ priority: "high", title: "Brace missing" }));
    await repo.setGate(id, { on: true, required: ["gutters", "unknown"] });
    const blocking = async () => (await repo.open(id)).gate.blocking.map((b) => b.text);
    expect((await repo.open(id)).gate.required).toEqual(["gutters"]);
    expect(await blocking()).toEqual(["Snag 2 is open: Brace missing", "Checklist Gutters and downpipes: not started"]);
    await repo.setSnagStatus(id, high, "closed");
    const first = await repo.startChecklist(id, "gutters", null);
    const second = await repo.startChecklist(id, "gutters", null);
    await pass(s, first);
    expect(await blocking()).toEqual(["Checklist Gutters and downpipes: not finished"]);
    await pass(s, second);
    await repo.answer(id, second, "q3", { result: "not_ok" });
    expect(await blocking()).toEqual(["Checklist Gutters and downpipes: 1 not OK"]);
    await expect(handOver(s)).rejects.toThrow(/1 not OK/);
    await repo.answer(id, second, "q3", { result: "na" });
    expect(await blocking()).toEqual([]);
    await handOver(s);
  });

  it("can be overridden by an admin with a reason, for what is open at that moment only", async () => {
    const s = await setup();
    const { repo, id, texts } = s;
    await repo.setGate(id, { on: true, required: [] });
    await expect(repo.overrideGate(id, "Early")).rejects.toThrow(/Nothing is blocking/);
    await repo.raiseSnag(id, input({ priority: "high" }));
    await expect(repo.overrideGate(id, " ")).rejects.toThrow(/reason/);
    s.as(site);
    await expect(repo.overrideGate(id, "Client agreed")).rejects.toThrow(/admins/);
    s.as(admin);
    await repo.overrideGate(id, "Client agreed");
    await handOver(s);
    expect(await texts()).toContain("Handover allowed with 1 open quality point: Client agreed");

    await repo.raiseSnag(id, input({ priority: "high", title: "Leak" }));
    expect((await repo.open(id)).gate.blocking.map((b) => b.text)).toEqual(["Snag 2 is open: Leak"]);
    await expect(handOver(s, 20)).rejects.toThrow(/Leak/);
    await repo.overrideGate(id, null);
    expect((await repo.open(id)).gate.blocking).toHaveLength(2);
  });

  it("also stops Completed, but not corrections or other stages", async () => {
    const s = await setup();
    const { projects, repo, id, patch } = s;
    await handOver(s, 50);
    await repo.raiseSnag(id, input({ priority: "high" }));
    await repo.setGate(id, { on: true, required: [] });
    await handOver(s, 40);
    const design = (await projects.get(id)).stages.find((x) => x.key === "design")!.tasks.find((t) => t.measure === "percent" && t.completed < 100);
    if (design) await projects.addUpdate(id, design.id, { workDate: new Date().toISOString().slice(0, 10), value: 100, remarks: "", delayReason: "other", photos: [] });
    patch((p) => (p.stages.find((x) => x.key === "handover")!.notApplicable = true));
    await expect(projects.setStatus(id, "completed", "")).rejects.toThrow(/quality gate/);
    await repo.overrideGate(id, "Client takes over the snag list");
    expect((await projects.setStatus(id, "completed", "")).status).toBe("completed");
  });

  it("is counted for the dashboards", async () => {
    const { repo, projects, id, clock } = await setup();
    await repo.raiseSnag(id, input({ priority: "high", dueDate: "2020-01-01" }));
    const closed = await repo.raiseSnag(id, input({ priority: "high" }));
    await repo.setSnagStatus(id, closed, "closed");
    await repo.setGate(id, { on: true, required: ["safety"] });
    clock.ms += 1;
    expect((await projects.dashboardData("site-dashboard")).quality[id]).toEqual({ open: 1, high: 1, overdue: 1, blocking: 2 });
    expect((await projects.overviewData()).quality[id].blocking).toBe(2);
  });
});

it("stores every record as its own row in Supabase", () => {
  for (const key of [SNAGS_KEY, CHECKLISTS_KEY, CHECKLIST_ANSWERS_KEY, QUALITY_GATES_KEY]) expect(collectionKind(key)).toEqual({ kind: "rows", idField: "id" });
});
