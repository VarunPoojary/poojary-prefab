import type { Place } from "@/lib/building/place";
import type { PhotoRef } from "@/lib/files/types";
import type { Answer, MySnag, NewSnag, ProjectQuality, SnagFields, SnagStatus } from "./types";

export interface QualityRepository {
  readonly label: string;
  /** Snags, checklists and the handover gate of a project. Team members and Admin. */
  open(projectId: string): Promise<ProjectQuality>;
  /** Open snags given to the signed-in person, on running projects. */
  mySnags(): Promise<MySnag[]>;
  /** Returns the snag's id. Its photos and text become the first note at its pin. */
  raiseSnag(projectId: string, input: NewSnag): Promise<string>;
  /** Whoever raised it, site engineers, the project manager and Admin. */
  editSnag(projectId: string, id: string, input: SnagFields): Promise<void>;
  /** Everyone on the team. Opening a closed snag again needs a remark. Photos given here show the repair. */
  setSnagStatus(projectId: string, id: string, status: SnagStatus, note?: { text: string; photos: PhotoRef[] }): Promise<void>;
  deleteSnag(projectId: string, id: string): Promise<void>;
  /** Returns the checklist's id. */
  startChecklist(projectId: string, templateKey: string, place: Place | null): Promise<string>;
  /** Saves one answer. result null clears it; what is left out stays. */
  answer(projectId: string, checklistId: string, questionId: string, input: { result?: Answer | null; remark?: string }): Promise<void>;
  addQuestion(projectId: string, checklistId: string, text: string): Promise<void>;
  deleteChecklist(projectId: string, checklistId: string): Promise<void>;
  /** Admin only. Switching it off also withdraws an override. */
  setGate(projectId: string, input: { on: boolean; required: string[] }): Promise<void>;
  /** Admin only. Allows the handover although something is open now; null withdraws that. */
  overrideGate(projectId: string, reason: string | null): Promise<void>;
  /** Tells people about overdue snags, once per due date. */
  reconcileReminders(): Promise<void>;
  resetDemoData?(): Promise<void>;
}
