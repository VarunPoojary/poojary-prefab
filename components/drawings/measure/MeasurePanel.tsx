"use client";

import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, TriangleAlert, X } from "lucide-react";
import { useState } from "react";
import { ErrorList, useUserName } from "@/components/crm/ui";
import { Button, NumberField, TextField } from "@/components/ui/fields";
import { Icon } from "@/components/ui/icons";
import type { Measurement, SheetScale } from "@/lib/drawings";
import { describe, formatNumber } from "@/lib/drawings/measure/display";
import { measure, mmPerUnit, needsScale, pointsNeeded, scaleRatio, toUnits, usualScale, type Calibration, type MeasureKind } from "@/lib/drawings/measure/measure";
import type { View } from "@/lib/drawings/view";
import { formatDate } from "@/lib/format";
import { draftResult, type Draft, type Measure } from "./use-measure";

/** The height is fixed on phones: if it grew with its content, the sheet would jump between two taps. */
export const panelClass = "flex h-[46%] shrink-0 flex-col gap-3 overflow-y-auto border-t border-slate-300 bg-white p-4 text-sm text-slate-700 md:h-auto md:w-80 md:border-l md:border-t-0";
/** Stays in sight while the rest of a small panel scrolls. */
const actionsClass = "sticky -bottom-4 -mx-4 -mb-4 mt-auto flex flex-wrap gap-2 border-t border-slate-200 bg-white px-4 py-3";
export const warningClass = "space-y-2 rounded-lg bg-amber-50 p-3 text-amber-900";

const KINDS: Record<MeasureKind, string> = { distance: "Distance", area: "Area", slope: "Roof slope", angle: "Angle" };

interface Props {
  m: Measure;
  scale: SheetScale | null;
  isPdf: boolean;
  view: View;
  canMeasure: boolean;
  canScale: boolean;
  mayChange: (x: Measurement) => boolean;
}

export function MeasurePanel(props: Props) {
  const { m } = props;
  return (
    <section aria-label="Measure" className={panelClass} data-testid="measure-panel">
      {m.draft?.tool === "scale" ? (
        <ScalePanel {...props} draft={m.draft} />
      ) : m.draft ? (
        <DraftPanel key={m.draft.tool} {...props} draft={m.draft} tool={m.draft.tool} />
      ) : m.selected ? (
        <SavedPanel key={m.selected.id} {...props} item={m.selected} />
      ) : (
        <HomePanel {...props} />
      )}
    </section>
  );
}

export function Head({ title, onClose }: { title: string; onClose: () => void }) {
  return (
    <div className="flex items-center justify-between gap-2">
      <h2 className="min-w-0 truncate text-base font-medium text-slate-900">{title}</h2>
      <button type="button" aria-label="Close" onClick={onClose} className="-m-2 flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900">
        <Icon icon={X} size={18} />
      </button>
    </div>
  );
}

const Verify = () => (
  <p className="flex gap-2 text-xs text-amber-800">
    <Icon icon={TriangleAlert} />
    <span>Verify critical dimensions, especially anchor bolts, on site before fabrication or erection.</span>
  </p>
);

const Problem = ({ m }: { m: Measure }) => (m.problem ? <ErrorList issues={[m.problem]} /> : null);

function Switch({ label, on, onChange }: { label: string; on: boolean; onChange: (v: boolean) => void }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={() => onChange(!on)}
      className={`h-10 rounded-lg border px-3 text-sm font-medium transition-colors ${on ? "border-slate-700 bg-slate-100 text-slate-900" : "border-slate-300 text-slate-600 hover:bg-slate-50"}`}
    >
      {label}
    </button>
  );
}

function Reading({ main, extra }: { main: string; extra?: string }) {
  return (
    <>
      <span className="block text-2xl font-medium tabular-nums text-slate-900" data-testid="reading">
        {main}
      </span>
      {extra ? <span className="block tabular-nums">{extra}</span> : null}
    </>
  );
}

function HomePanel({ m, scale, isPdf, canMeasure, canScale }: Props) {
  const userName = useUserName();
  const mm = mmPerUnit(m.calibration, m.sheet);
  const text = mm ? (isPdf ? `Scale 1:${formatNumber(scaleRatio(mm), 1)}` : "Scale set from a known length") : null;
  return (
    <>
      <Head title="Measure" onClose={m.close} />
      {!text ? (
        <div className={warningClass}>
          <p className="font-medium">This sheet has no scale</p>
          <p>Distances and areas can&apos;t be read until the scale is set from a dimension you know.</p>
          {canScale ? <Button onClick={() => m.begin("scale")}>Set the scale</Button> : <p>Ask a site engineer or the project manager to set it.</p>}
        </div>
      ) : scale?.needsReview ? (
        <div className={warningClass}>
          <p className="font-medium">Check the scale: {text}</p>
          <p>It came from the earlier revision, and this sheet has changed. Measure one written dimension. If it matches, confirm.</p>
          {canScale ? (
            <div className="flex flex-wrap gap-2">
              <Button disabled={m.busy} onClick={m.confirmScale}>
                The scale is right
              </Button>
              <Button variant="ghost" onClick={() => m.begin("scale")}>
                Change scale
              </Button>
            </div>
          ) : null}
        </div>
      ) : null}
      <div className="grid grid-cols-2 gap-2">
        {(Object.keys(KINDS) as MeasureKind[]).map((kind) => (
          <Button key={kind} disabled={needsScale(kind) && !text} onClick={() => m.begin(kind)}>
            {KINDS[kind]}
          </Button>
        ))}
      </div>
      {text && scale && !scale.needsReview ? (
        <div className="flex items-center justify-between gap-2">
          <p>
            <span className="block font-medium text-slate-900">{text}</span>
            <span className="block text-xs text-slate-500">
              Set by {userName(scale.by)}, {formatDate(scale.at)}
            </span>
          </p>
          {canScale ? (
            <Button size="sm" variant="ghost" onClick={() => m.begin("scale")}>
              Change scale
            </Button>
          ) : null}
        </div>
      ) : null}
      <div>
        <div className="flex items-center justify-between gap-2">
          <h3 className="font-medium text-slate-900">On this sheet</h3>
          {m.measurements.length ? <Switch label="Labels" on={m.labels} onChange={m.setLabels} /> : null}
        </div>
        {!m.measurements.length ? <p className="mt-1 text-slate-500">{canMeasure ? "Nothing saved on this sheet yet." : "Nothing saved on this sheet."}</p> : null}
        <ul className="mt-1 divide-y divide-slate-100">
          {m.measurements.map((x) => (
            <li key={x.id}>
              <button type="button" onClick={() => m.pick(x.id)} className="flex min-h-11 w-full items-center justify-between gap-3 py-1.5 text-left hover:bg-slate-50" data-testid="measurement-row">
                <span className="min-w-0">
                  <span className="block truncate">{x.label || KINDS[x.kind]}</span>
                  {x.needsReview ? <span className="block text-xs font-medium text-amber-800">To check</span> : null}
                </span>
                <span className="shrink-0 font-medium tabular-nums text-slate-900">{describe(measure(x.kind, x.points, m.sheet, m.calibration)).main}</span>
              </button>
            </li>
          ))}
        </ul>
      </div>
      <Problem m={m} />
      <Verify />
    </>
  );
}

/** What to tap next. null when all points are down. */
function nextStep({ tool, points }: Draft): string | null {
  const n = points.length;
  if (tool === "area") return `Tap each corner in order. Points: ${n}`;
  if (tool === "angle") return ["Tap a point on one side.", "Tap the corner.", "Tap a point on the other side."][n] ?? null;
  return ["Tap the first point.", "Tap the second point."][n] ?? null;
}

const ARROWS = [
  ["Left", -1, 0, ArrowLeft],
  ["Right", 1, 0, ArrowRight],
  ["Up", 0, -1, ArrowUp],
  ["Down", 0, 1, ArrowDown],
] as const;

/** Straight lock, snapping, and arrows for the chosen point. */
function PointTools({ m, draft, view, isPdf }: { m: Measure; draft: Draft; view: View; isPdf: boolean }) {
  return (
    <div className="flex flex-wrap gap-2">
      {draft.tool !== "slope" && draft.tool !== "angle" ? <Switch label="Straight" on={m.straight} onChange={m.setStraight} /> : null}
      {isPdf && m.canSnap ? <Switch label="Snap to lines" on={m.snap} onChange={m.setSnap} /> : null}
      {draft.active !== null ? (
        <span className="flex gap-1.5">
          {ARROWS.map(([name, x, y, icon]) => (
            <button key={name} type="button" aria-label={`Move point: ${name.toLowerCase()}`} onClick={() => m.nudge(x, y, view)} className="flex h-10 w-10 items-center justify-center rounded-lg border border-slate-300 hover:bg-slate-50">
              <Icon icon={icon} />
            </button>
          ))}
        </span>
      ) : null}
    </div>
  );
}

function DraftPanel({ m, isPdf, view, draft, tool, canMeasure }: Props & { draft: Draft; tool: MeasureKind }) {
  const [label, setLabel] = useState(draft.saved?.label ?? "");
  const live = draftResult(m);
  const complete = draft.points.length >= pointsNeeded[tool].min;
  const mm = mmPerUnit(m.calibration, m.sheet);
  const pixel = mm ? mm / view.scale : 0;
  return (
    <>
      <div className="flex items-start justify-between gap-3">
        <output className="block" aria-live="polite">
          <span className="block font-medium text-slate-900">{KINDS[tool]}</span>
          {live ? <Reading {...describe(live)} /> : null}
        </output>
        <Button size="sm" variant="ghost" onClick={m.stop}>
          {complete && !canMeasure ? "Done" : "Cancel"}
        </Button>
      </div>
      <p>{nextStep(draft) ?? "Drag a point, or move it with the arrows."}</p>
      <PointTools m={m} draft={draft} view={view} isPdf={isPdf} />
      {complete && needsScale(tool) && mm ? (
        <p className="text-xs text-slate-500">
          At this zoom, one screen pixel is {formatNumber(pixel, pixel < 10 ? 1 : 0)} mm. Check each point in the magnifier, and zoom in for anchor bolts.
        </p>
      ) : null}
      {complete && canMeasure ? <TextField label="Name (optional)" value={label} onChange={setLabel} placeholder="e.g. Bay 1 to 2" /> : null}
      <Problem m={m} />
      <div className={actionsClass}>
        {complete && canMeasure ? (
          <Button
            variant="primary"
            disabled={m.busy || typeof live === "string"}
            onClick={() => m.save(label, () => setLabel(""))}
          >
            Save
          </Button>
        ) : null}
        <Button disabled={!draft.points.length || !!draft.saved} onClick={m.undo}>
          Undo point
        </Button>
      </div>
    </>
  );
}

function SavedPanel({ m, item, canMeasure, mayChange }: Props & { item: Measurement }) {
  const userName = useUserName();
  const [label, setLabel] = useState(item.label);
  return (
    <>
      <Head title={item.label || KINDS[item.kind]} onClose={() => m.pick(null)} />
      <div>
        <Reading {...describe(measure(item.kind, item.points, m.sheet, m.calibration))} />
        <span className="block text-xs text-slate-500">
          {formatDate(item.createdAt)} by {userName(item.createdBy)}
        </span>
      </div>
      {item.needsReview ? (
        <div className={warningClass}>
          <p className="font-medium">Check this measurement</p>
          <p>It came from an earlier revision, and this sheet has changed. Are its points still in the right place?</p>
          {canMeasure ? (
            <Button disabled={m.busy} onClick={() => m.confirm(item)}>
              Yes, it is right
            </Button>
          ) : null}
        </div>
      ) : null}
      {canMeasure && mayChange(item) ? (
        <>
          <TextField label="Name (optional)" value={label} onChange={setLabel} />
          <div className="flex flex-wrap gap-2">
            {label.trim() !== item.label ? (
              <Button variant="primary" disabled={m.busy} onClick={() => m.rename(item, label)}>
                Save name
              </Button>
            ) : null}
            <Button disabled={m.busy} onClick={() => m.edit(item)}>
              Move points
            </Button>
            <Button variant="danger" disabled={m.busy} onClick={() => window.confirm("Delete this measurement?") && m.remove(item)}>
              Delete
            </Button>
          </div>
        </>
      ) : null}
      <Problem m={m} />
      <Verify />
    </>
  );
}

function ScalePanel({ m, isPdf, view, draft }: Props & { draft: Draft }) {
  const [way, setWay] = useState<"dimension" | "ratio">("dimension");
  const [length, setLength] = useState<number | null>(null);
  const [ratio, setRatio] = useState<number | null>(100);
  const { sheet } = m;
  const both = draft.points.length === 2;
  const next: Calibration | null =
    way === "ratio" ? (ratio ? { method: "scale", ratio } : null) : both && length ? { method: "twoPoint", a: draft.points[0], b: draft.points[1], realMm: length } : null;
  const mm = way === "dimension" && isPdf ? mmPerUnit(next, sheet) : null;
  const worksOut = mm ? scaleRatio(mm) : null;
  const [a, b] = draft.points.map((p) => toUnits(p, sheet));
  const short = both && Math.hypot(a.x - b.x, a.y - b.y) < 0.08 * Math.hypot(sheet.width, sheet.height);
  const affected = m.measurements.filter((x) => needsScale(x.kind)).length;
  const step = nextStep(draft);

  return (
    <form
      className="contents"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        if (next) m.saveScale(next);
      }}
    >
      <Head title="Set the scale" onClose={m.stop} />
      {isPdf ? (
        <div role="group" aria-label="How to set the scale" className="grid grid-cols-2 gap-1 rounded-lg bg-slate-100 p-1">
          {(["dimension", "ratio"] as const).map((w) => (
            <button
              key={w}
              type="button"
              aria-pressed={way === w}
              onClick={() => setWay(w)}
              className={`min-h-9 rounded-md px-2 text-xs font-medium ${way === w ? "bg-white text-slate-900 shadow-sm" : "text-slate-600 hover:text-slate-900"}`}
            >
              {w === "dimension" ? "Known dimension" : "Printed scale"}
            </button>
          ))}
        </div>
      ) : null}
      {way === "dimension" ? (
        <>
          {step ? <p className="font-medium text-slate-900">{step}</p> : null}
          {!draft.points.length ? (
            <p className="text-slate-500">
              {isPdf ? "Use the longest dimension written on the sheet." : "This is a photo. A tilted or bent print gives wrong readings away from the known dimension. Use the PDF when you can."}
            </p>
          ) : null}
          {short ? <p className="text-amber-800">These points are close together, so a small slip becomes a large error. Use a longer dimension.</p> : null}
          {both ? <NumberField label="Real length between the two points" suffix="mm" placeholder="7500" value={length} onChange={setLength} /> : null}
          {worksOut !== null ? (
            <p role="status" className={usualScale(worksOut) ? "font-medium text-emerald-700" : warningClass}>
              {usualScale(worksOut) ? `This works out to 1:${formatNumber(worksOut, 1)}.` : `This works out to 1:${formatNumber(worksOut, 1)}, which is not a usual drawing scale. Check both points and the length.`}
            </p>
          ) : null}
          <PointTools m={m} draft={draft} view={view} isPdf={isPdf} />
        </>
      ) : (
        <NumberField label="Scale 1:" value={ratio} onChange={setRatio} hint="Only right if the PDF was not resized when it was made." />
      )}
      {both || way === "ratio" ? (
        <>
          <p className="text-xs text-slate-500">One scale covers the whole sheet. Details drawn at another scale will read wrong.</p>
          {affected ? <p className="text-amber-800">{affected === 1 ? "1 saved measurement on this sheet will change." : `${affected} saved measurements on this sheet will change.`}</p> : null}
        </>
      ) : null}
      <Problem m={m} />
      <div className={actionsClass}>
        <Button type="submit" variant="primary" disabled={m.busy || !next}>
          Save scale
        </Button>
        {way === "dimension" ? (
          <Button disabled={!draft.points.length} onClick={m.undo}>
            Undo point
          </Button>
        ) : null}
      </div>
    </form>
  );
}
