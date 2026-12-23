import type { Place } from "@/lib/inventory/types";

/*
 * Delivery challans: the paper that goes with material sent to a project site. Laid out like the Tally
 * delivery note the company already uses. Stock lines are issued from the store through the inventory ledger
 * (one "issue" entry per challan); extra lines are printed only.
 */

export interface ChallanParty {
  name: string;
  /** Free text, one line per address line. */
  address: string;
  pin: string;
  gstin: string;
  stateName: string;
  stateCode: string;
}

export interface ChallanRefs {
  paymentTerms: string;
  referenceNo: string;
  referenceDate: string;
  otherReferences: string;
  buyerOrderNo: string;
  buyerOrderDate: string;
  dispatchDocNo: string;
  dispatchedThrough: string;
  destination: string;
  lrNo: string;
  vehicleNo: string;
  termsOfDelivery: string;
}

export interface ChallanLine {
  id: string;
  /**
   * "stock": an inventory variable item, issued from the store. "piece": a piece mark of the project's member register; it
   * does not touch the stock. "extra": printed only.
   */
  kind: "stock" | "piece" | "extra";
  itemId: string | null;
  /** Piece marks: the member. */
  memberId?: string;
  /** Piece marks: sent again for a short or damaged piece, so it is not counted as dispatched twice. */
  replacement?: boolean;
  description: string;
  qty: number | null;
  /** Unit as printed ("Nos", "RM", "Sheets"). */
  unit: string;
}

/** One numbered row of the goods table: a heading with HSN and quantity, and the material listed under it. */
export interface ChallanGroup {
  id: string;
  heading: string;
  hsn: string;
  qty: number | null;
  unit: string;
  rate: number | null;
  items: ChallanLine[];
}

/**
 * "delivery": variable stock (material) issued from the store and used at the site.
 * "returnable": company tools (permanent items) moved to the site, to come back.
 */
export type ChallanKind = "delivery" | "returnable";

export interface DeliveryChallan {
  id: string;
  kind: ChallanKind;
  /** DC-2026-0001 (delivery) / RC-2026-0001 (returnable) */
  code: string;
  /** YYYY-MM-DD */
  date: string;
  projectId: string;
  shipTo: ChallanParty;
  billTo: ChallanParty;
  refs: ChallanRefs;
  /** Print rate, per and amount. */
  showPrices: boolean;
  groups: ChallanGroup[];
  notes: string;
  /** Returnable: where the tools leave from (factory, office or repair). */
  from: Place | null;
  /** Returnable: when the tools should be back (optional). */
  expectedReturn: string | null;
  /** The inventory entry (an issue, or a move for returnable) for the stock lines (none when the challan has only extra lines). */
  txnId: string | null;
  createdAt: string;
  createdBy: string;
  updatedAt: string;
  updatedBy: string;
}

export type ChallanInput = Pick<DeliveryChallan, "kind" | "from" | "expectedReturn" | "date" | "projectId" | "shipTo" | "billTo" | "refs" | "showPrices" | "groups" | "notes">;

export interface ChallanFilters {
  kind?: ChallanKind;
  search?: string;
  projectId?: string;
  from?: string;
  to?: string;
}

export interface ChallanAccess {
  canView: boolean;
  canEdit: boolean;
  /** Only Admin deletes a challan (it cancels the stock entry). */
  canDelete: boolean;
}

/** What a project fills in on a new challan. */
export interface ChallanPrefill {
  billTo: ChallanParty;
  shipTo: ChallanParty;
  refs: Pick<ChallanRefs, "buyerOrderNo" | "buyerOrderDate" | "destination">;
}

export interface ChallanProjectOption {
  id: string;
  code: string;
  name: string;
  status: string;
}

/** A variable inventory item for the challan picker, with what the store holds now. */
export interface ChallanStockItem {
  id: string;
  code: string;
  name: string;
  spec: string;
  /** Settings → Lists → Inventory units value. */
  unit: string;
  kind: "variable" | "permanent";
  /** Store balance (variable items). */
  inStore: number;
  /** Units at each place, by place key ("factory", "office", "repair", "site:<id>"). */
  at: Record<string, number>;
}
