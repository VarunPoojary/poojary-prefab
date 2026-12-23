import { drawingRepo } from "@/lib/drawings";
import { LocalDrawingRepository } from "@/lib/drawings/local-repo";
import { fileStore } from "@/lib/files";
import { projectRepo } from "@/lib/projects";
import { LocalProjectRepository } from "@/lib/projects/local-repo";
import { withCloudSync } from "@/lib/supabase";
import { LocalReportRepository } from "./local-repo";
import type { ReportRepository } from "./repository";

/* The one place that decides where progress reports are stored: lib/storage (Supabase when configured, otherwise this browser). */
function create(): ReportRepository {
  if (!(projectRepo instanceof LocalProjectRepository) || !(drawingRepo instanceof LocalDrawingRepository)) throw new Error("The browser report store needs the browser project and drawing stores.");
  return new LocalReportRepository({ projects: projectRepo, site: drawingRepo, files: fileStore });
}

export const reportRepo: ReportRepository = withCloudSync(create());

export * from "./types";
export type { NewReport, ReportRepository } from "./repository";
