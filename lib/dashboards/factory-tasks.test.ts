import { afterEach, describe, expect, it } from "vitest";
import { DEFAULT_ROLES, setRoleSource } from "@/lib/auth/roles";
import { SessionStorageCrmRepository } from "@/lib/crm/session-repo";
import { SessionStorageRepository } from "@/lib/data/session-repo";
import { PeopleStore } from "@/lib/employees/store";
import { NotificationStore } from "@/lib/notifications/store";
import { LocalProjectRepository, type Actor } from "@/lib/projects/local-repo";
import { addDays, todayIso } from "@/lib/projects/rules";
import type { Project, Stage, StageKey, Task } from "@/lib/projects/types";
import { SettingsStore } from "@/lib/settings/store";
import { memoryStorage } from "@/lib/storage";
import { buildFactoryTaskList } from "./factory";

const TODAY = "2026-11-25";

const task = (o: Partial<Task> = {}): Task => ({
  id: Math.random().toString(36).slice(2),
  name: "T",
  templateKey: null,
  measure: "quantity",
  unit: "MT",
  total: 100,
  completed: 0,
  weight: 1,
  plannedStart: "",
  plannedEnd: "",
  assignedTo: "",
  blocked: null,
  createdAt: "",
  createdBy: "",
  ...o,
});
const stage = (key: StageKey, o: Partial<Stage> = {}): Stage => ({ key, weight: 10, notApplicable: false, plannedStart: "", plannedEnd: "", baselineStart: "", baselineEnd: "", tasks: [], ...o });
const project = (id: string, stages: Stage[], o: Partial<Project> = {}): Project =>
  ({ id, code: id.toUpperCase(), name: `Project ${id}`, status: "active", clientId: "c1", projectManagerId: "u_pm", team: [], stages, ...o }) as Project;

describe("all factory tasks list", () => {
  it("lists factory tasks of open projects by their own due date, with flags and counts", () => {
    const a = project("a", [
      stage("factory", {
        plannedStart: addDays(TODAY, -20),
        plannedEnd: addDays(TODAY, 30),
        tasks: [
          task({ id: "a1", name: "Cutting", templateKey: "cutting", plannedStart: addDays(TODAY, -20), plannedEnd: addDays(TODAY, -2), completed: 40 }),
          task({ id: "a2", name: "Welding", templateKey: "welding" }), // no own date → the stage's end
          task({ id: "a3", name: "Done one", completed: 100, plannedEnd: addDays(TODAY, -10) }),
        ],
      }),
      stage("erection", { tasks: [task({ id: "e1" })] }),
    ]);
    const b = project("b", [stage("factory", { tasks: [task({ id: "b1", total: null, plannedEnd: addDays(TODAY, 3) }), task({ id: "b2", plannedEnd: addDays(TODAY, 5), blocked: { reason: "Plates", at: "", by: "u" } })] })], {
      status: "on_hold",
    });
    const closed = project("c", [stage("factory", { tasks: [task({ id: "c1", plannedEnd: addDays(TODAY, -50) })] })], { status: "completed" });
    const na = project("d", [stage("factory", { notApplicable: true, tasks: [task({ id: "d1" })] })]);
    const list = buildFactoryTaskList({ projects: [a, b, closed, na], updates: [], delays: [], clientNames: { c1: "Client" }, today: TODAY });

    expect(list.items.map((i) => i.task.id)).toEqual(["a3", "a1", "b1", "b2", "a2"]);
    const by = (id: string) => list.items.find((i) => i.task.id === id)!;
    expect(by("a1")).toMatchObject({ due: addDays(TODAY, -2), daysToDue: -2, behind: true, remaining: 60, process: "cutting", status: "in_progress", locked: null, clientName: "Client" });
    expect(by("a2").due).toBe(addDays(TODAY, 30));
    expect(by("b1")).toMatchObject({ missingTotal: true, remaining: null, locked: expect.stringMatching(/on hold/) });
    expect(by("b2").status).toBe("blocked");
    // Welding has no own date: due at the stage end, 0% done with 40% of the time gone → behind too.
    expect(by("a2").behind).toBe(true);
    expect(list.summary).toEqual({ open: 4, behind: 2, blocked: 1, dueSoon: 2, missingTotal: 1 });
  });
});

/* ---------- updating from the Factory dashboard ---------- */

function setup() {
  const data = memoryStorage();
  const actor: { current: Actor | null } = { current: { id: "u_admin", role: "admin" } };
  const quotes = new SessionStorageRepository(() => data, 0, true);
  const crm = new SessionStorageCrmRepository({ storage: () => data, quotes, getActor: async () => actor.current!.id, latencyMs: 0 });
  const notifications = new NotificationStore(() => data);
  const projects = new LocalProjectRepository({
    storage: () => data,
    sources: { enquiries: () => crm.readAllEnquiries(), clients: () => crm.readAllClients(), quotations: () => quotes.readAllRecords() },
    people: new PeopleStore(() => data),
    settings: new SettingsStore(() => data),
    notifications,
    getActor: async () => actor.current,
    latencyMs: 0,
  });
  return { actor, projects, notifications };
}

describe("factory tasks from the Factory dashboard", () => {
  afterEach(() => setRoleSource(() => undefined));

  it("lets a Factory dashboard role update factory tasks of projects it isn't on, and only those", async () => {
    const { actor, projects, notifications } = setup();
    const san = (await projects.list({ statuses: [] })).find((p) => p.name.includes("Sanaswadi"))!.id; // Priya is not on its team
    const full = await projects.get(san);
    const factory = full.stages.find((s) => s.key === "factory")!;
    const weld = factory.tasks.find((t) => t.templateKey === "welding")!;
    const erection = full.stages.find((s) => s.key === "erection")!.tasks[0];

    actor.current = { id: "u_priya", role: "staff" };
    await expect(projects.addUpdate(san, weld.id, { workDate: todayIso(), value: 1, remarks: "", delayReason: "raw_material", photos: [] })).rejects.toThrow(/team/);

    setRoleSource(() => [...DEFAULT_ROLES, { id: "factory_head", name: "Factory head", pages: ["factory-dashboard"] }]);
    actor.current = { id: "u_priya", role: "factory_head" };
    const late = !!weld.plannedEnd && todayIso() > weld.plannedEnd;
    const u = await projects.addUpdate(san, weld.id, { workDate: todayIso(), value: 2, remarks: "From the dashboard", delayReason: late ? "plant_capacity" : "", photos: [] });
    expect(u.runningTotal).toBe(weld.completed + 2);
    expect((await projects.listUpdates(san, weld.id))[0].id).toBe(u.id);

    await projects.setBlocked(san, weld.id, "Welding machine down");
    await projects.setBlocked(san, weld.id, null);
    await projects.setFactoryTask(san, weld.id, { total: (weld.total ?? 0) + 10, assignedTo: "e_ganesh" });
    await expect(projects.setFactoryTask(san, weld.id, { total: 1 })).rejects.toThrow(/below what is already completed/);
    await expect(projects.setFactoryTask(san, weld.id, { assignedTo: "e_sunil" })).rejects.toThrow(/team members/);

    // Not factory work: refused.
    await expect(projects.addUpdate(san, erection.id, { workDate: todayIso(), value: 1, remarks: "", delayReason: "other", photos: [] })).rejects.toThrow(/only change factory tasks/);
    await expect(projects.setBlocked(san, erection.id, "x")).rejects.toThrow(/only change factory tasks/);
    // Through the dashboard only factory updates are listed.
    expect((await projects.listUpdates(san)).every((x) => x.stageKey === "factory")).toBe(true);

    // The project (and so its Progress tab) shows every change, with timeline entries.
    actor.current = { id: "u_admin", role: "admin" };
    const after = (await projects.get(san)).stages.find((s) => s.key === "factory")!.tasks.find((t) => t.id === weld.id)!;
    expect(after).toMatchObject({ completed: weld.completed + 2, total: (weld.total ?? 0) + 10, assignedTo: "e_ganesh", blocked: null });
    const ev = (await projects.events(san, {})).items.map((e) => e.text);
    expect(ev.some((t) => t.startsWith(`${weld.name} +2 MT`))).toBe(true);
    expect(ev.some((t) => t === `Task “${weld.name}” blocked: Welding machine down`)).toBe(true);
    expect(ev.some((t) => t === `Task “${weld.name}” unblocked`)).toBe(true);
    expect(ev.some((t) => t.startsWith(`Task “${weld.name}” edited: total`) && t.includes("assigned to"))).toBe(true);
    expect((await notifications.list("e_ganesh")).some((n) => n.kind === "task_assigned")).toBe(true);
  });

  it("refuses progress on an on-hold project", async () => {
    const { actor, projects } = setup();
    const held = (await projects.list({ statuses: [] })).find((p) => p.status === "on_hold")!;
    const t = (await projects.get(held.id)).stages.find((s) => s.key === "factory")!.tasks[0];
    setRoleSource(() => [...DEFAULT_ROLES, { id: "factory_head", name: "Factory head", pages: ["factory-dashboard"] }]);
    actor.current = { id: "u_priya", role: "factory_head" };
    await expect(projects.addUpdate(held.id, t.id, { workDate: todayIso(), value: 1, remarks: "", delayReason: "other", photos: [] })).rejects.toThrow(/active projects/);
  });
});
