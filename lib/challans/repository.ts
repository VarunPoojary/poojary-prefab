import type { ChallanAccess, ChallanFilters, ChallanInput, ChallanPrefill, ChallanProjectOption, ChallanStockItem, DeliveryChallan } from "./types";
import type { MemberView } from "@/lib/members/types";

export interface ChallanRepository {
  readonly label: string;
  access(): Promise<ChallanAccess>;
  /** Newest first. */
  list(f?: ChallanFilters): Promise<DeliveryChallan[]>;
  get(id: string): Promise<DeliveryChallan>;
  /** Bill to, Ship to and order references from a project and its client. */
  prefill(projectId: string): Promise<ChallanPrefill>;
  /** Every project (labels and the picker; only active / on-hold ones can be chosen). */
  projectOptions(): Promise<ChallanProjectOption[]>;
  /** Variable stock items and their store balance, for the item picker. */
  stockItems(): Promise<ChallanStockItem[]>;
  /** The project's member register with what was already sent, for the piece mark picker. */
  pieceOptions(projectId: string): Promise<MemberView[]>;
  /** Saves the challan and issues its stock lines from the store. Refused if the store doesn't have enough. */
  create(input: ChallanInput): Promise<DeliveryChallan>;
  /** Saves changes; the linked stock entry changes with it. */
  update(id: string, input: ChallanInput): Promise<DeliveryChallan>;
  /** Admin: deletes the challan and cancels its stock entry (the material goes back to the store). */
  remove(id: string): Promise<void>;
}
