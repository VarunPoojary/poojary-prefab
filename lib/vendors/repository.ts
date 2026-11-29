import type { Expense } from "@/lib/expenses/types";
import type { Paise } from "@/lib/paise";
import type { ImportChoice, ImportGroup, QuickVendorInput, Vendor, VendorAccess, VendorDocument, VendorDuplicate, VendorInput, VendorListItem, VendorListParams, VendorStats } from "./types";

/** An inventory purchase or return-to-vendor, ready to show on the vendor page. */
export interface VendorPurchase {
  id: string;
  code: string;
  date: string;
  type: "purchase" | "adjust";
  /** "PUF panel × 40 sheets, Cement board × 60 sheets" */
  items: string;
  /** "Into the store" or the project's code and name. */
  where: string;
  projectId: string | null;
  reference: string;
  cancelled: boolean;
}

export interface VendorProject {
  projectId: string;
  code: string;
  name: string;
  purchases: number;
  expenses: number;
  /** Accepted + paid expenses (people who can see money). */
  spentPaise: Paise | null;
}

export interface VendorActivity {
  stats: VendorStats;
  purchases: VendorPurchase[];
  /** null for people who can't see money. */
  expenses: (Expense & { dueDate: string; overdue: boolean })[] | null;
  projects: VendorProject[];
}

export interface VendorRepository {
  readonly label: string;
  access(): Promise<VendorAccess>;
  list(params: VendorListParams): Promise<VendorListItem[]>;
  /** Active vendors for pickers (also inactive ones when asked). */
  search(query: string, limit?: number, includeInactive?: boolean): Promise<Vendor[]>;
  get(id: string): Promise<Vendor>;
  activity(id: string): Promise<VendorActivity>;
  checkDuplicates(input: { name: string; gstin: string; phones: string[] }, excludeId?: string): Promise<VendorDuplicate[]>;
  create(input: VendorInput): Promise<Vendor>;
  /** "+ Add new vendor" from a purchase or expense. */
  quickCreate(input: QuickVendorInput): Promise<Vendor>;
  update(id: string, input: VendorInput): Promise<Vendor>;
  setActive(id: string, active: boolean): Promise<Vendor>;
  /** Only while no purchase or expense is linked to it. */
  remove(id: string): Promise<void>;
  addDocument(id: string, doc: Omit<VendorDocument, "id" | "uploadedAt" | "uploadedBy">): Promise<Vendor>;
  removeDocument(id: string, docId: string): Promise<Vendor>;
  /** Admin: names typed in past purchases / expenses that aren't linked to a vendor, grouped by similar spelling. */
  pastNames(): Promise<ImportGroup[]>;
  /** Admin: creates (or picks) the vendors and links the past entries with those names. */
  importNames(choices: ImportChoice[]): Promise<{ created: number; linked: number }>;
  resetDemoData?(): Promise<void>;
}
