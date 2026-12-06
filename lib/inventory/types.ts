import type { PhotoRef } from "@/lib/files/types";

/*
 * Inventory: company-owned items that move between places and must come back ("permanent": drills, safety vests),
 * and material that is bought and then sold or used in projects ("variable": PUF panels, steel, fittings).
 * Quantities only. Balances are never stored: they are worked out from the transaction log (a ledger).
 */

export type ItemKind = "permanent" | "variable";

export interface InventoryItem {
  id: string;
  /** TL-0001 (permanent) / MT-0001 (variable). */
  code: string;
  kind: ItemKind;
  name: string;
  /** Value of Settings → Lists → Inventory categories. */
  category: string;
  /** Value of Settings → Lists → Inventory units. */
  unit: string;
  /** Free text: "50 mm, 1 m wide", "Bosch GSB 13". */
  spec: string;
  /** Variable items: warn when the store balance falls below this. */
  minStock: number | null;
  archived: boolean;
  createdAt: string;
  createdBy: string;
}

export type ItemInput = Pick<InventoryItem, "kind" | "name" | "category" | "unit" | "spec" | "minStock">;

/** Where units are. Variable stock is only ever held in the factory store. */
export type Place = { kind: "factory" } | { kind: "office" } | { kind: "repair" } | { kind: "site"; projectId: string };

export type TxnType =
  /** Variable: vendor → store, or vendor → a project (used there). */
  | "purchase"
  /** Variable: store → buyer. */
  | "sale"
  /** Variable: store → a project (used there). */
  | "issue"
  /** Variable: a project → store (leftover). */
  | "return"
  /** Permanent: new units arrive at a place. */
  | "add"
  /** Permanent: place → place (to a site: with an expected return date). */
  | "move"
  /** Permanent: lost / damaged / scrapped at a place. */
  | "write_off"
  /** Variable: count correction or damage in the store (+ or −). */
  | "adjust";

export interface TxnLine {
  itemId: string;
  /** Above 0; an adjust line may be negative. */
  qty: number;
}

export interface InventoryTxn {
  id: string;
  /** INV-2026-0001 */
  code: string;
  type: TxnType;
  /** Date it happened (YYYY-MM-DD); no future dates. */
  date: string;
  lines: TxnLine[];
  from: Place | null;
  to: Place | null;
  /** The project a purchase / issue / return / move is for. */
  projectId: string | null;
  /** Vendor (purchase, return to vendor) or buyer (sale), as it was named on the day. */
  party: string;
  /** The vendor from the Vendors list (purchases and returns to vendor; older entries may have none). */
  vendorId?: string | null;
  /** A sale to a CRM client. */
  clientId: string | null;
  /** Bill, invoice or challan number. */
  reference: string;
  /** List value for adjust / write-off; purpose in words for the rest. */
  reason: string;
  note: string;
  attachment: PhotoRef | null;
  /** Moves to a site: when the units should be back. */
  expectedReturn: string | null;
  /** Issues made by a delivery challan: edited and deleted through the challan, not here. */
  challanId?: string | null;
  by: string;
  at: string;
  /** Admin cancel: the entry stays, struck through, and no longer counts. */
  cancelled: { by: string; at: string; reason: string } | null;
}

export type TxnInput = Omit<InventoryTxn, "id" | "code" | "by" | "at" | "cancelled">;

export interface TxnFilters {
  kind?: ItemKind;
  itemId?: string;
  projectId?: string;
  type?: TxnType;
  from?: string;
  to?: string;
}

/** Units of one item at one place. */
export interface Holding {
  itemId: string;
  place: Place;
  qty: number;
  /** Sites: the latest expected return date of the moves that brought units there. */
  dueBack: string | null;
  overdue: boolean;
  /** The site's project is completed or cancelled and units are still there. */
  closedSite: boolean;
}

export interface InventoryAccess {
  canView: boolean;
  canEdit: boolean;
  isAdmin: boolean;
}

/** What a project's Inventory tab shows. */
export interface ProjectInventory {
  canEdit: boolean;
  tools: Holding[];
  /** Per variable item: received (purchased to the project + issued), returned, net used. */
  materials: { itemId: string; received: number; returned: number; net: number }[];
  txns: InventoryTxn[];
  items: InventoryItem[];
}

export interface InventoryData {
  items: InventoryItem[];
  txns: InventoryTxn[];
  /** Project id → "PRJ-2026-001 · Name" and its status, for pickers and labels. */
  projects: { id: string; code: string; name: string; status: string }[];
}
