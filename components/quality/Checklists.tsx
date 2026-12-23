"use client";

import { ArrowLeft, Download, Plus } from "lucide-react";
import { useMemo, useState } from "react";
import { EmptyState, ErrorList, useUserName } from "@/components/crm/ui";
import { useToast } from "@/components/Providers";
import { PlaceField } from "@/components/site/PlaceField";
import { Button, Card, Select, TextField } from "@/components/ui/fields";
import { Icon } from "@/components/ui/icons";
import { Modal } from "@/components/ui/overlays";
import { useAuth } from "@/lib/auth/AuthProvider";
import { buildGrid } from "@/lib/building/grid";
import { placeLabel, type Place } from "@/lib/building/place";
import { formatDate, formatDateTime } from "@/lib/format";
import type { Project } from "@/lib/projects/types";
import { qualityRepo, type Answer, type ChecklistRow, type ChecklistView, type ProjectQuality } from "@/lib/quality";
import { useAnswer, useQualityAction } from "@/lib/quality/hooks";
import { ANSWERS } from "@/lib/quality/rules";
import { issuesOf } from "./bits";
import { NewSnagDialog } from "./NewSnagDialog";

function Result({ c }: { c: ChecklistView }) {
  const [text, tone] = c.notOk
    ? [`${c.notOk} not OK`, "bg-red-100 text-red-800"]
    : c.passed
      ? ["Passed", "bg-emerald-100 text-emerald-800"]
      : c.answered
        ? ["In progress", "bg-sky-100 text-sky-800"]
        : ["Not started", "bg-slate-100 text-slate-700"];
  return <span className={`inline-flex h-6 shrink-0 items-center whitespace-nowrap rounded-md px-2 text-xs font-medium ${tone}`}>{text}</span>;
}

export function ChecklistsList({ data, onOpen }: { data: ProjectQuality; onOpen: (id: string) => void }) {
  const userName = useUserName();
  const [starting, setStarting] = useState(false);
  return (
    <>
      {data.access.canWrite ? (
        <div className="flex justify-end">
          <Button variant="primary" onClick={() => setStarting(true)}>
            <Icon icon={Plus} />
            Start checklist
          </Button>
        </div>
      ) : null}
      {data.checklists.length ? (
        <Card>
          <ul className="-my-3 divide-y divide-slate-100">
            {data.checklists.map((c) => (
              <li key={c.id}>
                <button type="button" onClick={() => onOpen(c.id)} className="flex w-full items-start justify-between gap-3 py-3 text-left text-sm hover:bg-slate-50" data-testid="checklist-row">
                  <span className="min-w-0">
                    <span className="block font-medium text-slate-900">{c.name}</span>
                    <span className="block text-xs text-slate-500">
                      {[c.place && placeLabel(c.place), `${c.answered} of ${c.rows.length} answered`, `${userName(c.createdBy)}, ${formatDate(c.createdAt)}`].filter(Boolean).join(" · ")}
                    </span>
                  </span>
                  <Result c={c} />
                </button>
              </li>
            ))}
          </ul>
        </Card>
      ) : (
        <EmptyState title="No checklists yet">
          <p>Start one for the whole building, or for each frame or bay.</p>
        </EmptyState>
      )}
      {starting ? <StartDialog data={data} onClose={() => setStarting(false)} onStarted={onOpen} /> : null}
    </>
  );
}

function StartDialog({ data, onClose, onStarted }: { data: ProjectQuality; onClose: () => void; onStarted: (id: string) => void }) {
  const { site, templates } = data;
  const action = useQualityAction(site.projectId);
  const grid = useMemo(() => site.grid && buildGrid(site.grid), [site.grid]);
  const [key, setKey] = useState(templates[0]?.key ?? "");
  const [place, setPlace] = useState<Place | null>(null);
  const [issues, setIssues] = useState<string[]>([]);
  return (
    <Modal
      open
      onClose={onClose}
      title="Start checklist"
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button
            variant="primary"
            disabled={action.isPending || !key}
            onClick={() =>
              action.mutate(() => qualityRepo.startChecklist(site.projectId, key, place), {
                onSuccess: (id) => onStarted(id as string),
                onError: (e) => setIssues(issuesOf(e)),
              })
            }
          >
            Start
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        {templates.length ? <Select label="Checklist" value={key} onChange={setKey} options={templates.map((t) => ({ value: t.key, label: t.name }))} /> : <p className="text-sm text-slate-600">Settings has no checklists. Ask an admin to add one.</p>}
        {grid ? <PlaceField grid={grid} value={place} onChange={setPlace} /> : null}
        <ErrorList issues={issues} />
      </div>
    </Modal>
  );
}

/** One checklist, filled in with one tap per question. Every answer is saved at once. */
export function ChecklistScreen({ c, data, p, onBack }: { c: ChecklistView; data: ProjectQuality; p: Project; onBack: () => void }) {
  const { user } = useAuth();
  const userName = useUserName();
  const toast = useToast();
  const { access, site } = data;
  const action = useQualityAction(site.projectId);
  const [question, setQuestion] = useState("");
  const [snagFor, setSnagFor] = useState<ChecklistRow | null>(null);
  const [printing, setPrinting] = useState(false);
  const failed = (e: Error) => toast(e.message, "error");

  async function download() {
    setPrinting(true);
    try {
      const { downloadChecklist } = await import("@/components/pdf/ChecklistDocument");
      await downloadChecklist({ c, project: { code: p.code, name: p.name, siteLocation: p.siteLocation }, userName });
    } catch (e) {
      failed(e as Error);
    } finally {
      setPrinting(false);
    }
  }
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <button type="button" onClick={onBack} className="mb-1 inline-flex h-8 items-center gap-1 text-sm text-slate-500 hover:text-slate-900">
            <Icon icon={ArrowLeft} size={14} />
            Checklists
          </button>
          <h2 className="flex flex-wrap items-center gap-2 text-lg font-medium text-slate-900">
            {c.name} <Result c={c} />
          </h2>
          <p className="text-sm text-slate-500" data-testid="checklist-count">
            {[c.place && placeLabel(c.place), `${c.answered} of ${c.rows.length} answered`, `started by ${userName(c.createdBy)}, ${formatDate(c.createdAt)}`].filter(Boolean).join(" · ")}
          </p>
        </div>
        <Button disabled={printing} onClick={() => void download()}>
          <Icon icon={Download} />
          {printing ? "Making PDF…" : "Download PDF"}
        </Button>
      </div>

      <Card>
        <ol className="-my-3 divide-y divide-slate-100">
          {c.rows.map((r, i) => (
            <Question key={r.questionId} r={r} number={i + 1} checklistId={c.id} projectId={site.projectId} canWrite={access.canWrite} onSnag={() => setSnagFor(r)} />
          ))}
        </ol>
      </Card>

      {access.canWrite ? (
        <div className="flex flex-wrap items-end justify-between gap-3">
          <form
            className="flex min-w-0 flex-1 items-end gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              action.mutate(() => qualityRepo.addQuestion(site.projectId, c.id, question), { onSuccess: () => setQuestion(""), onError: failed });
            }}
          >
            <TextField className="min-w-0 max-w-lg flex-1" label="Add a question to this checklist" value={question} onChange={setQuestion} />
            <Button type="submit" disabled={action.isPending || !question.trim()}>
              Add
            </Button>
          </form>
          {access.canManage || c.createdBy === user?.id ? (
            <Button variant="danger" disabled={action.isPending} onClick={() => window.confirm("Delete this checklist with its answers?") && action.mutate(() => qualityRepo.deleteChecklist(site.projectId, c.id), { onSuccess: onBack, onError: failed })}>
              Delete checklist
            </Button>
          ) : null}
        </div>
      ) : null}
      {snagFor ? (
        <NewSnagDialog
          data={data}
          title={`Not OK: ${snagFor.text}${snagFor.remark ? ` (${snagFor.remark})` : ""}`.slice(0, 160)}
          place={c.place}
          onClose={() => setSnagFor(null)}
          onSaved={() => toast("Snag raised")}
        />
      ) : null}
    </div>
  );
}

const TONES: Record<Answer, string> = { ok: "bg-emerald-700 text-white", not_ok: "bg-red-700 text-white", na: "bg-slate-600 text-white" };

function Question({ r, number, checklistId, projectId, canWrite, onSnag }: { r: ChecklistRow; number: number; checklistId: string; projectId: string; canWrite: boolean; onSnag: () => void }) {
  const userName = useUserName();
  const save = useAnswer(projectId);
  const [remark, setRemark] = useState(r.remark);
  const [writing, setWriting] = useState(false);
  // While it is being saved the tapped answer already shows.
  const result = save.isPending && save.variables.result !== undefined ? save.variables.result : r.result;
  const ids = { checklistId, questionId: r.questionId };
  const showRemark = canWrite && (writing || result === "not_ok" || !!r.remark);
  return (
    <li className="grid gap-2 py-3 text-sm sm:grid-cols-[minmax(0,1fr)_auto] sm:items-start sm:gap-x-4" data-testid="question">
      <div className="min-w-0">
        <p id={`q-${r.questionId}`} className="flex gap-2 text-slate-900">
          <span className="min-w-5 tabular-nums text-slate-500">{number}</span>
          <span className="min-w-0 break-words">{r.text}</span>
        </p>
        <p className="pl-7 text-xs text-slate-500">{r.by && r.at ? `${userName(r.by)}, ${formatDateTime(r.at)}` : null}</p>
      </div>
      <div role="group" aria-labelledby={`q-${r.questionId}`} className="ml-7 grid grid-cols-3 gap-1 rounded-lg bg-slate-100 p-1 sm:row-span-2 sm:ml-0">
        {ANSWERS.map((x) => (
          <button
            key={x.value}
            type="button"
            aria-pressed={result === x.value}
            disabled={!canWrite}
            onClick={() => save.mutate({ ...ids, result: result === x.value ? null : x.value })}
            className={`h-10 min-w-16 rounded-md px-3 font-medium disabled:cursor-default ${result === x.value ? TONES[x.value] : "text-slate-600 enabled:hover:bg-white"}`}
          >
            {x.label}
          </button>
        ))}
      </div>
      <div className="ml-7 space-y-2 sm:col-start-1">
        {showRemark ? (
          <input
            aria-label={`Remark on question ${number}`}
            value={remark}
            maxLength={500}
            placeholder="Remark"
            onChange={(e) => setRemark(e.target.value)}
            onBlur={() => remark.trim() !== r.remark && save.mutate({ ...ids, remark })}
            onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
            className="h-10 w-full max-w-lg rounded-lg border border-slate-300 bg-white px-3 text-sm outline-none focus:border-red-600 focus:ring-2 focus:ring-red-100"
          />
        ) : r.remark ? (
          <p className="break-words text-slate-700">{r.remark}</p>
        ) : null}
        {canWrite ? (
          <div className="flex gap-4 text-xs font-medium">
            {showRemark ? null : (
              <button type="button" className="min-h-6 text-slate-500 hover:text-slate-900" onClick={() => setWriting(true)}>
                Add remark
              </button>
            )}
            {result === "not_ok" ? (
              <button type="button" className="min-h-6 text-red-700 hover:underline" onClick={onSnag}>
                Raise a snag
              </button>
            ) : null}
          </div>
        ) : null}
        {save.error ? <ErrorList issues={issuesOf(save.error)} /> : null}
      </div>
    </li>
  );
}
