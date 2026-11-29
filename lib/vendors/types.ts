import type { Paise } from "@/lib/paise";

/* Vendors: suppliers, transporters, crane owners, contractors and consultants the company buys from or pays. */

export type VendorContactRole = "owner" | "sales" | "accounts" | "other";

export interface VendorContact {
  id: string;
  name: string;
  role: VendorContactRole;
  phone: string;
  email: string;
  primary: boolean;
}

export interface VendorBank {
  accountName: string;
  accountNumber: string;
  ifsc: string;
  bankName: string;
}

export interface VendorDocument {
  id: string;
  /** Settings → Lists → Vendor document types (GST certificate, cancelled cheque…). */
  kind: string;
  name: string;
  fileId: string;
  type: string;
  size: number;
  uploadedAt: string;
  uploadedBy: string;
}

export interface Vendor {
  id: string;
  /** VN-0001 */
  code: string;
  name: string;
  /** Settings → Lists → Vendor categories. */
  categories: string[];
  /** What they supply, in words ("PUF panels, cement boards"). */
  supplies: string;
  contacts: VendorContact[];
  address: string;
  city: string;
  state: string;
  gstin: string;
  /** Only for people who pay vendors (Admin, roles with the Expenses page); "" for everyone else. */
  pan: string;
  /** Only for people who pay vendors; null for everyone else. */
  bank: VendorBank | null;
  /** Payment terms: days of credit after the bill date. */
  creditDays: number | null;
  rating: number | null;
  ratingNote: string;
  notes: string;
  documents: VendorDocument[];
  active: boolean;
  createdAt: string;
  createdBy: string;
  updatedAt: string;
}

export type VendorInput = Omit<Vendor, "id" | "code" | "documents" | "active" | "createdAt" | "createdBy" | "updatedAt">;

/** "+ Add new vendor" from a purchase or expense: the essentials only. */
export interface QuickVendorInput {
  name: string;
  categories: string[];
  phone: string;
  gstin: string;
  city: string;
}

export interface VendorAccess {
  /** List, open and pick vendors (Vendors, Inventory or Expenses page). */
  canView: boolean;
  /** Add from a purchase / expense. */
  canQuickAdd: boolean;
  /** Full edit, documents, mark inactive, delete (Vendors page). */
  canEdit: boolean;
  /** PAN, bank details, spend and unpaid bills (Expenses page). */
  canSeeMoney: boolean;
  /** Import from past entries. */
  isAdmin: boolean;
}

export interface VendorDuplicate {
  vendorId: string;
  code: string;
  name: string;
  why: "gstin" | "phone" | "name";
  /** GSTIN / phone matches must be confirmed; a similar name is only a hint. */
  hard: boolean;
}

/** Per-vendor figures for the list (money only for people who can see it). */
export interface VendorStats {
  vendorId: string;
  purchases: number;
  lastPurchase: string | null;
  expenses: number;
  spentFyPaise: Paise | null;
  unpaidPaise: Paise | null;
  overduePaise: Paise | null;
}

export interface VendorListItem extends Vendor {
  stats: VendorStats;
}

export interface VendorListParams {
  search?: string;
  status?: "active" | "inactive" | "all";
  category?: string;
  city?: string;
  minRating?: number;
}

/** A name typed in past purchases / expenses, for the import. */
export interface PastName {
  name: string;
  purchases: number;
  expenses: number;
}

export interface ImportGroup {
  /** Proposed vendor name (the most used spelling). */
  name: string;
  spellings: PastName[];
  /** An existing vendor these names most likely belong to. */
  existingId: string | null;
}

export interface ImportChoice {
  /** The spellings to link. */
  names: string[];
  /** Link to this vendor, or create one with `name`. */
  vendorId: string | null;
  name: string;
}
