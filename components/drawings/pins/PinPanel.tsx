"use client";

import { useState } from "react";
import { ErrorList } from "@/components/crm/ui";
import { EntryForm } from "@/components/site/EntryForm";
import { GridDialog } from "@/components/site/GridDialog";
import { PinEntries } from "@/components/site/PinEntries";
import { PlaceField } from "@/components/site/PlaceField";
import { Button } from "@/components/ui/fields";
import { useAuth } from "@/lib/auth/AuthProvider";
import { placeLabel } from "@/lib/building/place";
import type { OpenDrawing } from "@/lib/drawings";
import { issuesOf } from "@/components/quality/bits";
import { SnagForm } from "@/components/quality/SnagForm";
import { SnagPanel } from "@/components/quality/SnagPanel";
import { qualityRepo, type NewSnag, type ProjectQuality } from "@/lib/quality";
import { useQualityAction } from "@/lib/quality/hooks";
import { Head, panelClass, warningClass } from "../measure/MeasurePanel";
import type { Pins } from "./use-pins";

/** Docked beside the sheet, so the place stays in view while the form is filled in. */
export function PinPanel({ pins, data, quality }: { pins: Pins; data: OpenDrawing; /** undefined until loaded. */ quality: ProjectQuality | undefined }) {
  const { user } = useAuth();
  const { access, site } = data;
  const { mode, selected, point } = pins;
  const [gridOpen, setGridOpen] = useState(false);
  const [asSnag, setAsSnag] = useState(false);
  const [issues, setIssues] = useState<string[]>([]);
  const snagAction = useQualityAction(site.projectId);
  const snag = selected?.snagId ? quality?.snags.find((s) => s.id === selected.snagId) : undefined;
  const raise = (where: Pick<NewSnag, "pinId" | "place" | "at">, children?: React.ReactNode, onCancel?: () => void) => (
    <SnagForm
      people={{ team: site.team, parties: quality?.parties ?? [] }}
      busy={snagAction.isPending}
      issues={issues}
      onCancel={onCancel}
      onSave={(fields, photos) => {
        setIssues([]);
        snagAction.mutate(() => qualityRepo.raiseSnag(site.projectId, { ...fields, photos, ...where }), {
          onSuccess: () => {
            setAsSnag(false);
            pins.close();
          },
          onError: (e) => setIssues(issuesOf(e)),
        });
      }}
    >
      {children}
    </SnagForm>
  );
  const place = pins.grid ? (
    <PlaceField grid={pins.grid} value={pins.place} onChange={pins.setPlace} suggested={pins.suggested} />
  ) : access.canEdit ? (
    <p className="text-slate-600">
      To record the bay or grid point,{" "}
      <button type="button" className="font-medium text-red-700 hover:underline" onClick={() => setGridOpen(true)}>
        set the building grid
      </button>
      .
    </p>
  ) : null;
  return (
    <section aria-label="Photos and notes" className={panelClass} data-testid="pin-panel">
      {mode.kind === "add" ? (
        <>
          <Head title={asSnag ? "Raise snag" : "Add photo or note"} onClose={pins.close} />
          <div role="group" aria-label="What to add" className="grid grid-cols-2 gap-1 rounded-lg bg-slate-100 p-1">
            {["Photo or note", "Snag"].map((label, i) => (
              <button key={label} type="button" aria-pressed={asSnag === !!i} onClick={() => setAsSnag(!!i)} className={`min-h-9 rounded-md px-2 font-medium ${asSnag === !!i ? "bg-white text-slate-900 shadow-sm" : "text-slate-600 hover:text-slate-900"}`}>
                {label}
              </button>
            ))}
          </div>
          <p className={point ? "text-slate-500" : "font-medium text-slate-900"}>{point ? "Tap again to move the pin." : "Tap the place on the sheet."}</p>
          {point && asSnag ? (
            raise({ place: pins.place, at: pins.at }, place)
          ) : point ? (
            <EntryForm site={site} busy={pins.busy} problem={pins.problem} onSave={pins.save}>
              {place}
            </EntryForm>
          ) : null}
        </>
      ) : selected && mode.kind === "move" ? (
        <>
          <Head title="Move pin" onClose={() => pins.pick(selected.id)} />
          <p className="font-medium text-slate-900">Tap the right place on the sheet.</p>
          {place}
          {pins.problem ? <ErrorList issues={[pins.problem]} /> : null}
          <div className="flex gap-2">
            <Button variant="primary" disabled={pins.busy} onClick={pins.saveMove}>
              Save
            </Button>
            <Button onClick={() => pins.pick(selected.id)}>Cancel</Button>
          </div>
        </>
      ) : selected ? (
        <>
          <Head title={[snag && `Snag ${snag.number}`, selected.place && placeLabel(selected.place)].filter(Boolean).join(", ") || "Photos and notes"} onClose={pins.close} />
          {selected.needsReview ? (
            <div className={warningClass}>
              <p className="font-medium">Check this pin</p>
              <p>It came from an earlier revision, and this sheet has changed. Is it still in the right place?</p>
              {access.canPin ? (
                <Button disabled={pins.busy} onClick={pins.confirm}>
                  Yes, it is right
                </Button>
              ) : null}
            </div>
          ) : null}
          {snag && quality ? (
            <SnagPanel key={selected.id} snag={snag} data={quality} onGone={pins.close} onSheet />
          ) : asSnag && !selected.snagId ? (
            raise({ pinId: selected.id, place: null, at: null }, undefined, () => setAsSnag(false))
          ) : (
            <PinEntries key={selected.id} pin={selected} site={site} canPin={access.canPin} onGone={pins.close} />
          )}
          <div className="flex flex-wrap gap-1">
            {access.canPin && !selected.snagId && !asSnag ? (
              <Button variant="ghost" size="sm" onClick={() => setAsSnag(true)}>
                Raise a snag here
              </Button>
            ) : null}
            {access.canPin && (access.canEdit || selected.createdBy === user?.id) ? (
              <Button variant="ghost" size="sm" onClick={pins.move}>
                Move pin
              </Button>
            ) : null}
          </div>
          {pins.problem ? <ErrorList issues={[pins.problem]} /> : null}
        </>
      ) : null}
      {gridOpen ? <GridDialog site={site} onClose={() => setGridOpen(false)} /> : null}
    </section>
  );
}
