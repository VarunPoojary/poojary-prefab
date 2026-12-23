import type { ListItem, ProjectDocument } from "@/lib/projects/types";
import type { Approval, Drawing, DrawingRecord, DrawingRevision, DrawingSheet, RevisionStatus, SheetInput } from "./types";

export const MAX_DRAWING_PAGES = 200;

export const isApproved = (s: RevisionStatus): s is Approval => s === "fabrication" || s === "erection";

export const APPROVALS: { value: Approval; label: string }[] = [
  { value: "fabrication", label: "Approved for fabrication" },
  { value: "erection", label: "Approved for erection" },
];

export const STATUS_LABELS: Record<RevisionStatus, string> = {
  unrecorded: "Approval not recorded",
  draft: "Not approved",
  fabrication: "Approved for fabrication",
  erection: "Approved for erection",
  superseded: "Superseded",
};

const extOf = (name: string) => name.split(".").pop()?.toLowerCase() ?? "";

/** File name without its ending. */
export const titleOf = (fileName: string) => fileName.replace(/\.[^.]+$/, "");

export function opensAs(name: string): DrawingRevision["opens"] {
  const ext = extOf(name);
  if (ext === "pdf") return "pdf";
  return ["jpg", "jpeg", "png", "webp"].includes(ext) ? "image" : null;
}

export const isDrawingType = (types: ListItem[], slot: string) => types.some((t) => t.value === slot && !!t.drawing);

/**
 * Groups project documents into drawings. `supersededBy` is set as soon as a newer file is uploaded, so it only gives the
 * order of the revisions; which one to build from depends on the approvals alone.
 */
export function buildDrawings(documents: ProjectDocument[], records: DrawingRecord[], types: ListItem[]): Drawing[] {
  const docs = documents.filter((d) => d.kind !== "quotation" && d.fileId && isDrawingType(types, d.slot));
  const ids = new Set(docs.map((d) => d.id));
  const recordOf = new Map(records.map((r) => [r.id, r]));
  const order = types.map((t) => t.value);

  const drawings = docs
    .filter((d) => !d.supersededBy || !ids.has(d.supersededBy))
    .map((head): Drawing => {
      const chain: ProjectDocument[] = [];
      const seen = new Set<string>();
      let level = [head];
      while (level.length) {
        level.forEach((d) => seen.add(d.id));
        chain.push(...level);
        const parents = new Set(level.map((d) => d.id));
        level = docs.filter((d) => d.supersededBy && parents.has(d.supersededBy) && !seen.has(d.id)).sort((a, b) => b.uploadedAt.localeCompare(a.uploadedAt));
      }
      // chain: newest first. The first approved one is the revision to build from.
      const currentAt = chain.findIndex((d) => recordOf.get(d.id)?.approval);
      const anyRecord = chain.some((d) => recordOf.has(d.id));
      const revisions = chain.map((d, i): DrawingRevision => {
        const r = recordOf.get(d.id);
        const status: RevisionStatus = currentAt >= 0 && i > currentAt ? "superseded" : (r?.approval ?? (anyRecord ? "draft" : "unrecorded"));
        return {
          docId: d.id,
          fileId: d.fileId,
          fileName: d.name,
          size: d.size,
          label: d.revision || `Version ${chain.length - i}`,
          uploadedAt: d.uploadedAt,
          uploadedBy: d.uploadedBy,
          status,
          decidedAt: r?.at ?? null,
          decidedBy: r?.by ?? null,
          opens: opensAs(d.name),
        };
      });
      const current = currentAt >= 0 ? revisions[currentAt] : null;
      // File names often contain the revision, so the name has to come from the revision people are sent to.
      return { id: head.id, slot: head.slot, title: titleOf((current ?? revisions[0]).fileName), revisions, current };
    });
  return drawings.sort((a, b) => order.indexOf(a.slot) - order.indexOf(b.slot) || a.title.localeCompare(b.title, undefined, { numeric: true }));
}

/** The status of every drawing document, plus the revision to build from when that is another one. */
export function statusByDocument(drawings: Drawing[]) {
  const map = new Map<string, { revision: DrawingRevision; current: DrawingRevision | null }>();
  for (const d of drawings) for (const r of d.revisions) map.set(r.docId, { revision: r, current: d.current });
  return map;
}

export const sheetId = (docId: string, page: number) => `${docId}:p${page}`;

const key = (n: string) => n.trim().toUpperCase().replace(/[\s/]+/g, "-");

/** New sheets for a document; names typed by hand on the revision before it are kept. */
export function makeSheets(projectId: string, docId: string, read: SheetInput[], before: DrawingSheet[]): DrawingSheet[] {
  return read.map((s) => {
    const old =
      before.find((b) => b.number && s.number && key(b.number) === key(s.number)) ?? before.find((b) => b.page === s.page && (!b.number || !s.number));
    return {
      id: sheetId(docId, s.page),
      projectId,
      docId,
      page: s.page,
      number: s.number || old?.number || "",
      name: old?.name ?? "",
      width: s.width,
      height: s.height,
      hash: s.hash,
    };
  });
}
