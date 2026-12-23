"use client";

import { Plus } from "lucide-react";
import { useState } from "react";
import { ErrorList } from "@/components/crm/ui";
import { useToast } from "@/components/Providers";
import { Button, Card, move, RowActions, TextField } from "@/components/ui/fields";
import { Icon } from "@/components/ui/icons";
import type { ChecklistTemplate } from "@/lib/quality/types";
import { useSaveChecklists } from "@/lib/settings/hooks";

const input = "h-9 min-w-0 flex-1 rounded-lg border border-slate-300 bg-white px-2.5 text-sm outline-none focus:border-red-600 focus:ring-2 focus:ring-red-100";

/** Questions of the site checklists. Checklists already started keep theirs. */
export function ChecklistsEditor({ initial }: { initial: ChecklistTemplate[] }) {
  const toast = useToast();
  const save = useSaveChecklists();
  // A row needs an identity of its own: new checklists have no key yet, and questions can be moved.
  const [rows, setRows] = useState(() => initial.map((t) => ({ ...t, id: t.key })));
  const [issues, setIssues] = useState<string[]>([]);
  const set = (id: string, patch: Partial<ChecklistTemplate>) => setRows((all) => all.map((t) => (t.id === id ? { ...t, ...patch } : t)));
  const plain = rows.map(({ key, name, questions }) => ({ key, name, questions }));
  const dirty = JSON.stringify(plain) !== JSON.stringify(initial);
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="max-w-2xl text-sm text-slate-600">Tolerances and torque values belong in the project&apos;s drawings and method statement. A checklist that you remove no longer holds up the handover of any project.</p>
        <Button onClick={() => setRows([...rows, { id: crypto.randomUUID(), key: "", name: "", questions: [""] }])}>
          <Icon icon={Plus} size={14} />
          Add checklist
        </Button>
      </div>
      <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-2">
        {rows.map((t) => (
          <Card key={t.id}>
            <div className="space-y-3" data-testid="checklist-template">
              <div className="flex items-end gap-2">
                <TextField className="min-w-0 flex-1" label="Checklist" value={t.name} onChange={(name) => set(t.id, { name })} />
                <Button variant="danger" aria-label={`Remove ${t.name || "checklist"}`} onClick={() => setRows(rows.filter((x) => x.id !== t.id))}>
                  Remove
                </Button>
              </div>
              <ol className="space-y-1.5">
                {t.questions.map((q, i) => (
                  <li key={i} className="flex items-center gap-1">
                    <input aria-label={`${t.name || "New checklist"}, question ${i + 1}`} value={q} title={q} maxLength={300} onChange={(e) => set(t.id, { questions: t.questions.map((x, j) => (j === i ? e.target.value : x)) })} className={input} />
                    <RowActions index={i} count={t.questions.length} onMove={(from, to) => {
                        const questions = [...t.questions];
                        move(questions, from, to);
                        set(t.id, { questions });
                      }} onRemove={() => set(t.id, { questions: t.questions.filter((_, j) => j !== i) })} />
                  </li>
                ))}
              </ol>
              <Button size="sm" onClick={() => set(t.id, { questions: [...t.questions, ""] })}>
                <Icon icon={Plus} size={14} />
                Add question
              </Button>
            </div>
          </Card>
        ))}
      </div>
      {dirty || issues.length ? (
        <div className="sticky bottom-0 space-y-2 border-t border-slate-200 bg-slate-50 py-3">
          <ErrorList issues={issues} />
          <div className="flex gap-2">
            <Button
              variant="primary"
              disabled={save.isPending || !dirty}
              onClick={() => save.mutate(plain, { onSuccess: () => toast("Checklists saved"), onError: (e) => setIssues("issues" in e && Array.isArray(e.issues) ? e.issues : [e.message]) })}
            >
              Save checklists
            </Button>
            <Button
              onClick={() => {
                setRows(initial.map((t) => ({ ...t, id: t.key })));
                setIssues([]);
              }}
            >
              Undo
            </Button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
