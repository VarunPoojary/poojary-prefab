import { authService } from "@/lib/auth";
import { fileStore } from "@/lib/files";
import { appStorage } from "@/lib/storage";
import { cloudEnabled } from "@/lib/supabase";
import { cloudShareRepo, cloudVisitor } from "./cloud";
import { localSharing } from "./local";
import type { ShareRepository, ShareVisitor } from "./repository";

/* The one place that decides where client links are kept: on the server with Supabase, otherwise in this browser (demo). */
const sharing: { repo: ShareRepository; visitor: ShareVisitor } = cloudEnabled
  ? { repo: cloudShareRepo, visitor: cloudVisitor }
  : localSharing({
      storage: appStorage,
      files: fileStore,
      getActor: async () => {
        const s = await authService.getSession();
        return s ? { id: s.user.id, role: s.user.role } : null;
      },
    });

export const shareRepo = sharing.repo;
export const shareVisitor = sharing.visitor;

export * from "./types";
export type { ShareRepository, ShareVisitor } from "./repository";
