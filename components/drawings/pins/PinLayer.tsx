"use client";

import { MapPin } from "lucide-react";
import type { SheetPin } from "@/lib/drawings";
import { placeLabel } from "@/lib/building/place";
import type { Overlay } from "../Stage";
import type { Pins } from "./use-pins";

const nameOf = (x: SheetPin) => {
  const photos = x.entries.reduce((n, e) => n + e.files.length, 0);
  const text = x.entries.find((e) => e.text)?.text.slice(0, 80);
  return ["Pin", x.place && placeLabel(x.place), text, photos && `${photos} ${photos === 1 ? "photo" : "photos"}`, x.needsReview && "to check"].filter(Boolean).join(", ");
};

/** Markers on the sheet. The tip, not the middle, is the exact place. */
export function PinLayer({ pins, overlay, onPick }: { pins: Pins; overlay: Overlay; onPick: (id: string) => void }) {
  const { point, selected } = pins;
  const target = point && overlay.place(point);
  return (
    <>
      {pins.pins
        .filter((x) => !(target && x.id === selected?.id))
        .map((x) => {
          const at = overlay.place(x);
          const chosen = x.id === selected?.id;
          return (
            <button
              key={x.id}
              type="button"
              aria-label={nameOf(x)}
              aria-pressed={chosen}
              data-testid="pin"
              className={`absolute left-0 top-0 flex h-11 w-11 -translate-x-1/2 -translate-y-full items-end justify-center outline-none focus-visible:ring-2 focus-visible:ring-red-700 ${chosen ? "z-10" : ""} ${pins.placing ? "pointer-events-none opacity-50" : "cursor-pointer"}`}
              style={{ left: at.x, top: at.y }}
              onPointerDown={(e) => e.stopPropagation()}
              onDoubleClick={(e) => e.stopPropagation()}
              onClick={() => onPick(x.id)}
            >
              <MapPin aria-hidden="true" className={`stroke-white stroke-[1.5] ${chosen ? "h-11 w-11" : "h-9 w-9"} ${x.needsReview ? "fill-amber-600" : chosen ? "fill-red-900" : "fill-red-700"}`} />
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
