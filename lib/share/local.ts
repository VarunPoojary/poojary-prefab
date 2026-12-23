import type { Role } from "@/lib/auth/types";
import type { FileStore } from "@/lib/files/types";
import { PROJECTS_KEY } from "@/lib/projects/local-repo";
import { ProjectForbiddenError, type Project } from "@/lib/projects/types";
import { readJson, type KeyValueStorage } from "@/lib/storage";
import { publicLink } from "./rules";
import { unlockMessage } from "./messages";
import type { ShareRepository, ShareVisitor } from "./repository";
import { ShareService, type LinkStore } from "./service";
import type { ShareLinkRow } from "./types";
import { buildView, filesOf } from "./view";

/** Demo only, so not one of the synced collections: with Supabase, links are kept in a table that browsers can't read. */
export const LOCAL_LINKS_KEY = "pppl.local-share-links.v1";

export function localLinkStore(storage: () => KeyValueStorage): LinkStore {
  const all = () => readJson<ShareLinkRow[]>(storage(), LOCAL_LINKS_KEY) ?? [];
  const save = (list: ShareLinkRow[]) => storage().setItem(LOCAL_LINKS_KEY, JSON.stringify(list));
  return {
    byHash: async (hash) => all().find((r) => r.tokenHash === hash) ?? null,
    list: async (projectId) => all().filter((r) => r.projectId === projectId).reverse(),
    add: async (row) => save([...all(), row]),
    update: async (id, change, ifFailedAttempts) => {
      const list = all();
      const row = list.find((r) => r.id === id);
      if (!row || (ifFailedAttempts !== undefined && row.failedAttempts !== ifFailedAttempts)) return false;
      save(list.map((r) => (r.id === id ? { ...r, ...change } : r)));
      return true;
    },
  };
}

export interface LocalShareOptions {
  storage: () => KeyValueStorage;
  files: Pick<FileStore, "get">;
  getActor: () => Promise<{ id: string; role: Role } | null>;
  passwordRounds?: number;
  now?: () => number;
}
/** The demo without Supabase: the same rules, but the links open only in the browser that made them. */
export function localSharing(o: LocalShareOptions): { repo: ShareRepository; visitor: ShareVisitor } {
  const store = localLinkStore(o.storage);
  const service = new ShareService({ store, view: (link) => buildView(o.storage(), link), passwordRounds: o.passwordRounds, now: o.now });
  const manager = async (projectId: string) => {
    const a = await o.getActor();
    const p = readJson<Project[]>(o.storage(), PROJECTS_KEY)?.find((x) => x.id === projectId);
    if (!a || !p || (a.role !== "admin" && p.projectManagerId !== a.id)) throw new ProjectForbiddenError("Only Admin and the project manager can share this project.");
    return a.id;
  };
  const proofs = new Map<string, string>();
  return {
    repo: {
      localOnly: true,
      list: async (projectId) => {
        await manager(projectId);
        return (await store.list(projectId)).map(publicLink);
      },
      create: async (projectId, input) => {
        const { row, token } = await service.create(projectId, await manager(projectId), input);
        return { link: publicLink(row), token };
      },
      revoke: async (projectId, id) => {
        await manager(projectId);
        await service.revoke(projectId, id);
      },
      reset: async () => o.storage().removeItem(LOCAL_LINKS_KEY),
    },
    visitor: {
      open: (token) => service.open(token, proofs.get(token), true),
      unlock: async (token, password) => {
        const r = await service.unlock(token, password);
        if (r.state === "ok") proofs.set(token, r.proof);
        return unlockMessage(r);
      },
      fileUrl: async (token, file) => {
        const opened = await service.open(token, proofs.get(token));
        if (opened.state !== "ok" || !filesOf(opened.view).some((f) => f.id === file.id)) return null;
        const stored = await o.files.get(file.id);
        return stored && URL.createObjectURL(stored.blob);
      },
    },
  };
}
