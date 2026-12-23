"use client";

import { Plus } from "lucide-react";
import { Icon } from "@/components/ui/icons";
import Link from "next/link";
import { useState } from "react";
import { EmptyState, LoadingRows, PageContainer, PageHeader } from "@/components/crm/ui";
import { Button } from "@/components/ui/fields";
import { formatDate } from "@/lib/format";
import { stageMeta } from "@/lib/projects/config";
import { siteWorkHref } from "@/lib/members/rules";
import { useMyTasks } from "@/lib/projects/hooks";
import { taskPct, todayIso } from "@/lib/projects/rules";
import { DueText, PriorityBadge, snagHref } from "@/components/quality/bits";
import type { MySnag } from "@/lib/quality";
import { useMySnags } from "@/lib/quality/hooks";
import type { MyTask } from "@/lib/projects/types";
import { BehindFlag, ProgressBar, pctText } from "./bits";
import { UpdateDialog } from "./Progress";

/** Open tasks assigned to me across my projects, with a quick update (for site engineers on phones). */
export function MyTasks() {
  const { data, isPending } = useMyTasks();
  const { data: snags = [], isPending: snagsPending } = useMySnags();
  const [updating, setUpdating] = useState<MyTask | null>(null);
  const [[today, soonLimit]] = useState(() => [todayIso(), todayIso(Date.now() + 3 * 86_400_000)]);
  const groups = new Map<string, { code: string; name: string; tasks: MyTask[]; snags: MySnag[] }>();
  const group = (id: string, code: string, name: string) => groups.get(id) ?? groups.set(id, { code, name, tasks: [], snags: [] }).get(id)!;
  for (const t of data ?? []) group(t.projectId, t.projectCode, t.projectName).tasks.push(t);
  for (const s of snags) group(s.snag.projectId, s.projectCode, s.projectName).snags.push(s);

  return (
    <PageContainer>
      <PageHeader title="My tasks" subtitle="Open tasks and snags given to you. Behind-schedule tasks and overdue snags come first." />
      {isPending || snagsPending ? (
        <LoadingRows />
      ) : !groups.size ? (
        <div className="rounded-xl border border-slate-200 bg-white">
          <EmptyState title="No open tasks or snags given to you." />
        </div>
      ) : (
        <div className="space-y-4">
          {[...groups.entries()].map(([projectId, { code, name, tasks, snags }]) => (
            <section key={projectId} className="rounded-xl border border-slate-200 bg-white shadow-sm">
              <Link href={`/projects/${projectId}/progress`} className="block border-b border-slate-100 px-4 py-3 hover:bg-slate-50">
                <span className="text-xs font-semibold text-slate-500">{code}</span>
                <span className="block font-semibold text-slate-900">{name}</span>
              </Link>
              <ul className="divide-y divide-slate-100">
                {snags.map(({ snag, overdue }) => (
                  <li key={snag.id} data-testid="my-snag">
                    <Link href={snagHref(projectId, snag.id)} className="flex items-start justify-between gap-3 px-4 py-3 hover:bg-slate-50">
                      <span className="min-w-0">
                        <span className="block break-words font-medium text-slate-900">{snag.title}</span>
                        <span className="block text-xs text-slate-500">
                          Snag {snag.number}
                          {snag.dueDate ? " · " : ""}
                          <DueText snag={snag} overdue={overdue} />
                        </span>
                      </span>
                      <PriorityBadge priority={snag.priority} />
                    </Link>
                  </li>
                ))}
                {tasks.map((t) => {
                  const pct = taskPct(t.task);
                  const soon = !!t.task.plannedEnd && !t.behind && t.task.plannedEnd <= soonLimit;
                  return (
                    <li key={t.task.id} className="px-4 py-3" data-testid="my-task">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <Link href={`/projects/${t.projectId}/progress?stage=${t.stageKey}&task=${t.task.id}`} className="min-w-0 flex-1">
                          <span className="block font-medium text-slate-900">{t.task.name}</span>
                          <span className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-slate-500">
                            {stageMeta(t.stageKey).label}
                            <BehindFlag behind={t.behind} />
                            {soon ? <span className="rounded-lg bg-amber-100 px-2 py-0.5 font-semibold text-amber-800">Due soon</span> : null}
                            {t.task.plannedEnd ? <span>· due {formatDate(t.task.plannedEnd)}</span> : null}
                            {t.task.measure === "quantity" ? (
                              <span>
                                · {t.task.completed} / {t.task.total ?? "?"} {t.task.unit}
                              </span>
                            ) : null}
                          </span>
                        </Link>
                        {t.auto ? (
                          <Link href={siteWorkHref(t.projectId, t.task.templateKey)} className="inline-flex h-10 items-center rounded-lg border border-slate-300 px-4 text-sm font-medium text-slate-800 hover:bg-slate-50">
                            Site work
                          </Link>
                        ) : (
                          <Button variant="primary" onClick={() => setUpdating(t)}>
                            <Icon icon={Plus} size={14} className="inline-block align-[-2px]" /> Update
                          </Button>
                        )}
                      </div>
                      {pct !== null ? (
                        <div className="mt-2 flex items-center gap-2">
                          <ProgressBar pct={pct} tone={t.behind ? "red" : undefined} />
                          <span className="w-10 text-right text-xs font-semibold">{pctText(pct)}</span>
                        </div>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}
        </div>
      )}
      {updating ? <UpdateDialog projectId={updating.projectId} task={updating.task} onClose={() => setUpdating(null)} /> : null}
      <p className="mt-4 text-xs text-slate-400">Today: {formatDate(today)}</p>
    </PageContainer>
  );
}
