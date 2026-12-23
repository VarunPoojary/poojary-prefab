import { describe, expect, it } from "vitest";
import { LocalChallanRepository, readChallans } from "@/lib/challans/local-repo";
import { emptyChallan, newGroup, newLine } from "@/lib/challans/rules";
import { SessionStorageCrmRepository } from "@/lib/crm/session-repo";
import { SessionStorageRepository } from "@/lib/data/session-repo";
import { LocalDrawingRepository } from "@/lib/drawings/local-repo";
import { PeopleStore } from "@/lib/employees/store";
import { MemoryFileStore } from "@/lib/files/indexeddb-store";
import type { PhotoRef } from "@/lib/files/types";
import { LocalInventoryRepository } from "@/lib/inventory/local-repo";
import { LocalMemberRepository } from "@/lib/members/local-repo";
import { memberId } from "@/lib/members/register";
import { NotificationStore } from "@/lib/notifications/store";
import { LocalProjectRepository, PROJECTS_KEY, type Actor } from "@/lib/projects/local-repo";
import { addDays, todayIso } from "@/lib/projects/rules";
import type { Project } from "@/lib/projects/types";
import { LocalQualityRepository } from "@/lib/quality/local-repo";
import { LocalReportRepository } from "@/lib/reports/local-repo";
import { periodIssues, reportFacts, workLines } from "@/lib/reports/rules";
import { SettingsStore } from "@/lib/settings/store";
import { memoryStorage } from "@/lib/storage";
import { collectionKind } from "@/lib/supabase/collections";
import { REPORTS_KEY } from "@/lib/reports/types";
import { VendorStore } from "@/lib/vendors/store";
import { hashToken, isToken, makeProof, newToken } from "./crypto";
import { localLinkStore, localSharing, LOCAL_LINKS_KEY } from "./local";
import { LOCK_MINUTES, MAX_ATTEMPTS } from "./rules";
import { ShareService } from "./service";
import type { NewShareLink, SharedProject, ShareLinkRow } from "./types";
import { buildView, filesOf, SHARE_COLLECTIONS } from "./view";

const admin: Actor = { id: "u_admin", role: "admin" };
const pm: Actor = { id: "u_priya", role: "staff" };
const site: Actor = { id: "u_rahul", role: "staff" };
const outsider: Actor = { id: "u_sneha", role: "staff" };
const today = todayIso();
const DAY = 86_400_000;
const photo = (fileId: string): PhotoRef => ({ fileId, name: `${fileId} secret name.jpg`, type: "image/jpeg", size: 1000, takenAt: null, uploadedAt: new Date().toISOString() });
const link = (o: Partial<NewShareLink> = {}): NewShareLink => ({ kind: "project", targetId: null, label: "", days: 30, password: "", options: { drawings: true, photos: true, snags: false }, ...o });

async function setup() {
  const data = memoryStorage();
  const actor: { current: Actor } = { current: admin };
  const clock = { at: Date.now() };
  const getActor = async () => actor.current;
  const storage = () => data;
  const files = new MemoryFileStore();
  const quotes = new SessionStorageRepository(storage, 0, true, async () => actor.current.id);
  const crm = new SessionStorageCrmRepository({ storage, quotes, getActor: async () => actor.current.id, isAdmin: async () => true, latencyMs: 0 });
  const settings = new SettingsStore(storage);
  const people = new PeopleStore(storage);
  const notifications = new NotificationStore(storage);
  const projects = new LocalProjectRepository({
    storage, people, settings, notifications, getActor, latencyMs: 0, sources: { enquiries: () => crm.readAllEnquiries(), clients: () => crm.readAllClients(), quotations: () => quotes.readAllRecords() },
  });
  const drawings = new LocalDrawingRepository({ storage, projects, settings, notifications, getActor, latencyMs: 0 });
  const quality = new LocalQualityRepository({ storage, projects, site: drawings, settings, notifications, getActor });
  const members = new LocalMemberRepository({ storage, projects, site: drawings, challans: () => readChallans(data), notifications, getActor });
  const inventory = new LocalInventoryRepository({ storage, people, settings, projects, notifications, vendors: new VendorStore(storage), getActor, latencyMs: 0, seed: false });
  const challans = new LocalChallanRepository({ storage, inventory, projects: () => projects.readAllProjects(), clients: () => crm.readAllClients(), pieces: members, getActor, latencyMs: 0 });
  const reports = new LocalReportRepository({ storage, projects, site: drawings, files });
  const sharing = localSharing({ storage, files, getActor, passwordRounds: 1000, now: () => clock.at });
  const all = await projects.list({ statuses: [] });
  const id = all.find((p) => p.name.includes("Nagpur"))!.id;
  const other = all.find((p) => p.status === "active" && p.id !== id)!.id;
  const project = () => (JSON.parse(data.getItem(PROJECTS_KEY)!) as Project[]).find((p) => p.id === id)!;
  const view = async (options = link().options) => (await buildView(data, { projectId: id, kind: "project", targetId: null, options })) as SharedProject;
  const report = (o = {}) => reports.add(id, { number: 1, from: addDays(today, -6), to: today, percent: 50, pdf: new Blob(["pdf"], { type: "application/pdf" }), ...o });
  return { data, as: (a: Actor) => (actor.current = a), clock, files, people, projects, drawings, quality, members, challans, reports, sharing, id, other, project, view, report };
}

/** A project with one of everything a client must or must not see. */
async function busyProject() {
  const s = await setup();
  const { id, projects, drawings, quality, members, challans } = s;
  const upload = async (fileId: string, name: string, revision: string, replaces?: string) => {
    const p = await projects.addDocument(id, { slot: "shop_drawings", fileId, name, type: "application/pdf", size: 10, revision }, replaces ? { replaces } : undefined);
    return p.documents.at(-1)!.id;
  };
  const r0 = await upload("file_r0", "GA plan.pdf", "R0");
  await drawings.setApproval(id, r0, "erection");
  await upload("file_r1", "GA plan.pdf", "R1", r0);
  await upload("file_draft", "Unapproved detail.pdf", "R0");
  await projects.addNote(id, { text: "INTERNAL client pays late", tag: "", mentions: [], files: [photo("ph_note")] });
  await drawings.addPin(id, { text: "INTERNAL bolt missing", photos: [photo("ph_pin")], mentions: [], stageKey: "erection", place: null, at: null });
  await quality.raiseSnag(id, { title: "Paint damaged", description: "INTERNAL painter was careless", priority: "high", assignee: { type: "member", id: site.id }, dueDate: today, photos: [photo("ph_snag")], place: null, at: null });
  await members.importMembers(id, [{ mark: "MC1", category: "column", section: "ISMB", lengthMm: 6000, qty: 4, unitWeightKg: 500, lot: "" }]);
  const c = await challans.create({ ...emptyChallan(today), projectId: id, shipTo: { ...emptyChallan(today).shipTo, name: "Site" }, groups: [{ ...newGroup(), items: [newLine("piece", { memberId: memberId(id, "MC1"), description: "MC1", qty: 3 })] }] });
  const d = (await members.open(id)).deliveries.find((x) => x.challanId === c.id)!;
  await members.saveReceipt(id, c.id, { date: today, remarks: "INTERNAL", photos: [photo("ph_receipt")], lines: d.lines.map((l) => ({ lineId: l.lineId, memberId: l.memberId, received: 3, damaged: 0 })) });
  await members.addErection(id, { date: today, remarks: "INTERNAL", photos: [photo("ph_erection")], lines: [{ memberId: memberId(id, "MC1"), qty: 2 }] });
  return s;
}

describe("what a client sees", () => {
  it("shows progress, steel, the approved drawing and progress photos", async () => {
    const s = await busyProject();
    const v = await s.view();
    expect(v.percent).toBeGreaterThan(0);
    expect(v.stages).toHaveLength(s.project().stages.filter((x) => !x.notApplicable).length);
    expect(v.steel).toEqual({ totalKg: 2000, dispatchedKg: 1500, receivedKg: 1500, erectedKg: 1000 });
    // R1 is newer but not approved.
    expect(v.drawings).toMatchObject([{ title: "GA plan", revision: "R0", approval: "Approved for erection", opens: "pdf", file: { id: "file_r0" } }]);
    const ids = v.photos!.map((x) => x.file.id);
    expect(ids).toEqual(expect.arrayContaining(["ph_pin", "ph_erection"]));
    for (const hidden of ["ph_note", "ph_snag", "ph_receipt"]) expect(ids).not.toContain(hidden);
    expect(v.snags).toBeNull();
  });

  it("never holds money, notes, file names or names of people", async () => {
    const s = await busyProject();
    const text = JSON.stringify(await s.view({ drawings: true, photos: true, snags: true }));
    expect(text).toContain("Paint damaged");
    expect(text).not.toMatch(/INTERNAL|secret name|money|valueBasic|payments|remarks|description|assignee|u_[a-z]+/);
    for (const e of s.people.employees()) for (const name of [e.fullName, e.fullName.split(" ")[0]]) expect(text).not.toContain(name);
    const { money } = s.project();
    for (const n of [money!.valueBasic, money!.valueWithGst]) if (n) expect(text).not.toContain(String(n));
    // Every field is chosen on purpose; a new one has to be added here too.
    expect(Object.keys(JSON.parse(text)).sort()).toEqual(["completedOn", "drawings", "kind", "name", "percent", "photos", "plannedCompletion", "sheeting", "snags", "stages", "steel"]);
  });

  it("adds snags with their photos only when asked, and leaves parts out", async () => {
    const s = await busyProject();
    const withSnags = await s.view({ drawings: false, photos: true, snags: true });
    expect(withSnags.drawings).toBeNull();
    expect(withSnags.snags).toEqual([{ number: 1, title: "Paint damaged", place: "", priority: "high", status: "open", dueDate: today }]);
    expect(withSnags.photos!.map((x) => x.file.id)).toEqual(expect.arrayContaining(["ph_snag", "ph_receipt"]));
    expect(filesOf(withSnags).map((f) => f.id)).not.toContain("file_r0");
    expect((await s.view({ drawings: false, photos: false, snags: true })).photos).toBeNull();
  });

  it("does not change the records, and works from the listed collections alone", async () => {
    const s = await busyProject();
    const before = JSON.stringify([...s.data.map]);
    const full = await s.view();
    expect(JSON.stringify([...s.data.map])).toBe(before);
    // As on the server: only the rows of this project.
    const own = memoryStorage();
    for (const { key, projectField } of SHARE_COLLECTIONS) own.setItem(key, JSON.stringify((JSON.parse(s.data.getItem(key) ?? "[]") as Record<string, unknown>[]).filter((r) => r[projectField] === s.id)));
    expect(await buildView(own, { projectId: s.id, kind: "project", targetId: null, options: link().options })).toEqual(full);
    expect(SHARE_COLLECTIONS.map((c) => c.key).join()).not.toMatch(/employee|login|payroll|expense|quotation|client/);
  });
});

describe("links", () => {
  it("opens with its address until it ends or is stopped, and looks the same in every other case", async () => {
    const s = await setup();
    const { repo, visitor } = s.sharing;
    const { link: made, token } = await repo.create(s.id, link({ days: 7 }));
    expect(isToken(token)).toBe(true);
    expect((await visitor.open(token)).state).toBe("ok");
    expect((await repo.list(s.id))[0]).toMatchObject({ views: 1, hasPassword: false });
    expect(s.data.getItem(LOCAL_LINKS_KEY)).not.toContain(token);
    expect(JSON.stringify(made)).not.toMatch(/hash/i);

    const gone = { state: "gone" };
    expect(await visitor.open(newToken())).toEqual(gone);
    expect(await visitor.open("../../etc")).toEqual(gone);
    s.clock.at += 7 * DAY;
    expect(await visitor.open(token)).toEqual(gone);
    s.clock.at -= DAY;
    expect((await visitor.open(token)).state).toBe("ok");
    await repo.revoke(s.id, made.id);
    expect(await visitor.open(token)).toEqual(gone);
    expect(await visitor.unlock(token, "x")).toMatch(/does not work/);
  });

  it("belongs to Admin and the project manager", async () => {
    const s = await setup();
    const { repo, visitor } = s.sharing;
    for (const who of [site, outsider]) {
      s.as(who);
      await expect(repo.create(s.id, link())).rejects.toThrow(/Only Admin and the project manager/);
      await expect(repo.list(s.id)).rejects.toThrow(/Only Admin/);
    }
    s.as(admin);
    const { link: made, token } = await repo.create(s.id, link());
    // Another project's id does not reach this link.
    await repo.revoke(s.other, made.id);
    expect((await visitor.open(token)).state).toBe("ok");
    s.data.setItem(PROJECTS_KEY, JSON.stringify((JSON.parse(s.data.getItem(PROJECTS_KEY)!) as Project[]).map((p) => (p.id === s.id ? { ...p, projectManagerId: pm.id } : p))));
    s.as(pm);
    expect(await repo.list(s.id)).toHaveLength(1);
  });

  it("checks what was typed", async () => {
    const { id, sharing } = await setup();
    await expect(sharing.repo.create(id, link({ password: "abc" }))).rejects.toMatchObject({ issues: [expect.stringMatching(/at least 6/)] });
    await expect(sharing.repo.create(id, link({ days: 9999 }))).rejects.toMatchObject({ issues: [expect.stringMatching(/how long/)] });
    await expect(sharing.repo.create(id, link({ kind: "report", targetId: "rep_none" }))).rejects.toMatchObject({ issues: ["This report was deleted."] });
  });

  it("asks for the password and locks after wrong tries", async () => {
    const s = await setup();
    const { repo, visitor } = s.sharing;
    const { token } = await repo.create(s.id, link({ password: "gable-90" }));
    expect(await visitor.open(token)).toEqual({ state: "locked" });
    expect(await visitor.fileUrl(token, { id: "file_r0", name: "" })).toBeNull();
    for (let i = 1; i < MAX_ATTEMPTS; i++) expect(await visitor.unlock(token, "wrong")).toMatch(/not right/);
    expect(await visitor.unlock(token, "wrong")).toMatch(/Try again in/);
    expect(await visitor.unlock(token, "gable-90")).toMatch(/Try again in/);
    s.clock.at += LOCK_MINUTES * 60_000 + 1;
    expect(await visitor.unlock(token, "wrong")).toMatch(/not right/);
    expect(await visitor.unlock(token, "gable-90")).toBeNull();
    expect((await visitor.open(token)).state).toBe("ok");
  });

  it("does not let many tries at once past the limit, or a made-up proof in", async () => {
    const s = await setup();
    const store = localLinkStore(() => s.data);
    // Answers late, as a database does.
    const slow = { ...store, byHash: async (h: string) => { const row = await store.byHash(h); await new Promise((r) => setTimeout(r, 1)); return row; } };
    const service = new ShareService({ store: slow, view: (l) => buildView(s.data, l), passwordRounds: 1000 });
    const { token, row } = await service.create(s.id, "u_admin", link({ password: "gable-90" }));
    const results = await Promise.all(Array.from({ length: 30 }, () => service.unlock(token, "wrong")));
    expect(results.filter((r) => r.state === "wrong").length).toBeLessThan(MAX_ATTEMPTS);
    expect((await service.unlock(token, "gable-90")).state).toBe("wait");
    for (const proof of ["", "x", row.tokenHash, await makeProof(row.tokenHash, "guess")]) expect(await service.open(token, proof)).toEqual({ state: "locked" });
    // A proof of another link does not fit.
    const other = await service.create(s.id, "u_admin", link({ password: "gable-90" }));
    expect((await service.open(token, await makeProof(other.row.tokenHash, other.row.passwordHash!))).state).toBe("locked");
    expect((await service.open(token, await makeProof(row.tokenHash, row.passwordHash!))).state).toBe("ok");
  });

  it("makes tokens that can't be guessed", async () => {
    const tokens = Array.from({ length: 200 }, newToken);
    expect(new Set(tokens).size).toBe(200);
    expect(tokens.every(isToken)).toBe(true);
    expect(await hashToken("abc")).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
  });
});

describe("progress reports", () => {
  it("are made by Admin, the manager and site engineers, and numbered without gaps being filled", async () => {
    const s = await setup();
    s.as(outsider);
    await expect(s.report()).rejects.toThrow(/team/);
    s.as(admin);
    const first = await s.report();
    expect(s.files.rows.has(first.fileId)).toBe(true);
    expect(collectionKind(REPORTS_KEY)).toEqual({ kind: "rows", idField: "id" });
    expect(await s.reports.open(s.id)).toMatchObject({ nextNumber: 2, reports: [{ number: 1, size: 3 }] });
    await s.reports.remove(s.id, first.id);
    expect(s.files.rows.has(first.fileId)).toBe(false);
    expect(await s.reports.open(s.id)).toMatchObject({ nextNumber: 2, reports: [] });
    expect((await s.projects.events(s.id, { limit: 5 })).items.map((e) => e.text)).toEqual(expect.arrayContaining(["Progress report 1 made", "Progress report 1 deleted"]));
  });

  it("are shared alone, until they are deleted", async () => {
    const s = await busyProject();
    const { id: targetId, fileId } = await s.report();
    const { token } = await s.sharing.repo.create(s.id, link({ kind: "report", targetId }));
    const opened = await s.sharing.visitor.open(token);
    expect(opened).toMatchObject({ state: "ok", view: { kind: "report", number: 1, file: { id: fileId, name: "Progress report 1.pdf" } } });
    if (opened.state === "ok") expect(filesOf(opened.view)).toHaveLength(1);
    expect(await buildView(s.data, { projectId: s.other, kind: "report", targetId, options: link().options } as ShareLinkRow)).toBeNull();
    await s.reports.remove(s.id, targetId);
    expect(await s.sharing.visitor.open(token)).toEqual({ state: "gone" });
  });

  it("add up the work of the period only", async () => {
    const s = await setup();
    const p = s.project();
    const stage = p.stages.find((x) => !x.notApplicable && x.tasks.length)!;
    const [task] = stage.tasks;
    const u = (workDate: string, quantity: number) => ({ id: workDate + quantity, projectId: p.id, stageKey: stage.key, taskId: task.id, workDate, recordedAt: "", quantity, runningTotal: 0, remarks: "", delayReason: "", photos: [], by: "" });
    const updates = [u("2026-11-01", 5), u("2026-11-08", 0.1), u("2026-11-10", 0.2), u("2026-11-14", 3), u("2026-11-15", 7)];
    expect(workLines(p, updates, "2026-11-08", "2026-11-14")).toMatchObject([{ task: task.name, done: 3.3 }]);
    expect(workLines(p, updates, "2026-11-02", "2026-11-07")).toEqual([]);
  });

  it("hold no money or names, and snags only when chosen", async () => {
    const s = await busyProject();
    const project = await s.projects.get(s.id);
    const make = async (withSnags: boolean) =>
      reportFacts({ project, updates: await s.projects.listUpdates(s.id), work: await s.members.open(s.id), snags: (await s.quality.open(s.id)).snags, number: 1, from: addDays(today, -30), to: today, today, withSnags });
    expect((await make(false)).snags).toBeNull();
    const facts = await make(true);
    expect(facts.snags).toHaveLength(1);
    expect(facts.steel?.erectedKg).toBe(1000);
    expect(JSON.stringify(facts)).not.toMatch(/INTERNAL|u_[a-z]+|valueBasic/);
  });

  it("need a period that makes sense", () => {
    expect(periodIssues("2026-11-01", "2026-11-07", "2026-11-07")).toEqual([]);
    expect(periodIssues("2026-11-08", "2026-11-07", "2026-11-09")[0]).toMatch(/end on or after/);
    expect(periodIssues("2026-11-01", "2026-11-10", "2026-11-09")[0]).toMatch(/future/);
    expect(periodIssues("", "2026-11-10", "2026-11-09")[0]).toMatch(/both dates/);
  });
});
