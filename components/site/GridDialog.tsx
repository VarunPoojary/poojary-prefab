"use client";

import { useState } from "react";
import { ErrorList } from "@/components/crm/ui";
import { Button, NumberField, TextField } from "@/components/ui/fields";
import { Modal } from "@/components/ui/overlays";
import { buildGrid, fillSpacing, formatSpacing, sum } from "@/lib/building/grid";
import { drawingRepo, type SiteContext } from "@/lib/drawings";
import { useSiteAction } from "@/lib/drawings/hooks";
import { GridPlan } from "./GridPlan";

const metres = (mm: number[] | undefined) => (mm ? sum(mm) / 1000 : null);

/** Frame and end wall column spacings, checked against the building's length and width. */
export function GridDialog({ site, onClose }: { site: SiteContext; onClose: () => void }) {
  const { grid, size } = site;
  const save = useSiteAction(site.projectId);
  const [length, setLength] = useState(metres(grid?.bays) ?? size.length);
  const [width, setWidth] = useState(metres(grid?.rows) ?? size.width);
  const [along, setAlong] = useState(grid ? formatSpacing(grid.bays) : "7.5");
  const [across, setAcross] = useState(grid ? formatSpacing(grid.rows) : "7.5");
  const [problem, setProblem] = useState<string | null>(null);

  const fill = (total: number | null, text: string, what: string) => (total && total > 0 && total <= 1000 ? fillSpacing(Math.round(total * 1000), text) : `Enter the building ${what} in metres.`);
  const bays = fill(length, along, "length");
  const rows = fill(width, across, "width");
  const next = typeof bays !== "string" && typeof rows !== "string" ? { bays, rows } : null;
  const differs = (now: number | null, details: number | null) => now !== null && details !== null && now !== details;
  return (
    <Modal
      open
      onClose={onClose}
      title="Building grid"
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button
            variant="primary"
            disabled={!next || save.isPending}
            onClick={() => next && save.mutate(() => drawingRepo.setGrid(site.projectId, next), { onSuccess: onClose, onError: (e) => setProblem(e.message) })}
          >
            Save grid
          </Button>
        </>
      }
    >
      <div className="space-y-4 text-sm">
        <div className="grid gap-3 sm:grid-cols-[8rem_1fr]">
          <NumberField label="Length" suffix="m" value={length} onChange={setLength} />
          <TextField label="Bay spacing in metres" value={along} onChange={setAlong} hint="Equal bays: 7.5. Unequal, from grid 1: 1@6, 6@7.5, 1@6" />
          <NumberField label="Width" suffix="m" value={width} onChange={setWidth} />
          <TextField label="End wall column spacing in metres" value={across} onChange={setAcross} hint="From grid A. No columns between the side walls: enter the width." />
        </div>
        {differs(length, size.length) || differs(width, size.width) ? (
          <p className="text-amber-800">
            The project details say {size.length ?? "–"} × {size.width ?? "–"} m. Check which one is right.
          </p>
        ) : null}
        {next ? <GridPlan grid={buildGrid(next)} /> : <p role="status" className="rounded-lg bg-amber-50 p-3 text-amber-900">{typeof bays === "string" ? bays : (rows as string)}</p>}
        {grid ? <p className="text-slate-500">Pins keep the place they were saved with. If the numbering changes, check them.</p> : null}
        {problem ? <ErrorList issues={[problem]} /> : null}
      </div>
    </Modal>
  );
}
