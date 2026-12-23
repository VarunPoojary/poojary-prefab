import type { Role } from "@/lib/auth/types";
import { CrmNotFoundError, ValidationError } from "@/lib/crm/types";
import type { FileStore } from "@/lib/files/types";
import type { LocalDrawingRepository } from "@/lib/drawings/local-repo";
import type { LocalProjectRepository } from "@/lib/projects/local-repo";
import { isSiteManager, todayIso } from "@/lib/projects/rules";
import { ProjectForbiddenError } from "@/lib/projects/types";
import { appStorage, readJson, type KeyValueStorage } from "@/lib/storage";
import type { NewReport, ReportRepository } from "./repository";
import { periodIssues } from "./rules";
import { REPORTS_KEY, type ProgressReport } from "./types";

export interface LocalReportOptions {
  storage?: () => KeyValueStorage;
  projects: Pick<LocalProjectRepository, "appendEvents">;
  /** Knows who may open the project. */
  site: Pick<LocalDrawingRepository, "enter">;
  files: Pick<FileStore, "put" | "remove">;
  now?: () => number;
}

export const readReports = (storage: KeyValueStorage): ProgressReport[] => {
  const list = readJson<ProgressReport[]>(storage, REPORTS_KEY);
  return Array.isArray(list) ? list : [];
};

/** Progress reports in lib/storage (Supabase when configured, otherwise this browser); the PDFs are in lib/files. */
export class LocalReportRepository implements ReportRepository {
  readonly label = "This browser (temporary)";
  private readonly storage: () => KeyValueStorage;
  private readonly now: () => number;

  constructor(private readonly o: LocalReportOptions) {
    this.storage = o.storage ?? appStorage;
    this.now = o.now ?? (() => Date.now());
  }

  private async enter(projectId: string) {
    const { a, p, access } = await this.o.site.enter(projectId);
    if (!access.onTeam) throw new ProjectForbiddenError("You are not on this project's team.");
    const role: Role = a.role;
    return { a, p, access: { canMake: role === "admin" || isSiteManager(p, a.id, todayIso(this.now())), canShare: role === "admin" || p.projectManagerId === a.id } };
  }
  private all() {
    return readReports(this.storage());
  }
  private save(list: ProgressReport[]) {
    this.storage().setItem(REPORTS_KEY, JSON.stringify(list));
  }

  async open(projectId: string) {
    const { access } = await this.enter(projectId);
    const mine = this.all().filter((r) => r.projectId === projectId);
    return {
      reports: mine.filter((r) => !r.deletedAt).sort((x, y) => y.number - x.number || y.createdAt.localeCompare(x.createdAt)),
      nextNumber: Math.max(0, ...mine.map((r) => r.number)) + 1,
      access,
    };
  }

  async add(projectId: string, input: NewReport): Promise<ProgressReport> {
    const { a, p, access } = await this.enter(projectId);
    if (!access.canMake) throw new ProjectForbiddenError("Only Admin, the project manager and site engineers can make reports.");
    const issues = periodIssues(input.from, input.to, todayIso(this.now()));
    if (issues.length) throw new ValidationError(issues);
    const { id: fileId, size } = await this.o.files.put(input.pdf, `${p.code} progress report ${input.number}.pdf`);
    // The number is printed in the PDF, so it is kept even if someone else made a report in the meantime.
    const report: ProgressReport = {
      id: `rep_${crypto.randomUUID()}`, projectId, number: input.number, from: input.from, to: input.to, percent: input.percent, fileId, size, createdBy: a.id, createdAt: new Date(this.now()).toISOString(), deletedAt: null,
    };
    try {
      this.save([...this.all(), report]);
    } catch (e) {
      await this.o.files.remove(fileId).catch(() => undefined);
      throw e;
    }
    this.o.projects.appendEvents([{ projectId, by: a.id, event: { type: "detail", text: `Progress report ${report.number} made` } }]);
    return report;
  }

  async remove(projectId: string, id: string): Promise<void> {
    const { a, access } = await this.enter(projectId);
    if (!access.canShare) throw new ProjectForbiddenError("Only Admin and the project manager can delete reports.");
    const list = this.all();
    const report = list.find((r) => r.id === id && r.projectId === projectId && !r.deletedAt);
    if (!report) throw new CrmNotFoundError("Report", id);
    this.save(list.map((r) => (r.id === id ? { ...r, deletedAt: new Date(this.now()).toISOString() } : r)));
    this.o.projects.appendEvents([{ projectId, by: a.id, event: { type: "detail", text: `Progress report ${report.number} deleted` } }]);
    // The record is gone already; a file left behind can't be reached.
    await this.o.files.remove(report.fileId).catch(() => undefined);
  }

  async resetDemoData() {
    this.storage().removeItem(REPORTS_KEY);
  }
}
