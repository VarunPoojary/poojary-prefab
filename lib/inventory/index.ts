import { authService } from "@/lib/auth";
import { PeopleStore } from "@/lib/employees/store";
import { notificationStore } from "@/lib/notifications";
import { projectRepo } from "@/lib/projects";
import { LocalProjectRepository } from "@/lib/projects/local-repo";
import { SettingsStore } from "@/lib/settings/store";
import { VendorStore } from "@/lib/vendors/store";
import { cloudEnabled, withCloudSync } from "@/lib/supabase";
import { LocalInventoryRepository } from "./local-repo";
import type { InventoryRepository } from "./repository";

/* The one place that decides where inventory is stored: lib/storage (Supabase when configured, otherwise this browser). */
function create(): InventoryRepository {
  if (!(projectRepo instanceof LocalProjectRepository)) throw new Error("The browser inventory store needs the browser project store.");
  return new LocalInventoryRepository({
    people: new PeopleStore(undefined, !cloudEnabled),
    settings: new SettingsStore(),
    projects: projectRepo,
    notifications: notificationStore,
    vendors: new VendorStore(undefined, !cloudEnabled),
    getActor: async () => {
      const s = await authService.getSession();
      return s ? { id: s.user.id, role: s.user.role } : null;
    },
    seed: !cloudEnabled,
    latencyMs: cloudEnabled ? 0 : undefined,
  });
}

export const inventoryRepo: InventoryRepository = withCloudSync(create());

export * from "./types";
export type { InventoryRepository } from "./repository";
