"use client";

import { useState } from "react";
import { ErrorList } from "@/components/crm/ui";
import { useToast } from "@/components/Providers";
import { Button } from "@/components/ui/fields";
import { Modal } from "@/components/ui/overlays";
import { memberRepo, type AutoKey, type SiteWork } from "@/lib/members";
import { useSiteWorkAction } from "@/lib/members/hooks";
import { AUTO_TASKS, autoTask, progressOf, rowPct, withResults } from "@/lib/members/rules";
import { stageMeta } from "@/lib/projects/config";
import type { Project } from "@/lib/projects/types";
import { count, issuesOf } from "./bits";

const pct = (n: number) => `${Math.round(n * 10) / 10}%`;

/** Whether Progress follows these records, and the switch with its preview. */
export function AutoProgress({ data, p }: { data: SiteWork; p: Project }) {
  const toast = useToast();
  const run = useSiteWorkAction(p.id);
  const [open, setOpen] = useState(false);
  const { setting, stale, taskIds, rows } = data.auto;
  const { canAuto, canWrite } = data.access;
  // Nothing to say before there is anything to work with.
  if (!setting && (!canAuto || !rows.some((r) => r.result && r.key !== "trucks"))) return null;
  return (
    <div className="flex flex-wrap items-center gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm" data-testid="auto-progress">
      <p className="min-w-0 flex-1 basis-60 text-slate-700">
        <b className="font-medium text-slate-900">Automatic progress is {setting ? "on" : "off"}.</b>{" "}
        {setting ? `${taskIds.length} task${taskIds.length === 1 ? "" : "s"} in Progress follow${taskIds.length === 1 ? "s" : ""} these records.` : "Tasks in Progress are entered by hand."}
        {stale ? <span className="block font-medium text-amber-800">Progress no longer matches these records.</span> : null}
      </p>
      {stale && canWrite ? (
        <Button variant="primary" disabled={run.isPending} onClick={() => run.mutate(() => memberRepo.recalculate(p.id), { onSuccess: () => toast("Progress updated"), onError: (e) => toast(e.message, "error") })}>
          Update progress
        </Button>
      ) : null}
      {canAuto ? <Button onClick={() => setOpen(true)}>{setting ? "Change" : "Preview and switch on"}</Button> : null}
      {open ? <AutoDialog data={data} p={p} onClose={() => setOpen(false)} /> : null}
    </div>
  );
}

function AutoDialog({ data, p, onClose }: { data: SiteWork; p: Project; onClose: () => void }) {
  const toast = useToast();
  const run = useSiteWorkAction(p.id);
  const { setting, rows } = data.auto;
  const [keys, setKeys] = useState<AutoKey[]>(() => setting?.keys ?? rows.filter((r) => r.result).map((r) => r.key));
  const [issues, setIssues] = useState<string[]>([]);
  const usable = keys.filter((k) => rows.some((r) => r.key === k && r.result));
  const before = progressOf(p.stages);
  const after = progressOf(withResults(p.stages, rows.filter((r) => usable.includes(r.key) && r.result)));
  const drops = rows.some((r) => {
    const task = autoTask(p, r.taskId);
    return usable.includes(r.key) && task && r.result && rowPct(task, r).after < rowPct(task, r).before - 0.05;
  });
  const save = (next: AutoKey[], done: string) => run.mutate(() => memberRepo.setAuto(p.id, next), { onSuccess: () => (toast(done), onClose()), onError: (e) => setIssues(issuesOf(e)) });
  return (
    <Modal
      open
      wide
      onClose={onClose}
      title="Automatic progress"
      footer={
        <>
          {setting ? (
            <span className="mr-auto">
              <Button variant="danger" disabled={run.isPending} onClick={() => save([], "Automatic progress switched off")}>
                Switch off
              </Button>
            </span>
          ) : null}
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" disabled={run.isPending || !usable.length} onClick={() => save(usable, "Automatic progress is on")}>
            {setting ? "Save" : "Switch on"}
          </Button>
        </>
      }
    >
      <div className="space-y-4 text-sm">
        <p className="text-slate-600">Chosen tasks follow the challans, receipts, erection and sheeting of this project. They can&apos;t be entered by hand while this is on. Switching it off later keeps the new figures and totals; the old ones do not come back.</p>
        <ul className="divide-y divide-slate-100" data-testid="auto-rows">
          {rows.map((r) => {
            const task = autoTask(p, r.taskId);
            if (!task) return null;
            const change = rowPct(task, r);
            return (
              <li key={r.taskId}>
                <label className={`flex items-start gap-3 py-2.5 ${r.result ? "cursor-pointer" : ""}`}>
                  <input
                    type="checkbox"
                    className="mt-1 h-4 w-4 accent-red-700"
                    disabled={!r.result}
                    checked={usable.includes(r.key)}
                    onChange={(e) => setKeys((old) => (e.target.checked ? [...old, r.key] : old.filter((k) => k !== r.key)))}
                  />
                  <span className="min-w-0 flex-1">
                    <span className="block font-medium text-slate-900">{task.name}</span>
                    <span className="block text-xs text-slate-500">{AUTO_TASKS.find((t) => t.key === r.key)!.from}</span>
                    {r.result ? (
                      <span className="block text-xs text-slate-500">
                        Now {count(task.completed)}
                        {task.total ? ` of ${count(task.total)}` : ""}, from the records {count(r.result.completed)}
                        {r.result.total ? ` of ${count(r.result.total)}` : ""} {task.unit}
                      </span>
                    ) : (
                      <span className="block text-xs text-amber-800">{r.reason}</span>
                    )}
                    {r.result && !r.result.total ? <span className="block text-xs text-amber-800">Counts towards the percentage once the task has a total.</span> : null}
                  </span>
                  {r.result ? <Change before={change.before} after={change.after} /> : null}
                </label>
              </li>
            );
          })}
        </ul>
        <div className="rounded-lg bg-slate-50 px-3 py-2">
          {p.stages
            .filter((s) => !s.notApplicable && (s.key === "transport" || s.key === "erection"))
            .map((s) => (
              <p key={s.key} className="flex justify-between gap-3 py-0.5">
                <span>{stageMeta(s.key).label}</span>
                <Change before={before.stages[s.key]} after={after.stages[s.key]} />
              </p>
            ))}
          <p className="flex justify-between gap-3 py-0.5 font-medium text-slate-900">
            <span>Whole project</span>
            <Change before={before.project} after={after.project} />
          </p>
        </div>
        {drops ? (
          <p className="rounded-lg bg-amber-50 px-3 py-2 text-amber-900">Some tasks go down because the records have less than what was entered by hand. If earlier deliveries or erection are missing here, add them first.</p>
        ) : null}
        <ErrorList issues={issues} />
      </div>
    </Modal>
  );
}

function Change({ before, after }: { before: number; after: number }) {
  return (
    <span className="shrink-0 whitespace-nowrap tabular-nums text-slate-600">
      {pct(before)} → <b className={after < before - 0.05 ? "font-semibold text-amber-800" : "font-semibold text-slate-900"}>{pct(after)}</b>
    </span>
  );
}
