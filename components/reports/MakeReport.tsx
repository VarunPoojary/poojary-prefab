"use client";

import { Check, Image as ImageIcon } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { EmptyState, ErrorList, LoadingRows } from "@/components/crm/ui";
import { useFileUrl } from "@/components/files/Files";
import { useToast } from "@/components/Providers";
import { issuesOf } from "@/components/sitework/bits";
import { Button, Checkbox, TextField } from "@/components/ui/fields";
import { Icon } from "@/components/ui/icons";
import { Modal } from "@/components/ui/overlays";
import { drawingRepo, type DrawingSheet, type OpenDrawing, type SitePhoto } from "@/lib/drawings";
import { APPROVALS } from "@/lib/drawings/rules";
import { formatDate } from "@/lib/format";
import { memberRepo } from "@/lib/members";
import { projectRepo } from "@/lib/projects";
import { addDays, projectPct, todayIso } from "@/lib/projects/rules";
import type { Project } from "@/lib/projects/types";
import { qualityRepo } from "@/lib/quality";
import { reportRepo } from "@/lib/reports";
import { useReportAction, useReports } from "@/lib/reports/hooks";
import { isProgressPhoto, periodIssues, photoPlace, reportFacts } from "@/lib/reports/rules";

/** Each sheet and photo is a picture in the PDF, so these keep the file small and phones from running out of memory. */
const MAX_SHEETS = 12;
const MAX_PHOTOS = 60;
const FIRST_PHOTOS = 24;
const PAGE = 24;

/** What can go in the report. Loaded once when the dialog opens. */
async function loadSources(projectId: string) {
  const [updates, work, quality, photos, list] = await Promise.all([projectRepo.listUpdates(projectId), memberRepo.open(projectId), qualityRepo.open(projectId), drawingRepo.photos(projectId), drawingRepo.list(projectId)]);
  // Only what is approved goes to a client.
  const drawings = await Promise.all(list.drawings.flatMap((d) => (d.current?.opens ? [drawingRepo.open(projectId, d.current.docId)] : [])));
  return { updates, work, snags: quality.snags, photos: photos.photos, drawings };
}
type Sources = Awaited<ReturnType<typeof loadSources>>;

export function MakeReport({ p, number, onClose }: { p: Project; number: number; onClose: () => void }) {
  const { data, error } = useQuery({ queryKey: ["projects", "report-sources", p.id], queryFn: () => loadSources(p.id), staleTime: 0, gcTime: 0, refetchOnMount: "always" });
  const { data: saved } = useReports(p.id);
  if (!data)
    return (
      <Modal open wide onClose={onClose} title="Make progress report">
        {error ? <EmptyState title="Could not load the project">{error.message}</EmptyState> : <LoadingRows rows={4} />}
      </Modal>
    );
  return <Form p={p} number={number} src={data} last={saved?.reports[0]?.to ?? ""} onClose={onClose} />;
}

const sheetKey = (s: DrawingSheet) => s.id;
const marksOn = (d: OpenDrawing, s: DrawingSheet, snags: Set<string>) => d.pins.filter((x) => x.sheetId === s.id && (!x.snagId || snags.has(x.snagId))).length + d.measurements.filter((m) => m.sheetId === s.id).length;

function Form({ p, number, src, last, onClose }: { p: Project; number: number; src: Sources; last: string; onClose: () => void }) {
  const toast = useToast();
  const [today] = useState(() => todayIso());
  // Follows the last report without a gap; otherwise the last 7 days.
  const [from, setFrom] = useState(() => (last && last < today ? addDays(last, 1) : addDays(today, -6)));
  const [to, setTo] = useState(today);
  const [withSnags, setWithSnags] = useState(false);
  const sheets = useMemo(() => {
    const snags = new Set(withSnags ? src.snags.filter((s) => s.status !== "closed").map((s) => s.id) : []);
    return src.drawings.flatMap((d) => d.sheets.map((sheet) => ({ d, sheet, marks: marksOn(d, sheet, snags) })));
  }, [src, withSnags]);
  const [chosenSheets, setChosenSheets] = useState(() => new Set(sheets.filter((x) => x.marks).slice(0, MAX_SHEETS).map((x) => sheetKey(x.sheet))));
  const inPeriod = src.photos.filter((x) => x.day >= from && x.day <= to);
  // Changes the person made to the usual choice, so that a new period starts from its own photos again.
  const [changed, setChanged] = useState<Record<string, boolean>>({});
  const usual = new Set(inPeriod.filter((x) => isProgressPhoto(x, withSnags)).slice(0, FIRST_PHOTOS).map((x) => x.photo.fileId));
  const isChosen = (x: SitePhoto) => changed[x.photo.fileId] ?? usual.has(x.photo.fileId);
  const photos = inPeriod.filter(isChosen);
  const [step, setStep] = useState<string | null>(null);
  const run = useReportAction();

  const issues = [
    ...periodIssues(from, to, today),
    ...(chosenSheets.size > MAX_SHEETS ? [`Choose at most ${MAX_SHEETS} sheets.`] : []),
    ...(photos.length > MAX_PHOTOS ? [`Choose at most ${MAX_PHOTOS} photos.`] : []),
  ];
  const unread = src.drawings.filter((d) => !d.sheets.length).map((d) => d.drawing.title);

  const make = async () => {
    setStep("Getting ready…");
    // Loaded only now: the PDF tools are large.
    const [{ sheetPictures, photoPicture }, { makeReport }] = await Promise.all([import("./pictures"), import("@/components/pdf/ReportDocument")]);
    const facts = reportFacts({ project: p, updates: src.updates, work: src.work, snags: src.snags, number, from, to, today, withSnags });
    const snags = withSnags ? new Map(src.snags.filter((s) => s.status !== "closed").map((s) => [s.id, s])) : null;
    // One after the other, so only one large picture is in memory at a time.
    const sheetPics = [];
    let n = 0;
    for (const d of src.drawings) {
      const mine = d.sheets.filter((s) => chosenSheets.has(sheetKey(s)));
      if (mine.length) sheetPics.push(...(await sheetPictures(d, mine, snags, APPROVALS.find((a) => a.value === d.revision.status)?.label ?? "", () => setStep(`Drawing sheet ${++n} of ${chosenSheets.size}…`))));
    }
    const photoPics = [];
    // Oldest first, as the work went.
    for (const x of [...photos].reverse()) {
      setStep(`Adding photo ${photoPics.length + 1} of ${photos.length}…`);
      photoPics.push(await photoPicture(x));
    }
    setStep("Writing the PDF…");
    const pdf = await makeReport({ facts, sheets: sheetPics, photos: photoPics });
    setStep("Saving…");
    return reportRepo.add(p.id, { number, from, to, percent: projectPct(p.stages), pdf });
  };
  const busy = run.isPending;
  const close = () => !busy && onClose();
  return (
    <Modal
      open
      wide
      onClose={close}
      title={`Make progress report ${number}`}
      footer={
        <>
          {busy ? (
            <span role="status" className="mr-auto self-center text-sm text-slate-600">
              {step}
            </span>
          ) : null}
          <Button onClick={close} disabled={busy}>
            Cancel
          </Button>
          <Button
            variant="primary"
            disabled={busy || issues.length > 0}
            onClick={() =>
              run.mutate(make, {
                onSuccess: () => {
                  toast(`Report ${number} made`);
                  onClose();
                },
              })
            }
          >
            Make PDF
          </Button>
        </>
      }
    >
      <fieldset disabled={busy} className="min-w-0 space-y-5">
        <p className="text-sm text-slate-600">Shows progress as it is today, and the work and photos of the period. It never shows money, notes or names of people.</p>
        <div className="grid grid-cols-2 gap-3">
          <TextField label="From" type="date" required value={from} onChange={setFrom} />
          <TextField label="To" type="date" required value={to} onChange={setTo} />
        </div>
        <Checkbox checked={withSnags} onChange={setWithSnags} label={`Show open snags (${src.snags.filter((s) => s.status !== "closed").length})`} />

        <section>
          <h3 className="text-sm font-medium text-slate-900">Marked drawings ({chosenSheets.size})</h3>
          <p className="mb-2 text-xs text-slate-500">Approved drawings only, with their pins and measurements. Notes at pins are left out.</p>
          {sheets.length ? (
            <ul className="max-h-52 divide-y divide-slate-100 overflow-y-auto rounded-lg border border-slate-200">
              {sheets.map(({ d, sheet, marks }) => (
                <li key={sheet.id}>
                  <label className="flex cursor-pointer items-center gap-3 px-3 py-2 text-sm">
                    <input
                      type="checkbox"
                      className="h-4 w-4 shrink-0 accent-red-700"
                      checked={chosenSheets.has(sheet.id)}
                      onChange={(e) =>
                        setChosenSheets((old) => {
                          const next = new Set(old);
                          if (e.target.checked) next.add(sheet.id);
                          else next.delete(sheet.id);
                          return next;
                        })
                      }
                    />
                    <span className="min-w-0 flex-1 break-words text-slate-800">
                      {d.drawing.title}, {d.revision.label}, {sheet.number || `Sheet ${sheet.page}`}
                    </span>
                    {marks ? <span className="shrink-0 text-xs text-slate-500">{marks} marked</span> : null}
                  </label>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-slate-500">No approved drawing can be shown.</p>
          )}
          {unread.length ? <p className="mt-2 text-xs text-slate-500">Open {unread.join(", ")} once in the Drawings tab to add its sheets here.</p> : null}
        </section>

        <PhotoChoice key={`${from}|${to}`} photos={inPeriod} isChosen={isChosen} chosen={photos.length} onChange={(x, on) => setChanged({ ...changed, [x.photo.fileId]: on })} />
        <ErrorList issues={[...issues, ...(run.error ? issuesOf(run.error) : [])]} />
      </fieldset>
    </Modal>
  );
}

function PhotoChoice({ photos, isChosen, chosen, onChange }: { photos: SitePhoto[]; isChosen: (x: SitePhoto) => boolean; chosen: number; onChange: (x: SitePhoto, on: boolean) => void }) {
  const [count, setCount] = useState(PAGE);
  return (
    <section>
      <h3 className="text-sm font-medium text-slate-900">
        Photos ({chosen} of {photos.length})
      </h3>
      <p className="mb-2 text-xs text-slate-500">Photos of notes, site receipts and snags start unticked. Captions are not printed, only the date and place.</p>
      {photos.length ? (
        <ul className="grid grid-cols-3 gap-2 sm:grid-cols-6">
          {photos.slice(0, count).map((x) => (
            <li key={x.photo.fileId}>
              <PhotoTick x={x} on={isChosen(x)} onChange={(on) => onChange(x, on)} />
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-slate-500">No photos in this period.</p>
      )}
      {photos.length > count ? (
        <div className="mt-2">
          <Button size="sm" onClick={() => setCount(count + PAGE)}>
            Show more ({photos.length - count} left)
          </Button>
        </div>
      ) : null}
    </section>
  );
}

function PhotoTick({ x, on, onChange }: { x: SitePhoto; on: boolean; onChange: (on: boolean) => void }) {
  const url = useFileUrl({ fileId: x.photo.fileId, name: x.photo.name });
  const name = [formatDate(x.day), photoPlace(x)].filter(Boolean).join(", ");
  return (
    <button type="button" role="checkbox" aria-checked={on} aria-label={`Photo of ${name}`} title={x.text || name} onClick={() => onChange(!on)} className={`relative block aspect-[4/3] w-full overflow-hidden rounded-lg bg-slate-100 ring-2 ${on ? "ring-red-700" : "opacity-60 ring-slate-200"}`}>
      {url ? (
        // eslint-disable-next-line @next/next/no-img-element -- a stored file, not a public image
        <img src={url} alt="" className="h-full w-full object-cover" />
      ) : (
        <span className="flex h-full items-center justify-center text-slate-400">
          <Icon icon={ImageIcon} size={18} />
        </span>
      )}
      {on ? (
        <span className="absolute right-1 top-1 flex h-5 w-5 items-center justify-center rounded-full bg-red-700 text-white">
          <Icon icon={Check} size={12} />
        </span>
      ) : null}
    </button>
  );
}
