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
import { Head, panelClass, warningClass } from "../measure/MeasurePanel";
import type { Pins } from "./use-pins";

/** Docked beside the sheet, so the place stays in view while the form is filled in. */
export function PinPanel({ pins, data }: { pins: Pins; data: OpenDrawing }) {
  const { user } = useAuth();
  const { access, site } = data;
  const { mode, selected, point } = pins;
  const [gridOpen, setGridOpen] = useState(false);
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
          <Head title="Add photo or note" onClose={pins.close} />
          <p className={point ? "text-slate-500" : "font-medium text-slate-900"}>{point ? "Tap again to move the pin." : "Tap the place on the sheet."}</p>
          {point ? (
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
          <Head title={selected.place ? placeLabel(selected.place) : "Photos and notes"} onClose={pins.close} />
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
          <PinEntries key={selected.id} pin={selected} site={site} canPin={access.canPin} onGone={pins.close} />
          {access.canPin && (access.canEdit || selected.createdBy === user?.id) ? (
            <div>
              <Button variant="ghost" size="sm" onClick={pins.move}>
                Move pin
              </Button>
            </div>
          ) : null}
          {pins.problem ? <ErrorList issues={[pins.problem]} /> : null}
        </>
      ) : null}
      {gridOpen ? <GridDialog site={site} onClose={() => setGridOpen(false)} /> : null}
    </section>
  );
}
