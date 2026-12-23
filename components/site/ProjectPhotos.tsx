"use client";

import { Grid3x3, Image as ImageIcon, MapPin, Plus, TriangleAlert } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useMemo, useState } from "react";
import { EmptyState, LoadingRows, useUserName } from "@/components/crm/ui";
import { drawingHref } from "@/components/drawings/bits";
import { Lightbox, useFileUrl } from "@/components/files/Files";
import { Button, Card } from "@/components/ui/fields";
import { Icon } from "@/components/ui/icons";
import { Modal } from "@/components/ui/overlays";
import { buildGrid } from "@/lib/building/grid";
import { placeLabel, touchesBay, type Place } from "@/lib/building/place";
import { drawingRepo, type ListedPin, type ProjectPhotos as Data, type SitePhoto } from "@/lib/drawings";
import { useProjectPhotos, useSiteAction } from "@/lib/drawings/hooks";
import { formatDate } from "@/lib/format";
import { stageMeta } from "@/lib/projects/config";
import type { Project } from "@/lib/projects/types";
import { snagHref } from "@/components/quality/bits";
import { EntryForm } from "./EntryForm";
import { GridDialog } from "./GridDialog";
import { PinEntries } from "./PinEntries";
import { PlaceField } from "./PlaceField";

const PAGE = 24;
const select = "h-10 max-w-full rounded-lg border border-slate-300 bg-white px-2 text-sm text-slate-900";

const spotHref = (projectId: string, pin: ListedPin) => (pin.spot ? `${drawingHref(projectId, pin.spot.docId)}?sheet=${pin.spot.page}&pin=${pin.id}` : null);
const whereOf = (pin: ListedPin | null) => [pin?.place && placeLabel(pin.place), pin?.spot && `${pin.spot.title}, ${pin.spot.sheet}`].filter(Boolean).join(" · ");

/** Photos tab: site photos of the whole project by day, and the pins they and the notes belong to. */
export function ProjectPhotos({ p }: { p: Project }) {
  const { data, isPending, error, refetch } = useProjectPhotos(p.id);
  if (error)
    return (
      <EmptyState title="Could not load the photos">
        <p className="mb-3">{error.message}</p>
        <Button onClick={() => void refetch()}>Retry</Button>
      </EmptyState>
    );
  if (isPending) return <LoadingRows rows={4} />;
  return <Loaded data={data} projectId={p.id} />;
}

function Loaded({ data, projectId }: { data: Data; projectId: string }) {
  const { site, access } = data;
  const router = useRouter();
  const pinId = useSearchParams().get("pin");
  // The address holds the open pin, so links from the timeline and the bell open it.
  const openPin = (id: string | null) => router.replace(id ? `?pin=${id}` : "?", { scroll: false });
  const [view, setView] = useState<"photos" | "pins">("photos");
  const [stage, setStage] = useState("");
  const [bay, setBay] = useState("");
  const [drawing, setDrawing] = useState("");
  const [adding, setAdding] = useState(false);
  const [gridOpen, setGridOpen] = useState(false);
  const grid = useMemo(() => site.grid && buildGrid(site.grid), [site.grid]);
  const drawings = useMemo(() => [...new Map(data.pins.flatMap((x) => (x.spot ? [[x.spot.drawingId, x.spot.title] as const] : [])))], [data.pins]);

  const fits = (pin: ListedPin | null) => (!bay || (!!pin?.place && touchesBay(pin.place, bay))) && (!drawing || pin?.spot?.drawingId === drawing);
  const photos = data.photos.filter((x) => (!stage || x.stageKey === stage) && fits(x.pin));
  const pins = data.pins.filter((x) => (!stage || x.entries.some((e) => e.source?.stageKey === stage)) && fits(x));
  const filtered = !!(stage || bay || drawing);
  const selected = data.pins.find((x) => x.id === pinId) ?? null;
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div role="group" aria-label="Show" className="grid grid-cols-2 gap-1 rounded-lg bg-slate-100 p-1">
          {(["photos", "pins"] as const).map((v) => (
            <button key={v} type="button" aria-pressed={view === v} onClick={() => setView(v)} className={`min-h-9 rounded-md px-3 text-sm font-medium ${view === v ? "bg-white text-slate-900 shadow-sm" : "text-slate-600 hover:text-slate-900"}`}>
              {v === "photos" ? `Photos (${photos.length})` : `Pins (${pins.length})`}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap gap-2">
          {access.canEdit ? (
            <Button onClick={() => setGridOpen(true)}>
              <Icon icon={Grid3x3} />
              {grid ? `Grid: ${grid.bays.length} ${grid.bays.length === 1 ? "bay" : "bays"}` : "Set building grid"}
            </Button>
          ) : null}
          {access.canPin ? (
            <Button variant="primary" onClick={() => setAdding(true)}>
              <Icon icon={Plus} />
              Add photo or note
            </Button>
          ) : null}
        </div>
      </div>

      <div className="flex flex-wrap gap-2">
        <select aria-label="Filter by stage" value={stage} onChange={(e) => setStage(e.target.value)} className={select}>
          <option value="">All stages</option>
          {site.stages.map((s) => (
            <option key={s} value={s}>
              {stageMeta(s).label}
            </option>
          ))}
        </select>
        {grid ? (
          <select aria-label="Filter by bay" value={bay} onChange={(e) => setBay(e.target.value)} className={select}>
            <option value="">All bays</option>
            {grid.bays.map((b) => (
              <option key={b.label} value={b.label}>
                Bay {b.label}
              </option>
            ))}
          </select>
        ) : null}
        {drawings.length ? (
          <select aria-label="Filter by drawing" value={drawing} onChange={(e) => setDrawing(e.target.value)} className={select}>
            <option value="">All drawings</option>
            {drawings.map(([id, title]) => (
              <option key={id} value={id}>
                {title}
              </option>
            ))}
          </select>
        ) : null}
        {filtered ? (
          <Button
            variant="ghost"
            onClick={() => {
              setStage("");
              setBay("");
              setDrawing("");
            }}
          >
            Clear filters
          </Button>
        ) : null}
      </div>

      {view === "photos" ? (
        photos.length ? (
          <Gallery key={`${stage}|${bay}|${drawing}`} photos={photos} projectId={projectId} onPin={openPin} />
        ) : (
          <EmptyState title={filtered ? "No photos match these filters" : "No photos yet"}>
            <p>Photos from progress updates, timeline notes and drawings are collected here.</p>
          </EmptyState>
        )
      ) : pins.length ? (
        <Card>
          <ul className="divide-y divide-slate-100">
            {pins.map((x) => (
              <PinRow key={x.id} pin={x} onOpen={() => openPin(x.id)} />
            ))}
          </ul>
        </Card>
      ) : (
        <EmptyState title={filtered ? "No pins match these filters" : "No pins yet"}>
          <p>Open a drawing and choose Add photo, note or snag, or add one here for a bay or grid point.</p>
        </EmptyState>
      )}

      {selected ? (
        <Modal open onClose={() => openPin(null)} title={selected.place ? placeLabel(selected.place) : "Photos and notes"}>
          <div className="space-y-4">
            <p className="flex flex-wrap gap-x-5 gap-y-2">
              <SpotLink projectId={projectId} pin={selected} />
              {selected.snagId ? <SnagLink projectId={projectId} snagId={selected.snagId} /> : null}
            </p>
            <PinEntries key={selected.id} pin={selected} site={site} canPin={access.canPin} onGone={() => openPin(null)} />
          </div>
        </Modal>
      ) : pinId ? (
        <Modal open onClose={() => openPin(null)} title="Photos and notes">
          <p className="text-sm text-slate-600">This pin was removed.</p>
        </Modal>
      ) : null}
      {adding ? <AddDialog data={data} onClose={() => setAdding(false)} /> : null}
      {gridOpen ? <GridDialog site={site} onClose={() => setGridOpen(false)} /> : null}
    </div>
  );
}

function SpotLink({ projectId, pin, className = "text-red-700" }: { projectId: string; pin: ListedPin; className?: string }) {
  const href = spotHref(projectId, pin);
  if (!href || !pin.spot) return null;
  return (
    <Link href={href} className={`inline-flex items-center gap-1.5 text-sm font-medium hover:underline ${className}`}>
      <Icon icon={MapPin} size={14} />
      Open on {pin.spot.title}, {pin.spot.sheet}
    </Link>
  );
}

const SnagLink = ({ projectId, snagId }: { projectId: string; snagId: string }) => (
  <Link href={snagHref(projectId, snagId)} className="inline-flex items-center gap-1.5 text-sm font-medium text-red-700 hover:underline">
    <Icon icon={TriangleAlert} size={14} />
    Open the snag
  </Link>
);

function PinRow({ pin, onOpen }: { pin: ListedPin; onOpen: () => void }) {
  const userName = useUserName();
  const last = pin.entries.at(-1);
  const photos = pin.entries.reduce((n, e) => n + e.files.length, 0);
  return (
    <li>
      <button type="button" onClick={onOpen} className="flex w-full items-start gap-3 py-3 text-left hover:bg-slate-50" data-testid="pin-row">
        <Icon icon={MapPin} className="mt-0.5 text-red-700" />
        <span className="min-w-0 flex-1 text-sm">
          <span className="block font-medium text-slate-900">{whereOf(pin) || "No place given"}</span>
          <span className="line-clamp-2 break-words text-slate-600">{pin.entries.find((e) => e.text)?.text || (pin.entries.length ? "Photos only" : "Snag")}</span>
          <span className="block text-xs text-slate-500">
            {photos ? `${photos} ${photos === 1 ? "photo" : "photos"} · ` : ""}
            {pin.entries.length > 1 ? `${pin.entries.length} notes, last by ` : ""}
            {userName(last?.by ?? pin.createdBy)}, {formatDate(last?.at ?? pin.createdAt)}
          </span>
        </span>
      </button>
    </li>
  );
}

function Gallery({ photos, projectId, onPin }: { photos: SitePhoto[]; projectId: string; onPin: (id: string) => void }) {
  const userName = useUserName();
  const [count, setCount] = useState(PAGE);
  const [open, setOpen] = useState<SitePhoto | null>(null);
  const days = new Map<string, SitePhoto[]>();
  for (const x of photos.slice(0, count)) days.set(x.day, [...(days.get(x.day) ?? []), x]);
  return (
    <>
      {[...days].map(([day, list]) => (
        <section key={day}>
          <h3 className="mb-2 text-sm font-medium text-slate-900">{formatDate(day)}</h3>
          <ul className="grid grid-cols-3 gap-2 sm:grid-cols-4 lg:grid-cols-6">
            {list.map((x) => (
              <li key={x.photo.fileId}>
                <Tile x={x} onOpen={() => setOpen(x)} />
              </li>
            ))}
          </ul>
        </section>
      ))}
      {photos.length > count ? (
        <div className="text-center">
          <Button onClick={() => setCount(count + PAGE)}>Show more ({photos.length - count} left)</Button>
        </div>
      ) : null}
      {open ? (
        <Lightbox photo={open.photo} onClose={() => setOpen(null)}>
          {open.text ? <p className="whitespace-pre-line">{open.text}</p> : null}
          <p className="text-white/80">
            {[userName(open.by), open.stageKey && stageMeta(open.stageKey).label, open.pin?.place && placeLabel(open.pin.place)].filter(Boolean).join(" · ")}
          </p>
          {open.pin ? (
            <p className="mt-2 flex flex-wrap justify-center gap-x-5 gap-y-2">
              <button
                type="button"
                className="text-sm font-medium text-white underline underline-offset-4"
                onClick={() => {
                  onPin(open.pin!.id);
                  setOpen(null);
                }}
              >
                Notes at this place
              </button>
              <SpotLink projectId={projectId} pin={open.pin} className="text-white underline underline-offset-4" />
            </p>
          ) : null}
        </Lightbox>
      ) : null}
    </>
  );
}

function Tile({ x, onOpen }: { x: SitePhoto; onOpen: () => void }) {
  const url = useFileUrl({ fileId: x.photo.fileId, name: x.photo.name });
  const where = x.pin?.place ? placeLabel(x.pin.place) : x.stageKey ? stageMeta(x.stageKey).short : "";
  return (
    <button type="button" onClick={onOpen} className="block w-full text-left" data-testid="photo-tile">
      <span className="block aspect-[4/3] overflow-hidden rounded-lg border border-slate-200 bg-slate-100">
        {url ? (
          // eslint-disable-next-line @next/next/no-img-element -- a stored file, not a public image
          <img src={url} alt={x.text || x.photo.name} className="h-full w-full object-cover" />
        ) : (
          <span className="flex h-full items-center justify-center text-slate-400">
            <Icon icon={ImageIcon} size={18} />
          </span>
        )}
      </span>
      <span className="mt-1 block truncate text-xs text-slate-600">{where || "\u00a0"}</span>
    </button>
  );
}

/** Without a drawing: only a place in the building, or none. */
function AddDialog({ data, onClose }: { data: Data; onClose: () => void }) {
  const { site, access } = data;
  const save = useSiteAction(site.projectId);
  const grid = useMemo(() => site.grid && buildGrid(site.grid), [site.grid]);
  const [place, setPlace] = useState<Place | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  return (
    <Modal open onClose={onClose} title="Add photo or note">
      <EntryForm
        site={site}
        busy={save.isPending}
        problem={problem}
        onCancel={onClose}
        onSave={(input) => save.mutate(() => drawingRepo.addPin(site.projectId, { ...input, place, at: null }), { onSuccess: onClose, onError: (e) => setProblem(e.message) })}
      >
        {grid ? (
          <PlaceField grid={grid} value={place} onChange={setPlace} />
        ) : (
          <p className="text-sm text-slate-500">{access.canEdit ? "Set the building grid first to record the bay or grid point." : "The building grid is not set, so no bay can be recorded."}</p>
        )}
      </EntryForm>
    </Modal>
  );
}
