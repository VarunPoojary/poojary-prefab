"use client";

import { Copy, Link2 } from "lucide-react";
import { useState } from "react";
import { ErrorList, LoadingRows, useUserName } from "@/components/crm/ui";
import { useToast } from "@/components/Providers";
import { issuesOf } from "@/components/sitework/bits";
import { Button, Card, Checkbox, Select, TextField } from "@/components/ui/fields";
import { Icon } from "@/components/ui/icons";
import { Modal } from "@/components/ui/overlays";
import { formatDate, formatDateTime } from "@/lib/format";
import type { Project } from "@/lib/projects/types";
import type { ProgressReport } from "@/lib/reports";
import { shareRepo, type NewShareLink, type ShareLink } from "@/lib/share";
import { useShareAction, useShareLinks } from "@/lib/share/hooks";
import { DEFAULT_DAYS, EXPIRY_DAYS, linkIssues, linkStatus, MIN_PASSWORD, sharePath } from "@/lib/share/rules";

const BADGES = { active: ["Works", "bg-emerald-100 text-emerald-800"], expired: ["Expired", "bg-slate-100 text-slate-600"], revoked: ["Stopped", "bg-slate-100 text-slate-600"] } as const;
const shows = (l: ShareLink) => ["progress", l.options.drawings && "drawings", l.options.photos && "photos", l.options.snags && "snags"].filter(Boolean).join(", ");

/** Links given to clients. Admin and the project manager only. */
export function ShareLinks({ p, reports, onNew }: { p: Project; reports: ProgressReport[]; onNew: () => void }) {
  const { data, isPending, error, refetch } = useShareLinks(p.id);
  const [now] = useState(() => Date.now());
  const [stopping, setStopping] = useState<ShareLink | null>(null);
  const userName = useUserName();
  const nameOf = (l: ShareLink) => {
    if (l.kind === "project") return "Live progress";
    const report = reports.find((r) => r.id === l.targetId);
    return report ? `Report ${report.number}` : "Deleted report";
  };
  return (
    <Card
      title="Client links"
      description={`A page the client opens without a login. ${shareRepo.localOnly ? "In this demo a link opens only in the browser that made it." : "Anyone who has the link can open it, so set a password for drawings."}`}
      actions={
        <Button onClick={onNew}>
          <Icon icon={Link2} />
          New client link
        </Button>
      }
    >
      {error ? (
        <div className="space-y-3">
          <ErrorList issues={[error.message]} />
          <Button onClick={() => void refetch()}>Retry</Button>
        </div>
      ) : isPending ? (
        <LoadingRows rows={2} />
      ) : data.length ? (
        <ul className="divide-y divide-slate-100">
          {data.map((l) => {
            const status = linkStatus(l, now);
            // A link to a deleted report no longer opens.
            const ended = status === "active" && l.kind === "report" && !reports.some((r) => r.id === l.targetId);
            const [text, colour] = ended ? (["Does not open", BADGES.revoked[1]] as const) : BADGES[status];
            return (
              <li key={l.id} className="flex items-start gap-3 py-3 text-sm" data-testid="share-row">
                <div className="min-w-0 flex-1">
                  <p className="break-words font-medium text-slate-900">
                    {l.label || nameOf(l)} <span className={`ml-1 inline-flex rounded-lg px-2 py-0.5 text-[11px] font-semibold ${colour}`}>{text}</span>
                  </p>
                  <p className="text-slate-600">
                    {l.kind === "project" ? `Live: ${shows(l)}` : l.label ? nameOf(l) : "This PDF only"}
                    {l.hasPassword ? ", with password" : ""}
                  </p>
                  <p className="text-xs text-slate-500">
                    {ended ? "Report deleted" : status === "revoked" ? `Stopped ${formatDate(l.revokedAt)}` : `${status === "expired" ? "Expired" : "Works until"} ${formatDate(l.expiresAt)}`}
                    {`, made by ${userName(l.createdBy)}, `}
                    {l.views ? `opened ${l.views} ${l.views === 1 ? "time" : "times"}, last ${formatDateTime(l.lastViewedAt!)}` : "not opened yet"}
                  </p>
                </div>
                {status === "active" && !ended ? (
                  <Button size="sm" onClick={() => setStopping(l)}>
                    Stop
                  </Button>
                ) : null}
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="text-sm text-slate-500">No client links yet.</p>
      )}
      {stopping ? <StopDialog link={stopping} name={stopping.label || nameOf(stopping)} onClose={() => setStopping(null)} /> : null}
    </Card>
  );
}

function StopDialog({ link, name, onClose }: { link: ShareLink; name: string; onClose: () => void }) {
  const toast = useToast();
  const run = useShareAction(link.projectId, () => shareRepo.revoke(link.projectId, link.id));
  return (
    <Modal
      open
      onClose={onClose}
      title="Stop client link"
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button
            variant="primary"
            disabled={run.isPending}
            onClick={() =>
              run.mutate(undefined, {
                onSuccess: () => {
                  toast("Link stopped");
                  onClose();
                },
              })
            }
          >
            Stop link
          </Button>
        </>
      }
    >
      <div className="space-y-3 text-sm text-slate-700">
        <p>
          {name}: the page stops opening at once, and the link can&apos;t be switched on again. Files the client saved stay with them.
        </p>
        <ErrorList issues={run.error ? issuesOf(run.error) : []} />
      </div>
    </Modal>
  );
}

/** Makes a link to the live progress page, or to one report. */
export function ShareDialog({ p, report, onClose }: { p: Project; report: ProgressReport | null; onClose: () => void }) {
  const [input, setInput] = useState<NewShareLink>({
    kind: report ? "report" : "project", targetId: report?.id ?? null, label: "", days: DEFAULT_DAYS, password: "", options: { drawings: !report, photos: !report, snags: false },
  });
  const [tried, setTried] = useState(false);
  const [url, setUrl] = useState<string | null>(null);
  const create = useShareAction(p.id, (x: NewShareLink) => shareRepo.create(p.id, x));
  const set = (change: Partial<NewShareLink>) => setInput({ ...input, ...change });
  const option = (key: keyof NewShareLink["options"], label: string) => <Checkbox checked={input.options[key]} onChange={(on) => set({ options: { ...input.options, [key]: on } })} label={label} />;
  const issues = linkIssues(input);
  if (url) return <LinkReady url={url} project={p.name} report={report} password={!!input.password} onClose={onClose} />;
  return (
    <Modal
      open
      onClose={onClose}
      title={report ? `Client link to report ${report.number}` : "Client link to live progress"}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button
            variant="primary"
            disabled={create.isPending}
            onClick={() => {
              setTried(true);
              if (!issues.length) create.mutate(input, { onSuccess: ({ token }) => setUrl(`${window.location.origin}${sharePath(token)}`) });
            }}
          >
            Make link
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {report ? (
          <p className="text-sm text-slate-600">The client can open and save this PDF only.</p>
        ) : (
          <div>
            <p className="text-sm text-slate-600">The page follows the project: overall and stage progress, planned completion, steel and sheeting. Never money, notes or names of people. Also show:</p>
            <div className="mt-2 flex flex-col gap-2">
              {option("drawings", "Approved drawings")}
              {option("photos", "Progress photos, without captions")}
              {option("snags", "Open snags, with photos of snags and site receipts")}
            </div>
          </div>
        )}
        <TextField label="For (optional)" value={input.label} onChange={(label) => set({ label })} placeholder="Client's site office" hint="Only your team sees this." />
        <Select label="Works for" value={String(input.days)} onChange={(d) => set({ days: Number(d) })} options={EXPIRY_DAYS.map((d) => ({ value: String(d), label: `${d} days` }))} />
        <TextField label="Password (optional)" value={input.password} onChange={(password) => set({ password })} hint={`At least ${MIN_PASSWORD} characters. Tell it to the client separately; it can't be shown again.`} />
        <ErrorList issues={[...(tried ? issues : []), ...(create.error ? issuesOf(create.error) : [])]} />
      </div>
    </Modal>
  );
}

function LinkReady({ url, project, report, password, onClose }: { url: string; project: string; report: ProgressReport | null; password: boolean; onClose: () => void }) {
  const toast = useToast();
  const copy = () =>
    void navigator.clipboard.writeText(url).then(
      () => toast("Link copied"),
      () => toast("Could not copy. Select the link and copy it.", "error"),
    );
  const text = `${report ? `Progress report ${report.number}` : "Progress"} of ${project}: ${url}`;
  return (
    <Modal
      open
      onClose={onClose}
      title="Link is ready"
      footer={
        <>
          <Button onClick={onClose}>Done</Button>
          <Button variant="primary" onClick={copy}>
            <Icon icon={Copy} />
            Copy link
          </Button>
        </>
      }
    >
      <div className="space-y-3 text-sm text-slate-700">
        <p>Copy it now. For safety the link is not kept, so it can&apos;t be shown again.</p>
        <input readOnly aria-label="Client link" value={url} onFocus={(e) => e.target.select()} className="h-10 w-full rounded-lg border border-slate-300 bg-slate-50 px-3 text-sm text-slate-900" />
        {shareRepo.localOnly ? (
          <p>This demo link opens only in this browser.</p>
        ) : (
          <a href={`https://wa.me/?text=${encodeURIComponent(text)}`} target="_blank" rel="noreferrer" className="inline-flex font-medium text-red-700 hover:underline">
            Send with WhatsApp
          </a>
        )}
        {password ? <p>Send the password in another message or by phone.</p> : null}
      </div>
    </Modal>
  );
}
