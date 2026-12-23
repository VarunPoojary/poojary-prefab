import { authService } from "@/lib/auth";
import { crmRepo } from "@/lib/crm";
import { SessionStorageCrmRepository } from "@/lib/crm/session-repo";
import { inventoryRepo } from "@/lib/inventory";
import { LocalInventoryRepository } from "@/lib/inventory/local-repo";
import { memberRepo } from "@/lib/members";
import { LocalMemberRepository } from "@/lib/members/local-repo";
import { projectRepo } from "@/lib/projects";
import { LocalProjectRepository } from "@/lib/projects/local-repo";
import { cloudEnabled, withCloudSync } from "@/lib/supabase";
import { LocalChallanRepository } from "./local-repo";
import type { ChallanRepository } from "./repository";

/* The one place that decides where delivery challans are stored: lib/storage (Supabase when configured, otherwise this browser). */
function create(): ChallanRepository {
  if (!(projectRepo instanceof LocalProjectRepository) || !(inventoryRepo instanceof LocalInventoryRepository) || !(crmRepo instanceof SessionStorageCrmRepository) || !(memberRepo instanceof LocalMemberRepository))
    throw new Error("The browser challan store needs the browser project, inventory, CRM and member stores.");
  const projects = projectRepo;
  const crm = crmRepo;
  return new LocalChallanRepository({
    inventory: inventoryRepo,
    projects: () => projects.readAllProjects(),
    clients: () => crm.readAllClients(),
    pieces: memberRepo,
    getActor: async () => {
      const s = await authService.getSession();
      return s ? { id: s.user.id, role: s.user.role } : null;
    },
    latencyMs: cloudEnabled ? 0 : undefined,
  });
}

export const challanRepo: ChallanRepository = withCloudSync(create());

export * from "./types";
export type { ChallanRepository } from "./repository";
