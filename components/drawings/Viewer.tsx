"use client";

import { ArrowLeft, ChevronLeft, ChevronRight, Download, LayoutList, Pencil, TriangleAlert, X } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { ErrorList } from "@/components/crm/ui";
import { useFileUrl } from "@/components/files/Files";
import { useToast } from "@/components/Providers";
import { Button, TextField } from "@/components/ui/fields";
import { Icon } from "@/components/ui/icons";
import { Modal } from "@/components/ui/overlays";
import type { DrawingSheet, OpenDrawing } from "@/lib/drawings";
import { useRenameSheet } from "@/lib/drawings/hooks";
import { isApproved, STATUS_LABELS, titleOf } from "@/lib/drawings/rules";
import { openFile } from "@/lib/files";
import { ApprovalBadge, ApprovalDialog, drawingHref } from "./bits";
import { openStoredPdf, type PDFDocumentProxy, type PDFPageProxy } from "./pdf";
import { SheetList, sheetTitle } from "./SheetList";
import { SheetView } from "./measure/SheetView";

const iconButton = "flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-slate-700 transition-colors hover:bg-slate-100 disabled:opacity-40";

/** One revision of a drawing, full screen. */
export function Viewer({ data, back }: { data: OpenDrawing; back: string }) {
  const { project, drawing, revision, sheets, access } = data;
  const router = useRouter();
  const params = useSearchParams();
  const toast = useToast();
  const [index, setIndex] = useState(() => Math.min(Math.max(Number(params.get("sheet")) || 1, 1), sheets.length) - 1);
  const [listOpen, setListOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  const [approving, setApproving] = useState(false);
  const isPdf = revision.opens === "pdf";
  const sheet = sheets[index];
  const { doc, page, failed, retry } = usePdfPage(isPdf ? revision.fileId : null, sheet.page);
  const imageUrl = useFileUrl(isPdf ? null : { fileId: revision.fileId, name: revision.fileName });
  const { current } = drawing;
  const usable = isApproved(revision.status);
  const newer = usable && drawing.revisions[0].docId !== revision.docId ? drawing.revisions[0] : null;

  function go(to: number) {
    if (to < 0 || to >= sheets.length) return;
    setIndex(to);
    setListOpen(false);
    // Keeps the address right for sharing and reloading.
    window.history.replaceState(null, "", `?sheet=${to + 1}`);
  }
  const at = (docId: string) => `${drawingHref(project.id, docId)}?sheet=${index + 1}`;

  const list = <SheetList sheets={sheets} active={index} doc={doc} imageUrl={imageUrl} onPick={go} />;
  return (
    <div className="fixed inset-0 z-30 flex flex-col bg-white" data-testid="viewer">
      <header className="flex items-center gap-1 border-b border-slate-200 px-1 py-1 sm:gap-2 sm:px-3">
        <Link href={back} aria-label="Back" className={iconButton}>
          <Icon icon={ArrowLeft} size={18} />
        </Link>
        <h1 className="min-w-0 flex-1 leading-tight">
          <span className="block truncate text-sm font-medium text-slate-900 sm:text-base">{titleOf(revision.fileName)}</span>
          <span className="block truncate text-xs text-slate-500">
            {project.code} {project.name}
          </span>
        </h1>
        <span className="hidden sm:block">
          <ApprovalBadge status={revision.status} />
        </span>
        {access.canApprove && revision.status !== "superseded" ? (
          <Button size="sm" onClick={() => setApproving(true)}>
            {usable ? "Change" : "Approve"}
          </Button>
        ) : null}
        <select
          aria-label="Revision"
          value={revision.docId}
          onChange={(e) => router.push(at(e.target.value))}
          className="h-11 max-w-28 rounded-lg border border-slate-300 bg-white px-2 text-sm font-medium text-slate-900 sm:h-10"
        >
          {drawing.revisions.map((r) => (
            <option key={r.docId} value={r.docId}>
              {r.label}
            </option>
          ))}
        </select>
        <button type="button" aria-label="Download file" className={iconButton} onClick={() => void openFile({ fileId: revision.fileId, name: revision.fileName }, false).catch((e: Error) => toast(e.message, "error"))}>
          <Icon icon={Download} size={18} />
        </button>
      </header>

      {!usable || newer ? (
        <p className={`flex flex-wrap items-center gap-x-2 px-4 py-2 text-sm font-medium ${usable ? "bg-amber-50 text-amber-900" : "bg-amber-600 text-white"}`} data-testid="revision-warning">
          <Icon icon={TriangleAlert} />
          {newer
            ? `${newer.label} was uploaded but is not approved. Keep building from ${revision.label}.`
            : revision.status === "unrecorded"
              ? "Approval not recorded. Check with the project manager before building from this drawing."
              : `${revision.label} is ${STATUS_LABELS[revision.status].toLowerCase()}. Do not build from it.`}
          {!usable && current ? (
            <Link href={at(current.docId)} className="underline underline-offset-4">
              Open {current.label}, approved
            </Link>
          ) : null}
        </p>
      ) : null}

      <div className="flex min-h-0 flex-1">
        <nav aria-label="Sheets" className="hidden w-72 shrink-0 overflow-y-auto border-r border-slate-200 lg:block">
          {list}
        </nav>
        <SheetView
          key={sheet.id}
          data={data}
          sheet={sheet}
          page={page}
          source={failed ? null : isPdf ? page : imageUrl}
          pin={params.get("pin")}
          covered={listOpen}
        >
          {failed ? (
            <div role="alert" className="absolute inset-x-4 top-1/4 mx-auto max-w-sm space-y-3 rounded-xl border border-slate-200 bg-white p-5 text-sm">
              <p className="font-medium text-slate-900">This sheet could not be loaded. Check the connection and try again.</p>
              <Button onClick={retry}>Try again</Button>
            </div>
          ) : null}
          {listOpen ? <div className="absolute inset-0 overflow-y-auto bg-white lg:hidden">{list}</div> : null}
        </SheetView>
      </div>

      <footer className="flex items-center gap-1 border-t border-slate-200 px-1 py-1 pb-[max(0.25rem,env(safe-area-inset-bottom))] sm:px-3">
        <button type="button" className={`${iconButton} lg:hidden`} aria-label="Sheets" aria-expanded={listOpen} onClick={() => setListOpen((v) => !v)}>
          <Icon icon={listOpen ? X : LayoutList} size={18} />
        </button>
        <button type="button" className={iconButton} aria-label="Previous sheet" disabled={index === 0} onClick={() => go(index - 1)}>
          <Icon icon={ChevronLeft} size={18} />
        </button>
        <p className="min-w-0 flex-1 text-center text-sm leading-tight" aria-live="polite">
          <span className="block truncate font-medium text-slate-900">
            {sheetTitle(sheet)} <span className="font-normal text-slate-600">{sheet.name}</span>
          </span>
          <span className="block text-xs text-slate-500">
            {index + 1} of {sheets.length}
          </span>
        </p>
        <button type="button" className={iconButton} aria-label="Next sheet" disabled={index === sheets.length - 1} onClick={() => go(index + 1)}>
          <Icon icon={ChevronRight} size={18} />
        </button>
        {access.canEdit ? (
          <button type="button" className={iconButton} aria-label="Edit sheet name" onClick={() => setEditing(true)}>
            <Icon icon={Pencil} size={18} />
          </button>
        ) : null}
      </footer>

      {editing ? <EditSheet projectId={project.id} sheet={sheet} onClose={() => setEditing(false)} /> : null}
      {approving ? <ApprovalDialog projectId={project.id} drawing={drawing} revision={revision} onClose={() => setApproving(false)} /> : null}
    </div>
  );
}

function EditSheet({ projectId, sheet, onClose }: { projectId: string; sheet: DrawingSheet; onClose: () => void }) {
  const rename = useRenameSheet(projectId);
  const [number, setNumber] = useState(sheet.number);
  const [name, setName] = useState(sheet.name);
  const [issues, setIssues] = useState<string[]>([]);
  return (
    <Modal
      open
      onClose={onClose}
      title={`Sheet ${sheet.page}`}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" disabled={rename.isPending} onClick={() => rename.mutate({ sheetId: sheet.id, number, name }, { onSuccess: onClose, onError: (e) => setIssues([e.message]) })}>
            Save
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        <TextField label="Sheet number" value={number} onChange={setNumber} placeholder="e.g. GA-01" />
        <TextField label="Sheet name" value={name} onChange={setName} placeholder="e.g. Column layout plan" />
        <ErrorList issues={issues} />
      </div>
    </Modal>
  );
}

/** Opens the file once, then gives the page asked for. */
function usePdfPage(fileId: string | null, pageNumber: number) {
  const [attempt, setAttempt] = useState(0);
  const [loaded, setLoaded] = useState<{ attempt: number; doc: PDFDocumentProxy } | null>(null);
  const [page, setPage] = useState<{ doc: PDFDocumentProxy; page: PDFPageProxy } | null>(null);
  const [failedAt, setFailedAt] = useState<string | null>(null);
  const doc = loaded?.doc ?? null;
  const here = `${attempt}:${pageNumber}`;

  useEffect(() => {
    if (!fileId) return;
    let stopped = false;
    let opened: PDFDocumentProxy | undefined;
    openStoredPdf(fileId).then(
      (d) => {
        opened = d;
        if (stopped) void d.loadingTask.destroy();
        else setLoaded({ attempt, doc: d });
      },
      (e) => {
        if (stopped) return;
        console.error(e);
        setFailedAt(`${attempt}:*`);
      },
    );
    return () => {
      stopped = true;
      void opened?.loadingTask.destroy();
    };
  }, [fileId, attempt]);

  useEffect(() => {
    if (!doc) return;
    let stopped = false;
    doc.getPage(pageNumber).then(
      (p) => !stopped && setPage({ doc, page: p }),
      (e) => {
        if (stopped) return;
        console.error(e);
        setFailedAt(here);
      },
    );
    return () => {
      stopped = true;
    };
  }, [doc, pageNumber, here]);

  return {
    doc,
    // Never the previous page under the new sheet's name.
    page: page && page.doc === doc && page.page.pageNumber === pageNumber ? page.page : null,
    failed: failedAt === here || failedAt === `${attempt}:*`,
    // Opens the file again, with a new address when the old one has expired.
    retry: () => {
      setLoaded(null);
      setAttempt((n) => n + 1);
    },
  };
}
