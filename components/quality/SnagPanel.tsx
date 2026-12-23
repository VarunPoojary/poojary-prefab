"use client";

import { MapPin } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { ErrorList, useUserName } from "@/components/crm/ui";
import { drawingHref } from "@/components/drawings/bits";
import { PhotoPicker, PhotoThumbs } from "@/components/files/Files";
import { PinEntries } from "@/components/site/PinEntries";
import { Button, TextArea } from "@/components/ui/fields";
import { Icon } from "@/components/ui/icons";
import { useAuth } from "@/lib/auth/AuthProvider";
import { placeLabel } from "@/lib/building/place";
import type { PhotoRef } from "@/lib/files";
import { formatDate } from "@/lib/format";
import { qualityRepo, type ProjectQuality, type SnagStatus, type SnagView } from "@/lib/quality";
import { useQualityAction } from "@/lib/quality/hooks";
import { DueText, issuesOf, PriorityBadge, SnagStatusBadge, useAssigneeName } from "./bits";
import { SnagForm } from "./SnagForm";

/** Everything about one snag: what is wrong, before and after, and what can be done next. Used in the Quality tab and beside a drawing. */
export function SnagPanel({ snag, data, onGone, onSheet = false }: { snag: SnagView; data: ProjectQuality; onGone: () => void; /** The drawing is already in view. */ onSheet?: boolean }) {
  const { user } = useAuth();
  const userName = useUserName();
  const assigneeName = useAssigneeName();
  const { site, access, parties } = data;
  const action = useQualityAction(site.projectId);
  const [mode, setMode] = useState<"view" | "edit" | "close" | "reopen">("view");
  const [issues, setIssues] = useState<string[]>([]);
  const run = (change: () => Promise<unknown>, after?: () => void) => {
    setIssues([]);
    action.mutate(change, { onSuccess: after, onError: (e) => setIssues(issuesOf(e)) });
  };
  const go = (next: typeof mode) => {
    setIssues([]);
    setMode(next);
  };
  const setStatus = (status: SnagStatus, note?: { text: string; photos: PhotoRef[] }) => run(() => qualityRepo.setSnagStatus(site.projectId, snag.id, status, note), () => setMode("view"));
  const mayChange = access.canWrite && (access.canManage || snag.createdBy === user?.id);
  const { pin } = snag;
  const photos = (repair: boolean) => (pin?.entries ?? []).filter((e) => !!e.repair === repair).flatMap((e) => e.files.filter((f) => f.type.startsWith("image/")));
  const before = photos(false);
  const after = photos(true);

  if (mode === "edit")
    return (
      <SnagForm
        initial={snag}
        people={{ team: site.team, parties }}
        busy={action.isPending}
        issues={issues}
        onCancel={() => go("view")}
        onSave={(fields) => run(() => qualityRepo.editSnag(site.projectId, snag.id, fields), () => setMode("view"))}
      />
    );
  return (
    <div className="space-y-4 text-sm" data-testid="snag-panel">
      <div className="space-y-2">
        <p className="break-words text-base font-medium text-slate-900">{snag.title}</p>
        <p className="flex flex-wrap gap-1.5">
          <SnagStatusBadge status={snag.status} />
          <PriorityBadge priority={snag.priority} />
        </p>
        {snag.description ? <p className="whitespace-pre-line break-words text-slate-700">{snag.description}</p> : null}
        <p className="text-slate-600">
          {snag.assignee ? `To be fixed by ${assigneeName(snag.assignee)}. ` : "Not given to anyone yet. "}
          <DueText snag={snag} overdue={snag.overdue} />
        </p>
        <p className="text-xs text-slate-500">
          Raised by {userName(snag.createdBy)}, {formatDate(snag.createdAt)}
          {snag.closedBy && snag.closedAt ? `. Closed by ${userName(snag.closedBy)}, ${formatDate(snag.closedAt)}` : ""}
        </p>
        {!onSheet && pin?.place ? <p className="text-slate-600">{placeLabel(pin.place)}</p> : null}
        {!onSheet && pin?.spot ? (
          <Link href={`${drawingHref(site.projectId, pin.spot.docId)}?sheet=${pin.spot.page}&pin=${pin.id}`} className="inline-flex items-center gap-1.5 font-medium text-red-700 hover:underline">
            <Icon icon={MapPin} size={14} />
            Open on {pin.spot.title}, {pin.spot.sheet}
          </Link>
        ) : null}
      </div>

      {before.length || after.length ? (
        <div className="grid grid-cols-2 gap-3">
          {([["Before", before], ["After", after]] as const).map(([label, list]) => (
            <div key={label}>
              <p className="mb-1 text-xs font-medium text-slate-700">{label}</p>
              {list.length ? <PhotoThumbs photos={list} /> : <p className="text-xs text-slate-500">No photo yet</p>}
            </div>
          ))}
        </div>
      ) : null}

      {mode === "close" || mode === "reopen" ? (
        <RemarkForm key={mode} reopen={mode === "reopen"} busy={action.isPending} issues={issues} onCancel={() => go("view")} onSave={(note) => setStatus(mode === "close" ? "closed" : "open", note)} />
      ) : (
        <>
          {access.canWrite ? (
            <div className="flex flex-wrap gap-2">
              {snag.status === "closed" ? (
                <Button disabled={action.isPending} onClick={() => go("reopen")}>
                  Open again
                </Button>
              ) : (
                <>
                  <Button variant="primary" disabled={action.isPending} onClick={() => go("close")}>
                    Close snag
                  </Button>
                  {snag.status === "open" ? (
                    <Button disabled={action.isPending} onClick={() => setStatus("in_progress")}>
                      Work started
                    </Button>
                  ) : null}
                </>
              )}
              {mayChange ? (
                <>
                  <Button variant="ghost" disabled={action.isPending} onClick={() => go("edit")}>
                    Edit
                  </Button>
                  <Button
                    variant="danger"
                    disabled={action.isPending}
                    onClick={() => window.confirm(`Delete snag ${snag.number}? Its photos and notes stay on the timeline.`) && run(() => qualityRepo.deleteSnag(site.projectId, snag.id), onGone)}
                  >
                    Delete
                  </Button>
                </>
              ) : null}
            </div>
          ) : null}
          <ErrorList issues={issues} />
          {pin ? (
            <section aria-label="Notes" className="space-y-3 border-t border-slate-200 pt-3">
              <PinEntries pin={pin} site={site} canPin={access.canWrite} onGone={() => undefined} />
            </section>
          ) : null}
        </>
      )}
    </div>
  );
}

function RemarkForm({ reopen, busy, issues, onSave, onCancel }: { reopen: boolean; busy: boolean; issues: string[]; onSave: (note: { text: string; photos: PhotoRef[] }) => void; onCancel: () => void }) {
  const [photos, setPhotos] = useState<PhotoRef[]>([]);
  const [text, setText] = useState("");
  return (
    <form
      className="space-y-3 rounded-lg bg-slate-50 p-3"
      onSubmit={(e) => {
        e.preventDefault();
        onSave({ text, photos });
      }}
    >
      <PhotoPicker photos={photos} onChange={setPhotos} label={reopen ? "Add photos" : "Photos of the repair"} />
      <TextArea label={reopen ? "Why is it open again?" : "Remark"} required={reopen} rows={2} value={text} onChange={setText} />
      <ErrorList issues={issues} />
      <div className="flex flex-wrap gap-2">
        <Button type="submit" variant="primary" disabled={busy || (reopen && !text.trim())}>
          {reopen ? "Open again" : "Close snag"}
        </Button>
        <Button onClick={onCancel}>Cancel</Button>
      </div>
    </form>
  );
}
