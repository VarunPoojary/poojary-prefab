"use client";

import { Plus } from "lucide-react";
import { useState } from "react";
import { EmptyState, ErrorList, useUserName } from "@/components/crm/ui";
import { PhotoPicker, PhotoThumbs } from "@/components/files/Files";
import { useToast } from "@/components/Providers";
import { Button, Card, TextArea, TextField } from "@/components/ui/fields";
import { Icon } from "@/components/ui/icons";
import { Modal, OptionsMenu } from "@/components/ui/overlays";
import { useAuth } from "@/lib/auth/AuthProvider";
import type { PhotoRef } from "@/lib/files";
import { formatDate } from "@/lib/format";
import { memberRepo, type SiteWork } from "@/lib/members";
import { useSiteWorkAction } from "@/lib/members/hooks";
import { categoryLabel } from "@/lib/members/register";
import { isSiteManager, todayIso } from "@/lib/projects/rules";
import type { Project } from "@/lib/projects/types";
import { CountInput, issuesOf, select } from "./bits";

export function Erection({ data, p }: { data: SiteWork; p: Project }) {
  const toast = useToast();
  const { user } = useAuth();
  const userName = useUserName();
  const run = useSiteWorkAction(p.id);
  const [adding, setAdding] = useState(false);
  const { erections, access, members } = data;
  const marks = new Map(members.map((m) => [m.id, m.mark]));
  const ready = members.filter((m) => m.received > m.erected);
  const [today] = useState(() => todayIso());
  const add =
    access.canWrite && ready.length ? (
      <Button variant="primary" onClick={() => setAdding(true)}>
        <Icon icon={Plus} />
        Add erected pieces
      </Button>
    ) : null;
  return (
    <>
      {erections.length ? (
        <>
          {add ? <div className="flex justify-end">{add}</div> : null}
          <Card>
            <ul className="-my-3 divide-y divide-slate-100">
              {erections.map((e) => (
                <li key={e.id} className="flex items-start gap-3 py-3 text-sm" data-testid="erection">
                  <div className="min-w-0 flex-1">
                    <p className="font-medium text-slate-900">
                      {formatDate(e.date)} · {e.lines.reduce((n, l) => n + l.qty, 0)} pieces
                    </p>
                    <p className="break-words text-slate-700">{e.lines.map((l) => `${marks.get(l.memberId) ?? "?"} × ${l.qty}`).join(", ")}</p>
                    {e.remarks ? <p className="whitespace-pre-line text-slate-700">{e.remarks}</p> : null}
                    <p className="text-xs text-slate-500">{userName(e.createdBy)}</p>
                    {e.photos.length ? (
                      <div className="mt-2">
                        <PhotoThumbs photos={e.photos} />
                      </div>
                    ) : null}
                  </div>
                  {access.canWrite && user && (user.role === "admin" || user.id === e.createdBy || isSiteManager(p, user.id, today)) ? (
                    <OptionsMenu
                      label={`More for ${formatDate(e.date)}`}
                      items={[
                        {
                          label: "Delete entry",
                          danger: true,
                          onSelect: () => {
                            if (window.confirm("Delete this entry? Its pieces count as not erected again."))
                              run.mutate(() => memberRepo.deleteErection(p.id, e.id), { onSuccess: () => toast("Entry deleted"), onError: (x) => toast(issuesOf(x).join(" "), "error") });
                          },
                        },
                      ]}
                    />
                  ) : null}
                </li>
              ))}
            </ul>
          </Card>
        </>
      ) : (
        <EmptyState title="Nothing erected yet">
          <p className="mb-4">{ready.length ? "Enter the pieces erected each day, by mark." : "Pieces can be entered here once the site has confirmed their receipt under Deliveries."}</p>
          {add}
        </EmptyState>
      )}
      {adding ? <ErectionDialog projectId={p.id} ready={ready} onClose={() => setAdding(false)} /> : null}
    </>
  );
}

function ErectionDialog({ projectId, ready, onClose }: { projectId: string; ready: SiteWork["members"]; onClose: () => void }) {
  const toast = useToast();
  const run = useSiteWorkAction(projectId);
  const [date, setDate] = useState(() => todayIso());
  const [search, setSearch] = useState("");
  const [qty, setQty] = useState<Record<string, number | null>>({});
  const [remarks, setRemarks] = useState("");
  const [photos, setPhotos] = useState<PhotoRef[]>([]);
  const [issues, setIssues] = useState<string[]>([]);
  const lines = Object.entries(qty).flatMap(([memberId, n]) => (n ? [{ memberId, qty: n }] : []));
  const q = search.trim().toLowerCase();
  // What was filled in stays in sight while searching.
  const shown = ready.filter((m) => qty[m.id] || !q || `${m.mark} ${categoryLabel(m.category)}`.toLowerCase().includes(q));
  return (
    <Modal
      open
      onClose={onClose}
      title="Erected pieces"
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button
            variant="primary"
            disabled={run.isPending || !lines.length}
            onClick={() => run.mutate(() => memberRepo.addErection(projectId, { date, lines, remarks, photos }), { onSuccess: () => (toast("Erection saved"), onClose()), onError: (e) => setIssues(issuesOf(e)) })}
          >
            Save{lines.length ? ` ${lines.reduce((n, l) => n + l.qty, 0)} pieces` : ""}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <TextField label="Erected on" type="date" required value={date} onChange={setDate} />
        <div>
          {ready.length > 8 ? <input type="search" aria-label="Search marks" placeholder="Search mark or type…" value={search} onChange={(e) => setSearch(e.target.value)} className={`${select} mb-3 w-full px-3`} /> : null}
          <ul className="space-y-2">
            {shown.slice(0, 60).map((m) => (
              <li key={m.id} className="flex items-center gap-2 text-sm">
                <span className="min-w-0 flex-1 break-words">
                  <b className="font-medium text-slate-900">{m.mark}</b>
                  <span className="block text-xs text-slate-500">
                    {categoryLabel(m.category)} · {m.received - m.erected} at site
                  </span>
                </span>
                <CountInput label={`${m.mark} erected`} value={qty[m.id] ?? null} max={m.received - m.erected} onChange={(n) => setQty((old) => ({ ...old, [m.id]: n }))} />
                <Button size="sm" variant="ghost" aria-label={`All of ${m.mark}`} onClick={() => setQty((old) => ({ ...old, [m.id]: m.received - m.erected }))}>
                  All
                </Button>
              </li>
            ))}
          </ul>
          {shown.length > 60 ? <p className="mt-2 text-xs text-slate-500">{shown.length - 60} more marks: use the search.</p> : null}
        </div>
        <TextArea label="Remarks" rows={2} value={remarks} onChange={setRemarks} />
        <PhotoPicker photos={photos} onChange={setPhotos} />
        <ErrorList issues={issues} />
      </div>
    </Modal>
  );
}
