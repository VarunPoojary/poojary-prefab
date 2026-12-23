"use client";

import { useMemo, useState } from "react";
import { ErrorList } from "@/components/crm/ui";
import { useToast } from "@/components/Providers";
import { Button } from "@/components/ui/fields";
import { Modal } from "@/components/ui/overlays";
import { memberRepo } from "@/lib/members";
import { useSiteWorkAction } from "@/lib/members/hooks";
import { buildMembers, guessColumns, importFields, parseCsv, type Cell, type ColumnMap, type ImportField, type ProblemKind, type Units } from "@/lib/members/import";
import { MAX_MEMBERS } from "@/lib/members/register";
import { count, issuesOf, select, tonnes } from "./bits";

type Sheet = { name: string; rows: Cell[][] };
type Setup = { headerRow: number; map: ColumnMap; units: Units };
const LABELS: Record<ImportField, string> = {
  pieceMark: "Piece mark", category: "Type or description", section: "Section", length: "Length", qty: "Quantity", unitWeight: "Weight of one piece", totalWeight: "Total weight", lot: "Dispatch lot",
};
const PROBLEMS: Record<ProblemKind, string> = {
  noMark: "no piece mark", length: "no usable length", qty: "the quantity is not a whole number", weight: "no weight", weightsDiffer: "unit weight × quantity is not the total weight",
  sameMark: "this mark was already used for a different length or weight", tooLong: "longer than 60 m; check the unit of the length",
};
const MAX_MB = 15;
const LISTED = 20;
/** A, B … Z, AA, AB, as in Excel. */
const columnName = (i: number): string => (i >= 26 ? columnName(Math.floor(i / 26) - 1) : "") + String.fromCharCode(65 + (i % 26));

async function readSheets(file: File): Promise<Sheet[]> {
  if (/\.(csv|txt|tsv)$/i.test(file.name)) {
    const bytes = await file.arrayBuffer();
    let text: string;
    try {
      text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    } catch {
      // Excel still saves CSV in the old Windows letters now and then.
      text = new TextDecoder("windows-1252").decode(bytes);
    }
    return [{ name: "CSV", rows: parseCsv(text) }];
  }
  // Loaded only when someone picks an Excel file.
  const { default: read } = await import("read-excel-file/browser");
  return (await read(file)).map((s) => ({ name: s.sheet, rows: s.data as Cell[][] }));
}

/** File, then columns, then a preview with the total weight; only then the register changes. */
export function ImportMembers({ projectId, onClose }: { projectId: string; onClose: () => void }) {
  const toast = useToast();
  const run = useSiteWorkAction(projectId);
  const [sheets, setSheets] = useState<Sheet[]>([]);
  const [at, setAt] = useState(0);
  const [setup, setSetup] = useState<Setup | null>(null);
  const [issues, setIssues] = useState<string[]>([]);
  const rows = sheets[at]?.rows;

  async function choose(file: File | undefined) {
    setSheets([]);
    setSetup(null);
    setIssues([]);
    if (!file) return;
    if (/\.xls$/i.test(file.name)) return setIssues(["Old Excel files (.xls) can't be read. Open the file in Excel and save it as .xlsx."]);
    if (file.size > MAX_MB * 1024 * 1024) return setIssues([`The file is larger than ${MAX_MB} MB.`]);
    try {
      const found = (await readSheets(file)).filter((s) => s.rows.length > 1);
      if (!found.length) throw new Error("empty");
      // The list is often not the first sheet: start with the one where the most headings are recognised.
      const guesses = found.map((s) => guessColumns(s.rows));
      const best = guesses.reduce((b, g, i) => (Object.keys(g.map).length > Object.keys(guesses[b].map).length ? i : b), 0);
      setSheets(found);
      setAt(best);
      setSetup(guesses[best]);
    } catch {
      setIssues(["This file could not be read. Use an Excel file (.xlsx) or a CSV file with one row per piece mark."]);
    }
  }

  const map = setup?.map;
  const complete = !!map && map.pieceMark !== undefined && map.length !== undefined && map.qty !== undefined && (map.unitWeight !== undefined || map.totalWeight !== undefined);
  const result = useMemo(() => (rows && setup && complete ? buildMembers(rows, setup.headerRow, setup.map, setup.units) : null), [rows, setup, complete]);
  const tooMany = !!result && result.members.length > MAX_MEMBERS;
  const columns = rows && setup ? Array.from({ length: Math.max(...rows.slice(0, 200).map((r) => r.length)) }, (_, i) => String(rows[setup.headerRow]?.[i] ?? "").trim()) : [];
  const field = "block text-[13px] font-medium text-slate-700";

  const save = () =>
    run.mutate(() => memberRepo.importMembers(projectId, result!.members), {
      onSuccess: (r) => {
        const { added, updated, untouched } = r as { added: number; updated: number; untouched: number };
        toast(`${count(added)} added, ${count(updated)} updated${untouched ? `, ${count(untouched)} not in the file and kept` : ""}`);
        onClose();
      },
      onError: (e) => setIssues(issuesOf(e)),
    });

  return (
    <Modal
      open
      wide
      onClose={onClose}
      title="Import member list"
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" disabled={run.isPending || tooMany || !result?.members.length} onClick={save}>
            {result?.members.length ? `Import ${count(result.members.length)} marks` : "Import"}
          </Button>
        </>
      }
    >
      <div className="space-y-5">
        <div>
          <label className={field}>
            Excel (.xlsx) or CSV file
            <input
              type="file"
              accept=".xlsx,.csv,.txt,.tsv,.xls"
              disabled={run.isPending}
              onChange={(e) => void choose(e.target.files?.[0])}
              className="mt-1.5 block w-full rounded-lg border border-slate-300 bg-white p-1.5 text-sm font-normal text-slate-700 file:mr-3 file:h-8 file:rounded-md file:border-0 file:bg-slate-100 file:px-3 file:font-medium"
            />
          </label>
          <p className="mt-1.5 text-xs text-slate-500">Marks already in the register are updated; marks that are not in the file stay. Pieces sent, received and erected are not read from the file.</p>
        </div>
        <ErrorList issues={issues} />
        {setup && rows ? (
          <>
            <div className="grid gap-3 sm:grid-cols-2">
              {sheets.length > 1 ? (
                <label className={field}>
                  Sheet
                  <select
                    className={`${select} mt-1.5 w-full font-normal`}
                    value={at}
                    onChange={(e) => {
                      const i = Number(e.target.value);
                      setAt(i);
                      setSetup(guessColumns(sheets[i].rows));
                    }}
                  >
                    {sheets.map((s, i) => (
                      <option key={i} value={i}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                </label>
              ) : null}
              <label className={field}>
                Row with the headings
                <select className={`${select} mt-1.5 w-full font-normal`} value={setup.headerRow} onChange={(e) => setSetup({ ...setup, headerRow: Number(e.target.value) })}>
                  {rows.slice(0, 30).map((r, i) => (
                    <option key={i} value={i}>
                      {i + 1}: {r.filter((c) => c !== null && c !== "").map(String).join(" | ").slice(0, 60)}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <fieldset>
              <legend className="mb-1 text-sm font-medium text-slate-900">Columns</legend>
              <p className="mb-3 text-xs text-slate-500">Guessed from the headings. Please check them.</p>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                {importFields.map((f) => (
                  <label key={f} className={field}>
                    {LABELS[f]}
                    <select
                      className={`${select} mt-1.5 w-full font-normal`}
                      value={setup.map[f] ?? ""}
                      onChange={(e) => setSetup({ ...setup, map: { ...setup.map, [f]: e.target.value === "" ? undefined : Number(e.target.value) } })}
                    >
                      <option value="">Not in the file</option>
                      {columns.map((c, i) => (
                        <option key={i} value={i}>
                          {columnName(i)}
                          {c ? `: ${c}` : ""}
                        </option>
                      ))}
                    </select>
                  </label>
                ))}
                <label className={field}>
                  Lengths are in
                  <select className={`${select} mt-1.5 w-full font-normal`} value={setup.units.length} onChange={(e) => setSetup({ ...setup, units: { ...setup.units, length: e.target.value as Units["length"] } })}>
                    <option value="mm">mm</option>
                    <option value="m">metres</option>
                  </select>
                </label>
                <label className={field}>
                  Weights are in
                  <select className={`${select} mt-1.5 w-full font-normal`} value={setup.units.weight} onChange={(e) => setSetup({ ...setup, units: { ...setup.units, weight: e.target.value as Units["weight"] } })}>
                    <option value="kg">kg</option>
                    <option value="t">tonnes</option>
                  </select>
                </label>
              </div>
            </fieldset>
            {!complete ? <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900">Choose the columns for piece mark, length, quantity and one of the two weights.</p> : null}
            {result ? (
              <section aria-live="polite" className="space-y-2" data-testid="import-preview">
                <p className="text-sm text-slate-700">
                  <b className="text-2xl font-semibold tabular-nums text-slate-900">{tonnes(result.totals.kg)}</b>
                  <span className="block">
                    {count(result.totals.marks)} marks, {count(result.totals.pieces)} pieces. Compare the weight with the total in your list before importing.
                  </span>
                </p>
                {result.merged ? <p className="text-sm text-slate-600">{count(result.merged)} rows with a repeated mark were added together.</p> : null}
                {result.problems.length ? (
                  <div className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900">
                    <p className="font-medium">
                      {count(result.problems.length)} {result.problems.length === 1 ? "row is" : "rows are"} left out:
                    </p>
                    <ul className="mt-1">
                      {result.problems.slice(0, LISTED).map((x) => (
                        <li key={x.row}>
                          Row {x.row}
                          {x.mark ? ` (${x.mark})` : ""}: {PROBLEMS[x.kind]}
                        </li>
                      ))}
                    </ul>
                    {result.problems.length > LISTED ? <p>And {count(result.problems.length - LISTED)} more.</p> : null}
                  </div>
                ) : null}
                {tooMany ? <ErrorList issues={[`A register can have up to ${count(MAX_MEMBERS)} marks.`]} /> : null}
              </section>
            ) : null}
          </>
        ) : null}
      </div>
    </Modal>
  );
}
