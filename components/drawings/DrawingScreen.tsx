"use client";

import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import { useToast } from "@/components/Providers";
import { Button } from "@/components/ui/fields";
import { Icon } from "@/components/ui/icons";
import { useAuth } from "@/lib/auth/AuthProvider";
import { roleHasPage } from "@/lib/auth/roles";
import type { DrawingRevision } from "@/lib/drawings";
import { useOpenDrawing, useSaveSheets } from "@/lib/drawings/hooks";
import { readImageSheet, readPdfSheets } from "@/lib/drawings/read-drawing";
import { fileBlob, openFile } from "@/lib/files";
import { loadPdfJs, PDF_ASSETS } from "@/lib/pdf/pdfjs";
import { projectTabHref } from "@/lib/projects/tabs";
import { Viewer } from "./Viewer";

function Message({ back, title, children }: { back: string; title: string; children?: React.ReactNode }) {
  return (
    <div className="mx-auto flex max-w-md flex-1 flex-col items-center justify-center gap-4 p-6 text-center">
      <h1 className="text-lg font-medium text-slate-900">{title}</h1>
      {children}
      <Link href={back} className="inline-flex h-10 items-center gap-1.5 text-sm font-medium text-red-700 hover:underline">
        <Icon icon={ArrowLeft} size={14} />
        Back
      </Link>
    </div>
  );
}

function DownloadButton({ revision }: { revision: DrawingRevision }) {
  const toast = useToast();
  return <Button onClick={() => void openFile({ fileId: revision.fileId, name: revision.fileName }, false).catch((e: Error) => toast(e.message, "error"))}>Download file</Button>;
}

/** The first time a file is opened, its sheets are read on this device and saved for everyone. */
function ReadFirst({ projectId, revision, back }: { projectId: string; revision: DrawingRevision; back: string }) {
  const { mutateAsync: save } = useSaveSheets(projectId);
  const [progress, setProgress] = useState("");
  const [error, setError] = useState<string | null>(null);
  const { docId, fileId, fileName, opens } = revision;
  useEffect(() => {
    let stopped = false;
    (async () => {
      const blob = await fileBlob({ fileId, name: fileName });
      if (stopped) return;
      if (!blob) throw new Error(`${fileName} could not be found in the file storage.`);
      const sheets =
        opens === "image"
          ? await readImageSheet(blob)
          : await readPdfSheets(await loadPdfJs(), new Uint8Array(await blob.arrayBuffer()), PDF_ASSETS, (page, of) => {
              if (!stopped) setProgress(`Sheet ${page} of ${of}`);
            });
      if (!stopped) await save({ docId, sheets });
    })().catch((e: Error) => {
      if (!stopped) setError(e.message);
    });
    return () => {
      stopped = true;
    };
  }, [docId, fileId, fileName, opens, save]);
  if (error)
    return (
      <Message back={back} title="This drawing could not be opened">
        <p className="text-sm text-slate-600">{error}</p>
        <DownloadButton revision={revision} />
      </Message>
    );
  return (
    <div role="status" className="flex flex-1 flex-col items-center justify-center gap-1 p-6 text-center text-sm text-slate-600">
      <p className="font-medium text-slate-900">Reading the drawing for the first time…</p>
      <p>{progress || "Getting the file"}</p>
    </div>
  );
}

/** /projects/:id/drawings/:docId */
export function DrawingScreen() {
  const { id, docId } = useParams<{ id: string; docId: string }>();
  const { user } = useAuth();
  const { data, error, isPending } = useOpenDrawing(id, docId);
  // The design team can open drawings of projects whose page it can't open.
  const seesProjects = roleHasPage(user?.role ?? "", "projects");
  const back = seesProjects && (!data || data.access.onTeam) ? projectTabHref(id, "drawings") : "/design";

  if (error) return <Message back={back} title={error.name === "ForbiddenError" ? "You are not on this project's team." : error.name === "NotFoundError" ? "Drawing not found." : error.message} />;
  if (isPending) return <div className="p-6 text-sm text-slate-500">Loading…</div>;
  if (!data.revision.opens)
    return (
      <Message back={back} title={data.revision.fileName}>
        <p className="text-sm text-slate-600">This kind of file can only be downloaded. Upload a PDF of the drawing to open it here.</p>
        <DownloadButton revision={data.revision} />
      </Message>
    );
  if (!data.sheets.length) return <ReadFirst key={docId} projectId={id} revision={data.revision} back={back} />;
  return <Viewer key={docId} data={data} back={back} />;
}
