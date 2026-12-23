"use client";

import { MapPin, Ruler, TriangleAlert } from "lucide-react";
import { useMemo } from "react";
import { Button } from "@/components/ui/fields";
import { Icon } from "@/components/ui/icons";
import { useAuth } from "@/lib/auth/AuthProvider";
import type { DrawingSheet, OpenDrawing } from "@/lib/drawings";
import { useQuality } from "@/lib/quality/hooks";
import type { PDFPageProxy } from "../pdf";
import { PinLayer } from "../pins/PinLayer";
import { PinPanel } from "../pins/PinPanel";
import { usePins } from "../pins/use-pins";
import { Stage } from "../Stage";
import { Loupe } from "./Loupe";
import { MeasureLayer } from "./MeasureLayer";
import { MeasurePanel } from "./MeasurePanel";
import { useMeasure } from "./use-measure";

/** One sheet with its measurements and pins. Give it the sheet's id as key: a half-made measurement belongs to its sheet. */
export function SheetView({ data, sheet, page, source, pin, covered, children }: {
  data: OpenDrawing;
  sheet: DrawingSheet;
  page: PDFPageProxy | null;
  source: PDFPageProxy | string | null;
  /** Pin to open first. */
  pin: string | null;
  /** True while something else, such as the sheet list on a phone, is in front. */
  covered: boolean;
  children?: React.ReactNode;
}) {
  const { user } = useAuth();
  const { access } = data;
  const size = useMemo(() => ({ width: sheet.width, height: sheet.height }), [sheet.width, sheet.height]);
  const scale = data.scales.find((s) => s.id === sheet.id) ?? null;
  const measurements = useMemo(() => data.measurements.filter((x) => x.sheetId === sheet.id), [data.measurements, sheet.id]);
  const m = useMeasure({ projectId: data.project.id, sheet, calibration: scale?.calibration ?? null, measurements, page });
  const pins = usePins({ data, sheet, page, initial: pin });
  const { data: quality } = useQuality(data.project.id, access.onTeam);
  const pickPin = (id: string) => {
    m.close();
    pins.pick(id);
  };
  const toCheck = pins.pins.filter((x) => x.needsReview).length;
  const aimedAt = m.draft && m.draft.active !== null ? m.draft.points[m.draft.active] : null;
  return (
    <Stage
      sheet={size}
      source={source}
      aiming={!!m.draft || pins.placing}
      focus={pins.point ?? pins.selected}
      onTap={(p, view, touch) => {
        if (pins.placing) return pins.tap(p);
        pins.close();
        m.tap(p, view, touch);
      }}
      onHover={m.point}
      overlay={(o) => (
        <>
          <MeasureLayer m={m} overlay={o} />
          {!m.open && (pins.shown || pins.open) ? <PinLayer pins={pins} snags={quality?.snags ?? []} overlay={o} onPick={pickPin} /> : null}
          {aimedAt && source ? <Loupe source={source} sheet={size} point={aimedAt} scale={o.view.scale} at={o.place(aimedAt)} screen={o.screen} /> : null}
        </>
      )}
      aside={(view) =>
        m.open && !covered ? (
          <MeasurePanel
            m={m}
            scale={scale}
            isPdf={data.revision.opens === "pdf"}
            view={view}
            canMeasure={access.canMeasure}
            canScale={access.canEdit}
            mayChange={(x) => access.canApprove || x.createdBy === user?.id}
          />
        ) : pins.open && !covered ? (
          <PinPanel key={pins.selected?.id ?? "new"} pins={pins} data={data} quality={quality} />
        ) : null
      }
    >
      {!m.open && !pins.open && source ? (
        <div className="absolute left-3 top-3 grid max-w-56 justify-items-start gap-2">
          <Button onClick={m.openPanel}>
            <Icon icon={Ruler} />
            Measure
          </Button>
          {access.canPin ? (
            <Button onClick={pins.begin}>
              <Icon icon={MapPin} />
              Add photo, note or snag
            </Button>
          ) : null}
          {pins.pins.length ? (
            <button
              type="button"
              aria-pressed={pins.shown}
              onClick={() => pins.setShown(!pins.shown)}
              className="flex h-10 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              {pins.shown ? "Hide" : "Show"} {pins.pins.length} {pins.pins.length === 1 ? "pin" : "pins"}
              {toCheck ? <span className="rounded bg-amber-100 px-1.5 text-amber-900">{toCheck} to check</span> : null}
            </button>
          ) : null}
          {!scale || scale.needsReview ? (
            <p className="flex items-center gap-1.5 rounded-lg bg-amber-50 px-2.5 py-1.5 text-xs font-medium text-amber-900">
              <Icon icon={TriangleAlert} />
              {scale ? "Check the scale" : "No scale set"}
            </p>
          ) : null}
        </div>
      ) : null}
      {children}
    </Stage>
  );
}
