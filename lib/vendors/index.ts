import { authService } from "@/lib/auth";
import { expenseRepo } from "@/lib/expenses";
import { LocalExpenseRepository } from "@/lib/expenses/local-repo";
import { inventoryRepo } from "@/lib/inventory";
import { LocalInventoryRepository } from "@/lib/inventory/local-repo";
import { projectRepo } from "@/lib/projects";
import { LocalProjectRepository } from "@/lib/projects/local-repo";
import { SettingsStore } from "@/lib/settings/store";
import { cloudEnabled, withCloudSync } from "@/lib/supabase";
import { LocalVendorRepository } from "./local-repo";
import type { VendorRepository } from "./repository";
import { VendorStore } from "./store";

/* The one place that decides where vendors are stored: lib/storage (Supabase when configured, otherwise this browser). */
function create(): VendorRepository {
  if (!(projectRepo instanceof LocalProjectRepository) || !(inventoryRepo instanceof LocalInventoryRepository) || !(expenseRepo instanceof LocalExpenseRepository))
    throw new Error("The browser vendor store needs the browser project, inventory and expense stores.");
  return new LocalVendorRepository({
    store: new VendorStore(undefined, !cloudEnabled),
    settings: new SettingsStore(),
    sources: { inventory: inventoryRepo, expenses: expenseRepo, projects: projectRepo },
    getActor: async () => {
      const s = await authService.getSession();
      return s ? { id: s.user.id, role: s.user.role } : null;
    },
    latencyMs: cloudEnabled ? 0 : undefined,
  });
}

export const vendorRepo: VendorRepository = withCloudSync(create());

export * from "./types";
export type { VendorActivity, VendorProject, VendorPurchase, VendorRepository } from "./repository";
