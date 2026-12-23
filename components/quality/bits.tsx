import { useUserName } from "@/components/crm/ui";
import { formatDate } from "@/lib/format";
import type { Assignee, Snag, SnagPriority, SnagStatus } from "@/lib/quality";
import { labelOf, PRIORITIES, SNAG_STATUSES } from "@/lib/quality/rules";

const badge = "inline-flex h-6 items-center whitespace-nowrap rounded-md px-2 text-xs font-medium";
const STATUS_TONES: Record<SnagStatus, string> = { open: "bg-slate-100 text-slate-700", in_progress: "bg-sky-100 text-sky-800", closed: "bg-emerald-100 text-emerald-800" };
const PRIORITY_TONES: Record<SnagPriority, string> = { high: "bg-red-100 text-red-800", medium: "bg-amber-100 text-amber-900", low: "bg-slate-100 text-slate-700" };

export const SnagStatusBadge = ({ status }: { status: SnagStatus }) => <span className={`${badge} ${STATUS_TONES[status]}`}>{labelOf(SNAG_STATUSES, status)}</span>;
export const PriorityBadge = ({ priority }: { priority: SnagPriority }) => <span className={`${badge} ${PRIORITY_TONES[priority]}`}>{labelOf(PRIORITIES, priority)}</span>;

export function DueText({ snag, overdue }: { snag: Snag; overdue: boolean }) {
  if (!snag.dueDate) return null;
  return <span className={overdue ? "font-medium text-red-700" : ""}>{overdue ? "Overdue, was due" : "Due"} {formatDate(snag.dueDate)}</span>;
}

export function useAssigneeName() {
  const userName = useUserName();
  return (a: Assignee | null) => (!a ? "" : a.type === "member" ? userName(a.id) : a.name);
}

export const snagHref = (projectId: string, id: string) => `/projects/${projectId}/quality?snag=${id}`;
export const issuesOf = (e: Error) => ("issues" in e && Array.isArray(e.issues) ? (e.issues as string[]) : [e.message]);
