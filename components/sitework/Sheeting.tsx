"use client";

import { useState } from "react";
import { EmptyState, ErrorList } from "@/components/crm/ui";
import { useToast } from "@/components/Providers";
import { GridDialog } from "@/components/site/GridDialog";
import { Button, Card } from "@/components/ui/fields";
import { buildGrid, type BuildingGrid } from "@/lib/building/grid";
import { memberRepo, type SheetingArea, type SheetingCell, type SiteWork } from "@/lib/members";
import { useSiteWorkAction } from "@/lib/members/hooks";
import { sheetingPct } from "@/lib/members/rules";
import type { Project } from "@/lib/projects/types";
import { issuesOf } from "./bits";

const STEPS = [0, 25, 50, 75, 100];
const AREAS: [SheetingArea, string][] = [
  ["roof", "Roof sheeting"],
  ["wall", "Wall cladding"],
];

/** How much of each bay is sheeted. Choose a figure once, then tap every bay that has reached it. */
export function Sheeting({ data, p }: { data: SiteWork; p: Project }) {
  const toast = useToast();
  const run = useSiteWorkAction(p.id);
  const [setting, setSetting] = useState(false);
  const [brush, setBrush] = useState(100);
  const [changes, setChanges] = useState<Record<string, number>>({});
  const [issues, setIssues] = useState<string[]>([]);
  const { site, access, sheeting } = data;
  if (!site.grid)
    return (
      <>
        <EmptyState title="Set the building grid first">
          <p className="mb-4">Sheeting is tracked bay by bay, so the app needs the frame spacing.</p>
          {access.canManage ? (
            <Button variant="primary" onClick={() => setSetting(true)}>
              Set building grid
            </Button>
          ) : null}
        </EmptyState>
        {setting ? <GridDialog site={site} onClose={() => setSetting(false)} /> : null}
      </>
    );
  const grid = buildGrid(site.grid);
  const changed = Object.keys(changes).length;
  const now = (area: SheetingArea) => sheeting[area].map((c) => ({ ...c, percent: changes[`${area}|${c.bay}`] ?? c.percent }));
  const paint = (area: SheetingArea, cells: SheetingCell[]) =>
    setChanges((old) => {
      const next = { ...old };
      for (const c of cells) {
        // Back to what is saved is no change.
        if (sheeting[area].find((x) => x.bay === c.bay)!.percent === brush) delete next[`${area}|${c.bay}`];
        else next[`${area}|${c.bay}`] = brush;
      }
      return next;
    });
  const save = () => {
    setIssues([]);
    run.mutate(
      async () => {
        for (const [area] of AREAS) {
          const list = Object.entries(changes).flatMap(([key, percent]) => (key.startsWith(`${area}|`) ? [{ bay: key.slice(area.length + 1), percent }] : []));
          if (list.length) await memberRepo.saveSheeting(p.id, area, list);
        }
      },
      { onSuccess: () => (setChanges({}), toast("Sheeting saved")), onError: (e) => setIssues(issuesOf(e)) },
    );
  };
  return (
    <div className="space-y-4">
      {access.canWrite ? (
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p id="brush" className="mb-2 text-sm text-slate-700">
            Choose how much is done, then tap the bays that have reached it.
          </p>
          <div role="group" aria-labelledby="brush" className="grid max-w-md grid-cols-5 gap-1 rounded-lg bg-slate-100 p-1">
            {STEPS.map((s) => (
              <button key={s} type="button" aria-pressed={brush === s} onClick={() => setBrush(s)} className={`min-h-10 rounded-md text-sm font-medium tabular-nums ${brush === s ? "bg-red-900 text-white" : "text-slate-700 hover:bg-white"}`}>
                {s}%
              </button>
            ))}
          </div>
        </div>
      ) : null}
      {AREAS.map(([area, label]) => {
        const cells = now(area);
        return (
          <Card
            key={area}
            title={`${label}: ${Math.floor(sheetingPct(cells))}%`}
            actions={
              access.canWrite ? (
                <Button size="sm" onClick={() => paint(area, cells)}>
                  Set all to {brush}%
                </Button>
              ) : undefined
            }
          >
            {area === "roof" ? <RoofMap grid={grid} cells={cells} onTap={access.canWrite ? (c) => paint(area, [c]) : undefined} /> : null}
            <div className="grid grid-cols-3 gap-1.5 sm:grid-cols-6 lg:grid-cols-8">
              {cells.map((c) => {
                const pending = changes[`${area}|${c.bay}`] !== undefined;
                return (
                  <button
                    key={c.bay}
                    type="button"
                    disabled={!access.canWrite}
                    aria-label={`${label}, ${c.label}: ${c.percent}%${pending ? ", not saved" : ""}`}
                    onClick={() => paint(area, [c])}
                    className={`min-h-14 rounded-lg border px-1 text-sm leading-tight tabular-nums disabled:cursor-default ${
                      c.percent === 100 ? "border-emerald-300 bg-emerald-100 text-emerald-900" : c.percent ? "border-red-200 bg-red-50 text-red-900" : "border-slate-200 bg-white text-slate-700"
                    } ${pending ? "outline-2 outline-dashed outline-slate-500" : ""}`}
                  >
                    <span className="block text-xs">{c.label}</span>
                    <b className="font-semibold">{c.percent}%</b>
                  </button>
                );
              })}
            </div>
          </Card>
        );
      })}
      <ErrorList issues={issues} />
      {access.canWrite ? (
        <div className="flex flex-wrap items-center gap-3">
          <Button variant="primary" disabled={!changed || run.isPending} onClick={save}>
            Save sheeting
          </Button>
          {changed ? (
            <>
              <Button variant="ghost" onClick={() => setChanges({})}>
                Undo
              </Button>
              <span role="status" className="text-sm text-slate-600">
                {changed} {changed === 1 ? "bay" : "bays"} not saved
              </span>
            </>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

/** The roof in plan, to scale, with each bay filled to its figure. */
function RoofMap({ grid, cells, onTap }: { grid: BuildingGrid; cells: SheetingCell[]; onTap?: (c: SheetingCell) => void }) {
  const { lengthMm: L, widthMm: W } = grid;
  const u = Math.max(L, W) / 60;
  return (
    <svg viewBox={`${-u} ${-3.5 * u} ${L + 2 * u} ${W + 4.5 * u}`} className="mx-auto mb-3 block max-h-72 w-full" aria-hidden="true">
      {grid.bays.map((b, i) => {
        const { percent } = cells[i];
        const h = (W * percent) / 100;
        return (
          <g key={b.label} onClick={onTap && (() => onTap(cells[i]))} className={onTap ? "cursor-pointer" : ""}>
            <rect x={b.from} y={0} width={b.to - b.from} height={W} fill="var(--color-white)" />
            <rect x={b.from} y={W - h} width={b.to - b.from} height={h} fill={percent === 100 ? "var(--color-emerald-200)" : "var(--color-red-200)"} />
            <line x1={b.to} x2={b.to} y1={0} y2={W} stroke="var(--color-slate-400)" strokeWidth={0.12 * u} strokeDasharray={`${0.9 * u} ${0.4 * u}`} />
          </g>
        );
      })}
      <rect width={L} height={W} fill="none" stroke="var(--color-slate-700)" strokeWidth={0.25 * u} />
      <g fontSize={1.8 * u} textAnchor="middle" fill="var(--color-slate-700)">
        {grid.frames.map((f, i) => (i === 0 || i === grid.frames.length - 1 || f.at - grid.frames[i - 1].at > 3 * u ? <text key={f.label} x={f.at} y={-u}>{f.label}</text> : null))}
      </g>
    </svg>
  );
}
