import type { InventoryAccess, InventoryData, InventoryItem, InventoryTxn, ItemInput, ProjectInventory, TxnFilters, TxnInput } from "./types";

export interface InventoryRepository {
  readonly label: string;
  access(): Promise<InventoryAccess>;
  /** Items, every transaction and project names. Admin and roles with the Inventory page. */
  data(): Promise<InventoryData>;
  listTxns(f: TxnFilters): Promise<InventoryTxn[]>;
  createItem(input: ItemInput): Promise<InventoryItem>;
  updateItem(id: string, patch: Partial<Omit<ItemInput, "kind">> & { archived?: boolean }): Promise<InventoryItem>;
  /** Purchase, sale, issue, return, adjust, add, move or write-off. Refused if any balance would go below zero. */
  record(input: TxnInput): Promise<InventoryTxn>;
  /** Admin: the entry stays, struck through, and stops counting. */
  cancel(id: string, reason: string): Promise<InventoryTxn>;
  /** A project's tools on site and material used. Its team, Admin and Inventory roles. */
  projectInventory(projectId: string): Promise<ProjectInventory>;
  reconcileReminders(): Promise<void>;
  resetDemoData?(): Promise<void>;
}
