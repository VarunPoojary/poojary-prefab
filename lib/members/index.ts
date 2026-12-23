import { authService } from "@/lib/auth";
import { readChallans } from "@/lib/challans/local-repo";
import { drawingRepo } from "@/lib/drawings";
import { LocalDrawingRepository } from "@/lib/drawings/local-repo";
import { notificationStore } from "@/lib/notifications";
import { projectRepo } from "@/lib/projects";
import { LocalProjectRepository } from "@/lib/projects/local-repo";
import { appStorage } from "@/lib/storage";
import { withCloudSync } from "@/lib/supabase";
import { LocalMemberRepository } from "./local-repo";
import type { MemberRepository } from "./repository";

/* The one place that decides where the member register and site records are stored: lib/storage (Supabase when configured, otherwise this browser). */
function create(): MemberRepository {
  if (!(projectRepo instanceof LocalProjectRepository) || !(drawingRepo instanceof LocalDrawingRepository)) throw new Error("The browser member store needs the browser project and drawing stores.");
  return new LocalMemberRepository({
    projects: projectRepo,
    site: drawingRepo,
    // Not through lib/challans, which needs this store itself.
    challans: () => readChallans(appStorage()),
    notifications: notificationStore,
    getActor: async () => {
      const s = await authService.getSession();
      return s ? { id: s.user.id, role: s.user.role } : null;
    },
  });
}

export const memberRepo: MemberRepository = withCloudSync(create());

export * from "./types";
export type { MemberRepository } from "./repository";
