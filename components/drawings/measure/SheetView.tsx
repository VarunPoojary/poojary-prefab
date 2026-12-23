"use client";

import { Ruler, TriangleAlert } from "lucide-react";
import { useMemo } from "react";
import { Button } from "@/components/ui/fields";
import { Icon } from "@/components/ui/icons";
import { useAuth } from "@/lib/auth/AuthProvider";
import type { DrawingSheet, OpenDrawing } from "@/lib/drawings";
import type { PDFPageProxy } from "../pdf";
import { Stage } from "../Stage";
import { Loupe } from "./Loupe";
import { MeasureLayer } from "./MeasureLayer";
import { MeasurePanel } from "./MeasurePanel";
import { useMeasure } from "./use-measure";

/** One sheet with its measurements. Give it the sheet's id as key: a half-made measurement belongs to its sheet. */
export function SheetView({ data, sheet, page, source, covered, children }: {
  data: OpenDrawing;
  sheet: DrawingSheet;
  page: PDFPageProxy | null;
  source: PDFPageProxy | string | null;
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
  const aimedAt = m.draft && m.draft.active !== null ? m.draft.points[m.draft.active] : null;
  return (
    <Stage
      sheet={size}
      source={source}
      aiming={!!m.draft}
      onTap={m.tap}
      onHover={m.point}
      overlay={(o) => (
        <>
          <MeasureLayer m={m} overlay={o} />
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
        ) : null
      }
    >
      {!m.open && source ? (
        <div className="absolute left-3 top-3 grid max-w-56 justify-items-start gap-2">
          <Button onClick={m.openPanel}>
            <Icon icon={Ruler} />
            Measure
          </Button>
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
