import { authService } from "@/lib/auth";
import { drawingRepo } from "@/lib/drawings";
import { LocalDrawingRepository } from "@/lib/drawings/local-repo";
import { notificationStore } from "@/lib/notifications";
import { projectRepo } from "@/lib/projects";
import { LocalProjectRepository } from "@/lib/projects/local-repo";
import { SettingsStore } from "@/lib/settings/store";
import { withCloudSync } from "@/lib/supabase";
import { LocalQualityRepository } from "./local-repo";
import type { QualityRepository } from "./repository";

/* The one place that decides where snags and checklists are stored: lib/storage (Supabase when configured, otherwise this browser). */
function create(): QualityRepository {
  if (!(projectRepo instanceof LocalProjectRepository) || !(drawingRepo instanceof LocalDrawingRepository)) throw new Error("The browser quality store needs the browser project and drawing stores.");
  return new LocalQualityRepository({
    projects: projectRepo,
    site: drawingRepo,
    settings: new SettingsStore(),
    notifications: notificationStore,
    getActor: async () => {
      const s = await authService.getSession();
      return s ? { id: s.user.id, role: s.user.role } : null;
    },
  });
}

export const qualityRepo: QualityRepository = withCloudSync(create());

export * from "./types";
export type { QualityRepository } from "./repository";
