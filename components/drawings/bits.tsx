"use client";

import { ExternalLink } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { ErrorList } from "@/components/crm/ui";
import { useToast } from "@/components/Providers";
import { Button, Select } from "@/components/ui/fields";
import { Icon } from "@/components/ui/icons";
import { Modal } from "@/components/ui/overlays";
import type { Approval, Drawing, DrawingRevision, RevisionStatus } from "@/lib/drawings";
import { useSetApproval } from "@/lib/drawings/hooks";
import { APPROVALS, isApproved, STATUS_LABELS, titleOf } from "@/lib/drawings/rules";

const TONES: Record<RevisionStatus, string> = {
  fabrication: "bg-emerald-100 text-emerald-800",
  erection: "bg-emerald-100 text-emerald-800",
  draft: "bg-amber-100 text-amber-800",
  unrecorded: "bg-slate-100 text-slate-700",
  superseded: "bg-slate-100 text-slate-500",
};

export const ApprovalBadge = ({ status }: { status: RevisionStatus }) => (
  <span className={`inline-flex shrink-0 items-center rounded-md px-1.5 py-0.5 text-xs font-medium ${TONES[status]}`} data-testid="approval">
    {STATUS_LABELS[status]}
  </span>
);

export const drawingHref = (projectId: string, docId: string) => `/projects/${projectId}/drawings/${docId}`;

/** Under a document in E. Documents and Design: its approval, a link to the viewer, and which revision to build from. */
export function ApprovalNote({ projectId, revision, current }: { projectId: string; revision: DrawingRevision; current: DrawingRevision | null }) {
  return (
    <span className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
      <ApprovalBadge status={revision.status} />
      {revision.opens ? (
        <Link href={drawingHref(projectId, revision.docId)} className="inline-flex items-center gap-1 font-medium text-red-700 hover:underline">
          <Icon icon={ExternalLink} size={12} />
          Open drawing
        </Link>
      ) : null}
      {current && current.docId !== revision.docId ? (
        <span className="text-slate-600">
          Build from{" "}
          <Link href={drawingHref(projectId, current.docId)} className="font-medium text-red-700 hover:underline">
            {current.label}
          </Link>
        </span>
      ) : null}
    </span>
  );
}

const issuesOf = (e: unknown) => (e && typeof e === "object" && "issues" in e ? (e as { issues: string[] }).issues : [e instanceof Error ? e.message : String(e)]);

/** Admin and the project manager: approve a revision, change what it is approved for, or withdraw the approval. */
export function ApprovalDialog({ projectId, drawing, revision, onClose }: { projectId: string; drawing: Drawing; revision: DrawingRevision; onClose: () => void }) {
  const toast = useToast();
  const set = useSetApproval(projectId);
  const approved = isApproved(revision.status);
  const [approval, setApproval] = useState<Approval>(isApproved(revision.status) ? revision.status : "erection");
  const [issues, setIssues] = useState<string[]>([]);
  const save = (value: Approval | null) =>
    set.mutate(
      { docId: revision.docId, approval: value },
      {
        onSuccess: () => {
          toast(value ? `${revision.label} approved for ${value}` : `Approval of ${revision.label} withdrawn`);
          onClose();
        },
        onError: (e) => setIssues(issuesOf(e)),
      },
    );
  const replaced = drawing.current && drawing.current.docId !== revision.docId ? drawing.current.label : null;
  return (
    <Modal
      open
      onClose={onClose}
      title={`${approved ? "Change approval" : "Approve"} · ${titleOf(revision.fileName)} (${revision.label})`}
      footer={
        <>
          {approved ? (
            <Button variant="danger" disabled={set.isPending} onClick={() => save(null)}>
              Withdraw approval
            </Button>
          ) : null}
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" disabled={set.isPending || approval === revision.status} onClick={() => save(approval)}>
            {approved ? "Save" : "Approve"}
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        <Select label="Approval" value={approval} onChange={setApproval} options={APPROVALS} />
        <p className="text-sm text-slate-600">
          {replaced ? `The team will build from ${revision.label} instead of ${replaced}.` : `The team will build from ${revision.label}.`} The project manager and site engineers are notified.
        </p>
        <ErrorList issues={issues} />
      </div>
    </Modal>
  );
}
