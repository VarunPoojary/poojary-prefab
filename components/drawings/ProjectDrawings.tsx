"use client";

import { ChevronDown, ChevronUp, TriangleAlert, Upload } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { EmptyState, LoadingRows, useUserName } from "@/components/crm/ui";
import { FileLink } from "@/components/files/Files";
import { UploadDialog, useCanUploadDocuments, useUploadTypes } from "@/components/projects/Documents";
import { Button, Card } from "@/components/ui/fields";
import { Icon } from "@/components/ui/icons";
import type { Drawing, DrawingRevision } from "@/lib/drawings";
import { useDrawings } from "@/lib/drawings/hooks";
import { isApproved } from "@/lib/drawings/rules";
import { formatBytes, formatDate } from "@/lib/format";
import type { Project } from "@/lib/projects/types";
import { useList } from "@/lib/settings/hooks";
import { ApprovalBadge, ApprovalDialog, drawingHref } from "./bits";

const linkButton = "inline-flex h-8 shrink-0 items-center justify-center rounded-lg px-2.5 text-xs font-medium transition-colors";

function RevisionRow({ projectId, r, canApprove, onApprove }: { projectId: string; r: DrawingRevision; canApprove: boolean; onApprove: () => void }) {
  const userName = useUserName();
  return (
    <li className="flex flex-wrap items-center justify-between gap-2 py-2" data-testid="revision-row">
      <span className="min-w-0 text-sm">
        <span className="flex flex-wrap items-center gap-2">
          <span className="font-medium text-slate-900">{r.label}</span>
          <ApprovalBadge status={r.status} />
        </span>
        <FileLink file={{ fileId: r.fileId, name: r.fileName }} className="max-w-full text-xs" />
        <span className="block text-xs text-slate-500">
          {formatBytes(r.size)} · uploaded {formatDate(r.uploadedAt.slice(0, 10))} by {userName(r.uploadedBy)}
          {isApproved(r.status) && r.decidedAt && r.decidedBy ? ` · approved ${formatDate(r.decidedAt.slice(0, 10))} by ${userName(r.decidedBy)}` : ""}
        </span>
      </span>
      <span className="flex gap-1">
        {canApprove && r.status !== "superseded" ? (
          <Button size="sm" variant="ghost" onClick={onApprove}>
            {isApproved(r.status) ? "Change approval" : "Approve"}
          </Button>
        ) : null}
        {r.opens ? (
          <Link href={drawingHref(projectId, r.docId)} className={`${linkButton} text-slate-700 hover:bg-slate-100`}>
            Open
          </Link>
        ) : null}
      </span>
    </li>
  );
}

function DrawingRow({ projectId, d, canApprove, onUpload }: { projectId: string; d: Drawing; canApprove: boolean; onUpload: (() => void) | null }) {
  const [open, setOpen] = useState(false);
  const [approving, setApproving] = useState<DrawingRevision | null>(null);
  const latest = d.revisions[0];
  const use = d.current ?? latest;
  const newer = d.current && d.current.docId !== latest.docId ? latest : null;
  return (
    <li className="py-3 first:pt-0 last:pb-0" data-testid="drawing-row">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h4 className="flex flex-wrap items-center gap-2 text-sm font-medium text-slate-900">
            <span className="min-w-0 break-words">{d.title}</span>
            <span className="ref-code rounded-md bg-slate-100 px-1.5 text-xs text-slate-700">{use.label}</span>
            <ApprovalBadge status={use.status} />
          </h4>
          <p className="mt-0.5 text-xs text-slate-500">{d.current ? `Build from ${use.label}.` : "No approved revision yet. Check with the project manager before building from it."}</p>
          {newer ? (
            <p className="mt-1 inline-flex items-center gap-1.5 rounded-md bg-amber-50 px-2 py-1 text-xs text-amber-900">
              <Icon icon={TriangleAlert} size={14} />
              {newer.label} was uploaded on {formatDate(newer.uploadedAt.slice(0, 10))} but is not approved.
            </p>
          ) : null}
        </div>
        <div className="flex flex-wrap gap-1">
          {canApprove && !isApproved(latest.status) ? (
            <Button size="sm" onClick={() => setApproving(latest)}>
              Approve {latest.label}
            </Button>
          ) : null}
          {onUpload ? (
            <Button size="sm" variant="ghost" onClick={onUpload}>
              New revision
            </Button>
          ) : null}
          {use.opens ? (
            <Link href={drawingHref(projectId, use.docId)} className={`${linkButton} bg-red-900 text-white hover:bg-red-800`}>
              Open {use.label}
            </Link>
          ) : (
            <span className="inline-flex h-8 items-center px-2 text-xs text-slate-500">Download only</span>
          )}
        </div>
      </div>
      <button type="button" aria-expanded={open} onClick={() => setOpen((v) => !v)} className="mt-1 inline-flex h-8 items-center gap-1 text-xs font-medium text-slate-600 hover:text-slate-900">
        <Icon icon={open ? ChevronUp : ChevronDown} size={14} />
        {d.revisions.length === 1 ? "1 revision" : `${d.revisions.length} revisions`}
      </button>
      {open ? (
        <ul className="divide-y divide-slate-100 border-l-2 border-slate-200 pl-3">
          {d.revisions.map((r) => (
            <RevisionRow key={r.docId} projectId={projectId} r={r} canApprove={canApprove} onApprove={() => setApproving(r)} />
          ))}
        </ul>
      ) : null}
      {approving ? <ApprovalDialog projectId={projectId} drawing={d} revision={approving} onClose={() => setApproving(null)} /> : null}
    </li>
  );
}

/** Drawings tab: every drawing of the project by type, which revision to build from, and approvals. */
export function ProjectDrawings({ p }: { p: Project }) {
  const { data, isPending, error, refetch } = useDrawings(p.id);
  const types = useList("documentTypes");
  const uploadTypes = useUploadTypes(p).filter((t) => t.drawing);
  const canUpload = useCanUploadDocuments(p) && uploadTypes.length > 0;
  const [upload, setUpload] = useState<{ slot: string; replaces: string } | null>(null);

  if (error)
    return (
      <EmptyState title="Could not load the drawings">
        <p className="mb-3">{error.message}</p>
        <Button onClick={() => void refetch()}>Retry</Button>
      </EmptyState>
    );
  if (isPending) return <LoadingRows rows={4} />;

  const slots = [...new Set(data.drawings.map((d) => d.slot))];
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-slate-600">Build only from an approved revision. A newer upload does not replace it until Admin or the project manager approves it.</p>
        {canUpload ? (
          <Button variant="primary" onClick={() => setUpload({ slot: uploadTypes[0].value, replaces: "" })}>
            <Icon icon={Upload} />
            Upload drawing
          </Button>
        ) : null}
      </div>
      {slots.length ? (
        slots.map((slot) => (
          <Card key={slot} title={types.label(slot)}>
            <ul className="divide-y divide-slate-100">
              {data.drawings
                .filter((d) => d.slot === slot)
                .map((d) => (
                  <DrawingRow
                    key={d.id}
                    projectId={p.id}
                    d={d}
                    canApprove={data.access.canApprove}
                    onUpload={canUpload && uploadTypes.some((t) => t.value === slot) ? () => setUpload({ slot, replaces: d.id }) : null}
                  />
                ))}
            </ul>
          </Card>
        ))
      ) : (
        <EmptyState title="No drawings yet">
          <p>Upload a PDF, a photo or a CAD file. Drawings added under E. Documents appear here too.</p>
        </EmptyState>
      )}
      {upload ? <UploadDialog p={p} types={uploadTypes} initialType={upload.slot} newVersionOf={upload.replaces} suggestFirst onClose={() => setUpload(null)} /> : null}
    </div>
  );
}
