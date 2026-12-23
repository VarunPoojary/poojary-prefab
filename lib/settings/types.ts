import type { RoleDef } from "@/lib/auth/roles";
import type { ListKey } from "@/lib/projects/config";
import type { ListItem, StageKey, TemplateTask } from "@/lib/projects/types";
import type { ChecklistTemplate } from "@/lib/quality/types";

/** Admin-maintained lists and task templates. Changes apply to new data only. */
export interface AttendanceSettings {
  /** Default time ("HH:MM") of the daily site attendance reminder; projects can override it. */
  reminderTime: string;
  /** Employees who mark attendance at the factory / office. */
  supervisors: { factory: string[]; office: string[] };
}

export interface PayrollSettings {
  /** First payroll month (yyyy-mm). Empty = the month of the earliest attendance record. */
  startMonth: string;
}

/** Monthly targets on the Overview (Admin). Quarter / year targets = monthly × months. null = no target. */
export interface TargetSettings {
  /** Orders booked per month, basic value in rupees. */
  ordersPerMonth: number | null;
  /** Payments collected per month, in rupees. */
  collectionsPerMonth: number | null;
  /** Steel finished in the factory per month, MT. */
  steelMtPerMonth: number | null;
}

export interface AppSettings {
  templates: Record<StageKey, TemplateTask[]>;
  lists: Record<ListKey, ListItem[]>;
  /** Site quality checklists. */
  checklists: ChecklistTemplate[];
  attendance: AttendanceSettings;
  payroll: PayrollSettings;
  targets: TargetSettings;
  /** Login roles and the pages each may open (Admin first, always complete). See lib/auth/roles. */
  roles: RoleDef[];
  updatedAt: string;
}

export interface SettingsRepository {
  readonly label: string;
  get(): Promise<AppSettings>;
  /** Admin only. */
  saveTemplates(stage: StageKey, tasks: TemplateTask[]): Promise<AppSettings>;
  /** Admin only. Items are archived rather than deleted so old records keep their values. */
  saveList(key: ListKey, items: ListItem[]): Promise<AppSettings>;
  /** Admin only. Checklists already started keep their questions. */
  saveChecklists(templates: ChecklistTemplate[]): Promise<AppSettings>;
  /** Admin only. */
  saveAttendance(s: AttendanceSettings): Promise<AppSettings>;
  /** Admin only. */
  savePayroll(s: PayrollSettings): Promise<AppSettings>;
  /** Admin only. */
  saveTargets(t: TargetSettings): Promise<AppSettings>;
  /** Admin only. Admin can't change; a role still assigned to a login can't be deleted. */
  saveRoles(roles: RoleDef[]): Promise<AppSettings>;
  resetDemoData?(): Promise<void>;
}
