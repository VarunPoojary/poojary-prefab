"use client";

import { useState } from "react";
import { useUserName } from "@/components/crm/ui";
import { FileLink, PhotoThumbs } from "@/components/files/Files";
import { Button } from "@/components/ui/fields";
import { useAuth } from "@/lib/auth/AuthProvider";
import { drawingRepo, type PinView, type SiteContext } from "@/lib/drawings";
import { useSiteAction } from "@/lib/drawings/hooks";
import { formatDateTime } from "@/lib/format";
import { projectRepo } from "@/lib/projects";
import { stageMeta } from "@/lib/projects/config";
import { EntryForm } from "./EntryForm";

/** Everything written and photographed at one pin, oldest first, and a form to add more. */
export function PinEntries({ pin, site, canPin, onGone }: { pin: PinView; site: SiteContext; canPin: boolean; /** The last note was deleted, and the pin with it. */ onGone: () => void }) {
  const { user } = useAuth();
  const userName = useUserName();
  const action = useSiteAction(site.projectId);
  const [adding, setAdding] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const run = (change: () => Promise<unknown>, after?: () => void) => {
    setProblem(null);
    action.mutate(change, { onSuccess: after, onError: (e) => setProblem(e.message) });
  };
  return (
    <div className="space-y-3 text-sm">
      <ul className="space-y-3">
        {pin.entries.map((e) => (
          <li key={e.id} className="space-y-1.5 border-l-2 border-slate-200 pl-3" data-testid="pin-entry">
            <p className="text-xs text-slate-500">
              <span className="font-medium text-slate-700">{userName(e.by)}</span> · {formatDateTime(e.at)}
              {e.source?.stageKey ? ` · ${stageMeta(e.source.stageKey).short}` : ""}
              {e.repair ? " · after the repair" : ""}
              {e.editedAt ? " · edited" : ""}
            </p>
            {e.text || e.mentions.length ? (
              <p className="whitespace-pre-line break-words text-slate-900">
                {e.text} {e.mentions.length ? <span className="text-sky-700">{e.mentions.map((id) => `@${userName(id)}`).join(" ")}</span> : null}
              </p>
            ) : null}
            <PhotoThumbs photos={e.files.filter((f) => f.type.startsWith("image/"))} />
            {e.files
              .filter((f) => !f.type.startsWith("image/"))
              .map((f) => (
                <FileLink key={f.fileId} file={f} />
              ))}
            {canPin && (e.by === user?.id || user?.role === "admin") ? (
              <button
                type="button"
                className="text-xs text-slate-500 hover:text-red-700"
                disabled={action.isPending}
                onClick={() => {
                  const last = pin.entries.length === 1 && !pin.snagId;
                  if (window.confirm(last ? "Delete this note? It is the only one here, so the pin is removed too." : "Delete this note?"))
                    run(() => projectRepo.deleteNote(site.projectId, e.id), last ? onGone : undefined);
                }}
              >
                Delete
              </button>
            ) : null}
          </li>
        ))}
      </ul>
      {adding ? (
        <div className="border-t border-slate-200 pt-3">
          <EntryForm site={site} snag={!!pin.snagId} busy={action.isPending} problem={problem} onCancel={() => setAdding(false)} onSave={(input) => run(() => drawingRepo.addToPin(site.projectId, pin.id, input), () => setAdding(false))} />
        </div>
      ) : (
        <>
          {problem ? <p className="text-red-700">{problem}</p> : null}
          {canPin ? <Button onClick={() => setAdding(true)}>Add photo or reply</Button> : null}
        </>
      )}
    </div>
  );
}
