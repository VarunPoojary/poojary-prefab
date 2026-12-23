"use client";

import { Plus } from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { EmptyState, LoadingRows } from "@/components/crm/ui";
import { Button, Card } from "@/components/ui/fields";
import { Icon } from "@/components/ui/icons";
import { Modal } from "@/components/ui/overlays";
import { buildGrid } from "@/lib/building/grid";
import { placeLabel, touchesBay } from "@/lib/building/place";
import type { Project } from "@/lib/projects/types";
import type { ProjectQuality as Data, SnagView } from "@/lib/quality";
import { useQuality } from "@/lib/quality/hooks";
import { PRIORITIES } from "@/lib/quality/rules";
import { DueText, PriorityBadge, SnagStatusBadge, useAssigneeName } from "./bits";
import { ChecklistScreen, ChecklistsList } from "./Checklists";
import { HandoverGate } from "./HandoverGate";
import { NewSnagDialog } from "./NewSnagDialog";
import { SnagPanel } from "./SnagPanel";

type View = "snags" | "checklists" | "handover";
const select = "h-10 max-w-full rounded-lg border border-slate-300 bg-white px-2 text-sm text-slate-900";

/** Quality tab: snags, checklists and what the handover still waits for. */
export function ProjectQuality({ p }: { p: Project }) {
  const { data, isPending, error, refetch } = useQuality(p.id);
  if (error)
    return (
      <EmptyState title="Could not load the quality records">
        <p className="mb-3">{error.message}</p>
        <Button onClick={() => void refetch()}>Retry</Button>
      </EmptyState>
    );
  if (isPending) return <LoadingRows rows={4} />;
  return <Loaded data={data} p={p} />;
}

function Loaded({ data, p }: { data: Data; p: Project }) {
  const router = useRouter();
  const params = useSearchParams();
  // The address holds what is open, so links from the bell, My tasks and the timeline work, and Back closes it.
  const listId = params.get("list");
  const snagId = params.get("snag");
  const asked = params.get("view");
  const view: View = asked === "checklists" || asked === "handover" ? asked : "snags";
  const go = (query: string) => router.push(query ? `?${query}` : "?", { scroll: false });
  const checklist = listId ? data.checklists.find((c) => c.id === listId) : null;
  const snag = data.snags.find((s) => s.id === snagId) ?? null;
  const open = data.snags.filter((s) => s.status !== "closed").length;

  if (checklist) return <ChecklistScreen key={checklist.id} c={checklist} data={data} p={p} onBack={() => go("view=checklists")} />;
  const tabs: [View, string][] = [
    ["snags", `Snags (${open})`],
    ["checklists", `Checklists (${data.checklists.length})`],
    ["handover", "Handover"],
  ];
  return (
    <div className="space-y-4">
      <div role="group" aria-label="Show" className="grid grid-cols-3 gap-1 rounded-lg bg-slate-100 p-1 sm:inline-grid">
        {tabs.map(([v, label]) => (
          <button
            key={v}
            type="button"
            aria-pressed={view === v}
            onClick={() => go(v === "snags" ? "" : `view=${v}`)}
            className={`min-h-9 rounded-md px-2 text-sm font-medium sm:px-3 ${view === v ? "bg-white text-slate-900 shadow-sm" : "text-slate-600 hover:text-slate-900"}`}
          >
            {label}
          </button>
        ))}
      </div>
      {listId ? <p className="text-sm text-slate-600">This checklist was deleted.</p> : null}
      {view === "snags" ? <Snags data={data} onOpen={(id) => go(`snag=${id}`)} /> : view === "checklists" ? <ChecklistsList data={data} onOpen={(id) => go(`list=${id}`)} /> : <HandoverGate data={data} />}
      {snagId ? (
        <Modal open onClose={() => go("")} title={snag ? `Snag ${snag.number}` : "Snag"}>
          {snag ? <SnagPanel key={snag.id} snag={snag} data={data} onGone={() => go("")} /> : <p className="text-sm text-slate-600">This snag was deleted.</p>}
        </Modal>
      ) : null}
    </div>
  );
}

function Snags({ data, onOpen }: { data: Data; onOpen: (id: string) => void }) {
  const { snags, site, access } = data;
  const assigneeName = useAssigneeName();
  const [status, setStatus] = useState<"open" | "closed" | "all">("open");
  const [priority, setPriority] = useState("");
  const [who, setWho] = useState("");
  const [bay, setBay] = useState("");
  const [adding, setAdding] = useState(false);
  const grid = site.grid && buildGrid(site.grid);
  const keyOf = (s: SnagView) => (s.assignee ? `${s.assignee.type}:${s.assignee.id}` : "none");
  const people = [...new Map(snags.map((s) => [keyOf(s), s.assignee ? assigneeName(s.assignee) : "Nobody yet"]))];
  const shown = snags.filter(
    (s) =>
      (status === "all" || (s.status === "closed") === (status === "closed")) && (!priority || s.priority === priority) && (!who || keyOf(s) === who) && (!bay || (!!s.pin?.place && touchesBay(s.pin.place, bay))),
  );
  const filtered = status !== "open" || !!(priority || who || bay);
  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <select aria-label="Filter by status" value={status} onChange={(e) => setStatus(e.target.value as typeof status)} className={select}>
          <option value="open">Not closed</option>
          <option value="closed">Closed</option>
          <option value="all">All</option>
        </select>
        <select aria-label="Filter by priority" value={priority} onChange={(e) => setPriority(e.target.value)} className={select}>
          <option value="">Any priority</option>
          {PRIORITIES.map((x) => (
            <option key={x.value} value={x.value}>
              {x.label}
            </option>
          ))}
        </select>
        {people.length > 1 ? (
          <select aria-label="Filter by person" value={who} onChange={(e) => setWho(e.target.value)} className={select}>
            <option value="">Anyone</option>
            {people.map(([key, name]) => (
              <option key={key} value={key}>
                {name}
              </option>
            ))}
          </select>
        ) : null}
        {grid ? (
          <select aria-label="Filter by bay" value={bay} onChange={(e) => setBay(e.target.value)} className={select}>
            <option value="">All bays</option>
            {grid.bays.map((b) => (
              <option key={b.label} value={b.label}>
                Bay {b.label}
              </option>
            ))}
          </select>
        ) : null}
        {access.canWrite ? (
          <span className="ml-auto">
            <Button variant="primary" onClick={() => setAdding(true)}>
              <Icon icon={Plus} />
              Raise snag
            </Button>
          </span>
        ) : null}
      </div>
      {shown.length ? (
        <Card>
          <ul className="-my-3 divide-y divide-slate-100">
            {shown.map((s) => (
              <li key={s.id}>
                <button type="button" onClick={() => onOpen(s.id)} className="flex w-full items-start gap-3 py-3 text-left hover:bg-slate-50" data-testid="snag-row">
                  <span className="min-w-7 pt-0.5 text-sm font-medium tabular-nums text-slate-500">{s.number}</span>
                  <span className="min-w-0 flex-1 text-sm">
                    <span className="block break-words font-medium text-slate-900">{s.title}</span>
                    <span className="block text-xs text-slate-500">
                      {[s.pin?.place && placeLabel(s.pin.place), s.pin?.spot && `${s.pin.spot.title}, ${s.pin.spot.sheet}`, s.assignee ? assigneeName(s.assignee) : "Nobody yet"].filter(Boolean).join(" · ")}
                    </span>
                    <span className="block text-xs text-slate-500">
                      <DueText snag={s} overdue={s.overdue} />
                    </span>
                  </span>
                  <span className="flex shrink-0 flex-col items-end gap-1 sm:flex-row">
                    <PriorityBadge priority={s.priority} />
                    <SnagStatusBadge status={s.status} />
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </Card>
      ) : (
        <EmptyState title={filtered ? "No snags match these filters" : snags.length ? "Every snag is closed" : "No snags yet"}>
          <p>Raise one here, or on a drawing with Add photo, note or snag.</p>
        </EmptyState>
      )}
      {adding ? <NewSnagDialog data={data} onClose={() => setAdding(false)} /> : null}
    </>
  );
}
