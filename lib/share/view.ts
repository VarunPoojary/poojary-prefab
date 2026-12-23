import { readChallans } from "@/lib/challans/local-repo";
import { CHALLANS_KEY } from "@/lib/challans/local-repo";
import { BUILDING_GRIDS_KEY, DRAWING_SHEETS_KEY, DRAWINGS_KEY, LocalDrawingRepository, PIN_PLACEMENTS_KEY, SITE_PINS_KEY } from "@/lib/drawings/local-repo";
import { APPROVALS, isApproved } from "@/lib/drawings/rules";
import { PeopleStore } from "@/lib/employees/store";
import { LocalMemberRepository } from "@/lib/members/local-repo";
import { AUTO_PROGRESS_KEY, BAY_PROGRESS_KEY, ERECTIONS_KEY, MEMBERS_KEY, RECEIPTS_KEY } from "@/lib/members/types";
import { NotificationStore } from "@/lib/notifications/store";
import { EVENTS_KEY, LocalProjectRepository, PROJECTS_KEY, UPDATES_KEY } from "@/lib/projects/local-repo";
import { projectPct } from "@/lib/projects/rules";
import type { Project } from "@/lib/projects/types";
import { LocalQualityRepository } from "@/lib/quality/local-repo";
import { SNAGS_KEY } from "@/lib/quality/types";
import { readReports } from "@/lib/reports/local-repo";
import { isProgressPhoto, openSnags, photoPlace, sheetingTotals, stageLines, steelTotals } from "@/lib/reports/rules";
import { REPORTS_KEY } from "@/lib/reports/types";
import { SETTINGS_KEY, SettingsStore } from "@/lib/settings/store";
import { memoryStorage, type KeyValueStorage } from "@/lib/storage";
import type { SharedView, ShareLinkRow } from "./types";

/*
 * The only place that decides what somebody with a link can see. It names every value that goes out, so a field added to a
 * project later stays private until it is added here. Unit-tested in share.test.ts.
 */

/** Records needed for a view, and the field that says which project they belong to. Money lives in none but the project itself. */
export const SHARE_COLLECTIONS: { key: string; projectField: "id" | "projectId" }[] = [
  { key: PROJECTS_KEY, projectField: "id" },
  { key: BUILDING_GRIDS_KEY, projectField: "id" },
  { key: AUTO_PROGRESS_KEY, projectField: "id" },
  ...[UPDATES_KEY, EVENTS_KEY, DRAWINGS_KEY, DRAWING_SHEETS_KEY, SITE_PINS_KEY, PIN_PLACEMENTS_KEY, SNAGS_KEY, MEMBERS_KEY, RECEIPTS_KEY, ERECTIONS_KEY, BAY_PROGRESS_KEY, CHALLANS_KEY, REPORTS_KEY].map((key) => ({
    key,
    projectField: "projectId" as const,
  })),
];
export const SHARE_SETTINGS = SETTINGS_KEY;

/** null: there is nothing (any more) behind the link. */
export async function buildView(records: KeyValueStorage, link: Pick<ShareLinkRow, "projectId" | "kind" | "targetId" | "options">): Promise<SharedView | null> {
  // A copy, so that nothing done here can reach the real records.
  const data = memoryStorage();
  for (const key of [...SHARE_COLLECTIONS.map((c) => c.key), SHARE_SETTINGS]) {
    const raw = records.getItem(key);
    if (raw !== null) data.setItem(key, raw);
  }
  const project = (JSON.parse(data.getItem(PROJECTS_KEY) ?? "[]") as Project[]).find((p) => p.id === link.projectId);
  if (!project) return null;
  data.setItem(PROJECTS_KEY, JSON.stringify([{ ...project, money: null }]));

  if (link.kind === "report") {
    const report = readReports(data).find((r) => r.id === link.targetId && r.projectId === project.id && !r.deletedAt);
    if (!report) return null;
    return { kind: "report", name: project.name, number: report.number, from: report.from, to: report.to, size: report.size, file: { id: report.fileId, name: `Progress report ${report.number}.pdf` } };
  }

  const storage = () => data;
  // Reads as an admin; what goes out is chosen below.
  const getActor = async () => ({ id: "share", role: "admin" as const });
  const settings = new SettingsStore(storage);
  const notifications = new NotificationStore(storage);
  const projects = new LocalProjectRepository({
    storage, settings, notifications, getActor, latencyMs: 0, seed: false, people: new PeopleStore(storage, false), sources: { enquiries: () => [], clients: () => [], quotations: () => [] },
  });
  const drawings = new LocalDrawingRepository({ storage, projects, settings, notifications, getActor, latencyMs: 0 });
  const { options } = link;
  const work = await new LocalMemberRepository({ storage, projects, site: drawings, challans: () => readChallans(data), notifications, getActor }).open(project.id);
  const photos = options.photos ? (await drawings.photos(project.id)).photos.filter((x) => isProgressPhoto(x, options.snags)) : null;
  const snags = options.snags ? (await new LocalQualityRepository({ storage, projects, site: drawings, settings, notifications, getActor }).open(project.id)).snags : null;
  return {
    kind: "project",
    name: project.name,
    percent: projectPct(project.stages),
    plannedCompletion: project.plannedCompletion,
    completedOn: project.status === "completed" ? project.actualCompletion : "",
    stages: stageLines(project, []).map(({ label, percent }) => ({ label, percent })),
    steel: steelTotals(work.members),
    sheeting: sheetingTotals(work.sheeting),
    drawings: options.drawings
      ? (await drawings.list(project.id)).drawings.flatMap(({ title, current }) =>
          current && isApproved(current.status)
            ? [{
                file: { id: current.fileId, name: `${title} ${current.label}.${current.fileName.split(".").pop()}` }, title, revision: current.label, approval: APPROVALS.find((a) => a.value === current.status)!.label,
                approvedAt: current.decidedAt, opens: current.opens,
              }]
            : [],
        )
      : null,
    photos: photos && photos.map((x, i) => ({ file: { id: x.photo.fileId, name: `Photo ${i + 1}.${x.photo.type === "image/png" ? "png" : "jpg"}` }, day: x.day, place: photoPlace(x) })),
    snags: snags && openSnags(snags),
  };
}

/** The files a view points at. Nothing else can be opened with the link. */
export const filesOf = (view: SharedView) => (view.kind === "report" ? [view.file] : [...(view.drawings ?? []), ...(view.photos ?? [])].map((x) => x.file));
