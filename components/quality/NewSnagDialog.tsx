"use client";

import { useMemo, useState } from "react";
import { PlaceField } from "@/components/site/PlaceField";
import { Modal } from "@/components/ui/overlays";
import { buildGrid } from "@/lib/building/grid";
import type { Place } from "@/lib/building/place";
import { qualityRepo, type ProjectQuality } from "@/lib/quality";
import { useQualityAction } from "@/lib/quality/hooks";
import { issuesOf } from "./bits";
import { SnagForm } from "./SnagForm";

/** A snag without a drawing: only a place in the building, or none. */
export function NewSnagDialog({ data, title, place: initial = null, onClose, onSaved }: { data: ProjectQuality; title?: string; place?: Place | null; onClose: () => void; onSaved?: (id: string) => void }) {
  const { site, parties, access } = data;
  const action = useQualityAction(site.projectId);
  const grid = useMemo(() => site.grid && buildGrid(site.grid), [site.grid]);
  const [place, setPlace] = useState<Place | null>(initial);
  const [issues, setIssues] = useState<string[]>([]);
  return (
    <Modal open onClose={onClose} title="Raise snag">
      <SnagForm
        title={title}
        people={{ team: site.team, parties }}
        busy={action.isPending}
        issues={issues}
        onCancel={onClose}
        onSave={(fields, photos) =>
          action.mutate(() => qualityRepo.raiseSnag(site.projectId, { ...fields, photos, place, at: null }), {
            onSuccess: (id) => {
              onClose();
              onSaved?.(id as string);
            },
            onError: (e) => setIssues(issuesOf(e)),
          })
        }
      >
        {grid ? (
          <PlaceField grid={grid} value={place} onChange={setPlace} />
        ) : (
          <p className="text-sm text-slate-500">{access.canEditGrid ? "To record the bay or grid point, set the building grid on the Photos tab." : "The building grid is not set, so no bay can be recorded."}</p>
        )}
      </SnagForm>
    </Modal>
  );
}
