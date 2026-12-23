import { authService } from "@/lib/auth";
import { notificationStore } from "@/lib/notifications";
import { projectRepo } from "@/lib/projects";
import { LocalProjectRepository } from "@/lib/projects/local-repo";
import { SettingsStore } from "@/lib/settings/store";
import { cloudEnabled, withCloudSync } from "@/lib/supabase";
import { LocalDrawingRepository } from "./local-repo";
import type { DrawingRepository } from "./repository";

/* The one place that decides where drawing approvals and sheets are stored: lib/storage (Supabase when configured, otherwise this browser). */
function create(): DrawingRepository {
  if (!(projectRepo instanceof LocalProjectRepository)) throw new Error("The browser drawing store needs the browser project store.");
  return new LocalDrawingRepository({
    projects: projectRepo,
    settings: new SettingsStore(),
    notifications: notificationStore,
    getActor: async () => {
      const s = await authService.getSession();
      return s ? { id: s.user.id, role: s.user.role } : null;
    },
    latencyMs: cloudEnabled ? 0 : undefined,
  });
}

export const drawingRepo: DrawingRepository = withCloudSync(create());

export * from "./types";
export type { DrawingRepository } from "./repository";
