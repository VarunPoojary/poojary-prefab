"use client";

import { Ban, CheckCheck, ClipboardList, Download, ExternalLink, History, Lock, Plus, Printer, Search, UserRound } from "lucide-react";
import Link from "next/link";
import { useQueryClient } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { EmptyState, ErrorList, LoadingRows, useUserName } from "@/components/crm/ui";
import { downloadCsv } from "@/components/expenses/bits";
import { PhotoThumbs } from "@/components/files/Files";
import { ProgressBar } from "@/components/projects/bits";
import { STATUS_CHIP, UpdateDialog } from "@/components/projects/Progress";
import { useToast } from "@/components/Providers";
import { Button, NumberField, Select, TextField } from "@/components/ui/fields";
import { Icon } from "@/components/ui/icons";
import { Modal, OptionsMenu } from "@/components/ui/overlays";
import { useAuth } from "@/lib/auth/AuthProvider";
import { DUE_SOON_DAYS, PROCESS_LABELS } from "@/lib/dashboards/factory";
import { useFactoryTasks } from "@/lib/dashboards/hooks";
import type { FactoryTaskItem, ProcessKey } from "@/lib/dashboards/types";
import { formatDate } from "@/lib/format";
import { projectRepo } from "@/lib/projects";
import { newId } from "@/lib/projects/build";
import { useProjectMutation, useUpdates } from "@/lib/projects/hooks";
import { checkUpdate, todayIso } from "@/lib/projects/rules";
import { useList } from "@/lib/settings/hooks";
import { StatTile } from "./parts";

type StateFilter = "open" | "behind" | "blocked" | "due_soon" | "missing_total" | "not_started" | "done" | "all";

const STATE_LABELS: Record<StateFilter, string> = {
  open: "All open",
  behind: "Behind",
  blocked: "Blocked",
  due_soon: `Due in ${DUE_SOON_DAYS} days`,
  missing_total: "Missing total",
  not_started: "Not started",
  done: "Done",
  all: "Everything",
};

const issuesOf = (e: unknown) => (e && typeof e === "object" && "issues" in e ? (e as { issues: string[] }).issues : [e instanceof Error ? e.message : String(e)]);
const num = (n: number | null) => (n === null ? "–" : Number.isInteger(n) ? n.toLocaleString("en-IN") : n.toLocaleString("en-IN", { maximumFractionDigits: 2 }));

function matches(i: FactoryTaskItem, s: StateFilter) {
  switch (s) {
    case "open":
      return i.status !== "completed";
    case "behind":
      return i.status !== "completed" && i.behind;
    case "blocked":
      return i.status === "blocked";
    case "due_soon":
      return i.status !== "completed" && i.daysToDue !== null && i.daysToDue <= DUE_SOON_DAYS;
    case "missing_total":
      return i.status !== "completed" && i.missingTotal;
    case "not_started":
      return i.status === "not_started";
    case "done":
      return i.status === "completed";
    default:
      return true;
  }
}

function dueText(i: FactoryTaskItem) {
  if (!i.due) return { text: "No date", tone: "text-slate-500" };
  if (i.status === "completed") return { text: formatDate(i.due), tone: "text-slate-500" };
  if (i.daysToDue! < 0) return { text: `${-i.daysToDue!} day${i.daysToDue === -1 ? "" : "s"} late`, tone: "text-red-700 font-medium" };
  if (i.daysToDue === 0) return { text: "Due today", tone: "text-amber-700 font-medium" };
  return { text: `in ${i.daysToDue} day${i.daysToDue === 1 ? "" : "s"}`, tone: i.daysToDue! <= DUE_SOON_DAYS ? "text-amber-700" : "text-slate-600" };
}

/* ---------- small dialogs ---------- */

function BlockDialog({ item, onClose }: { item: FactoryTaskItem; onClose: () => void }) {
  const toast = useToast();
  const blocked = !!item.task.blocked;
  const [reason, setReason] = useState("");
  const [issues, setIssues] = useState<string[]>([]);
  const save = useProjectMutation((r: string | null) => projectRepo.setBlocked(item.projectId, item.task.id, r));
  const go = () =>
    save.mutate(blocked ? null : reason, {
      onSuccess: () => {
        toast(blocked ? "Task unblocked" : "Task marked blocked");
        onClose();
      },
      onError: (e) => setIssues(issuesOf(e)),
    });
  return (
    <Modal
      open
      onClose={onClose}
      title={`${blocked ? "Unblock" : "Block"}: ${item.task.name}`}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant={blocked ? "primary" : "danger"} disabled={save.isPending} onClick={go}>
            {blocked ? "Unblock" : "Mark blocked"}
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        <p className="text-sm text-slate-600">
          {item.code} · {item.projectName}
        </p>
        {blocked ? (
          <p className="text-sm text-slate-700">
            Blocked since {formatDate(item.task.blocked!.at)}: <span className="font-medium">{item.task.blocked!.reason}</span>
          </p>
        ) : (
          <TextField label="What is holding it up?" required value={reason} onChange={setReason} placeholder="e.g. Plates not received, machine breakdown" />
        )}
        <ErrorList issues={issues} />
      </div>
    </Modal>
  );
}

function AssignDialog({ item, onClose }: { item: FactoryTaskItem; onClose: () => void }) {
  const toast = useToast();
  const userName = useUserName();
  const [to, setTo] = useState(item.task.assignedTo);
  const [issues, setIssues] = useState<string[]>([]);
  const save = useProjectMutation(() => projectRepo.setFactoryTask(item.projectId, item.task.id, { assignedTo: to }));
  return (
    <Modal
      open
      onClose={onClose}
      title={`Assign: ${item.task.name}`}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button
            variant="primary"
            disabled={save.isPending}
            onClick={() =>
              save.mutate(undefined, {
                onSuccess: () => {
                  toast(to ? `Assigned to ${userName(to)}` : "Unassigned");
                  onClose();
                },
                onError: (e) => setIssues(issuesOf(e)),
              })
            }
          >
            Save
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        <Select
          label="Assigned to"
          hint={`Current team of ${item.code}. Add people to the project's team to assign them.`}
          value={to}
          onChange={setTo}
          options={[{ value: "", label: "Nobody" }, ...item.team.map((id) => ({ value: id, label: userName(id) || id }))]}
        />
        <ErrorList issues={issues} />
      </div>
    </Modal>
  );
}

function TotalDialog({ item, onClose }: { item: FactoryTaskItem; onClose: () => void }) {
  const toast = useToast();
  const [total, setTotal] = useState<number | null>(item.task.total);
  const [issues, setIssues] = useState<string[]>([]);
  const save = useProjectMutation(() => projectRepo.setFactoryTask(item.projectId, item.task.id, { total }));
  return (
    <Modal
      open
      onClose={onClose}
      title={`Total: ${item.task.name}`}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button
            variant="primary"
            disabled={save.isPending}
            onClick={() =>
              save.mutate(undefined, {
                onSuccess: () => {
                  toast("Total saved");
                  onClose();
                },
                onError: (e) => setIssues(issuesOf(e)),
              })
            }
          >
            Save total
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        <p className="text-sm text-slate-600">
          {item.code} · {item.projectName}
          {item.task.completed ? ` · ${num(item.task.completed)} ${item.task.unit} already done` : ""}
        </p>
        <NumberField label={`Total quantity (${item.task.unit})`} required value={total} onChange={setTotal} />
        <ErrorList issues={issues} />
      </div>
    </Modal>
  );
}

/* ---------- history ---------- */

function HistoryDrawer({ item, onClose }: { item: FactoryTaskItem; onClose: () => void }) {
  const userName = useUserName();
  const delayReasons = useList("delayReasons");
  const { data, isPending } = useUpdates(item.projectId, item.task.id);
  const t = item.task;
  return (
    <Modal open wide onClose={onClose} title={`${t.name} · ${item.code}`}>
      <div className="space-y-5">
        <dl className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
          {(
            [
              ["Project", item.projectName],
              ["Planned", t.plannedStart || t.plannedEnd ? `${formatDate(t.plannedStart) || "–"} → ${formatDate(item.due) || "–"}` : "Not planned"],
              ["Done", t.measure === "percent" ? `${num(t.completed)}%` : `${num(t.completed)} / ${num(t.total)} ${t.unit}`],
              ["Assigned to", userName(t.assignedTo) || "Nobody"],
            ] as const
          ).map(([k, v]) => (
            <div key={k}>
              <dt className="text-xs text-slate-500">{k}</dt>
              <dd className="text-slate-900">{v}</dd>
            </div>
          ))}
        </dl>
        {t.blocked ? (
          <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-900">
            Blocked since {formatDate(t.blocked.at)} by {userName(t.blocked.by)}: {t.blocked.reason}
          </p>
        ) : null}
        {item.latestDelay ? (
          <p className="text-sm text-slate-700">
            Latest delay reason: <span className="font-medium">{delayReasons.label(item.latestDelay.reason)}</span> ({formatDate(item.latestDelay.at)})
          </p>
        ) : null}
        <div>
          <h3 className="mb-2 text-sm font-medium text-slate-900">Updates</h3>
          {isPending ? (
            <LoadingRows rows={3} />
          ) : data?.length ? (
            <ul className="divide-y divide-slate-100 text-sm">
              {data.slice(0, 20).map((u) => (
                <li key={u.id} className="py-2">
                  <div className="flex flex-wrap justify-between gap-2">
                    <span className="font-medium tabular-nums text-slate-900">
                      {u.quantity > 0 ? "+" : "−"}
                      {num(Math.abs(u.quantity))} {t.measure === "percent" ? "%" : t.unit}
                      <span className="ml-2 font-normal text-slate-500">→ {num(u.runningTotal)}</span>
                    </span>
                    <span className="text-xs text-slate-500">
                      {formatDate(u.workDate)} · {userName(u.by)}
                    </span>
                  </div>
                  {u.remarks || u.delayReason ? <p className="text-xs text-slate-600">{[u.delayReason ? `Delay: ${delayReasons.label(u.delayReason)}` : "", u.remarks].filter(Boolean).join(" – ")}</p> : null}
                  {u.photos.length ? <PhotoThumbs photos={u.photos} /> : null}
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-slate-500">No progress posted yet.</p>
          )}
        </div>
        <Link href={`/projects/${item.projectId}/progress?stage=factory&task=${t.id}`} className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-700 hover:underline">
          <Icon icon={ExternalLink} size={14} />
          Open in the project
        </Link>
      </div>
    </Modal>
  );
}

/* ---------- daily entry ---------- */

/** Today's output for many tasks at once: one update per filled row, each with its own id (safe to retry). */
function DailyEntry({ items, onClose }: { items: FactoryTaskItem[]; onClose: () => void }) {
  const toast = useToast();
  const qc = useQueryClient();
  const { user } = useAuth();
  const delayReasons = useList("delayReasons");
  const [today] = useState(() => todayIso());
  const [workDate, setWorkDate] = useState(today);
  const [note, setNote] = useState("");
  const [values, setValues] = useState<Record<string, number | null>>({});
  const [reasons, setReasons] = useState<Record<string, string>>({});
  const [ids, setIds] = useState<Record<string, string>>({});
  const [done, setDone] = useState<Set<string>>(new Set());
  const [errors, setErrors] = useState<Record<string, string[]>>({});
  const [busy, setBusy] = useState(false);
  const rows = items.filter((i) => i.projectStatus === "active" && i.status !== "completed" && i.status !== "blocked" && !i.missingTotal && !done.has(i.task.id));
  const key = (i: FactoryTaskItem) => i.task.id;
  const filled = rows.filter((i) => values[key(i)] !== undefined && values[key(i)] !== null);

  const save = async () => {
    setBusy(true);
    const errs: Record<string, string[]> = {};
    const ok = new Set(done);
    const nextIds = { ...ids };
    for (const i of filled) {
      const k = key(i);
      nextIds[k] ??= newId("upd");
      const input = { id: nextIds[k], workDate, value: values[k] ?? null, remarks: note, delayReason: reasons[k] ?? "", photos: [] };
      const check = checkUpdate(i.task, input, { today, isAdmin: user?.role === "admin" });
      if (check.issues.length) {
        errs[k] = check.issues;
        continue;
      }
      try {
        await projectRepo.addUpdate(i.projectId, i.task.id, input);
        ok.add(k);
      } catch (e) {
        errs[k] = issuesOf(e);
      }
    }
    // Same refresh as every other project change: lists, Progress tab, timeline, bell.
    void qc.invalidateQueries({ queryKey: ["projects"] });
    void qc.invalidateQueries({ queryKey: ["notifications"] });
    setIds(nextIds);
    setErrors(errs);
    setDone(ok);
    setBusy(false);
    const saved = ok.size - done.size;
    const refused = Object.keys(errs).length;
    if (saved) toast(`${saved} update${saved === 1 ? "" : "s"} saved${refused ? `, ${refused} refused` : ""}`);
    if (!refused && saved) onClose();
  };

  return (
    <Modal
      open
      wide
      onClose={busy ? () => undefined : onClose}
      title="Daily entry"
      footer={
        <>
          <Button onClick={onClose} disabled={busy}>
            Close
          </Button>
          <Button variant="primary" disabled={busy || !filled.length} onClick={() => void save()}>
            {busy ? "Saving…" : `Save ${filled.length || ""} update${filled.length === 1 ? "" : "s"}`}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <TextField label="Work date" type="date" required value={workDate} onChange={setWorkDate} />
          <TextField label="Note for every update (optional)" value={note} onChange={setNote} placeholder="e.g. Second shift" />
        </div>
        <p className="text-xs text-slate-500">Enter what was done on this date (for % tasks, the % reached). Leave a row empty to skip it. Blocked tasks and tasks without a total are not listed.</p>
        {rows.length ? (
          <ul className="divide-y divide-slate-100" data-testid="daily-rows">
            {rows.map((i) => {
              const k = key(i);
              const late = !!i.task.plannedEnd && workDate > i.task.plannedEnd;
              return (
                <li key={k} className="grid grid-cols-1 gap-2 py-2.5 sm:grid-cols-[minmax(0,1fr)_8rem_12rem] sm:items-start">
                  <div className="min-w-0 text-sm">
                    <span className="block font-medium text-slate-900">{i.task.name}</span>
                    <span className="block text-xs text-slate-500">
                      {i.code} · {i.projectName} · left {num(i.remaining)} {i.task.measure === "percent" ? "%" : i.task.unit}
                    </span>
                    {errors[k] ? <span className="block text-xs text-red-700">{errors[k].join(" ")}</span> : null}
                  </div>
                  <NumberField value={values[k] ?? null} onChange={(v) => setValues({ ...values, [k]: v })} placeholder={i.task.measure === "percent" ? "% reached" : i.task.unit} />
                  {late && values[k] ? (
                    <select
                      aria-label={`Delay reason for ${i.task.name}`}
                      value={reasons[k] ?? ""}
                      onChange={(e) => setReasons({ ...reasons, [k]: e.target.value })}
                      className="h-10 rounded-lg border border-amber-400 bg-white px-2 text-sm"
                    >
                      <option value="">Delay reason (late)…</option>
                      {delayReasons.items.map((r) => (
                        <option key={r.value} value={r.value}>
                          {r.label}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <span />
                  )}
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="text-sm text-slate-500">No open tasks to enter for these filters.</p>
        )}
      </div>
    </Modal>
  );
}

/* ---------- list ---------- */

type Dialog = { kind: "update" | "complete" | "block" | "assign" | "total" | "history"; item: FactoryTaskItem };

/** Factory dashboard → All factory tasks: every factory task by due date, with updates. */
export function FactoryTasks() {
  const { data, isPending, error, refetch } = useFactoryTasks();
  const { user } = useAuth();
  const userName = useUserName();
  const [q, setQ] = useState("");
  const [project, setProject] = useState("");
  const [process, setProcess] = useState<"" | ProcessKey>("");
  const [state, setState] = useState<StateFilter>("open");
  const [assignee, setAssignee] = useState("");
  const [mine, setMine] = useState(false);
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [daily, setDaily] = useState(false);

  const items = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return (data?.items ?? []).filter(
      (i) =>
        matches(i, state) &&
        (!project || i.projectId === project) &&
        (!process || i.process === process) &&
        (!assignee || (assignee === "-" ? !i.task.assignedTo : i.task.assignedTo === assignee)) &&
        (!mine || (!!user && i.team.includes(user.id))) &&
        (!needle || `${i.task.name} ${i.code} ${i.projectName} ${i.clientName}`.toLowerCase().includes(needle)),
    );
  }, [data, q, project, process, state, assignee, mine, user]);

  const projects = useMemo(() => [...new Map((data?.items ?? []).map((i) => [i.projectId, `${i.code} · ${i.projectName}`])).entries()], [data]);
  const processes = useMemo(() => [...new Set((data?.items ?? []).map((i) => i.process))], [data]);
  const assignees = useMemo(() => [...new Set((data?.items ?? []).map((i) => i.task.assignedTo).filter(Boolean))], [data]);
  const filterText = [project && projects.find(([id]) => id === project)?.[1], process && PROCESS_LABELS[process], STATE_LABELS[state], assignee && (assignee === "-" ? "Unassigned" : userName(assignee))].filter(Boolean).join(" · ");

  const exportCsv = () =>
    downloadCsv(`factory-tasks-${data?.today ?? todayIso()}.csv`, [
      ["Due", "Project", "Client", "Task", "Process", "Done", "Total", "Unit", "%", "Status", "Behind", "Assigned to", "Last update"],
      ...items.map((i) => [
        i.due,
        `${i.code} ${i.projectName}`,
        i.clientName,
        i.task.name,
        PROCESS_LABELS[i.process],
        i.task.completed,
        i.task.total ?? "",
        i.task.unit,
        i.pct === null ? "" : Math.round(i.pct),
        STATUS_CHIP[i.status][0],
        i.behind ? "yes" : "",
        userName(i.task.assignedTo),
        i.lastUpdate ? i.lastUpdate.date : "",
      ]),
    ]);

  if (error)
    return (
      <EmptyState title="Could not load the factory tasks">
        <p className="mb-3">{error.message}</p>
        <Button onClick={() => void refetch()}>Retry</Button>
      </EmptyState>
    );
  if (isPending || !data) return <LoadingRows rows={8} />;

  const actions = (i: FactoryTaskItem) => {
    const list: { label: string; onSelect: () => void; danger?: boolean; disabled?: boolean }[] = [];
    if (!i.locked && i.status !== "completed" && !i.missingTotal) list.push({ label: "Mark complete", onSelect: () => setDialog({ kind: "complete", item: i }) });
    if (i.task.measure === "quantity") list.push({ label: i.missingTotal ? "Set total" : "Change total", onSelect: () => setDialog({ kind: "total", item: i }) });
    list.push({ label: "Assign", onSelect: () => setDialog({ kind: "assign", item: i }) });
    if (i.status !== "completed") list.push({ label: i.task.blocked ? "Unblock" : "Mark blocked", onSelect: () => setDialog({ kind: "block", item: i }), danger: !i.task.blocked });
    list.push({ label: "History", onSelect: () => setDialog({ kind: "history", item: i }) });
    return list;
  };

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5 print:hidden">
        <StatTile label="Open tasks" value={data.summary.open} />
        <StatTile label="Behind" value={data.summary.behind} tone={data.summary.behind ? "bad" : undefined} />
        <StatTile label="Blocked" value={data.summary.blocked} tone={data.summary.blocked ? "bad" : undefined} />
        <StatTile label={`Due in ${DUE_SOON_DAYS} days`} value={data.summary.dueSoon} tone={data.summary.dueSoon ? "warn" : undefined} />
        <StatTile label="Missing total" value={data.summary.missingTotal} tone={data.summary.missingTotal ? "warn" : undefined} note="can't post progress" />
      </div>

      <div className="flex flex-wrap items-center gap-2 text-sm print:hidden" data-testid="factory-task-filters">
        <label className="flex h-10 min-w-0 flex-1 basis-56 items-center gap-2 rounded-lg border border-slate-300 bg-white px-3">
          <Icon icon={Search} size={14} className="text-slate-500" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search task, project or client" aria-label="Search tasks" className="h-full min-w-0 flex-1 bg-transparent outline-none" />
        </label>
        <select aria-label="Filter by state" value={state} onChange={(e) => setState(e.target.value as StateFilter)} className="h-10 rounded-lg border border-slate-300 bg-white pl-2.5 text-sm">
          {(Object.keys(STATE_LABELS) as StateFilter[]).map((k) => (
            <option key={k} value={k}>
              {STATE_LABELS[k]}
            </option>
          ))}
        </select>
        <select aria-label="Filter by project" value={project} onChange={(e) => setProject(e.target.value)} className="h-10 min-w-0 max-w-[16rem] rounded-lg border border-slate-300 bg-white pl-2.5 text-sm">
          <option value="">Every project</option>
          {projects.map(([id, label]) => (
            <option key={id} value={id}>
              {label}
            </option>
          ))}
        </select>
        <select aria-label="Filter by process" value={process} onChange={(e) => setProcess(e.target.value as ProcessKey | "")} className="h-10 rounded-lg border border-slate-300 bg-white pl-2.5 text-sm">
          <option value="">Every process</option>
          {processes.map((p) => (
            <option key={p} value={p}>
              {PROCESS_LABELS[p]}
            </option>
          ))}
        </select>
        <select aria-label="Filter by person" value={assignee} onChange={(e) => setAssignee(e.target.value)} className="h-10 rounded-lg border border-slate-300 bg-white pl-2.5 text-sm">
          <option value="">Anyone</option>
          <option value="-">Unassigned</option>
          {assignees.map((id) => (
            <option key={id} value={id}>
              {userName(id)}
            </option>
          ))}
        </select>
        <label className="flex h-10 cursor-pointer items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 text-slate-700">
          <input type="checkbox" className="h-4 w-4 accent-red-700" checked={mine} onChange={(e) => setMine(e.target.checked)} />
          My projects
        </label>
      </div>

      <div className="flex flex-wrap items-center gap-2 print:hidden">
        <span className="text-xs text-slate-500">
          {items.length} task{items.length === 1 ? "" : "s"} · by due date
        </span>
        <span className="ml-auto flex flex-wrap gap-2">
          <Button size="sm" onClick={() => setDaily(true)}>
            <Icon icon={ClipboardList} size={14} />
            Daily entry
          </Button>
          <Button size="sm" variant="ghost" onClick={exportCsv} disabled={!items.length}>
            <Icon icon={Download} size={14} />
            CSV
          </Button>
          <Button size="sm" variant="ghost" onClick={() => window.print()} disabled={!items.length}>
            <Icon icon={Printer} size={14} />
            Print
          </Button>
        </span>
      </div>

      <div className="print-area">
        <div className="mb-3 hidden print:block">
          <h2 className="text-lg font-medium">Factory tasks – {formatDate(data.today)}</h2>
          <p className="text-xs text-slate-600">{filterText}</p>
        </div>
        {items.length ? (
          <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white" data-testid="factory-tasks">
            {items.map((i) => {
              const due = dueText(i);
              const [chip, chipCls] = STATUS_CHIP[i.status];
              const t = i.task;
              return (
                <li key={`${i.projectId}-${t.id}`} className="grid grid-cols-1 gap-x-4 gap-y-2 px-4 py-3 break-inside-avoid md:grid-cols-[7rem_minmax(0,1.6fr)_minmax(0,1fr)_auto] md:items-center">
                  <div className="text-sm">
                    <span className={`block ${due.tone}`}>{due.text}</span>
                    {i.due && i.status !== "completed" ? <span className="block text-xs text-slate-500">{formatDate(i.due)}</span> : null}
                  </div>
                  <button type="button" onClick={() => setDialog({ kind: "history", item: i })} className="min-w-0 text-left">
                    <span className="flex flex-wrap items-center gap-2">
                      <span className="font-medium text-slate-900 hover:underline">{t.name}</span>
                      <span className={`inline-flex h-5 items-center rounded-md px-1.5 text-[11px] font-medium ${chipCls}`}>{chip}</span>
                      {i.behind && i.status !== "completed" && i.status !== "blocked" ? <span className="inline-flex h-5 items-center rounded-md bg-red-50 px-1.5 text-[11px] font-medium text-red-800">Behind</span> : null}
                      {i.locked ? (
                        <span className="inline-flex h-5 items-center gap-1 rounded-md bg-slate-100 px-1.5 text-[11px] text-slate-600" title={i.locked}>
                          <Icon icon={Lock} size={11} />
                          On hold
                        </span>
                      ) : null}
                    </span>
                    <span className="block truncate text-xs text-slate-500">
                      <span className="ref-code">{i.code}</span> · {i.projectName} · {PROCESS_LABELS[i.process]}
                    </span>
                    {t.blocked ? <span className="block text-xs text-red-700">Blocked: {t.blocked.reason}</span> : null}
                  </button>
                  <div className="min-w-0 text-xs text-slate-600">
                    {i.missingTotal ? (
                      <span className="text-amber-800">No total set – progress can&apos;t be posted</span>
                    ) : (
                      <>
                        <div className="flex items-center gap-2">
                          <ProgressBar pct={i.pct ?? 0} tone={i.behind && i.status !== "completed" ? "red" : undefined} className="max-w-40" />
                          <span className="shrink-0 tabular-nums text-slate-800">{i.pct === null ? "–" : `${Math.round(i.pct)}%`}</span>
                        </div>
                        <span className="tabular-nums">{t.measure === "percent" ? `${num(t.completed)}%` : `${num(t.completed)} / ${num(t.total)} ${t.unit}`}</span>
                      </>
                    )}
                    <span className="block">
                      <Icon icon={UserRound} size={11} className="mr-1 inline text-slate-400" />
                      {userName(t.assignedTo) || "Unassigned"}
                      {i.lastUpdate ? ` · updated ${formatDate(i.lastUpdate.date)}` : ""}
                    </span>
                  </div>
                  <div className="flex items-center gap-1 print:hidden">
                    {i.missingTotal ? (
                      <Button size="sm" onClick={() => setDialog({ kind: "total", item: i })}>
                        Set total
                      </Button>
                    ) : !i.locked && i.status !== "completed" && i.status !== "blocked" ? (
                      <Button size="sm" variant="primary" onClick={() => setDialog({ kind: "update", item: i })}>
                        <Icon icon={Plus} size={14} />
                        Update
                      </Button>
                    ) : i.status === "blocked" && !i.locked ? (
                      <Button size="sm" onClick={() => setDialog({ kind: "block", item: i })}>
                        <Icon icon={Ban} size={14} />
                        Unblock
                      </Button>
                    ) : i.status === "completed" ? (
                      <span className="inline-flex items-center gap-1 px-2 text-xs text-emerald-800">
                        <Icon icon={CheckCheck} size={14} />
                        Done
                      </span>
                    ) : (
                      <Button size="sm" variant="ghost" onClick={() => setDialog({ kind: "history", item: i })}>
                        <Icon icon={History} size={14} />
                        History
                      </Button>
                    )}
                    <OptionsMenu label={`More for ${t.name}`} items={actions(i)} />
                  </div>
                </li>
              );
            })}
          </ul>
        ) : (
          <EmptyState title={data.items.length ? "No tasks match these filters." : "No factory tasks on open projects."} />
        )}
      </div>

      {dialog?.kind === "update" || dialog?.kind === "complete" ? (
        <UpdateDialog projectId={dialog.item.projectId} task={dialog.item.task} prefillRemaining={dialog.kind === "complete"} onClose={() => setDialog(null)} />
      ) : null}
      {dialog?.kind === "block" ? <BlockDialog item={dialog.item} onClose={() => setDialog(null)} /> : null}
      {dialog?.kind === "assign" ? <AssignDialog item={dialog.item} onClose={() => setDialog(null)} /> : null}
      {dialog?.kind === "total" ? <TotalDialog item={dialog.item} onClose={() => setDialog(null)} /> : null}
      {dialog?.kind === "history" ? <HistoryDrawer item={dialog.item} onClose={() => setDialog(null)} /> : null}
      {daily ? <DailyEntry items={items} onClose={() => setDaily(false)} /> : null}
    </div>
  );
}
