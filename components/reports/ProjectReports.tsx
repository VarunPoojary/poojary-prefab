"use client";

import { Download, FileText, Link2, Plus } from "lucide-react";
import { useState } from "react";
import { EmptyState, ErrorList, LoadingRows, useUserName } from "@/components/crm/ui";
import { useToast } from "@/components/Providers";
import { issuesOf } from "@/components/sitework/bits";
import { Button, Card } from "@/components/ui/fields";
import { Icon } from "@/components/ui/icons";
import { Modal, OptionsMenu } from "@/components/ui/overlays";
import { pctText } from "@/components/projects/bits";
import { openFile } from "@/lib/files";
import { formatBytes, formatDate } from "@/lib/format";
import type { Project } from "@/lib/projects/types";
import { reportRepo, type ProgressReport, type ProjectReports as Data } from "@/lib/reports";
import { useReportAction, useReports } from "@/lib/reports/hooks";
import { MakeReport } from "./MakeReport";
import { ShareDialog, ShareLinks } from "./ShareLinks";

const fileOf = (r: ProgressReport, p: Project) => ({ fileId: r.fileId, name: `${p.code} progress report ${r.number}.pdf` });

/** Reports tab: progress reports as PDF, and links that show clients the progress without a login. */
export function ProjectReports({ p }: { p: Project }) {
  const { data, isPending, error, refetch } = useReports(p.id);
  if (error)
    return (
      <EmptyState title="Could not load the reports">
        <p className="mb-3">{error.message}</p>
        <Button onClick={() => void refetch()}>Retry</Button>
      </EmptyState>
    );
  if (isPending) return <LoadingRows rows={3} />;
  return <Loaded data={data} p={p} />;
}

function Loaded({ data, p }: { data: Data; p: Project }) {
  const { reports, access } = data;
  const [making, setMaking] = useState(false);
  const [deleting, setDeleting] = useState<ProgressReport | null>(null);
  const [sharing, setSharing] = useState<{ report: ProgressReport | null } | null>(null);
  return (
    <div className="space-y-4">
      <Card
        title="Progress reports"
        description="A PDF for the client: stages, work done, marked drawings and photos. It never changes once it is made."
        actions={
          access.canMake ? (
            <Button variant="primary" onClick={() => setMaking(true)}>
              <Icon icon={Plus} />
              Make report
            </Button>
          ) : null
        }
      >
        {reports.length ? (
          <ul className="divide-y divide-slate-100">
            {reports.map((r) => (
              <ReportRow key={r.id} r={r} p={p} onShare={access.canShare ? () => setSharing({ report: r }) : undefined} onDelete={access.canShare ? () => setDeleting(r) : undefined} />
            ))}
          </ul>
        ) : (
          <p className="text-sm text-slate-500">No reports yet.{access.canMake ? "" : " Admin, the project manager and site engineers can make them."}</p>
        )}
      </Card>
      {access.canShare ? <ShareLinks p={p} reports={reports} onNew={() => setSharing({ report: null })} /> : null}

      {making ? <MakeReport p={p} number={data.nextNumber} onClose={() => setMaking(false)} /> : null}
      {sharing ? <ShareDialog p={p} report={sharing.report} onClose={() => setSharing(null)} /> : null}
      {deleting ? <DeleteReport r={deleting} p={p} onClose={() => setDeleting(null)} /> : null}
    </div>
  );
}

function ReportRow({ r, p, onShare, onDelete }: { r: ProgressReport; p: Project; onShare?: () => void; onDelete?: () => void }) {
  const toast = useToast();
  const userName = useUserName();
  const open = (view: boolean) => void openFile(fileOf(r, p), view).catch((e: Error) => toast(e.message, "error"));
  const menu = [
    { label: "Download", onSelect: () => open(false) },
    ...(onShare ? [{ label: "Make client link", onSelect: onShare }] : []),
    ...(onDelete ? [{ label: "Delete", onSelect: onDelete, danger: true }] : []),
  ];
  return (
    <li className="flex items-center gap-3 py-3" data-testid="report-row">
      <Icon icon={FileText} className="shrink-0 text-slate-500" />
      <button type="button" onClick={() => open(true)} className="min-w-0 flex-1 text-left text-sm">
        <span className="block font-medium text-slate-900 hover:underline">Report {r.number}</span>
        <span className="block text-slate-600">
          {formatDate(r.from)} to {formatDate(r.to)}, progress {pctText(r.percent)}
        </span>
        <span className="block text-xs text-slate-500">
          {userName(r.createdBy)}, {formatDate(r.createdAt)}, {formatBytes(r.size)}
        </span>
      </button>
      <span className="hidden gap-2 sm:flex">
        <Button size="sm" onClick={() => open(false)}>
          <Icon icon={Download} size={14} />
          Download
        </Button>
        {onShare ? (
          <Button size="sm" onClick={onShare}>
            <Icon icon={Link2} size={14} />
            Client link
          </Button>
        ) : null}
      </span>
      <OptionsMenu label={`Options for report ${r.number}`} items={menu} />
    </li>
  );
}

function DeleteReport({ r, p, onClose }: { r: ProgressReport; p: Project; onClose: () => void }) {
  const toast = useToast();
  const run = useReportAction();
  return (
    <Modal
      open
      onClose={onClose}
      title={`Delete report ${r.number}`}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button
            variant="primary"
            disabled={run.isPending}
            onClick={() =>
              run.mutate(() => reportRepo.remove(p.id, r.id), {
                onSuccess: () => {
                  toast(`Report ${r.number} deleted`);
                  onClose();
                },
              })
            }
          >
            Delete report
          </Button>
        </>
      }
    >
      <div className="space-y-3 text-sm text-slate-700">
        <p>The PDF is removed for good, and client links to it stop working. Its number is not used again.</p>
        <ErrorList issues={run.error ? issuesOf(run.error) : []} />
      </div>
    </Modal>
  );
}
