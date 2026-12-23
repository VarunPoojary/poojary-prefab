"use client";

import { MapPin } from "lucide-react";
import type { SheetPin } from "@/lib/drawings";
import { placeLabel } from "@/lib/building/place";
import type { SnagView } from "@/lib/quality";
import { labelOf, SNAG_STATUSES } from "@/lib/quality/rules";
import type { Overlay } from "../Stage";
import type { Pins } from "./use-pins";

const nameOf = (x: SheetPin, snag?: SnagView) => {
  const photos = x.entries.reduce((n, e) => n + e.files.length, 0);
  const text = x.entries.find((e) => e.text)?.text.slice(0, 80);
  return [snag ? `Snag ${snag.number}, ${labelOf(SNAG_STATUSES, snag.status).toLowerCase()}` : "Pin", x.place && placeLabel(x.place), text, photos && `${photos} ${photos === 1 ? "photo" : "photos"}`, x.needsReview && "to check"].filter(Boolean).join(", ");
};

/** Markers on the sheet. The tip, not the middle, is the exact place. */
export function PinLayer({ pins, snags, overlay, onPick }: { pins: Pins; snags: SnagView[]; overlay: Overlay; onPick: (id: string) => void }) {
  const { point, selected } = pins;
  const target = point && overlay.place(point);
  return (
    <>
      {pins.pins
        .filter((x) => !(target && x.id === selected?.id))
        .map((x) => {
          const at = overlay.place(x);
          const chosen = x.id === selected?.id;
          const snag = x.snagId ? snags.find((s) => s.id === x.snagId) : undefined;
          return (
            <button
              key={x.id}
              type="button"
              aria-label={nameOf(x, snag)}
              aria-pressed={chosen}
              data-testid="pin"
              className={`absolute left-0 top-0 flex h-11 w-11 -translate-x-1/2 -translate-y-full items-end justify-center outline-none focus-visible:ring-2 focus-visible:ring-red-700 ${chosen ? "z-10" : ""} ${pins.placing ? "pointer-events-none opacity-50" : "cursor-pointer"}`}
              style={{ left: at.x, top: at.y }}
              onPointerDown={(e) => e.stopPropagation()}
              onDoubleClick={(e) => e.stopPropagation()}
              onClick={() => onPick(x.id)}
            >
              <MapPin aria-hidden="true" className={`stroke-white stroke-[1.5] ${chosen ? "h-11 w-11" : "h-9 w-9"} ${x.needsReview ? "fill-amber-600" : snag?.status === "closed" ? "fill-emerald-700" : chosen ? "fill-red-900" : "fill-red-700"}`} />
              {snag ? <span aria-hidden="true" className="absolute right-0 top-0 min-w-5 rounded bg-white px-1 text-xs font-medium leading-5 text-slate-900 ring-1 ring-slate-400">{snag.number}</span> : null}
            </button>
          );
        })}
      {target ? (
        <span aria-hidden="true" data-testid="new-pin" className="pointer-events-none absolute left-0 top-0 z-10 -translate-x-1/2 -translate-y-full" style={{ left: target.x, top: target.y }}>
          <MapPin className="h-11 w-11 fill-emerald-600 stroke-white stroke-[1.5]" />
        </span>
      ) : null}
    </>
  );
}
