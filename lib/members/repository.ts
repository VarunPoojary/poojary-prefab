import type { AutoKey, ErectionInput, ImportResult, MemberFields, ReceiptInput, SheetingArea, SiteWork } from "./types";

export interface MemberRepository {
  readonly label: string;
  /** Register, deliveries, erection, sheeting and automatic progress of a project. Team members, the design team and Admin. */
  open(projectId: string): Promise<SiteWork>;
  /** Adds and updates marks; those not in the list stay. Refused when a mark would get fewer pieces than were already sent. */
  importMembers(projectId: string, rows: MemberFields[]): Promise<ImportResult>;
  /** Adds a member, or changes the one with this mark. */
  saveMember(projectId: string, input: MemberFields, isNew: boolean): Promise<void>;
  /** Only marks that are on no challan. */
  removeMembers(projectId: string, ids: string[]): Promise<void>;
  /** What arrived with a challan. Saving again replaces it. */
  saveReceipt(projectId: string, challanId: string, input: ReceiptInput): Promise<void>;
  deleteReceipt(projectId: string, challanId: string): Promise<void>;
  addErection(projectId: string, input: ErectionInput): Promise<void>;
  deleteErection(projectId: string, id: string): Promise<void>;
  /** Percent of each bay sheeted so far, as seen today. */
  saveSheeting(projectId: string, area: SheetingArea, changes: { bay: string; percent: number }[]): Promise<void>;
  /** Project manager and Admin. An empty list switches automatic progress off. */
  setAuto(projectId: string, keys: AutoKey[]): Promise<void>;
  /** Brings Progress in line with the records again. */
  recalculate(projectId: string): Promise<void>;
  resetDemoData?(): Promise<void>;
}
