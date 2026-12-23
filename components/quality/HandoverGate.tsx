"use client";

import { CircleCheck, Lock, LockOpen } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { ErrorList, useUserName } from "@/components/crm/ui";
import { Button, Card, TextArea, Toggle } from "@/components/ui/fields";
import { Icon } from "@/components/ui/icons";
import { formatDate } from "@/lib/format";
import { qualityRepo, type Blocker, type ProjectQuality } from "@/lib/quality";
import { useQuality, useQualityAction } from "@/lib/quality/hooks";
import { issuesOf } from "./bits";

const Blockers = ({ list }: { list: Blocker[] }) => (
  <ul className="list-disc space-y-1 pl-5" data-testid="blockers">
    {list.map((b) => (
      <li key={b.id} className="break-words">
        {b.text}
      </li>
    ))}
  </ul>
);

/** Quality tab, Handover: what is still open, and the admin's switch, required checklists and override. */
export function HandoverGate({ data }: { data: ProjectQuality }) {
  const { gate, templates, access, site } = data;
  const userName = useUserName();
  const action = useQualityAction(site.projectId);
  const [issues, setIssues] = useState<string[]>([]);
  const [allowing, setAllowing] = useState(false);
  const [reason, setReason] = useState("");
  const run = (change: () => Promise<unknown>, after?: () => void) => {
    setIssues([]);
    action.mutate(change, { onSuccess: after, onError: (e) => setIssues(issuesOf(e)) });
  };
  const save = (on: boolean, required: string[]) => run(() => qualityRepo.setGate(site.projectId, { on, required }));
  const covered = gate.blockers.length - gate.blocking.length;
  return (
    <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-2">
      <Card title="Ready for handover?">
        <div className="space-y-3 text-sm text-slate-700">
          {!gate.on ? (
            <p>The quality gate is off for this project, so snags and checklists do not hold up the handover.</p>
          ) : gate.blocking.length ? (
            <p className="flex items-center gap-2 font-medium text-red-800">
              <Icon icon={Lock} />
              Handover is blocked
            </p>
          ) : (
            <p className="flex items-center gap-2 font-medium text-emerald-800">
              <Icon icon={covered ? LockOpen : CircleCheck} />
              {covered ? "Handover is allowed by an admin" : "Nothing is holding up the handover"}
            </p>
          )}
          {gate.blockers.length ? (
            <>
              {gate.on ? null : <p>Still open:</p>}
              <Blockers list={gate.on && gate.blocking.length ? gate.blocking : gate.blockers} />
            </>
          ) : null}
          {gate.on && gate.override ? (
            <div className="rounded-lg bg-amber-50 px-3 py-2 text-amber-900">
              <p>
                {userName(gate.override.by)} allowed the handover on {formatDate(gate.override.at)}: {gate.override.reason}
              </p>
              <p className="text-xs">This covers only what was open then.</p>
            </div>
          ) : null}
          {access.canGate && gate.on ? (
            allowing ? (
              <form
                className="space-y-3"
                onSubmit={(e) => {
                  e.preventDefault();
                  run(() => qualityRepo.overrideGate(site.projectId, reason), () => {
                    setAllowing(false);
                    setReason("");
                  });
                }}
              >
                <TextArea label="Reason for allowing it" required rows={2} value={reason} onChange={setReason} />
                <div className="flex flex-wrap gap-2">
                  <Button type="submit" variant="primary" disabled={action.isPending || !reason.trim()}>
                    Allow handover
                  </Button>
                  <Button onClick={() => setAllowing(false)}>Cancel</Button>
                </div>
              </form>
            ) : (
              <div className="flex flex-wrap gap-2">
                {gate.blocking.length ? <Button onClick={() => setAllowing(true)}>Allow handover anyway</Button> : null}
                {gate.override ? (
                  <Button disabled={action.isPending} onClick={() => run(() => qualityRepo.overrideGate(site.projectId, null))}>
                    Withdraw permission
                  </Button>
                ) : null}
              </div>
            )
          ) : null}
          <ErrorList issues={issues} />
        </div>
      </Card>
      <Card title="Quality gate" description={access.canGate ? "Only admins can change this." : "Set by an admin."}>
        <div className="space-y-4">
          <fieldset disabled={!access.canGate || action.isPending} className="space-y-4 disabled:opacity-60">
            <Toggle
              checked={gate.on}
              onChange={(on) => save(on, gate.required)}
              label="Block the handover until quality is clear"
              hint="No progress on Handover tasks and no Completed status while a high-priority snag is open or a required checklist has not passed."
            />
            <div className="space-y-2">
              <p className="text-sm font-medium text-slate-800">Required checklists</p>
              {templates.map((t) => (
                <label key={t.key} className="flex min-h-8 cursor-pointer items-center gap-2 text-sm text-slate-700">
                  <input
                    type="checkbox"
                    className="h-4 w-4 accent-red-700"
                    checked={gate.required.includes(t.key)}
                    onChange={(e) => save(gate.on, e.target.checked ? [...gate.required, t.key] : gate.required.filter((k) => k !== t.key))}
                  />
                  {t.name}
                </label>
              ))}
            </div>
          </fieldset>
        </div>
      </Card>
    </div>
  );
}

/** On the Progress tab's Handover stage: why progress cannot be posted now. */
export function HandoverBlocked({ projectId }: { projectId: string }) {
  const { data } = useQuality(projectId);
  const blocking = data?.gate.blocking ?? [];
  if (!blocking.length) return null;
  return (
    <div className="mx-4 mb-3 space-y-1 rounded-lg bg-red-50 px-3 py-2 text-xs text-red-800" data-testid="handover-blocked">
      <p className="flex flex-wrap items-center justify-between gap-2 font-medium">
        Blocked by the quality gate
        <Link href={`/projects/${projectId}/quality?view=handover`} className="underline underline-offset-2">
          Open Quality
        </Link>
      </p>
      <Blockers list={blocking} />
    </div>
  );
}
