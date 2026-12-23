"use client";

import { Label } from "@/components/ui/fields";
import type { BuildingGrid } from "@/lib/building/grid";
import { isPlace, PLACE_TYPES, placeLabel, splitGridRef, type Place, type PlaceType } from "@/lib/building/place";

const box = "h-10 w-full min-w-0 rounded-lg border border-slate-300 bg-white px-2 text-sm text-slate-900 outline-none focus:border-red-600 focus:ring-2 focus:ring-red-100";

function Pick({ label, value, onChange, options }: { label: string; value: string; onChange: (v: string) => void; options: { label: string }[] }) {
  return (
    <select aria-label={label} value={value} onChange={(e) => onChange(e.target.value)} className={box}>
      {options.map((o) => (
        <option key={o.label}>{o.label}</option>
      ))}
    </select>
  );
}

/** Grid point, frame or bay, chosen from the building's own lines so that nothing has to be typed. */
export function PlaceField({ grid, value, onChange, suggested }: { grid: BuildingGrid; value: Place | null; onChange: (p: Place | null) => void; suggested?: boolean }) {
  // Saved before the grid was changed: shown as it was until another place is chosen.
  const gone = value && !isPlace(grid, value) ? value : null;
  const [row, frame] = value?.type === "grid" ? splitGridRef(value.ref) : [grid.rows[0].label, value?.type === "frame" ? value.ref : grid.frames[0].label];
  const start = (type: PlaceType): Place => ({ type, ref: type === "grid" ? `${row}-${frame}` : type === "frame" ? frame : grid.bays[0].label });
  return (
    <div role="group" aria-label="Place in the building" data-testid="place-field">
      <Label>Place in the building</Label>
      <div className="flex gap-2">
        <select
          aria-label="Kind of place"
          value={gone ? "gone" : (value?.type ?? "")}
          onChange={(e) => onChange(e.target.value ? start(e.target.value as PlaceType) : null)}
          className={box}
        >
          <option value="">Not set</option>
          {gone ? <option value="gone">{placeLabel(gone)} (old grid)</option> : null}
          {PLACE_TYPES.map((t) => (
            <option key={t.value} value={t.value}>
              {t.label}
            </option>
          ))}
        </select>
        {value && !gone ? (
          value.type === "grid" ? (
            <>
              <Pick label="Row" value={row} onChange={(v) => onChange({ type: "grid", ref: `${v}-${frame}` })} options={grid.rows} />
              <Pick label="Frame" value={frame} onChange={(v) => onChange({ type: "grid", ref: `${row}-${v}` })} options={grid.frames} />
            </>
          ) : (
            <Pick label={value.type === "frame" ? "Frame" : "Bay"} value={value.ref} onChange={(ref) => onChange({ type: value.type, ref })} options={value.type === "frame" ? grid.frames : grid.bays} />
          )
        ) : null}
      </div>
      {suggested && value ? <p className="mt-1 text-xs text-slate-500">Read from the grid on this sheet. Change it if it is wrong.</p> : null}
    </div>
  );
}
