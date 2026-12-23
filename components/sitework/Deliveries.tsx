"use client";

import Link from "next/link";
import { useState } from "react";
import { EmptyState, ErrorList, useUserName } from "@/components/crm/ui";
import { PhotoPicker, PhotoThumbs } from "@/components/files/Files";
import { useToast } from "@/components/Providers";
import { Button, Card, TextArea, TextField } from "@/components/ui/fields";
import { Modal, OptionsMenu } from "@/components/ui/overlays";
import { useChallanAccess } from "@/lib/challans/hooks";
import type { PhotoRef } from "@/lib/files";
import { formatDate } from "@/lib/format";
import { memberRepo, type Delivery, type SiteWork } from "@/lib/members";
import { useSiteWorkAction } from "@/lib/members/hooks";
import { lineResult } from "@/lib/members/rules";
import { todayIso } from "@/lib/projects/rules";
import type { Project } from "@/lib/projects/types";
import { CountInput, issuesOf } from "./bits";

/** Challans with piece marks, and what the site confirmed of each. */
export function Deliveries({ data, p }: { data: SiteWork; p: Project }) {
  const toast = useToast();
  const userName = useUserName();
  const run = useSiteWorkAction(p.id);
  const { data: challans } = useChallanAccess();
  const [editing, setEditing] = useState<Delivery | null>(null);
  const { deliveries, access } = data;
  const running = p.status === "active" || p.status === "on_hold";
  const newChallan =
    challans?.canEdit && running && data.members.length ? (
      <Link href={`/challans/new?project=${p.id}`} className="inline-flex h-10 items-center rounded-lg border border-slate-300 bg-white px-4 text-sm font-medium text-slate-800 hover:bg-slate-50">
        New challan
      </Link>
    ) : null;
  if (!deliveries.length)
    return (
      <EmptyState title="Nothing sent yet">
        <p className="mb-4">{data.members.length ? "Challans of this project with piece marks are listed here, for the site to confirm what arrived." : "Import the member list first. Challans can then carry its piece marks."}</p>
        {newChallan}
      </EmptyState>
    );
  return (
    <>
      {newChallan ? <div className="flex justify-end">{newChallan}</div> : null}
      <ul className="space-y-3">
        {deliveries.map((d) => {
          const total = d.lines.reduce((n, l) => n + l.qty, 0);
          const results = d.lines.map((l) => ({ l, r: lineResult(l.qty, d.receipt?.lines.find((x) => x.lineId === l.lineId)) }));
          const open = d.receipt && results.some((x) => !x.r);
          const bad = results.some((x) => x.r && (x.r.short || x.r.damaged));
          return (
            <li key={d.challanId} data-testid="delivery" className="relative">
              {access.canWrite && d.receipt ? (
                <div className="absolute right-3 top-3">
                  <OptionsMenu
                  label={`More for ${d.code}`}
                  items={[
                    { label: "Change receipt", onSelect: () => setEditing(d) },
                    {
                      label: "Delete receipt",
                      danger: true,
                      onSelect: () => {
                        if (window.confirm(`Delete the site receipt of ${d.code}? Its pieces count as on the way again.`))
                          run.mutate(() => memberRepo.deleteReceipt(p.id, d.challanId), { onSuccess: () => toast("Receipt deleted"), onError: (e) => toast(issuesOf(e).join(" "), "error") });
                      },
                    },
                  ]}
                />
                </div>
              ) : null}
              <Card
                title={
                  <span className={`flex flex-wrap items-center gap-2 ${d.receipt ? "pr-8" : ""}`}>
                    {challans?.canEdit ? (
                      <Link href={`/challans/${d.challanId}`} className="hover:underline">
                        {d.code}
                      </Link>
                    ) : (
                      d.code
                    )}
                    <span className={`rounded-md px-2 py-0.5 text-xs font-medium ${!d.receipt ? "bg-sky-50 text-sky-900" : open || bad ? "bg-amber-50 text-amber-900" : "bg-emerald-50 text-emerald-800"}`}>
                      {!d.receipt ? "On the way" : open ? "Added to later: check again" : bad ? "Short or damaged" : "Received"}
                    </span>
                  </span>
                }
                description={
                  <>
                    Sent {formatDate(d.date)}
                    {d.vehicleNo ? ` · ${d.vehicleNo}` : ""} · {total} piece{total === 1 ? "" : "s"}
                    {d.receipt ? (
                      <span className="block">
                        Received {formatDate(d.receipt.date)} by {userName(d.receipt.createdBy)}
                      </span>
                    ) : null}
                  </>
                }
                actions={
                  access.canWrite && !d.receipt ? (
                    <Button variant="primary" onClick={() => setEditing(d)}>
                      Confirm receipt
                    </Button>
                  ) : null
                }
              >
                <ul className="divide-y divide-slate-100 text-sm">
                  {results.map(({ l, r }) => (
                    <li key={l.lineId} className="flex flex-wrap items-baseline justify-between gap-x-3 py-1.5">
                      <span className="min-w-0 break-words text-slate-800">
                        <b className="font-medium text-slate-900">{l.mark}</b> × {l.qty}
                        {l.replacement ? <span className="text-slate-500"> (replacement)</span> : null}
                      </span>
                      {r ? (
                        <span className={r.short || r.damaged ? "font-medium text-red-700" : "text-slate-500"}>
                          {[r.short && `${r.short} short`, r.damaged && `${r.damaged} damaged`].filter(Boolean).join(", ") || "All good"}
                        </span>
                      ) : null}
                    </li>
                  ))}
                </ul>
                {d.receipt?.remarks ? <p className="mt-2 whitespace-pre-line text-sm text-slate-700">{d.receipt.remarks}</p> : null}
                {d.receipt?.photos.length ? (
                  <div className="mt-3">
                    <PhotoThumbs photos={d.receipt.photos} />
                  </div>
                ) : null}
              </Card>
            </li>
          );
        })}
      </ul>
      {editing ? <ReceiptDialog projectId={p.id} d={editing} onClose={() => setEditing(null)} /> : null}
    </>
  );
}

function ReceiptDialog({ projectId, d, onClose }: { projectId: string; d: Delivery; onClose: () => void }) {
  const toast = useToast();
  const run = useSiteWorkAction(projectId);
  const [date, setDate] = useState(d.receipt?.date ?? todayIso());
  // Everything arrived in order unless said otherwise.
  const [lines, setLines] = useState(() =>
    d.lines.map((l) => {
      const r = d.receipt?.lines.find((x) => x.lineId === l.lineId);
      return { received: (r?.received ?? l.qty) as number | null, damaged: (r?.damaged ?? 0) as number | null };
    }),
  );
  const [remarks, setRemarks] = useState(d.receipt?.remarks ?? "");
  const [photos, setPhotos] = useState<PhotoRef[]>(d.receipt?.photos ?? []);
  const [issues, setIssues] = useState<string[]>([]);
  const set = (i: number, patch: Partial<(typeof lines)[number]>) => setLines((old) => old.map((x, j) => (j === i ? { ...x, ...patch } : x)));
  const save = () =>
    run.mutate(
      () =>
        memberRepo.saveReceipt(projectId, d.challanId, {
          date, remarks, photos,
          // An empty "received" box is asked for again; an empty "damaged" box is none.
          lines: d.lines.map((l, i) => ({ lineId: l.lineId, memberId: l.memberId, received: lines[i].received ?? -1, damaged: lines[i].damaged ?? 0 })),
        }),
      { onSuccess: () => (toast(`${d.code} received`), onClose()), onError: (e) => setIssues(issuesOf(e)) },
    );
  return (
    <Modal
      open
      onClose={onClose}
      title={`Site receipt – ${d.code}`}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" disabled={run.isPending} onClick={save}>
            Save receipt
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <TextField label="Received on" type="date" required value={date} onChange={setDate} />
        <div>
          <p className="mb-2 text-xs text-slate-500">Filled in as if everything arrived. Change what is short, and enter pieces too damaged to use.</p>
          <div className="mb-1 flex justify-end gap-2 text-right text-xs text-slate-500" aria-hidden="true">
            <span className="w-20">Received</span>
            <span className="w-20">Damaged</span>
          </div>
          <ul className="space-y-2">
            {d.lines.map((l, i) => (
              <li key={l.lineId} className="flex items-center gap-2 text-sm">
                <span className="min-w-0 flex-1 break-words">
                  <b className="font-medium text-slate-900">{l.mark}</b>
                  <span className="block text-xs text-slate-500">
                    {l.qty} sent{l.replacement ? ", replacement" : ""}
                  </span>
                </span>
                <CountInput label={`${l.mark} received`} value={lines[i].received} max={l.qty} onChange={(received) => set(i, { received })} />
                <CountInput label={`${l.mark} damaged`} value={lines[i].damaged} max={lines[i].received ?? 0} onChange={(damaged) => set(i, { damaged })} />
              </li>
            ))}
          </ul>
        </div>
        <TextArea label="Remarks" rows={2} value={remarks} onChange={setRemarks} />
        <PhotoPicker photos={photos} onChange={setPhotos} />
        <ErrorList issues={issues} />
      </div>
    </Modal>
  );
}
